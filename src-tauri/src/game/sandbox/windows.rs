//! The Windows sandbox: an AppContainer, folder grants and a job object.
//!
//! - **Container**: each instance has a container profile from a pool (`super::container_for`). A process in it
//!   reads Windows and Program Files like any app, and nothing of the user's unless a folder's ACL lets its SID in.
//! - **Shared game files**: one custom capability, `resinCraftGameFiles`, that every game container carries; the
//!   libraries, assets, versions and Java folders grant it read access once, instead of once per container.
//! - **Grants** (`grant`): an inheritable allow entry for the container (read-write) or the capability (read-only),
//!   added only when the folder doesn't have it yet (Windows then gives it to every file inside, which takes a while
//!   the first time on a big folder, and never again).
//! - **Network**: the internet and the local network, including hosting Open to LAN worlds. This PC's own address
//!   (localhost) needs Windows' loopback exemption, part of the one-time admin step (`setup`), which also lets
//!   sandboxed games list C:\\Users (Java looks up a path's real name in each folder above it).
//! - **Job object**: everything the game starts is in it and can't leave it; the leftovers are closed when the game
//!   exits. The game can't log Windows off or switch desktops.
//!
//! Java is started with `CreateProcessW` (std's `Command` can't pass a container), with only its three pipe ends
//! inherited.

use std::ffi::{c_void, OsStr, OsString};
use std::os::windows::ffi::OsStrExt;
use std::os::windows::io::{FromRawHandle, OwnedHandle, RawHandle};
use std::path::Path;

use anyhow::{anyhow, Context, Result};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, LocalFree, SetHandleInformation, BOOL, ERROR_ALREADY_EXISTS, HANDLE, HANDLE_FLAGS, HANDLE_FLAG_INHERIT, HLOCAL, WAIT_OBJECT_0, WIN32_ERROR};
use windows::Win32::NetworkManagement::WindowsFirewall::{NetworkIsolationGetAppContainerConfig, NetworkIsolationSetAppContainerConfig};
use windows::Win32::Security::Authorization::{
    ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, ConvertStringSidToSidW, GetNamedSecurityInfoW, SDDL_REVISION_1, SetEntriesInAclW, SetNamedSecurityInfoW, EXPLICIT_ACCESS_W, GRANT_ACCESS, NO_MULTIPLE_TRUSTEE, SE_FILE_OBJECT, TRUSTEE_IS_SID,
    TRUSTEE_IS_UNKNOWN, TRUSTEE_W,
};
use windows::Win32::Security::Isolation::{CreateAppContainerProfile, DeleteAppContainerProfile, DeriveAppContainerSidFromAppContainerName};
use windows::Win32::Security::{
    DeriveCapabilitySidsFromName, EqualSid, FreeSid, GetAce, GetSecurityDescriptorControl, GetSecurityDescriptorSacl, InitializeSecurityDescriptor, SetFileSecurityW,
    SetSecurityDescriptorControl, SetSecurityDescriptorDacl, SECURITY_DESCRIPTOR_CONTROL, SE_DACL_AUTO_INHERITED, SE_DACL_PROTECTED, ACCESS_ALLOWED_ACE, ACE_FLAGS, ACL, CONTAINER_INHERIT_ACE, DACL_SECURITY_INFORMATION,
    LABEL_SECURITY_INFORMATION, NO_INHERITANCE, OBJECT_INHERIT_ACE, PSECURITY_DESCRIPTOR, PSID, SECURITY_ATTRIBUTES, SECURITY_CAPABILITIES, SID_AND_ATTRIBUTES,
};
use windows::Win32::Storage::FileSystem::{CreateFileW, FILE_ATTRIBUTE_NORMAL, FILE_GENERIC_READ, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING};
use windows::Win32::System::JobObjects::{
    CreateJobObjectW, JobObjectBasicUIRestrictions, SetInformationJobObject, TerminateJobObject, JOBOBJECT_BASIC_UI_RESTRICTIONS, JOB_OBJECT_UILIMIT_DESKTOP, JOB_OBJECT_UILIMIT_EXITWINDOWS,
};
use windows::Win32::System::Pipes::CreatePipe;
use windows::Win32::System::Threading::{
    CreateProcessW, DeleteProcThreadAttributeList, GetExitCodeProcess, InitializeProcThreadAttributeList, UpdateProcThreadAttribute, WaitForSingleObject, ABOVE_NORMAL_PRIORITY_CLASS, CREATE_NO_WINDOW,
    CREATE_UNICODE_ENVIRONMENT, EXTENDED_STARTUPINFO_PRESENT, INFINITE, LPPROC_THREAD_ATTRIBUTE_LIST, PROCESS_INFORMATION, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, PROC_THREAD_ATTRIBUTE_JOB_LIST,
    PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, STARTF_USESTDHANDLES, STARTUPINFOEXW,
};

use super::{Plan, SLOTS};

/// The capability every game container carries; the shared game files grant it read access.
const GAME_FILES: &str = "resinCraftGameFiles";
/// internetClient, internetClientServer, privateNetworkClientServer.
const NETWORK: [&str; 3] = ["S-1-15-3-1", "S-1-15-3-2", "S-1-15-3-3"];
const SE_GROUP_ENABLED: u32 = 0x4;

