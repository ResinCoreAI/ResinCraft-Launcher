//! A fix for a random crash on Windows while Minecraft starts, in the versions on LWJGL 3.2.2, 3.3.1 and 3.3.3 (up
//! to 1.21.x), most often with Forge 1.18.2: the game exits with -1073741819 (access violation) right after "Launching
//! target 'forgeclient'", with no hs_err file and no crash report.
//!
//! The crash is in LWJGL's lwjgl.dll. On every thread exit (DLL_THREAD_DETACH) its DllMain asks Java whether the
//! thread is attached, through a `JavaVM*` that only `JNI_OnLoad` sets. Java loads the DLL first (its DllMain runs
//! from then on), then spends a while on its own bookkeeping (on Windows it lists every loaded module for its symbol
//! search path), and only then calls `JNI_OnLoad`. A thread that ends in between makes DllMain read through a null
//! pointer, and the whole game dies. (Before that read it also frees whatever another DLL keeps in TLS slot 0.)
//! Forge 1.18.2 has many short-lived loader threads ending right then; other versions and plain Minecraft have
//! fewer, so they hit it rarely. LWJGL 3.4 changed DllMain so it only does this for threads that used LWJGL; 3.2 and
//! 3.3 never got the fix.
//!
//! The launcher changes three spots in those exact DLLs (known by their SHA-256) when it unpacks them, so DllMain
//! does nothing on a thread exit until `JNI_OnLoad` has run:
//! - right after "is this a thread exit?", a jump to the new check;
//! - the new check, `if (jvm == NULL) return TRUE;`, then the original code (put where LWJGL printed "failed to
//!   detach the thread" to stderr, a message for a failure that doesn't happen);
//! - that print's branch now just returns.
//!
//! LWJGL 3.3 would write the jar's own lwjgl.dll back over the fixed one, so for those versions the jar it comes from
//! is left off the classpath ([`shadowing_jar`]); LWJGL then loads the fixed DLL from `java.library.path`.
//!
//! Nothing else changes: any other lwjgl.dll (LWJGL 3.4, 32-bit or ARM builds, other builds) is left as it is.

use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

/// One lwjgl.dll for 64-bit Windows as Mojang ships it, and how to fix it.
struct Known {
    size: u64,
    original: &'static str,
    patched: &'static str,
    /// (file offset, the bytes there, the bytes put in).
    edits: [(usize, &'static str, &'static str); 3],
    /// The CRC-32 of the DLL in its natives jar, for the versions that put that jar on the classpath (see
    /// [`shadowing_jar`]).
    jar_crc: Option<u32>,
}

const KNOWN: [Known; 3] = [
    // org.lwjgl:lwjgl:3.2.2:natives-windows (up to 1.18.2). DllMain's thread-exit code starts at RVA 0x1060 (file
    // offset 0x460); `jvm` is the global at RVA 0x6cdc8, the TLS index at 0x6bb00.
    Known {
        size: 449_536,
        original: "207fcf6f27e60600772d202f52ba00edcd085048da30523d3ac03092dd30f873",
        patched: "ef20551c6a189ef18c73f46cff1009dc5ff5266747bfb3dbfeeac7d8944ce78a",
        edits: [
            // 0x106d: `mov ecx, [tls index]` (the first step of the thread-exit code) → `jmp 0x10d2` (the check), `nop`.
            (0x46d, "8b0d8daa0600", "e96000000090"),
            // 0x10d0: `jz 0x10fd` (detached fine: return) → `jmp 0x10fd`: the print below is gone.
            (0x4d0, "742b", "eb2b"),
            // 0x10d2: the "failed to detach" print → `cmp qword [jvm], 0` / `jz 0x10fd` (return TRUE) /
            // `mov ecx, [tls index]` (the instruction the jump replaced) / `jmp 0x1073` (back to the original code);
            // int3 fill.
            (
                0x4d2,
                "b902000000e828a40100488bc8488d1542e50300e825ffffffb902000000e80fa40100488bc8e87ba70100",
                "48833deebc06000074218b0d1eaa0600e98cffffffcccccccccccccccccccccccccccccccccccccccccccc",
            ),
        ],
        // A "classifiers" natives jar: unpacked only, never on the classpath.
        jar_crc: None,
    },
    // org.lwjgl:lwjgl:3.3.1:natives-windows (1.19, 1.20.1). The same code, which now also skips process exit
    // (`lpReserved != NULL`) first: `mov ecx, [tls index]` at 0x1076, the print at 0x10e9, return at 0x1114, back to
    // 0x107c. `jvm` at RVA 0x6c088, the TLS index at 0x6aa60.
    Known {
        size: 457_216,
        original: "1cbc8a197aea7eee710735a57a8cae6c0953ad1fe2cb6e17c2e5afebeb93b5ec",
        patched: "a6ab2540b33a9c3bd83e7b7a85f54cb1be5b8fea8b1b499905d44d9cc6e127f1",
        edits: [
            (0x476, "8b0de4990600", "e96e00000090"),
            (0x4e7, "742b", "eb2b"),
            (
                0x4e9,
                "b902000000e89d6a0200488bc8488d152bd50400e80effffffb902000000e8846a0200488bc8e8f06e0200",
                "48833d97af06000074218b0d67990600e97effffffcccccccccccccccccccccccccccccccccccccccccccc",
            ),
        ],
        jar_crc: Some(0xfe6b_2655),
    },
    // org.lwjgl:lwjgl:3.3.3:natives-windows (1.21.x): laid out like 3.3.1. `jvm` at RVA 0x72088, the TLS
    // index at 0x70a60.
    Known {
        size: 479_232,
        original: "a39adf52947fafd954c2a86ce031abb8c59825f7ee50337ac8c41e4280abe82d",
        patched: "7eb7d99a89804a87868f912701b7608b327704b82ac080b7ccb38ae9c9c7729a",
        edits: [
            (0x476, "8b0de4f90600", "e96e00000090"),
            (0x4e7, "742b", "eb2b"),
            (
                0x4e9,
                "b902000000e8e1880200488bc8488d15abf50400e80effffffb902000000e8c8880200488bc8e8388d0200",
                "48833d970f07000074218b0d67f90600e97effffffcccccccccccccccccccccccccccccccccccccccccccc",
            ),
        ],
        jar_crc: Some(0xf752_3976),
    },
];

