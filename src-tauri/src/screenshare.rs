//! Screen share in calls without the browser's "Choose what to share" box, like Discord: the launcher lists the
//! windows and screens itself (with a picture of each and the app's icon), captures the one picked with Windows'
//! own screen capture (Windows.Graphics.Capture), and hands the frames to the page through WebView2 shared memory,
//! where voiceCall.ts makes a video track of them for the call. The sound comes from the window's app alone, or for
//! a whole screen (or when asked, for a window too) from everything but the launcher (so the call's voices don't
//! echo back), like Discord's. WebView2's own "Choose what to share" box is never used (webview.rs turns it down).

use anyhow::Result;
use serde::{Deserialize, Serialize};

/// A window or screen to share.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Source {
    /// `w:<hwnd>` or `m:<monitor index>`.
    pub id: String,
    /// "window" or "screen".
    pub kind: &'static str,
    pub title: String,
    /// The app's file name (`javaw.exe`).
    pub app: String,
    /// The app's icon and a picture of the window or screen now (data URLs), where they could be had.
    pub icon: Option<String>,
    pub thumb: Option<String>,
    pub width: u32,
    pub height: u32,
}

/// What to share and how.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartOptions {
    pub id: String,
    /// The highest picture height to send (bigger windows are halved, and so on, down to it).
    pub height: u32,
    pub fps: u32,
    pub audio: bool,
    /// The sound of the whole PC (but the launcher) even for a window, instead of the window's app alone. A screen
    /// always shares the whole PC's.
    #[serde(default)]
    pub system_sound: bool,
}

/// Whether this launcher shares screens itself (Windows 10 2004 and newer).
pub fn supported() -> bool {
    #[cfg(windows)]
    {
        win::supported()
    }
    #[cfg(not(windows))]
    {
        false
    }
}

pub async fn sources() -> Result<Vec<Source>> {
    #[cfg(windows)]
    {
        Ok(tokio::task::spawn_blocking(win::sources).await??)
    }
    #[cfg(not(windows))]
    {
        Ok(Vec::new())
    }
}

/// Starts sharing; returns the picture's size.
pub async fn start(opts: StartOptions) -> Result<(u32, u32)> {
    #[cfg(windows)]
    {
        tokio::task::spawn_blocking(move || win::start(opts)).await?
    }
    #[cfg(not(windows))]
    {
        let _ = opts;
        anyhow::bail!("Screen share isn't built into this launcher here")
    }
}

pub fn stop() {
    #[cfg(windows)]
    win::stop();
}

#[cfg(windows)]
mod win {
    use std::cell::RefCell;
    use std::collections::VecDeque;
    use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
    use std::sync::{mpsc, Arc, Mutex};
    use std::time::Duration;