/// Read, list and run (FILE_GENERIC_READ | FILE_GENERIC_EXECUTE).
const READ: u32 = 0x0012_00a9;
/// Everything, deleting included (FILE_ALL_ACCESS).
const ALL: u32 = 0x001f_01ff;
/// A parent folder: list its names and pass through, nothing else (FILE_LIST_DIRECTORY | FILE_TRAVERSE |
/// FILE_READ_ATTRIBUTES | SYNCHRONIZE). Java finds a path's real name by listing each folder above it.
const LIST: u32 = 0x0010_00a1;
/// The Low integrity level: what a container runs at. Folders it may write need this label too, or Windows'
/// "no write up" rule refuses writes to them (unlabelled files count as Medium).
const LOW_LABEL_SID: &str = "S-1-16-4096";

fn wide(s: impl AsRef<OsStr>) -> Vec<u16> {
    s.as_ref().encode_wide().chain(Some(0)).collect()
}

/// A SID Windows allocated with LocalFree semantics.
struct LocalSid(PSID);
impl Drop for LocalSid {
    fn drop(&mut self) {
        // Safety: allocated by ConvertStringSidToSidW, freed once.
        unsafe {
            let _ = LocalFree(HLOCAL(self.0 .0));
        }
    }
}

/// A container SID (FreeSid semantics).
struct ContainerSid(PSID);
impl Drop for ContainerSid {
    fn drop(&mut self) {
        // Safety: allocated by CreateAppContainerProfile / DeriveAppContainerSidFromAppContainerName.
        unsafe {
            FreeSid(self.0);
        }
    }
}

/// The container's SID, making its profile the first time.
fn container_sid(name: &str) -> Result<ContainerSid> {
    let w = wide(name);
    let display = wide("ResinCraft game");
    let about = wide("A Minecraft game started by ResinCraft in Safety Mode");
    // Safety: plain Win32 calls with NUL-terminated strings that outlive them.
    unsafe {
        match CreateAppContainerProfile(PCWSTR(w.as_ptr()), PCWSTR(display.as_ptr()), PCWSTR(about.as_ptr()), None) {
            Ok(sid) => Ok(ContainerSid(sid)),
            Err(e) if e.code() == ERROR_ALREADY_EXISTS.to_hresult() => {
                Ok(ContainerSid(DeriveAppContainerSidFromAppContainerName(PCWSTR(w.as_ptr())).context("the sandbox's container")?))
            }
            Err(e) => Err(anyhow!("the sandbox's container couldn't be made: {e}")),
        }
    }
}

/// Removes a container profile (tests; a pool container stays for good).
pub fn delete_profile(name: &str) -> Result<()> {
    let w = wide(name);
    // Safety: a NUL-terminated name that outlives the call.
    unsafe { DeleteAppContainerProfile(PCWSTR(w.as_ptr()))? };
    Ok(())
}

fn string_sid(s: &str) -> Result<LocalSid> {
    let w = wide(s);
    let mut sid = PSID::default();
    // Safety: the SID is freed by LocalSid.
    unsafe { ConvertStringSidToSidW(PCWSTR(w.as_ptr()), &mut sid)? };
    Ok(LocalSid(sid))
}

fn sid_string(sid: PSID) -> Option<String> {
    let mut out = PWSTR::null();
    // Safety: out is freed with LocalFree right after it's copied.
    unsafe {
        ConvertSidToStringSidW(sid, &mut out).ok()?;
        let s = out.to_string().ok();
        let _ = LocalFree(HLOCAL(out.0 as *mut c_void));
        s
    }
}

/// The game-files capability's SID.
fn game_files_sid() -> Result<LocalSid> {
    let name = wide(GAME_FILES);
    let (mut groups, mut ngroups, mut caps, mut ncaps) = (std::ptr::null_mut::<PSID>(), 0u32, std::ptr::null_mut::<PSID>(), 0u32);
    // Safety: the arrays and their SIDs are freed below; the capability SID is copied out first.
    unsafe {
        DeriveCapabilitySidsFromName(PCWSTR(name.as_ptr()), &mut groups, &mut ngroups, &mut caps, &mut ncaps).context("the sandbox's capability")?;
        let free = |arr: *mut PSID, n: u32| {
            if arr.is_null() {
                return;
            }
            for i in 0..n as usize {
                let _ = LocalFree(HLOCAL((*arr.add(i)).0));
            }
            let _ = LocalFree(HLOCAL(arr as *mut c_void));
        };
        let copy = if ncaps > 0 { sid_string(*caps) } else { None };
        free(groups, ngroups);
        free(caps, ncaps);
        string_sid(&copy.ok_or_else(|| anyhow!("no capability SID"))?)
    }
}

// ---------- Folder grants ----------