fn sha256(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

/// The unpacked lwjgl.dll in `natives`, if it is one with the crash.
fn unfixed(natives: &Path) -> Option<(Vec<u8>, &'static Known)> {
    let file = natives.join("lwjgl.dll");
    let len = std::fs::metadata(&file).ok()?.len();
    KNOWN.iter().find(|k| k.size == len)?;
    let bytes = std::fs::read(&file).ok()?;
    let hash = sha256(&bytes);
    KNOWN.iter().find(|k| k.size == len && k.original == hash).map(|k| (bytes, k))
}

/// Whether `natives` holds a lwjgl.dll with the crash and without the fix (unpacked by an older launcher).
pub fn needs_fix(natives: &Path) -> bool {
    unfixed(natives).is_some()
}

/// The fix applied to the DLL's bytes; false (and `bytes` unchanged) if they aren't exactly a known DLL.
fn apply(bytes: &mut [u8]) -> Option<&'static Known> {
    let hash = sha256(bytes);
    let known = KNOWN.iter().find(|k| k.size == bytes.len() as u64 && k.original == hash)?;
    for (at, was, now) in known.edits {
        let (was, now) = (hex::decode(was).unwrap(), hex::decode(now).unwrap());
        bytes[at..at + was.len()].copy_from_slice(&now);
    }
    Some(known)
}

/// Fixes LWJGL's lwjgl.dll in a freshly unpacked `natives` folder. True if it did; any other DLL, or none, is left
/// alone.
pub fn fix(natives: &Path) -> std::io::Result<bool> {
    let Some((mut bytes, _)) = unfixed(natives) else { return Ok(false) };
    match apply(&mut bytes) {
        Some(known) if sha256(&bytes) == known.patched => {}
        _ => return Ok(false),
    }
    std::fs::write(natives.join("lwjgl.dll"), &bytes)?;
    Ok(true)
}

/// Where LWJGL 3.3 finds lwjgl.dll in its natives jar.
const JAR_ENTRY: &str = "windows/x64/org/lwjgl/lwjgl.dll";