    use anyhow::{anyhow, Result};
    use base64::Engine;
    use tauri::{Emitter, Manager};
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2SharedBuffer, ICoreWebView2Environment12, ICoreWebView2_17, ICoreWebView2_2, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY,
    };
    use windows_capture::capture::{CaptureControl, Context, GraphicsCaptureApiHandler};
    use windows_capture::frame::Frame;
    use windows_capture::graphics_capture_api::InternalCaptureControl;
    use windows_capture::monitor::Monitor;
    use windows_capture::settings::{
        ColorFormat, CursorCaptureSettings, DirtyRegionSettings, DrawBorderSettings, GraphicsCaptureItemType, MinimumUpdateIntervalSettings,
        SecondaryWindowSettings, Settings,
    };
    use windows_capture::window::Window;
    use windows_core::Interface;

    use super::{Source, StartOptions};

    type Error = Box<dyn std::error::Error + Send + Sync>;

    /// Asked on a thread of its own: the caller's may have COM set up in a way Windows' capture check doesn't like.
    pub fn supported() -> bool {
        match std::thread::spawn(windows_capture::graphics_capture_api::GraphicsCaptureApi::is_supported).join() {
            Ok(Ok(ok)) => ok,
            other => {
                eprintln!("[screen] capture check failed: {other:?}");
                false
            }
        }
    }

    // ---- the list ----

    enum Item {
        Window(Window),
        Monitor(Monitor),
        None,
    }

    fn settings<F, T: TryInto<GraphicsCaptureItemType>>(item: T, border: DrawBorderSettings, every: Option<Duration>, flags: F) -> Settings<F, T> {
        Settings::new(
            item,
            CursorCaptureSettings::WithCursor,
            border,
            SecondaryWindowSettings::Default,
            every.map(MinimumUpdateIntervalSettings::Custom).unwrap_or(MinimumUpdateIntervalSettings::Default),
            DirtyRegionSettings::Default,
            ColorFormat::Rgba8,
            flags,
        )
    }

    /// Takes one picture of a window or screen, as a small JPEG.
    struct Thumb {
        tx: Option<mpsc::SyncSender<Option<String>>>,
    }

    impl GraphicsCaptureApiHandler for Thumb {
        type Flags = mpsc::SyncSender<Option<String>>;
        type Error = Error;

        fn new(ctx: Context<Self::Flags>) -> Result<Self, Self::Error> {
            Ok(Thumb { tx: Some(ctx.flags) })
        }

        fn on_frame_arrived(&mut self, frame: &mut Frame, control: InternalCaptureControl) -> Result<(), Self::Error> {
            if let Some(tx) = self.tx.take() {
                let fb = frame.buffer()?;
                let (w, h) = (fb.width(), fb.height());
                let mut tmp = Vec::new();
                let raw = fb.as_nopadding_buffer(&mut tmp);
                let _ = tx.send(jpeg(raw, w, h, 480, 270));
            }
            control.stop();
            Ok(())
        }
    }

    fn jpeg(rgba: &[u8], w: u32, h: u32, max_w: u32, max_h: u32) -> Option<String> {
        let img = image::RgbaImage::from_raw(w, h, rgba.to_vec())?;
        let small = image::DynamicImage::ImageRgba8(img).thumbnail(max_w, max_h).to_rgb8();
        let mut out = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 72).encode_image(&small).ok()?;
        Some(format!("data:image/jpeg;base64,{}", base64::engine::general_purpose::STANDARD.encode(out)))
    }

    fn thumb_of(item: Item) -> Option<String> {
        let (tx, rx) = mpsc::sync_channel(1);
        let start = |border| -> Option<CaptureControl<Thumb, Error>> {
            match &item {
                Item::Window(w) => Thumb::start_free_threaded(settings(*w, border, None, tx.clone())).ok(),
                Item::Monitor(m) => Thumb::start_free_threaded(settings(*m, border, None, tx.clone())).ok(),
                Item::None => None,
            }
        };
        // No yellow frame around it where Windows allows that (Windows 11).
        let control = start(DrawBorderSettings::WithoutBorder).or_else(|| start(DrawBorderSettings::Default))?;
        let got = rx.recv_timeout(Duration::from_millis(900)).ok().flatten();
        if !control.is_finished() {
            let _ = control.stop();
        }
        got
    }

    pub fn sources() -> Result<Vec<Source>> {
        let mut list: Vec<(Source, Item)> = Vec::new();
        for (i, m) in Monitor::enumerate().map_err(|e| anyhow!("{e}"))?.into_iter().enumerate() {
            let (width, height) = (m.width().unwrap_or(0), m.height().unwrap_or(0));
            let source = Source { id: format!("m:{i}"), kind: "screen", title: m.name().unwrap_or_default(), app: String::new(), icon: None, thumb: None, width, height };
            list.push((source, Item::Monitor(m)));
        }
        for w in Window::enumerate().map_err(|e| anyhow!("{e}"))? {
            let title = w.title().unwrap_or_default();
            let hwnd = w.as_raw_hwnd();
            if title.trim().is_empty() || cloaked(hwnd) {
                continue;
            }
            let (width, height) = (w.width().unwrap_or(0).max(0) as u32, w.height().unwrap_or(0).max(0) as u32);
            let source = Source {
                id: format!("w:{}", hwnd as usize),
                kind: "window",
                title,
                app: w.process_name().unwrap_or_default(),
                icon: icon(hwnd),
                thumb: None,
                width,
                height,
            };
            // Minimized windows send no picture: shown with their icon only, without waiting for one.
            let minimized = unsafe { windows62::Win32::UI::WindowsAndMessaging::IsIconic(windows62::Win32::Foundation::HWND(hwnd)).as_bool() };
            list.push((source, if minimized { Item::None } else { Item::Window(w) }));
        }
        // The pictures all at once (each waits for its window's next frame).
        let handles: Vec<_> = list
            .into_iter()
            .map(|(mut source, item)| {
                std::thread::spawn(move || {
                    source.thumb = thumb_of(item);
                    source
                })
            })
            .collect();
        Ok(handles.into_iter().filter_map(|h| h.join().ok()).collect())
    }

    /// Windows that are hidden from view though "visible" (suspended Store apps, other desktops).
    fn cloaked(hwnd: *mut std::ffi::c_void) -> bool {
        use windows62::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
        let mut c: u32 = 0;
        let ok = unsafe { DwmGetWindowAttribute(windows62::Win32::Foundation::HWND(hwnd), DWMWA_CLOAKED, &mut c as *mut u32 as *mut _, 4) };
        ok.is_ok() && c != 0
    }

    /// A window's icon as a PNG data URL.
    fn icon(hwnd: *mut std::ffi::c_void) -> Option<String> {
        use windows62::Win32::Foundation::{HWND, LPARAM, WPARAM};
        use windows62::Win32::Graphics::Gdi::{DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS};
        use windows62::Win32::UI::WindowsAndMessaging::{
            GetClassLongPtrW, GetIconInfo, SendMessageTimeoutW, GCLP_HICON, GCLP_HICONSM, HICON, ICONINFO, ICON_BIG, ICON_SMALL2, SMTO_ABORTIFHUNG, WM_GETICON,
        };
        unsafe {
            let hwnd = HWND(hwnd);
            let ask = |which: u32| -> usize {
                let mut r = 0usize;
                let _ = SendMessageTimeoutW(hwnd, WM_GETICON, WPARAM(which as usize), LPARAM(0), SMTO_ABORTIFHUNG, 100, Some(&mut r));
                r
            };
            let h = [ask(ICON_BIG), ask(ICON_SMALL2), GetClassLongPtrW(hwnd, GCLP_HICON), GetClassLongPtrW(hwnd, GCLP_HICONSM)].into_iter().find(|h| *h != 0)?;
            let mut info = ICONINFO::default();
            GetIconInfo(HICON(h as _), &mut info).ok()?;
            let (color, mask) = (info.hbmColor, info.hbmMask);
            let free = || {
                let _ = DeleteObject(color.into());
                let _ = DeleteObject(mask.into());
            };
            if color.is_invalid() {
                free();
                return None;
            }
            let mut bm = BITMAP::default();
            if GetObjectW(color.into(), std::mem::size_of::<BITMAP>() as i32, Some(&mut bm as *mut BITMAP as *mut _)) == 0 {
                free();
                return None;
            }
            let (w, h) = (bm.bmWidth.max(0) as u32, bm.bmHeight.max(0) as u32);
            let mut bi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: w as i32,
                    biHeight: -(h as i32),
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut px = vec![0u8; (w * h * 4) as usize];
            let dc = GetDC(None);
            let lines = GetDIBits(dc, color, 0, h, Some(px.as_mut_ptr() as *mut _), &mut bi, DIB_RGB_COLORS);
            ReleaseDC(None, dc);
            free();
            if lines == 0 || w == 0 || h == 0 {
                return None;
            }
            // BGRA → RGBA; old icons have no alpha at all.
            let no_alpha = px.chunks(4).all(|p| p[3] == 0);
            for p in px.chunks_mut(4) {
                p.swap(0, 2);
                if no_alpha {
                    p[3] = 255;
                }
            }
            let img = image::RgbaImage::from_raw(w, h, px)?;
            let mut out = std::io::Cursor::new(Vec::new());
            image::DynamicImage::ImageRgba8(img).resize(32, 32, image::imageops::FilterType::Triangle).write_to(&mut out, image::ImageFormat::Png).ok()?;
            Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(out.into_inner())))
        }
    }

    // ---- sharing ----

    /// Frames waiting to reach the page; more than this and new ones are dropped (the page is busy).
    const IN_FLIGHT: u32 = 2;
    /// Shared buffers taken in turn, so the page reads one while the next is written.
    const RING: usize = 4;

    struct Running {
        control: Option<CaptureControl<Streamer, Error>>,
        audio_stop: Arc<AtomicBool>,
        id: u64,
    }

    static RUNNING: Mutex<Option<Running>> = Mutex::new(None);
    static NEXT_ID: AtomicU64 = AtomicU64::new(1);
    static IN_FLIGHT_NOW: AtomicU32 = AtomicU32::new(0);

    thread_local! {
        /// The shared buffers, on the window's thread (WebView2 objects stay on it).
        static BUFFERS: RefCell<Vec<ICoreWebView2SharedBuffer>> = const { RefCell::new(Vec::new()) };
    }

    fn with_page(f: impl FnOnce(&webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2) + Send + 'static) -> bool {
        let Some(window) = crate::core::ctx::app().and_then(|a| a.get_webview_window("main")) else { return false };
        window
            .with_webview(move |w| unsafe {
                if let Ok(core) = w.controller().CoreWebView2() {
                    f(&core);
                }
            })
            .is_ok()
    }

    /// New shared buffers of `size` bytes; returns where each one's memory is.
    fn make_buffers(size: usize) -> Option<Vec<usize>> {
        let (tx, rx) = mpsc::sync_channel(1);
        with_page(move |core| unsafe {
            let made = (|| -> windows_core::Result<Vec<usize>> {
                let env: ICoreWebView2Environment12 = core.cast::<ICoreWebView2_2>()?.Environment()?.cast()?;
                let mut bufs = Vec::new();
                let mut ptrs = Vec::new();
                for _ in 0..RING {
                    let b = env.CreateSharedBuffer(size as u64)?;
                    let mut p: *mut u8 = std::ptr::null_mut();
                    b.Buffer(&mut p)?;
                    ptrs.push(p as usize);
                    bufs.push(b);
                }
                BUFFERS.with(|all| *all.borrow_mut() = bufs);
                Ok(ptrs)
            })();
            let _ = tx.send(made.ok());
        });
        rx.recv_timeout(Duration::from_secs(3)).ok().flatten()
    }

    fn post(slot: usize, meta: String) {
        let posted = with_page(move |core| unsafe {
            if let Ok(c17) = core.cast::<ICoreWebView2_17>() {
                BUFFERS.with(|all| {
                    if let Some(b) = all.borrow().get(slot) {
                        let wide: Vec<u16> = meta.encode_utf16().chain(std::iter::once(0)).collect();
                        let _ = c17.PostSharedBufferToScript(b, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY, windows_core::PCWSTR(wide.as_ptr()));
                    }
                });
            }
            IN_FLIGHT_NOW.fetch_sub(1, Ordering::AcqRel);
        });
        if !posted {
            IN_FLIGHT_NOW.fetch_sub(1, Ordering::AcqRel);
        }
    }

    struct StreamFlags {
        id: u64,
        height: u32,
    }

    /// Sends each frame to the page, made smaller down to the chosen height.
    struct Streamer {
        id: u64,
        height: u32,
        ring: Vec<usize>,
        size: usize,
        next: usize,
    }

    impl GraphicsCaptureApiHandler for Streamer {
        type Flags = StreamFlags;
        type Error = Error;

        fn new(ctx: Context<Self::Flags>) -> Result<Self, Self::Error> {
            Ok(Streamer { id: ctx.flags.id, height: ctx.flags.height.max(144), ring: Vec::new(), size: 0, next: 0 })
        }

        fn on_frame_arrived(&mut self, frame: &mut Frame, _control: InternalCaptureControl) -> Result<(), Self::Error> {
            if IN_FLIGHT_NOW.load(Ordering::Acquire) >= IN_FLIGHT {
                return Ok(());
            }
            let t = frame.timestamp().map(|t| t.Duration / 10).unwrap_or(0);
            let mut fb = frame.buffer()?;
            let (w, h, pitch) = (fb.width() as usize, fb.height() as usize, fb.row_pitch() as usize);
            let f = (h / self.height as usize).clamp(1, 4);
            let (ow, oh) = ((w / f) & !1, (h / f) & !1);
            if ow == 0 || oh == 0 {
                return Ok(());
            }
            let need = ow * oh * 4;
            if need > self.size {
                // Room for a bit more, so a window made a little bigger doesn't need new buffers again.
                let size = need + need / 4;
                self.ring = make_buffers(size).ok_or("no shared buffers")?;
                self.size = size;
            }
            let slot = self.next % RING;
            self.next += 1;
            let src = fb.as_raw_buffer();
            let dst = unsafe { std::slice::from_raw_parts_mut(self.ring[slot] as *mut u8, need) };
            scale(src, pitch, dst, ow, oh, f);
            IN_FLIGHT_NOW.fetch_add(1, Ordering::AcqRel);
            post(slot, format!(r#"{{"screen":{},"w":{ow},"h":{oh},"t":{t}}}"#, self.id));
            Ok(())
        }

        fn on_closed(&mut self) -> Result<(), Self::Error> {
            // The window closed: sharing ends.
            ended(self.id);
            Ok(())
        }
    }

    /// Copies an RGBA picture, `f` times smaller (each pixel the average of f×f).
    fn scale(src: &[u8], pitch: usize, dst: &mut [u8], ow: usize, oh: usize, f: usize) {
        if f == 1 {
            for y in 0..oh {
                dst[y * ow * 4..(y + 1) * ow * 4].copy_from_slice(&src[y * pitch..y * pitch + ow * 4]);
            }
            return;
        }
        let n = (f * f) as u32;
        for y in 0..oh {
            for x in 0..ow {
                let mut sum = [0u32; 4];
                for dy in 0..f {
                    let row = (y * f + dy) * pitch + x * f * 4;
                    for dx in 0..f {
                        let p = row + dx * 4;
                        for c in 0..4 {
                            sum[c] += src[p + c] as u32;
                        }
                    }
                }
                let o = (y * ow + x) * 4;
                for c in 0..4 {
                    dst[o + c] = (sum[c] / n) as u8;
                }
            }
        }
    }

    fn ended(id: u64) {
        let mine = RUNNING.lock().unwrap().as_ref().is_some_and(|r| r.id == id);
        if mine {
            stop();
            crate::core::events::emit("screenShare", serde_json::json!({ "ended": true }));
        }
    }

    pub fn start(o: StartOptions) -> Result<(u32, u32)> {
        stop();
        let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
        let every = Some(Duration::from_micros(1_000_000 / o.fps.clamp(5, 60) as u64));
        let flags = StreamFlags { id, height: o.height };
        let (control, size, pid): (_, (u32, u32), Option<u32>) = if let Some(i) = o.id.strip_prefix("m:") {
            let m = Monitor::from_index(i.parse::<usize>()? + 1).map_err(|e| anyhow!("{e}"))?;
            let size = (m.width().unwrap_or(0), m.height().unwrap_or(0));
            let start = |b| Streamer::start_free_threaded(settings(m, b, every, StreamFlags { id: flags.id, height: flags.height }));
            (start(DrawBorderSettings::WithoutBorder).or_else(|_| start(DrawBorderSettings::Default)).map_err(|e| anyhow!("{e}"))?, size, None)
        } else if let Some(h) = o.id.strip_prefix("w:") {
            let w = Window::from_raw_hwnd(h.parse::<usize>()? as *mut std::ffi::c_void);
            if !w.is_valid() {
                crate::bail_tr!("screen.gone", "That window has closed");
            }
            let size = (w.width().unwrap_or(0).max(0) as u32, w.height().unwrap_or(0).max(0) as u32);
            let pid = w.process_id().ok();
            let start = |b| Streamer::start_free_threaded(settings(w, b, every, StreamFlags { id: flags.id, height: flags.height }));
            (start(DrawBorderSettings::WithoutBorder).or_else(|_| start(DrawBorderSettings::Default)).map_err(|e| anyhow!("{e}"))?, size, pid)
        } else {
            anyhow::bail!("Unknown screen {}", o.id);
        };
        let audio_stop = Arc::new(AtomicBool::new(false));
        if o.audio {
            // A window: its app's sound, or the whole PC's if asked. A screen: everything but the launcher (the
            // call's own voices).
            // The launcher's own window shares the PC's sound but its own too: its app sound is the call itself, and
            // the others would hear themselves.
            let (target, include) = match pid {
                Some(p) if !o.system_sound && p != std::process::id() => (p, true),
                _ => (std::process::id(), false),
            };
            let stop = audio_stop.clone();
            std::thread::spawn(move || {
                if let Err(e) = audio(target, include, stop) {
                    eprintln!("[screen] sound: {e}");
                }
            });
        }
        *RUNNING.lock().unwrap() = Some(Running { control: Some(control), audio_stop, id });
        Ok(size)
    }

    pub fn stop() {
        let Some(mut r) = RUNNING.lock().unwrap().take() else { return };
        r.audio_stop.store(true, Ordering::Release);
        if let Some(c) = r.control.take() {
            // Stopping waits for the capture thread; not from inside it (a closed window ends from there).
            std::thread::spawn(move || {
                let _ = c.stop();
            });
        }
        IN_FLIGHT_NOW.store(0, Ordering::Release);
        with_page(|_| BUFFERS.with(|b| b.borrow_mut().clear()));
    }

    /// Sends the sound to the page in 20 ms pieces (48 kHz stereo float), until `stop`.
    fn audio(pid: u32, include: bool, stop: Arc<AtomicBool>) -> Result<()> {
        use wasapi::{AudioClient, Direction, SampleType, StreamMode, WaveFormat};
        let _ = wasapi::initialize_mta();
        let mut client = AudioClient::new_application_loopback_client(pid, include).map_err(|e| anyhow!("{e}"))?;
        let format = WaveFormat::new(32, 32, SampleType::Float, 48_000, 2, None);
        client
            .initialize_client(&format, Direction::Capture, StreamMode::EventsShared { autoconvert: true, buffer_duration_hns: 200_000 }, None)
            .map_err(|e| anyhow!("{e}"))?;
        let event = client.set_get_eventhandle().map_err(|e| anyhow!("{e}"))?;
        let capture = client.get_audiocaptureclient().map_err(|e| anyhow!("{e}"))?;
        client.start_stream().map_err(|e| anyhow!("{e}"))?;
        let app = crate::core::ctx::app().ok_or_else(|| anyhow!("no app"))?;
        let mut queue = VecDeque::new();
        const PIECE: usize = 960 * 8;
        while !stop.load(Ordering::Acquire) {
            if event.wait_for_event(200).is_err() {
                continue;
            }
            if capture.read_from_device_to_deque(&mut queue).is_err() {
                break;
            }
            while queue.len() >= PIECE {
                let piece: Vec<u8> = queue.drain(..PIECE).collect();
                // Straight to the page, not through the remote-control tap.
                let _ = app.emit("resin:screenAudio", base64::engine::general_purpose::STANDARD.encode(piece));
            }
        }
        let _ = client.stop_stream();
        Ok(())
    }
    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn pictures_are_made_smaller_by_averaging() {
            // 4×2 RGBA with 4 bytes of padding per row, halved to 2×1.
            let mut src = Vec::new();
            for row in [[10u8, 30, 50, 70], [30, 50, 70, 90]] {
                for v in row {
                    src.extend_from_slice(&[v, v, v, 255]);
                }
                src.extend_from_slice(&[0; 4]);
            }
            let mut dst = vec![0u8; 2 * 4];
            scale(&src, 20, &mut dst, 2, 1, 2);
            assert_eq!(dst, [30, 30, 30, 255, 70, 70, 70, 255]);
            let mut same = vec![0u8; 4 * 4];
            scale(&src, 20, &mut same, 4, 1, 1);
            assert_eq!(&same[..4], &[10, 10, 10, 255]);
        }

        #[test]
        #[ignore]
        fn supported_on_a_plain_thread() {
            let r = std::thread::spawn(|| windows_capture::graphics_capture_api::GraphicsCaptureApi::is_supported()).join().unwrap();
            eprintln!("plain thread: {r:?}");
        }

        /// Lists this PC's windows and screens with their pictures (run by hand: needs a desktop).
        #[test]
        #[ignore]
        fn lists_windows_and_screens() {
            let t = std::time::Instant::now();
            let list = sources().unwrap();
            eprintln!("took {:?}", t.elapsed());
            let t = std::time::Instant::now();
            let _ = sources().unwrap();
            eprintln!("again {:?}", t.elapsed());
            let screens = list.iter().filter(|s| s.kind == "screen").count();
            let windows = list.len() - screens;
            let thumbs = list.iter().filter(|s| s.thumb.is_some()).count();
            let icons = list.iter().filter(|s| s.icon.is_some()).count();
            eprintln!("screens {screens}, windows {windows}, pictures {thumbs}, icons {icons}");
            assert!(screens > 0 && thumbs > 0);
        }
    }
}