/// Whether `path`'s ACL already lets `sid` do `mask` (an explicit or inherited allow entry).
fn has_grant(path: &Path, sid: PSID, mask: u32) -> bool {
    let w = wide(path.as_os_str());
    let mut dacl: *mut ACL = std::ptr::null_mut();
    let mut sd = PSECURITY_DESCRIPTOR::default();
    // Safety: the descriptor is freed below; the ACEs are read inside its lifetime.
    unsafe {
        if GetNamedSecurityInfoW(PCWSTR(w.as_ptr()), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, None, None, Some(&mut dacl), None, &mut sd) != WIN32_ERROR(0) {
            return false;
        }
        let mut found = false;
        if !dacl.is_null() {
            for i in 0..(*dacl).AceCount as u32 {
                let mut ace: *mut c_void = std::ptr::null_mut();
                if GetAce(dacl, i, &mut ace).is_err() {
                    continue;
                }
                let a = &*(ace as *const ACCESS_ALLOWED_ACE);
                // ACCESS_ALLOWED_ACE_TYPE, and not an inherit-only entry (0x08), which says nothing about this one.
                if a.Header.AceType != 0 || a.Header.AceFlags & 0x08 != 0 {
                    continue;
                }
                let ace_sid = PSID(&a.SidStart as *const u32 as *mut c_void);
                if a.Mask & mask == mask && EqualSid(ace_sid, sid).is_ok() {
                    found = true;
                    break;
                }
            }
        }
        let _ = LocalFree(HLOCAL(sd.0));
        found
    }
}

/// Lets `sid` do `mask` on `path` (and, for a folder, everything inside), unless it can already. True if it was
/// added now.
fn grant(path: &Path, sid: PSID, mask: u32) -> Result<bool> {
    let inherit = if path.is_dir() { ACE_FLAGS(OBJECT_INHERIT_ACE.0 | CONTAINER_INHERIT_ACE.0) } else { NO_INHERITANCE };
    grant_with(path, sid, mask, inherit)
}

fn grant_with(path: &Path, sid: PSID, mask: u32, inherit: ACE_FLAGS) -> Result<bool> {
    if !path.exists() || has_grant(path, sid, mask) {
        return Ok(false);
    }
    let w = wide(path.as_os_str());
    let mut old: *mut ACL = std::ptr::null_mut();
    let mut sd = PSECURITY_DESCRIPTOR::default();
    // Safety: the old descriptor and the new ACL are freed below.
    unsafe {
        let r = GetNamedSecurityInfoW(PCWSTR(w.as_ptr()), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, None, None, Some(&mut old), None, &mut sd);
        if r != WIN32_ERROR(0) {
            return Err(anyhow!("couldn't read who may use {} ({})", path.display(), r.0));
        }
        let entry = EXPLICIT_ACCESS_W {
            grfAccessPermissions: mask,
            grfAccessMode: GRANT_ACCESS,
            grfInheritance: inherit,
            Trustee: TRUSTEE_W {
                pMultipleTrustee: std::ptr::null_mut(),
                MultipleTrusteeOperation: NO_MULTIPLE_TRUSTEE,
                TrusteeForm: TRUSTEE_IS_SID,
                TrusteeType: TRUSTEE_IS_UNKNOWN,
                ptstrName: PWSTR(sid.0 as *mut u16),
            },
        };
        let mut new: *mut ACL = std::ptr::null_mut();
        let r = SetEntriesInAclW(Some(&[entry]), Some(old), &mut new);
        if r != WIN32_ERROR(0) {
            let _ = LocalFree(HLOCAL(sd.0));
            return Err(anyhow!("couldn't let the sandbox use {} ({})", path.display(), r.0));
        }
        let r = SetNamedSecurityInfoW(PCWSTR(w.as_ptr()), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, PSID::default(), PSID::default(), Some(new), None);
        let _ = LocalFree(HLOCAL(new as *mut c_void));
        let _ = LocalFree(HLOCAL(sd.0));
        if r != WIN32_ERROR(0) {
            return Err(anyhow!("couldn't let the sandbox use {} ({})", path.display(), r.0));
        }
    }
    Ok(true)
}

