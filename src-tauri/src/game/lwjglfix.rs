//! A fix for a random crash on Windows of the Minecraft versions on LWJGL 3.2.2 (up to 1.18.2), most often with Forge: the game exits with
//! -1073741819 (access violation) right after "Launching target 'forgeclient'", with no hs_err file and no crash
//! report.
//!
//! The crash is in LWJGL 3.2.2's lwjgl.dll. On every thread exit (DLL_THREAD_DETACH) its DllMain asks Java whether
//! the thread is attached, through a `JavaVM*` that only `JNI_OnLoad` sets. Java loads the DLL first (its DllMain
//! runs from then on), then spends a while on its own bookkeeping (on Windows it lists every loaded module for its
//! symbol search path), and only then calls `JNI_OnLoad`. A thread that ends in between makes DllMain read through a
//! null pointer, and the whole game dies. Forge has many short-lived loader threads ending right then; plain
//! Minecraft has few, so it rarely hits it. LWJGL 3.4 changed DllMain so it only does this for threads that used
//! LWJGL; 3.2 and 3.3 never got the fix.
//!
//! The launcher changes three spots in that exact DLL (known by its SHA-256) when it unpacks it, so DllMain does
//! nothing on a thread exit until `JNI_OnLoad` has run:
//! - right after "is this a thread exit?", a jump to the new check;
//! - the new check, `if (jvm == NULL) return TRUE;`, then the original code (put where LWJGL printed "failed to
//!   detach the thread" to stderr, a message for a failure that doesn't happen);
//! - that print's branch now just returns.
//!
//! Nothing else changes: any other lwjgl.dll (LWJGL 3.3 for 1.19+, other builds) is left as it is.

use std::path::Path;

use sha2::{Digest, Sha256};

/// LWJGL 3.2.2's lwjgl.dll for 64-bit Windows, as Mojang ships it (org.lwjgl:lwjgl:3.2.2:natives-windows).
const SIZE: u64 = 449_536;
const ORIGINAL: &str = "207fcf6f27e60600772d202f52ba00edcd085048da30523d3ac03092dd30f873";
const PATCHED: &str = "ef20551c6a189ef18c73f46cff1009dc5ff5266747bfb3dbfeeac7d8944ce78a";

/// (file offset, the bytes there, the bytes put in). DllMain's thread-exit code starts at RVA 0x1060 (file offset
/// 0x460); `jvm` is the global at RVA 0x6cdc8, the TLS index at 0x6bb00.
const EDITS: [(usize, &str, &str); 3] = [
    // 0x106d: `mov ecx, [tls index]` (the first step of the thread-exit code) → `jmp 0x10d2` (the check), `nop`.
    (0x46d, "8b0d8daa0600", "e96000000090"),
    // 0x10d0: `jz 0x10fd` (detached fine: return) → `jmp 0x10fd`: the print below is gone.
    (0x4d0, "742b", "eb2b"),
    // 0x10d2: the "failed to detach" print → `cmp qword [jvm], 0` / `jz 0x10fd` (return TRUE) /
    // `mov ecx, [tls index]` (the instruction the jump replaced) / `jmp 0x1073` (back to the original code); int3 fill.
    (
        0x4d2,
        "b902000000e828a40100488bc8488d1542e50300e825ffffffb902000000e80fa40100488bc8e87ba70100",
        "48833deebc06000074218b0d1eaa0600e98cffffffcccccccccccccccccccccccccccccccccccccccccccc",
    ),
];

fn sha256(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

/// The unpacked lwjgl.dll in `natives`, if it is the one with the crash.
fn unfixed(natives: &Path) -> Option<Vec<u8>> {
    let file = natives.join("lwjgl.dll");
    if std::fs::metadata(&file).ok()?.len() != SIZE {
        return None;
    }
    let bytes = std::fs::read(&file).ok()?;
    (sha256(&bytes) == ORIGINAL).then_some(bytes)
}

/// Whether `natives` holds LWJGL 3.2.2's lwjgl.dll without the fix (unpacked by an older launcher).
pub fn needs_fix(natives: &Path) -> bool {
    unfixed(natives).is_some()
}

/// The fix applied to the DLL's bytes; false (and `bytes` unchanged) if they aren't exactly the known DLL.
fn apply(bytes: &mut [u8]) -> bool {
    if bytes.len() as u64 != SIZE || sha256(bytes) != ORIGINAL {
        return false;
    }
    for (at, was, now) in EDITS {
        let (was, now) = (hex::decode(was).unwrap(), hex::decode(now).unwrap());
        bytes[at..at + was.len()].copy_from_slice(&now);
    }
    true
}

/// Fixes LWJGL 3.2.2's lwjgl.dll in a freshly unpacked `natives` folder. True if it did; any other DLL, or none, is
/// left alone.
pub fn fix(natives: &Path) -> std::io::Result<bool> {
    let Some(mut bytes) = unfixed(natives) else { return Ok(false) };
    if !apply(&mut bytes) || sha256(&bytes) != PATCHED {
        return Ok(false);
    }
    std::fs::write(natives.join("lwjgl.dll"), &bytes)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edits_replace_what_they_say_with_as_many_bytes() {
        for (at, was, now) in EDITS {
            assert_eq!(was.len(), now.len(), "at 0x{at:x}");
            assert_ne!(was, now);
            assert!(at + was.len() / 2 <= SIZE as usize);
        }
        // They don't overlap.
        let mut spans: Vec<(usize, usize)> = EDITS.iter().map(|(at, was, _)| (*at, at + was.len() / 2)).collect();
        spans.sort();
        assert!(spans.windows(2).all(|w| w[0].1 <= w[1].0));
    }

    #[test]
    fn other_dlls_are_left_alone() {
        let dir = std::env::temp_dir().join(format!("resin-lwjglfix-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut other = vec![0u8; SIZE as usize];
        other[0] = b'M';
        std::fs::write(dir.join("lwjgl.dll"), &other).unwrap();
        assert!(!needs_fix(&dir));
        assert!(!fix(&dir).unwrap());
        assert_eq!(std::fs::read(dir.join("lwjgl.dll")).unwrap(), other);
        assert!(!apply(&mut other));
        std::fs::remove_dir_all(&dir).unwrap();
        // No lwjgl.dll at all (Linux, macOS, other versions): nothing to do.
        assert!(!fix(&std::env::temp_dir().join("resin-lwjglfix-none")).unwrap());
    }

    /// With Mojang's own DLL: `RESIN_LWJGL322_DLL=<path to lwjgl.dll from lwjgl-3.2.2-natives-windows.jar>`.
    #[test]
    #[ignore]
    fn fixes_mojangs_lwjgl_3_2_2() {
        let src = std::env::var("RESIN_LWJGL322_DLL").expect("RESIN_LWJGL322_DLL");
        let dir = std::env::temp_dir().join(format!("resin-lwjglfix-real-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::copy(src, dir.join("lwjgl.dll")).unwrap();
        assert!(needs_fix(&dir));
        assert!(fix(&dir).unwrap());
        assert_eq!(sha256(&std::fs::read(dir.join("lwjgl.dll")).unwrap()), PATCHED);
        assert!(!needs_fix(&dir), "fixed once");
        assert!(!fix(&dir).unwrap());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