/// From 1.19 on, the natives jars are on the classpath too, and LWJGL 3.3 loads a library from there when it can: it
/// extracts it into `natives` (Mojang points `org.lwjgl.system.SharedLibraryExtractPath` there), writing over a file
/// that isn't the jar's, so over the fixed lwjgl.dll. When `natives` holds the fixed DLL, this is the jar among
/// `jars` that LWJGL would take it from: left off the classpath, LWJGL loads lwjgl.dll from `java.library.path`, the
/// fixed one. Its other libraries (GLFW, OpenAL…) come from their own jars as before.
pub fn shadowing_jar(natives: &Path, jars: &[PathBuf]) -> Option<PathBuf> {
    let file = natives.join("lwjgl.dll");
    let len = std::fs::metadata(&file).ok()?.len();
    let known = KNOWN.iter().find(|k| k.size == len && k.jar_crc.is_some())?;
    if sha256(&std::fs::read(&file).ok()?) != known.patched {
        return None;
    }
    jars.iter()
        .find(|jar| {
            let Some(mut zip) = std::fs::File::open(jar).ok().and_then(|f| zip::ZipArchive::new(f).ok()) else { return false };
            zip.by_name(JAR_ENTRY).is_ok_and(|e| e.size() == known.size && Some(e.crc32()) == known.jar_crc)
        })
        .cloned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edits_replace_what_they_say_with_as_many_bytes() {
        for known in &KNOWN {
            for (at, was, now) in known.edits {
                assert_eq!(was.len(), now.len(), "at 0x{at:x}");
                assert_ne!(was, now);
                assert!(at + was.len() / 2 <= known.size as usize);
            }
            // They don't overlap.
            let mut spans: Vec<(usize, usize)> = known.edits.iter().map(|(at, was, _)| (*at, at + was.len() / 2)).collect();
            spans.sort();
            assert!(spans.windows(2).all(|w| w[0].1 <= w[1].0));
        }
        // One size each, so a file is read only when its size is one of them.
        let mut sizes: Vec<u64> = KNOWN.iter().map(|k| k.size).collect();
        sizes.sort();
        sizes.dedup();
        assert_eq!(sizes.len(), KNOWN.len());
    }

    #[test]
    fn other_dlls_are_left_alone() {
        let dir = std::env::temp_dir().join(format!("resin-lwjglfix-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for known in &KNOWN {
            let mut other = vec![0u8; known.size as usize];
            other[0] = b'M';
            std::fs::write(dir.join("lwjgl.dll"), &other).unwrap();
            assert!(!needs_fix(&dir));
            assert!(!fix(&dir).unwrap());
            assert_eq!(std::fs::read(dir.join("lwjgl.dll")).unwrap(), other);
            assert!(apply(&mut other).is_none());
        }
        std::fs::remove_dir_all(&dir).unwrap();
        // No lwjgl.dll at all (Linux, macOS, other versions): nothing to do.
        assert!(!fix(&std::env::temp_dir().join("resin-lwjglfix-none")).unwrap());
    }

    fn natives_jar(path: &Path, dll: &[u8]) {
        use std::io::Write;
        let mut zip = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
        zip.start_file(JAR_ENTRY, zip::write::SimpleFileOptions::default()).unwrap();
        zip.write_all(dll).unwrap();
        zip.finish().unwrap();
    }

    /// With Mojang's own DLLs: `RESIN_LWJGL_DLLS=<lwjgl.dll>;<lwjgl.dll>;…`, each from one of the natives-windows jars
    /// above (3.2.2, 3.3.1, 3.3.3).
    #[test]
    #[ignore]
    fn fixes_mojangs_lwjgl() {
        let list = std::env::var("RESIN_LWJGL_DLLS").expect("RESIN_LWJGL_DLLS");
        let mut fixed = Vec::new();
        for (i, src) in list.split(';').filter(|s| !s.is_empty()).enumerate() {
            let dir = std::env::temp_dir().join(format!("resin-lwjglfix-real-{}-{i}", std::process::id()));
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::copy(src, dir.join("lwjgl.dll")).unwrap();
            assert!(needs_fix(&dir), "{src}");
            assert!(fix(&dir).unwrap());
            let hash = sha256(&std::fs::read(dir.join("lwjgl.dll")).unwrap());
            assert!(KNOWN.iter().any(|k| k.patched == hash));
            fixed.push(hash.clone());
            assert!(!needs_fix(&dir), "fixed once");
            assert!(!fix(&dir).unwrap());
            // The jar it came from, if that one goes on the classpath.
            let known = KNOWN.iter().find(|k| k.patched == hash).unwrap();
            let jar = dir.join("natives.jar");
            natives_jar(&jar, &std::fs::read(src).unwrap());
            let other = dir.join("other.jar");
            natives_jar(&other, b"not this one");
            let found = shadowing_jar(&dir, &[other.clone(), jar.clone()]);
            assert_eq!(found, known.jar_crc.map(|_| jar.clone()), "{src}");
            assert_eq!(shadowing_jar(&dir, &[other]), None);
            std::fs::remove_dir_all(&dir).unwrap();
        }
        fixed.sort();
        fixed.dedup();
        assert_eq!(fixed.len(), KNOWN.len(), "one of each");
    }
}