/// Lets `sid` do `mask` on this one folder only, without Windows walking everything below it again (the newer call
/// does, which takes minutes on a profile folder). True if added now; an error when the player may not change it.
fn grant_here(path: &Path, sid: PSID, mask: u32) -> Result<bool> {
    if !path.exists() || has_grant(path, sid, mask) {
        return Ok(false);
    }
    let w = wide(path.as_os_str());
    let mut old: *mut ACL = std::ptr::null_mut();
    let mut old_sd = PSECURITY_DESCRIPTOR::default();
    // Safety: the old descriptor, the new ACL and the new descriptor's buffer are freed or dropped below, after use.
    unsafe {
        let r = GetNamedSecurityInfoW(PCWSTR(w.as_ptr()), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, None, None, Some(&mut old), None, &mut old_sd);
        if r != WIN32_ERROR(0) {
            return Err(anyhow!("couldn't read who may use {} ({})", path.display(), r.0));
        }
        let mut control = 0u16;
        let mut revision = 0u32;
        let _ = GetSecurityDescriptorControl(old_sd, &mut control, &mut revision);
        let entry = EXPLICIT_ACCESS_W {
            grfAccessPermissions: mask,
            grfAccessMode: GRANT_ACCESS,
            grfInheritance: NO_INHERITANCE,
            Trustee: TRUSTEE_W {
                pMultipleTrustee: std::ptr::null_mut(),
                MultipleTrusteeOperation: NO_MULTIPLE_TRUSTEE,
                TrusteeForm: TRUSTEE_IS_SID,
                TrusteeType: TRUSTEE_IS_UNKNOWN,
                ptstrName: PWSTR(sid.0 as *mut u16),
            },
        };
        let mut new: *mut ACL = std::ptr::null_mut();
        let r = SetEntriesInAclW(Some(&[entry]), Some(old), &mut new);
        let _ = LocalFree(HLOCAL(old_sd.0));
        if r != WIN32_ERROR(0) {
            return Err(anyhow!("couldn't let the sandbox list {} ({})", path.display(), r.0));
        }
        // A fresh descriptor (SECURITY_DESCRIPTOR is 40 bytes on 64-bit Windows) with the new list and the old
        // inheritance flags.
        let mut buf = [0u64; 8];
        let sd = PSECURITY_DESCRIPTOR(buf.as_mut_ptr() as *mut c_void);
        let done = InitializeSecurityDescriptor(sd, 1)
            .and_then(|_| SetSecurityDescriptorDacl(sd, true, Some(new), false))
            .and_then(|_| {
                let keep = SECURITY_DESCRIPTOR_CONTROL(control & (SE_DACL_AUTO_INHERITED.0 | SE_DACL_PROTECTED.0));
                SetSecurityDescriptorControl(sd, SECURITY_DESCRIPTOR_CONTROL(SE_DACL_AUTO_INHERITED.0 | SE_DACL_PROTECTED.0), keep)
            })
            .map(|_| SetFileSecurityW(PCWSTR(w.as_ptr()), DACL_SECURITY_INFORMATION, sd).as_bool());
        let _ = LocalFree(HLOCAL(new as *mut c_void));
        match done {
            Ok(true) => Ok(true),
            _ => Err(anyhow!("couldn't let the sandbox list {}", path.display())),
        }
    }
}

/// Whether `path` already carries a Low integrity label (set here before, or inherited).
fn is_low(path: &Path, low: PSID) -> bool {
    let w = wide(path.as_os_str());
    let mut sacl: *mut ACL = std::ptr::null_mut();
    let mut sd = PSECURITY_DESCRIPTOR::default();
    // Safety: the descriptor is freed below; the ACEs are read inside its lifetime.
    unsafe {
        if GetNamedSecurityInfoW(PCWSTR(w.as_ptr()), SE_FILE_OBJECT, LABEL_SECURITY_INFORMATION, None, None, None, Some(&mut sacl), &mut sd) != WIN32_ERROR(0) {
            return false;
        }
        let mut found = false;
        if !sacl.is_null() {
            for i in 0..(*sacl).AceCount as u32 {
                let mut ace: *mut c_void = std::ptr::null_mut();
                if GetAce(sacl, i, &mut ace).is_err() {
                    continue;
                }
                // SYSTEM_MANDATORY_LABEL_ACE: the same layout as an allow entry, type 0x11.
                let a = &*(ace as *const ACCESS_ALLOWED_ACE);
                if a.Header.AceType == 0x11 && EqualSid(PSID(&a.SidStart as *const u32 as *mut c_void), low).is_ok() {
                    found = true;
                    break;
                }
            }
        }
        let _ = LocalFree(HLOCAL(sd.0));
        found
    }
}

/// This process's own user SID (the player).
fn user_sid() -> Result<LocalSid> {
    use windows::Win32::Security::{GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER};
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    // Safety: the token handle is closed below; the buffer outlives the SID's use (copied to a string first).
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token)?;
        let mut buf = [0u64; 64];
        let mut len = 0u32;
        let got = GetTokenInformation(token, TokenUser, Some(buf.as_mut_ptr() as *mut c_void), std::mem::size_of_val(&buf) as u32, &mut len);
        let _ = CloseHandle(token);
        got?;
        let user = &*(buf.as_ptr() as *const TOKEN_USER);
        string_sid(&sid_string(user.User.Sid).ok_or_else(|| anyhow!("the player's account"))?)
    }
}

/// Labels a folder the game may write (and everything inside) Low integrity, unless it is already. True if now.
fn label_low(path: &Path, low: PSID) -> Result<bool> {
    if !path.exists() || is_low(path, low) {
        return Ok(false);
    }
    let w = wide(path.as_os_str());
    // Low, no write up from below, inherited by files and folders.
    let sddl = wide("S:(ML;OICI;NW;;;LW)");
    // Safety: the descriptor is freed below; the SACL inside it is used before that.
    unsafe {
        let mut sd = PSECURITY_DESCRIPTOR::default();
        ConvertStringSecurityDescriptorToSecurityDescriptorW(PCWSTR(sddl.as_ptr()), SDDL_REVISION_1, &mut sd, None)?;
        let (mut present, mut defaulted) = (BOOL(0), BOOL(0));
        let mut sacl: *mut ACL = std::ptr::null_mut();
        let got = GetSecurityDescriptorSacl(sd, &mut present, &mut sacl, &mut defaulted);
        let r = if got.is_ok() {
            SetNamedSecurityInfoW(PCWSTR(w.as_ptr()), SE_FILE_OBJECT, LABEL_SECURITY_INFORMATION, PSID::default(), PSID::default(), None, Some(sacl))
        } else {
            WIN32_ERROR(1)
        };
        let _ = LocalFree(HLOCAL(sd.0));
        if r != WIN32_ERROR(0) {
            return Err(anyhow!("couldn't let the sandbox write in {} ({})", path.display(), r.0));
        }
    }
    Ok(true)
}

