//! The clip hotkey (F8 at first, Settings → Clips): a low-level keyboard hook, put in only while a game is recorded,
//! that notices the hotkey with a game in front and saves a clip. Like the stream panel's and the in-game store's, it
//! swallows the key only then, so other programs keep it, and does nothing slow on its own thread (Windows drops a
//! hook that keeps keys waiting).

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use windows62::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows62::Win32::System::LibraryLoader::GetModuleHandleW;
use windows62::Win32::System::Threading::GetCurrentThreadId;
use windows62::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_CONTROL, VK_MENU, VK_SHIFT};
use windows62::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, DispatchMessageW, GetAncestor, GetForegroundWindow, GetMessageW, GetWindowThreadProcessId, PostThreadMessageW, SetWindowsHookExW, UnhookWindowsHookEx, GA_ROOT,
    HC_ACTION, KBDLLHOOKSTRUCT, MSG, WH_KEYBOARD_LL, WM_APP, WM_KEYDOWN, WM_SYSKEYDOWN,
};

use crate::overlay::{parse, Hotkey};

/// The recorded game's processes (a wrapper's Java included).
static GAMES: Mutex<Vec<u32>> = Mutex::new(Vec::new());
static KEY: Mutex<Option<Hotkey>> = Mutex::new(None);
/// The hotkey's key is held: its repeats and its release go nowhere.
static HELD: AtomicBool = AtomicBool::new(false);
static THREAD: AtomicU32 = AtomicU32::new(0);
const WM_STOP: u32 = WM_APP + 61;
const WM_HIT: u32 = WM_APP + 62;

/// What the hook watches for: the recorded game's processes and the hotkey ("" or no game: no hook).
pub fn set(pids: Vec<u32>, key: &str) {
    *GAMES.lock().unwrap() = pids;
    *KEY.lock().unwrap() = parse(key);
}

fn needed() -> bool {
    !GAMES.lock().unwrap().is_empty() && KEY.lock().unwrap().is_some()
}

pub fn run() {
    // Safety: plain Win32 calls on this thread's own hook and message queue.
    unsafe {
        THREAD.store(GetCurrentThreadId(), Ordering::SeqCst);
        loop {
            while !needed() {
                std::thread::sleep(Duration::from_secs(1));
            }
            let module = GetModuleHandleW(None).ok().map(Into::into);
            let Ok(hook) = SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_key), module, 0) else {
                std::thread::sleep(Duration::from_secs(5));
                continue;
            };
            let thread = THREAD.load(Ordering::SeqCst);
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_secs(2));
                if !needed() {
                    let _ = PostThreadMessageW(thread, WM_STOP, WPARAM(0), LPARAM(0));
                    break;
                }
            });
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                match msg.message {
                    WM_STOP => break,
                    WM_HIT => {
                        std::thread::spawn(|| super::save_from_hotkey());
                    }
                    _ => {
                        DispatchMessageW(&msg);
                    }
                }
            }
            let _ = UnhookWindowsHookEx(hook);
            HELD.store(false, Ordering::SeqCst);
        }
    }
}

fn game_in_front() -> bool {
    // Safety: plain Win32 queries about the foreground window.
    unsafe {
        let fg = GetForegroundWindow();
        if fg.0.is_null() {
            return false;
        }
        let root = GetAncestor(fg, GA_ROOT);
        let root = if root.0.is_null() { fg } else { root };
        let mut pid = 0u32;
        GetWindowThreadProcessId(root, Some(&mut pid));
        GAMES.lock().unwrap().contains(&pid)
    }
}

fn modifiers_match(key: Hotkey) -> bool {
    // Safety: reads the keyboard state; no pointers.
    let held = |vk: u16| unsafe { GetAsyncKeyState(vk as i32) } < 0;
    held(VK_CONTROL.0) == key.ctrl && held(VK_SHIFT.0) == key.shift && held(VK_MENU.0) == key.alt
}

unsafe extern "system" fn on_key(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        // Safety: for WH_KEYBOARD_LL, lparam points at a KBDLLHOOKSTRUCT for the call's duration.
        let k = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
        let key = *KEY.lock().unwrap();
        if let Some(key) = key.filter(|key| key.vk == k.vkCode) {
            let down = matches!(wparam.0 as u32, WM_KEYDOWN | WM_SYSKEYDOWN);
            if !down {
                if HELD.swap(false, Ordering::SeqCst) {
                    return LRESULT(1);
                }
            } else if HELD.load(Ordering::SeqCst) {
                return LRESULT(1);
            } else if modifiers_match(key) && game_in_front() {
                HELD.store(true, Ordering::SeqCst);
                // Safety: a plain message to this hook's own thread; no pointers.
                let _ = unsafe { PostThreadMessageW(THREAD.load(Ordering::SeqCst), WM_HIT, WPARAM(0), LPARAM(0)) };
                return LRESULT(1);
            }
        }
    }
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}
