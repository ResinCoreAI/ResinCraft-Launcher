//! Whether a controller is plugged in (`gamepad:connected`), asked of the system rather than of the window: WebView2,
//! like any browser, only shows a controller to the page after one of its buttons was pressed while the launcher had
//! focus, so a pad plugged in and never touched wasn't seen when Play was pressed (controllerAuto.ts).
//! Windows: Raw Input's device list (every HID joystick or gamepad: PlayStation, Switch Pro, Xbox over Bluetooth,
//! 8BitDo, …) and XInput's four slots (wired and wireless-adapter Xbox pads). Linux: `/dev/input/js*`.

use anyhow::{bail, Result};
use serde_json::Value;

use crate::core::router::json;
use crate::core::Args;

pub async fn handle(channel: &str, _args: Args) -> Result<Value> {
    match channel {
        "gamepad:connected" => json(tokio::task::spawn_blocking(connected).await?),
        _ => bail!("Unknown request: {channel}"),
    }
}

/// A HID collection is a controller when it is on the Generic Desktop page (1) as a joystick (4) or a gamepad (5).
pub fn is_pad_usage(usage_page: u16, usage: u16) -> bool {
    usage_page == 1 && (usage == 4 || usage == 5)
}

/// Whether a controller is connected; `None` where this system can't be asked (then the window's own list counts).
#[cfg(windows)]
pub fn connected() -> Option<bool> {
    Some(raw_input_pad() || xinput_pad())
}

#[cfg(target_os = "linux")]
pub fn connected() -> Option<bool> {
    let dir = std::fs::read_dir("/dev/input").ok()?;
    Some(dir.flatten().any(|e| e.file_name().to_string_lossy().starts_with("js")))
}

#[cfg(not(any(windows, target_os = "linux")))]
pub fn connected() -> Option<bool> {
    None
}

#[cfg(windows)]
fn raw_input_pad() -> bool {
    use windows::Win32::UI::Input::{GetRawInputDeviceInfoW, GetRawInputDeviceList, RAWINPUTDEVICELIST, RIDI_DEVICEINFO, RID_DEVICE_INFO, RIM_TYPEHID};
    let item = std::mem::size_of::<RAWINPUTDEVICELIST>() as u32;
    let mut count = 0u32;
    // SAFETY: a null list asks only for the count.
    if unsafe { GetRawInputDeviceList(None, &mut count, item) } == u32::MAX || count == 0 {
        return false;
    }
    // A device can arrive between the two calls: room for a few more.
    let mut list = vec![RAWINPUTDEVICELIST::default(); count as usize + 8];
    let mut room = list.len() as u32;
    // SAFETY: `list` holds `room` entries of `item` bytes.
    let got = unsafe { GetRawInputDeviceList(Some(list.as_mut_ptr()), &mut room, item) };
    if got == u32::MAX {
        return false;
    }
    list.truncate(got as usize);
    list.iter().filter(|d| d.dwType == RIM_TYPEHID).any(|d| {
        let mut info = RID_DEVICE_INFO { cbSize: std::mem::size_of::<RID_DEVICE_INFO>() as u32, ..Default::default() };
        let mut size = info.cbSize;
        // SAFETY: `info` is a RID_DEVICE_INFO of `size` bytes with its cbSize set, as RIDI_DEVICEINFO wants.
        let n = unsafe { GetRawInputDeviceInfoW(d.hDevice, RIDI_DEVICEINFO, Some(&mut info as *mut _ as *mut _), &mut size) };
        if n == u32::MAX || n == 0 || info.dwType != RIM_TYPEHID {
            return false;
        }
        // SAFETY: dwType is RIM_TYPEHID, so the union holds `hid`.
        let hid = unsafe { info.Anonymous.hid };
        is_pad_usage(hid.usUsagePage, hid.usUsage)
    })
}

#[cfg(windows)]
fn xinput_pad() -> bool {
    use windows::Win32::UI::Input::XboxController::{XInputGetState, XINPUT_STATE};
    (0..4).any(|slot| {
        let mut state = XINPUT_STATE::default();
        // SAFETY: `state` is a valid XINPUT_STATE; 0 (ERROR_SUCCESS) means a pad is in that slot.
        unsafe { XInputGetState(slot, &mut state) == 0 }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn joysticks_and_gamepads_count_as_controllers() {
        assert!(is_pad_usage(1, 4));
        assert!(is_pad_usage(1, 5));
        // Mouse, keyboard, a vendor page, and a consumer-control page (headset buttons) don't.
        assert!(!is_pad_usage(1, 2));
        assert!(!is_pad_usage(1, 6));
        assert!(!is_pad_usage(0xFF00, 5));
        assert!(!is_pad_usage(12, 1));
    }

    #[test]
    #[ignore = "prints what this PC has: cargo test --lib gamepad -- --ignored --nocapture"]
    fn print_connected() {
        println!("controller connected: {:?}", connected());
    }
}