/// The folders above `path`, its drive's root included.
pub fn parents(path: &Path) -> Vec<std::path::PathBuf> {
    path.ancestors().skip(1).map(Path::to_path_buf).collect()
}

/// Folders above `paths` that sandboxed games can't list yet and the player can't change (a drive's root,
/// C:\Users): the one-time admin step's to do. The others are opened here and now.
pub fn unlistable_parents<'a>(paths: impl IntoIterator<Item = &'a std::path::PathBuf>) -> Vec<std::path::PathBuf> {
    let Ok(files) = game_files_sid() else { return Vec::new() };
    let mut above: Vec<std::path::PathBuf> = paths.into_iter().flat_map(|p| parents(p)).collect();
    above.sort();
    above.dedup();
    above.into_iter().filter(|p| !has_grant(p, files.0, LIST) && grant_here(p, files.0, LIST).is_err()).collect()
}

/// What the games folder needs from the admin step (Settings → Safety Mode).
pub fn games_needs() -> Vec<std::path::PathBuf> {
    // Every game library's instances too (core/gamelib.rs): a game on another drive needs the folders above it.
    let roots = crate::core::gamelib::instance_roots();
    unlistable_parents(roots.iter())
}

/// Makes the container and lets it use what the plan allows. The folders granted now (the first time is slow on big
/// folders), for the log, and the folders above them only the admin step can open (`setup`).
pub fn prepare(plan: &Plan) -> Result<(Vec<String>, Vec<std::path::PathBuf>)> {
    let container = container_sid(&plan.container)?;
    let files = game_files_sid()?;
    super::make_home(plan).context("the sandbox's home folder")?;
    let low = string_sid(LOW_LABEL_SID)?;
    let me = user_sid()?;
    let mut granted = Vec::new();
    for p in &plan.read_write {
        // Labelling needs the right to change the owner, which "modify" doesn't include (outside the profile, a
        // folder often gives the player no more): the player gets full control of their own game folder first.
        if p.is_dir() && !is_low(p, low.0) {
            grant(p, me.0, ALL)?;
        }
        let added = grant(p, container.0, ALL)?;
        let labelled = p.is_dir() && label_low(p, low.0)?;
        if added || labelled {
            granted.push(p.display().to_string());
        }
    }
    // Names only in the folders above everything it may use, so Java can find a path's real name. Folders the
    // player can't change (a drive's root, C:\Users) are left for the one-time admin step.
    let needs = unlistable_parents(plan.read_write.iter().chain(&plan.read_only).filter(|p| !super::system_readable(p)));
    for p in &plan.read_only {
        // To the capability: once for every container.
        if grant(p, files.0, READ)? {
            granted.push(p.display().to_string());
        }
    }
    Ok((granted, needs))
}

// ---------- Localhost ----------

/// Every pool container's SID string.
fn pool_sids() -> Vec<String> {
    POOL.get_or_init(|| (1..=SLOTS).filter_map(|s| container_sid(&super::slot_name(s)).ok().and_then(|c| sid_string(c.0))).collect()).clone()
}

/// The containers Windows lets reach localhost now. Asked once per launcher run and after a change (`EXEMPT`).
fn exempt_now() -> Option<Vec<String>> {
    if let Some(list) = EXEMPT.lock().unwrap().clone() {
        return Some(list);
    }
    let mut n = 0u32;
    let mut arr: *mut SID_AND_ATTRIBUTES = std::ptr::null_mut();
    // Safety: the list is only read. It isn't freed: NetworkIsolationFreeAppContainers is for another kind of list
    // (freeing this one with it corrupted the heap), and the few bytes it holds are kept for the launcher's run anyway.
    let out: Vec<String> = unsafe {
        if NetworkIsolationGetAppContainerConfig(&mut n, &mut arr) != 0 {
            return None;
        }
        if arr.is_null() {
            Vec::new()
        } else {
            (0..n as usize).filter_map(|i| sid_string((*arr.add(i)).Sid)).collect()
        }
    };
    *EXEMPT.lock().unwrap() = Some(out.clone());
    Some(out)
}

/// The exemption list as last read; cleared when it's changed.
static EXEMPT: std::sync::Mutex<Option<Vec<String>>> = std::sync::Mutex::new(None);

/// The pool's SIDs, made once per launcher run.
static POOL: std::sync::OnceLock<Vec<String>> = std::sync::OnceLock::new();

/// Whether every pool container may reach this PC.
pub fn loopback_ok() -> bool {
    let Some(now) = exempt_now() else { return false };
    pool_sids().iter().all(|s| now.iter().any(|n| n.eq_ignore_ascii_case(s)))
}

/// The folder that holds every user's profile (C:\Users).
pub fn profiles_folder() -> Option<std::path::PathBuf> {
    std::env::var_os("USERPROFILE").map(std::path::PathBuf::from).and_then(|p| p.parent().map(Path::to_path_buf))
}

/// Whether the one-time admin step is done for these folders (and localhost).
pub fn setup_done(needs: &[std::path::PathBuf]) -> bool {
    let Ok(files) = game_files_sid() else { return false };
    loopback_ok() && needs.iter().all(|p| has_grant(p, files.0, LIST))
}

/// The one-time admin step, if it isn't done: one Windows prompt (UAC) runs this launcher with `--safety-setup`,
/// which exempts the pool from localhost isolation and lets the game-files capability list `needs` (folders above
/// the game's files the player can't change: `elevated_setup`). Without `ask`, only what works without admin is
/// tried. True when everything is done now.
pub fn setup(ask: bool, needs: &[std::path::PathBuf]) -> Result<bool> {
    if setup_done(needs) {
        return Ok(true);
    }
    // Localhost alone works without admin on some systems.
    let _ = try_loopback();
    if setup_done(needs) || !ask {
        return Ok(setup_done(needs));
    }
    let files = game_files_sid()?;
    let cap = sid_string(files.0).ok_or_else(|| anyhow!("the sandbox's capability"))?;
    let mut args = vec!["--safety-setup".to_string(), cap];
    args.extend(pool_sids());
    args.push("--".into());
    args.extend(needs.iter().map(|p| p.display().to_string()));
    run_elevated(&args)?;
    *EXEMPT.lock().unwrap() = None;
    Ok(setup_done(needs))
}

/// Adds the pool to the localhost exemption list (keeping every other app's); fails without admin rights.
fn try_loopback() -> Result<()> {
    let ours = pool_sids();
    let mut all = exempt_now().unwrap_or_default();
    for s in &ours {
        if !all.iter().any(|n| n.eq_ignore_ascii_case(s)) {
            all.push(s.clone());
        }
    }
    let sids: Vec<LocalSid> = all.iter().filter_map(|s| string_sid(s).ok()).collect();
    let list: Vec<SID_AND_ATTRIBUTES> = sids.iter().map(|s| SID_AND_ATTRIBUTES { Sid: s.0, Attributes: 0 }).collect();
    // Safety: the SIDs live until after the call.
    let r = unsafe { NetworkIsolationSetAppContainerConfig(&list) };
    *EXEMPT.lock().unwrap() = None;
    if r != 0 {
        return Err(anyhow!("Windows didn't let sandboxed games reach this PC (error {r})"));
    }
    Ok(())
}

/// The elevated side of `setup` (`resincraft --safety-setup <capability SID> <container SID>…`), run as
/// administrator: checks every argument is an app-container SID, then does the two changes. The exit code says
/// whether both worked.
pub fn elevated_setup(args: &[String]) -> i32 {
    let valid = |s: &str| (s.starts_with("S-1-15-2-") || s.starts_with("S-1-15-3-")) && s[2..].chars().all(|c| c.is_ascii_digit() || c == '-');
    let split = args.iter().position(|a| a == "--").unwrap_or(args.len());
    let (sids, folders) = (&args[..split], args.get(split + 1..).unwrap_or(&[]));
    // Only existing folders; they get the right to list names, nothing more, and only for the game capability.
    if !folders.iter().all(|f| Path::new(f).is_absolute() && Path::new(f).is_dir()) {
        return 2;
    }
    let Some((cap, pool)) = sids.split_first() else { return 2 };
    if !cap.starts_with("S-1-15-3-") || !valid(cap) || pool.is_empty() || !pool.iter().all(|s| s.starts_with("S-1-15-2-") && valid(s)) {
        return 2;
    }
    // The pool's own SIDs, as given (the elevated process may run as another user, whose names would differ).
    let mut all = exempt_now().unwrap_or_default();
    for s in pool {
        if !all.iter().any(|n| n.eq_ignore_ascii_case(s)) {
            all.push(s.clone());
        }
    }
    let sids: Vec<LocalSid> = all.iter().filter_map(|s| string_sid(s).ok()).collect();
    let list: Vec<SID_AND_ATTRIBUTES> = sids.iter().map(|s| SID_AND_ATTRIBUTES { Sid: s.0, Attributes: 0 }).collect();
    // Safety: the SIDs live until after the call.
    let loopback = unsafe { NetworkIsolationSetAppContainerConfig(&list) } == 0;
    let listed = match string_sid(cap) {
        Ok(sid) => folders.iter().all(|f| {
            let p = Path::new(f);
            has_grant(p, sid.0, LIST) || (grant_here(p, sid.0, LIST).is_ok() && has_grant(p, sid.0, LIST))
        }),
        _ => false,
    };
    if loopback && listed {
        0
    } else {
        1
    }
}

/// Runs this launcher as administrator with `args` (one UAC prompt) and waits for it.
fn run_elevated(args: &[String]) -> Result<()> {
    use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SEE_MASK_NO_CONSOLE, SHELLEXECUTEINFOW};
    let exe = std::env::current_exe()?;
    let params = wide(args.iter().map(|a| quote(a)).collect::<Vec<_>>().join(" "));
    let file = wide(exe.as_os_str());
    let verb = wide("runas");
    let mut info = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NO_CONSOLE,
        lpVerb: PCWSTR(verb.as_ptr()),
        lpFile: PCWSTR(file.as_ptr()),
        lpParameters: PCWSTR(params.as_ptr()),
        nShow: 0,
        ..Default::default()
    };
    // Safety: the strings outlive the call; the process handle is waited on and closed.
    unsafe {
        ShellExecuteExW(&mut info).map_err(|e| anyhow!("Windows' admin prompt was declined or failed: {e}"))?;
        if !info.hProcess.is_invalid() {
            WaitForSingleObject(info.hProcess, 120_000);
            let _ = CloseHandle(info.hProcess);
        }
    }
    Ok(())
}

// ---------- Starting the game ----------

/// A game started in the sandbox: its pipes, and its job (the game and everything it started).
pub struct SandboxedChild {
    pub pid: u32,
    process: OwnedHandle,
    job: OwnedHandle,
    pub stdout: Option<std::fs::File>,
    pub stderr: Option<std::fs::File>,
}

impl SandboxedChild {
    /// Waits for the game itself to exit; its exit code. Leftovers it started are closed then.
    pub async fn wait(&self) -> std::io::Result<i32> {
        let process = self.process.try_clone()?;
        let job = self.job.try_clone()?;
        tokio::task::spawn_blocking(move || {
            let h = HANDLE(raw(&process));
            // Safety: the handle is owned by `process` for the whole wait.
            unsafe {
                if WaitForSingleObject(h, INFINITE) != WAIT_OBJECT_0 {
                    return Err(std::io::Error::last_os_error());
                }
                let mut code = 0u32;
                GetExitCodeProcess(h, &mut code).map_err(|e| std::io::Error::other(e.to_string()))?;
                // Whatever the game started goes with it.
                let _ = TerminateJobObject(HANDLE(raw(&job)), 0);
                Ok(code as i32)
            }
        })
        .await
        .map_err(std::io::Error::other)?
    }

    /// Stops the game and everything it started.
    pub fn kill(&self) {
        // Safety: the job handle is owned by self.
        unsafe {
            let _ = TerminateJobObject(HANDLE(raw(&self.job)), 1);
        }
    }
}

fn raw(h: &OwnedHandle) -> *mut c_void {
    use std::os::windows::io::AsRawHandle;
    h.as_raw_handle()
}

/// Quotes one argument the way the C runtime (and Java's launcher) splits a command line.
pub fn quote(arg: &str) -> String {
    if !arg.is_empty() && !arg.contains([' ', '\t', '\n', '\u{0b}', '"']) {
        return arg.to_string();
    }
    let mut out = String::from("\"");
    let mut backslashes = 0;
    for c in arg.chars() {
        match c {
            '\\' => backslashes += 1,
            '"' => {
                out.extend(std::iter::repeat_n('\\', backslashes * 2 + 1));
                out.push('"');
                backslashes = 0;
            }
            _ => {
                out.extend(std::iter::repeat_n('\\', backslashes));
                out.push(c);
                backslashes = 0;
            }
        }
    }
    out.extend(std::iter::repeat_n('\\', backslashes * 2));
    out.push('"');
    out
}

/// The launcher's environment with `vars` on top (names ignore case), as Windows wants it: sorted, UTF-16, ended by
/// two NULs.
pub fn env_block(vars: &[(String, String)]) -> Vec<u16> {
    let mut map: std::collections::BTreeMap<String, (OsString, OsString)> = std::collections::BTreeMap::new();
    for (k, v) in std::env::vars_os() {
        map.insert(k.to_string_lossy().to_uppercase(), (k, v));
    }
    for (k, v) in vars {
        map.insert(k.to_uppercase(), (k.into(), v.into()));
    }
    let mut out = Vec::new();
    for (_, (k, v)) in map {
        if k.is_empty() {
            continue;
        }
        out.extend(k.encode_wide());
        out.push('=' as u16);
        out.extend(v.encode_wide());
        out.push(0);
    }
    out.push(0);
    if out.len() == 1 {
        out.push(0);
    }
    out
}

/// Starts `program args` in the plan's container and a new job, in `dir`, with `vars` added to the environment.
pub fn spawn(plan: &Plan, program: &str, args: &[String], vars: &[(String, String)], dir: &Path) -> Result<SandboxedChild> {
    let container = container_sid(&plan.container)?;
    let files = game_files_sid()?;
    let network: Vec<LocalSid> = NETWORK.iter().map(|s| string_sid(s)).collect::<Result<_>>()?;
    let mut caps: Vec<SID_AND_ATTRIBUTES> = network.iter().map(|s| SID_AND_ATTRIBUTES { Sid: s.0, Attributes: SE_GROUP_ENABLED }).collect();
    caps.push(SID_AND_ATTRIBUTES { Sid: files.0, Attributes: SE_GROUP_ENABLED });
    let security = SECURITY_CAPABILITIES { AppContainerSid: container.0, Capabilities: caps.as_mut_ptr(), CapabilityCount: caps.len() as u32, Reserved: 0 };

    // Safety: every handle made here is owned (OwnedHandle) or closed on each path out; the attribute list's values
    // (security, handles, jobs) outlive CreateProcessW.
    unsafe {
        let job = CreateJobObjectW(None, PCWSTR::null()).context("the sandbox's job")?;
        let job = OwnedHandle::from_raw_handle(job.0 as RawHandle);
        let ui = JOBOBJECT_BASIC_UI_RESTRICTIONS { UIRestrictionsClass: JOB_OBJECT_UILIMIT_EXITWINDOWS | JOB_OBJECT_UILIMIT_DESKTOP };
        SetInformationJobObject(HANDLE(raw(&job)), JobObjectBasicUIRestrictions, &ui as *const _ as *const c_void, std::mem::size_of_val(&ui) as u32).context("the sandbox's job")?;

        let sa = SECURITY_ATTRIBUTES { nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32, lpSecurityDescriptor: std::ptr::null_mut(), bInheritHandle: BOOL(1) };
        let pipe = || -> Result<(OwnedHandle, OwnedHandle)> {
            let (mut r, mut w) = (HANDLE::default(), HANDLE::default());
            CreatePipe(&mut r, &mut w, Some(&sa), 0)?;
            let (r, w) = (OwnedHandle::from_raw_handle(r.0 as RawHandle), OwnedHandle::from_raw_handle(w.0 as RawHandle));
            // The launcher's end stays here.
            SetHandleInformation(HANDLE(raw(&r)), HANDLE_FLAG_INHERIT.0, HANDLE_FLAGS(0))?;
            Ok((r, w))
        };
        let (out_r, out_w) = pipe()?;
        let (err_r, err_w) = pipe()?;
        let nul = wide("NUL");
        let null_in = CreateFileW(PCWSTR(nul.as_ptr()), FILE_GENERIC_READ.0, FILE_SHARE_READ | FILE_SHARE_WRITE, Some(&sa), OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, HANDLE::default())?;
        let null_in = OwnedHandle::from_raw_handle(null_in.0 as RawHandle);

        let inherit = [raw(&null_in), raw(&out_w), raw(&err_w)];
        let jobs = [raw(&job)];
        let mut size = 0usize;
        let _ = InitializeProcThreadAttributeList(LPPROC_THREAD_ATTRIBUTE_LIST(std::ptr::null_mut()), 3, 0, &mut size);
        let mut attr_buf = vec![0u8; size];
        let attrs = LPPROC_THREAD_ATTRIBUTE_LIST(attr_buf.as_mut_ptr() as *mut c_void);
        InitializeProcThreadAttributeList(attrs, 3, 0, &mut size)?;
        let built = (|| -> windows::core::Result<()> {
            UpdateProcThreadAttribute(attrs, 0, PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES as usize, Some(&security as *const _ as *const c_void), std::mem::size_of_val(&security), None, None)?;
            UpdateProcThreadAttribute(attrs, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST as usize, Some(inherit.as_ptr() as *const c_void), std::mem::size_of_val(&inherit), None, None)?;
            UpdateProcThreadAttribute(attrs, 0, PROC_THREAD_ATTRIBUTE_JOB_LIST as usize, Some(jobs.as_ptr() as *const c_void), std::mem::size_of_val(&jobs), None, None)?;
            Ok(())
        })();
        if let Err(e) = built {
            DeleteProcThreadAttributeList(attrs);
            return Err(anyhow!("the sandbox's start settings: {e}"));
        }

        let mut si = STARTUPINFOEXW::default();
        si.StartupInfo.cb = std::mem::size_of::<STARTUPINFOEXW>() as u32;
        si.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        si.StartupInfo.hStdInput = HANDLE(raw(&null_in));
        si.StartupInfo.hStdOutput = HANDLE(raw(&out_w));
        si.StartupInfo.hStdError = HANDLE(raw(&err_w));
        si.lpAttributeList = attrs;

        let mut line: Vec<u16> = wide(std::iter::once(quote(program)).chain(args.iter().map(|a| quote(a))).collect::<Vec<_>>().join(" "));
        let env = env_block(vars);
        let app = wide(program);
        let cwd = wide(dir.as_os_str());
        let mut pi = PROCESS_INFORMATION::default();
        let started = CreateProcessW(
            PCWSTR(app.as_ptr()),
            PWSTR(line.as_mut_ptr()),
            None,
            None,
            BOOL(1),
            EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT | CREATE_NO_WINDOW | ABOVE_NORMAL_PRIORITY_CLASS,
            Some(env.as_ptr() as *const c_void),
            PCWSTR(cwd.as_ptr()),
            &si.StartupInfo,
            &mut pi,
        );
        DeleteProcThreadAttributeList(attrs);
        drop(attr_buf);
        // The game's ends belong to it now.
        drop((out_w, err_w, null_in));
        started.map_err(|e| anyhow!("{e}"))?;
        let _ = CloseHandle(pi.hThread);
        Ok(SandboxedChild {
            pid: pi.dwProcessId,
            process: OwnedHandle::from_raw_handle(pi.hProcess.0 as RawHandle),
            job,
            stdout: Some(std::fs::File::from(out_r)),
            stderr: Some(std::fs::File::from(err_r)),
        })
    }
}
