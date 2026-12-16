//! The replay buffer (Windows). While a game started from the launcher runs and Clips is on, the game's window is
//! captured with Windows' own screen capture (Windows.Graphics.Capture: that window only, its title bar cut off, no
//! yellow frame where Windows allows that) with the game's own sound (process loopback: the game's process tree and
//! nothing else on the PC, so voice calls and music stay out). Both are encoded (encoder.rs) into pieces of `PIECE_MS`
//! in a temp folder; a finished piece that isn't needed any more for the clip length is deleted, so the buffer holds
//! about the last N seconds plus one piece, never more.
//!
//! Saving cuts the piece being written, waits for it to be complete, and hands back the pieces; the caller joins and
//! cuts them into the clip (edit.rs).

use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::{anyhow, Result};
use windows62::core::Interface;
use windows62::Graphics::DirectX::Direct3D11::IDirect3DSurface;
use windows62::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
use windows62::Win32::Graphics::Direct3D11::{ID3D11Texture2D, D3D11_BIND_RENDER_TARGET, D3D11_BIND_SHADER_RESOURCE, D3D11_BOX, D3D11_TEXTURE2D_DESC, D3D11_USAGE_DEFAULT};
use windows62::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows62::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
use windows62::Win32::Graphics::Dxgi::IDXGISurface;
use windows62::Win32::Graphics::Gdi::ClientToScreen;
use windows62::Win32::System::WinRT::Direct3D11::CreateDirect3D11SurfaceFromDXGISurface;
use windows62::Win32::UI::WindowsAndMessaging::{EnumWindows, GetClassNameW, GetClientRect, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible};
use windows_capture::capture::{CaptureControl, Context, GraphicsCaptureApiHandler};
use windows_capture::frame::Frame;
use windows_capture::graphics_capture_api::InternalCaptureControl;
use windows_capture::settings::{
    ColorFormat, CursorCaptureSettings, DirtyRegionSettings, DrawBorderSettings, MinimumUpdateIntervalSettings, SecondaryWindowSettings, Settings,
};
use windows_capture::window::Window;

use super::encoder::{out_size, Encoder, Format, BLOCK, SAMPLE_RATE};

type Error = Box<dyn std::error::Error + Send + Sync>;

/// One piece of the buffer. Long enough that joining them is quick, short enough that the buffer stays small.
pub const PIECE_MS: u64 = 10_000;
/// Copies of the cropped picture in use at once (the encoder still reads one while the next is written).
const RING: usize = 6;

/// Which game is recorded.
#[derive(Clone, Debug)]
pub struct Target {
    pub hwnd: isize,
    pub pid: u32,
    pub instance_id: String,
    pub run_id: String,
    pub username: String,
}

/// How it's recorded; a change restarts the recording.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Options {
    pub fps: u32,
    /// The clip's picture height (0: the window's own).
    pub height: u32,
    pub audio: bool,
    /// How much the buffer keeps (the clip length).
    pub keep_ms: u64,
}

/// A finished piece on disk. The file goes when the last holder (the buffer, or a clip being saved) lets it go.
pub struct Piece {
    pub path: PathBuf,
    pub ms: u64,
    /// The game area's size in it.
    pub w: u32,
    pub h: u32,
}

impl Drop for Piece {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

/// The part of the captured picture that is the game (the window without its title bar and borders).
#[derive(Clone, Copy, Debug, PartialEq, Default)]
struct Crop {
    x: u32,
    y: u32,
    w: u32,
    h: u32,
}

impl Crop {
    /// Kept inside a frame of `fw`×`fh`, both sides even.
    fn fit(self, fw: u32, fh: u32) -> Crop {
        if self.w == 0 || self.h == 0 {
            return Crop { x: 0, y: 0, w: fw & !1, h: fh & !1 };
        }
        let x = self.x.min(fw.saturating_sub(2));
        let y = self.y.min(fh.saturating_sub(2));
        Crop { x, y, w: self.w.min(fw - x) & !1, h: self.h.min(fh - y) & !1 }
    }

    fn whole(self, fw: u32, fh: u32) -> bool {
        self.x == 0 && self.y == 0 && self.w == fw && self.h == fh
    }
}

/// Copies of the cropped picture, made on the capture's own graphics device.
#[derive(Default)]
struct Ring {
    size: (u32, u32),
    slots: Vec<(ID3D11Texture2D, IDirect3DSurface)>,
    next: usize,
}

// Safety: the textures are only used by the capture's own thread, while the shared state's lock is held.
unsafe impl Send for Ring {}

impl Ring {
    fn copy(&mut self, frame: &Frame, c: Crop) -> Result<IDirect3DSurface, Error> {
        if self.size != (c.w, c.h) || self.slots.is_empty() {
            self.slots.clear();
            let desc = D3D11_TEXTURE2D_DESC {
                Width: c.w,
                Height: c.h,
                MipLevels: 1,
                ArraySize: 1,
                Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                Usage: D3D11_USAGE_DEFAULT,
                BindFlags: (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32,
                CPUAccessFlags: 0,
                MiscFlags: 0,
            };
            for _ in 0..RING {
                let mut tex = None;
                // Safety: a plain texture made on the frame's device, with a description that outlives the call.
                unsafe { frame.device().CreateTexture2D(&desc, None, Some(&mut tex))? };
                let tex = tex.ok_or("no texture")?;
                let dxgi: IDXGISurface = tex.cast()?;
                // Safety: wraps the texture's own DXGI surface for WinRT; no pointers kept.
                let surface: IDirect3DSurface = unsafe { CreateDirect3D11SurfaceFromDXGISurface(&dxgi)? }.cast()?;
                self.slots.push((tex, surface));
            }
            self.size = (c.w, c.h);
        }
        let (tex, surface) = &self.slots[self.next % self.slots.len()];
        self.next += 1;
        let b = D3D11_BOX { left: c.x, top: c.y, front: 0, right: c.x + c.w, bottom: c.y + c.h, back: 1 };
        // Safety: copies a box inside the frame's texture (fit keeps it there) into a texture of the box's size.
        unsafe { frame.device_context().CopySubresourceRegion(tex, 0, 0, 0, 0, frame.as_raw_texture(), 0, Some(&b)) };
        Ok(surface.clone())
    }
}

struct Shared {
    enc: Option<Encoder>,
    /// When the current piece's first frame came in (its sound is kept in step with it).
    first_at: Option<Instant>,
    crop: Crop,
    /// The size the next piece needs (the game's window changed size).
    resize: Option<(u32, u32)>,
    ring: Ring,
    /// Saves waiting for the current piece to be cut.
    cut: Vec<mpsc::Sender<Vec<Arc<Piece>>>>,
    pieces: VecDeque<Arc<Piece>>,
    opts: Options,
    /// The window closed or the capture failed: the recording ends.
    ended: bool,
}

impl Shared {
    fn buffered_ms(&self) -> u64 {
        self.pieces.iter().map(|p| p.ms).sum::<u64>() + self.enc.as_ref().map_or(0, |e| e.length_ms())
    }
}

struct Grabber {
    shared: Arc<Mutex<Shared>>,
}

impl GraphicsCaptureApiHandler for Grabber {
    type Flags = Arc<Mutex<Shared>>;
    type Error = Error;

    fn new(ctx: Context<Self::Flags>) -> Result<Self, Self::Error> {
        Ok(Grabber { shared: ctx.flags })
    }

    fn on_frame_arrived(&mut self, frame: &mut Frame, _control: InternalCaptureControl) -> Result<(), Self::Error> {
        let time = frame.timestamp()?.Duration;
        let (fw, fh) = (frame.width(), frame.height());
        let mut guard = self.shared.lock().unwrap();
        let s = &mut *guard;
        let crop = s.crop.fit(fw, fh);
        if crop.w < 2 || crop.h < 2 {
            return Ok(());
        }
        let Some(enc) = s.enc.as_mut() else { return Ok(()) };
        if (enc.format.in_w, enc.format.in_h) != (crop.w, crop.h) {
            s.resize = Some((crop.w, crop.h));
            return Ok(());
        }
        let surface = if crop.whole(fw, fh) { frame.as_raw_surface().clone() } else { s.ring.copy(frame, crop)? };
        if !enc.started() {
            s.first_at = Some(Instant::now());
        }
        if enc.frame(&surface, time).is_err() {
            s.resize = Some((crop.w, crop.h));
        }
        Ok(())
    }

    fn on_closed(&mut self) -> Result<(), Self::Error> {
        self.shared.lock().unwrap().ended = true;
        Ok(())
    }
}

struct Recording {
    target: Target,
    shared: Arc<Mutex<Shared>>,
    control: Option<CaptureControl<Grabber, Error>>,
    stop: Arc<AtomicBool>,
    since_ms: i64,
}

static REC: Mutex<Option<Recording>> = Mutex::new(None);
static SEQ: AtomicU64 = AtomicU64::new(1);

/// Where the buffer's pieces go: the system's temp folder (usually the fast system drive), never the clips folder.
pub fn buffer_dir() -> PathBuf {
    std::env::temp_dir().join("ResinCraft clip buffer")
}

/// Whether Windows can capture a single window here (Windows 10 2004 and newer). Asked on a thread of its own, like
/// screen share does.
pub fn supported() -> bool {
    std::thread::spawn(windows_capture::graphics_capture_api::GraphicsCaptureApi::is_supported).join().ok().and_then(Result::ok).unwrap_or(false)
}

/// The game being recorded, how long the recording has run, and how much the buffer holds.
pub fn current() -> Option<(Target, i64, u64)> {
    let rec = REC.lock().unwrap();
    let r = rec.as_ref()?;
    let buffered = r.shared.lock().unwrap().buffered_ms();
    Some((r.target.clone(), r.since_ms, buffered))
}

/// The recording ended by itself (the window closed, the capture failed).
pub fn ended() -> bool {
    REC.lock().unwrap().as_ref().is_some_and(|r| r.shared.lock().unwrap().ended)
}

pub fn options() -> Option<Options> {
    REC.lock().unwrap().as_ref().map(|r| r.shared.lock().unwrap().opts)
}

/// Starts recording a game's window (stopping any other recording).
pub fn start(target: Target, opts: Options) -> Result<()> {
    stop();
    let dir = buffer_dir();
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir)?;
    let crop = client_crop(target.hwnd).unwrap_or_default();
    let shared = Arc::new(Mutex::new(Shared { enc: None, first_at: None, crop, resize: None, ring: Ring::default(), cut: Vec::new(), pieces: VecDeque::new(), opts, ended: false }));
    let every = Duration::from_micros(1_000_000 / opts.fps.clamp(15, 120) as u64);
    let window = Window::from_raw_hwnd(target.hwnd as *mut std::ffi::c_void);
    let make = |border| {
        Settings::new(
            window,
            CursorCaptureSettings::WithCursor,
            border,
            SecondaryWindowSettings::Default,
            MinimumUpdateIntervalSettings::Custom(every),
            DirtyRegionSettings::Default,
            ColorFormat::Bgra8,
            shared.clone(),
        )
    };
    let control = Grabber::start_free_threaded(make(DrawBorderSettings::WithoutBorder))
        .or_else(|_| Grabber::start_free_threaded(make(DrawBorderSettings::Default)))
        .map_err(|e| anyhow!("{e}"))?;
    let stop = Arc::new(AtomicBool::new(false));
    let (jobs, inbox) = mpsc::channel::<Job>();
    {
        let (shared, stop) = (shared.clone(), stop.clone());
        let hwnd = target.hwnd;
        std::thread::Builder::new().name("clip-pump".into()).spawn(move || pump(hwnd, shared, stop, jobs))?;
    }
    {
        let shared = shared.clone();
        std::thread::Builder::new().name("clip-finish".into()).spawn(move || finisher(shared, inbox))?;
    }
    if opts.audio {
        let (shared, stop, pid) = (shared.clone(), stop.clone(), target.pid);
        std::thread::Builder::new().name("clip-sound".into()).spawn(move || {
            if let Err(e) = sound(pid, shared, stop) {
                eprintln!("[clips] game sound: {e}");
            }
        })?;
    }
    eprintln!("[clips] recording {} ({}x{} window area)", target.instance_id, crop.w, crop.h);
    *REC.lock().unwrap() = Some(Recording { target, shared, control: Some(control), stop, since_ms: crate::core::fsutil::now_ms() });
    Ok(())
}

/// Stops recording; the buffer is thrown away (clips being saved keep the pieces they took).
pub fn stop() {
    let Some(mut r) = REC.lock().unwrap().take() else { return };
    r.stop.store(true, Ordering::Release);
    if let Some(c) = r.control.take() {
        // Stopping waits for the capture's thread: not from inside it.
        std::thread::spawn(move || {
            let _ = c.stop();
        });
    }
    let mut s = r.shared.lock().unwrap();
    s.ended = true;
    s.enc = None;
    s.pieces.clear();
    for waiting in s.cut.drain(..) {
        let _ = waiting.send(Vec::new());
    }
}

/// Cuts the piece being written and returns every piece of the buffer, oldest first, once they're complete.
pub fn take_pieces() -> Result<Vec<Arc<Piece>>> {
    let (tx, rx) = mpsc::channel();
    {
        let rec = REC.lock().unwrap();
        let r = rec.as_ref().ok_or_else(|| anyhow!("nothing is being recorded"))?;
        r.shared.lock().unwrap().cut.push(tx);
    }
    let pieces = rx.recv_timeout(Duration::from_secs(15)).map_err(|_| anyhow!("the recording didn't answer"))?;
    if pieces.is_empty() {
        anyhow::bail!("nothing is being recorded");
    }
    Ok(pieces)
}

enum Job {
    Piece(Encoder, PathBuf),
    Hand(mpsc::Sender<Vec<Arc<Piece>>>),
}

/// Starts new pieces: at the start, every PIECE_MS, when the window's size changed, and when a save cuts one.
fn pump(hwnd: isize, shared: Arc<Mutex<Shared>>, stop: Arc<AtomicBool>, jobs: mpsc::Sender<Job>) {
    let mut looked = Instant::now() - Duration::from_secs(5);
    let mut failures = 0u32;
    while !stop.load(Ordering::Acquire) {
        std::thread::sleep(Duration::from_millis(100));
        if looked.elapsed() > Duration::from_secs(1) {
            looked = Instant::now();
            // Safety: plain queries about a window handle that may have closed (IsWindow says).
            if !unsafe { IsWindow(Some(HWND(hwnd as *mut _))).as_bool() } {
                shared.lock().unwrap().ended = true;
                break;
            }
            if let Some(c) = client_crop(hwnd) {
                shared.lock().unwrap().crop = c;
            }
        }
        let (need, size, opts, waiting) = {
            let mut s = shared.lock().unwrap();
            let started = s.enc.as_ref().is_some_and(|e| e.started());
            // A save with nothing new since the last piece: the finished pieces are all there is.
            if !s.cut.is_empty() && !started {
                for w in s.cut.drain(..) {
                    let _ = jobs.send(Job::Hand(w));
                }
            }
            let need = match &s.enc {
                None => true,
                Some(e) => e.failed() || s.resize.is_some() || e.length_ms() >= PIECE_MS || (!s.cut.is_empty() && started),
            };
            let size = s.resize.unwrap_or((s.crop.w, s.crop.h));
            (need, size, s.opts, !s.cut.is_empty())
        };
        if !need || size.0 < 2 || size.1 < 2 {
            continue;
        }
        // A window that gives no picture (minimised): no new piece until it does.
        if unsafe { IsIconic(HWND(hwnd as *mut _)).as_bool() } && !waiting {
            continue;
        }
        let (out_w, out_h) = out_size(size.0, size.1, opts.height);
        let format = Format { in_w: size.0 & !1, in_h: size.1 & !1, out_w, out_h, fps: opts.fps, bitrate: super::bitrate(out_h, opts.fps), audio: opts.audio };
        let path = buffer_dir().join(format!("piece-{}.mp4", SEQ.fetch_add(1, Ordering::Relaxed)));
        let next = match Encoder::start(&path, format) {
            Ok(e) => e,
            Err(e) => {
                let _ = std::fs::remove_file(&path);
                failures += 1;
                eprintln!("[clips] couldn't start a piece: {e}");
                if failures >= 5 {
                    shared.lock().unwrap().ended = true;
                    break;
                }
                std::thread::sleep(Duration::from_secs(1));
                continue;
            }
        };
        failures = 0;
        let (old, cut) = {
            let mut s = shared.lock().unwrap();
            let old = s.enc.replace(next);
            s.first_at = None;
            s.resize = None;
            let cut: Vec<_> = if old.as_ref().is_some_and(|e| e.started()) { s.cut.drain(..).collect() } else { Vec::new() };
            (old, cut)
        };
        if let Some(old) = old {
            if old.started() {
                let p = old.path.clone();
                let _ = jobs.send(Job::Piece(old, p));
            } else {
                let p = old.path.clone();
                drop(old);
                let _ = std::fs::remove_file(p);
            }
        }
        for w in cut {
            let _ = jobs.send(Job::Hand(w));
        }
    }
    // The pieces left: nothing to finish, the buffer goes.
    let _ = shared.lock().unwrap().enc.take();
}

/// Finishes pieces in order, keeps the buffer to its length, and hands the pieces to saves.
fn finisher(shared: Arc<Mutex<Shared>>, inbox: mpsc::Receiver<Job>) {
    for job in inbox {
        match job {
            Job::Piece(enc, path) => {
                let ms = enc.length_ms();
                let (w, h) = (enc.format.in_w, enc.format.in_h);
                match enc.finish() {
                    Ok(()) if ms > 0 => {
                        let mut s = shared.lock().unwrap();
                        if s.ended {
                            let _ = std::fs::remove_file(&path);
                            continue;
                        }
                        s.pieces.push_back(Arc::new(Piece { path, ms, w, h }));
                        // The oldest piece goes once the others alone cover the clip length.
                        let keep = s.opts.keep_ms;
                        while s.pieces.len() > 1 && s.pieces.iter().skip(1).map(|p| p.ms).sum::<u64>() >= keep {
                            s.pieces.pop_front();
                        }
                    }
                    other => {
                        if let Err(e) = other {
                            eprintln!("[clips] a piece failed: {e}");
                        }
                        let _ = std::fs::remove_file(&path);
                    }
                }
            }
            Job::Hand(to) => {
                let pieces = shared.lock().unwrap().pieces.iter().cloned().collect();
                let _ = to.send(pieces);
            }
        }
    }
}

/// The game's own sound into the current piece, kept in step with its picture: silence where the game was quiet
/// (Windows sends nothing then), and sound that runs ahead is dropped.
fn sound(pid: u32, shared: Arc<Mutex<Shared>>, stop: Arc<AtomicBool>) -> Result<()> {
    use wasapi::{AudioClient, Direction, SampleType, StreamMode, WaveFormat};
    let _ = wasapi::initialize_mta();
    let mut client = AudioClient::new_application_loopback_client(pid, true).map_err(|e| anyhow!("{e}"))?;
    let format = WaveFormat::new(32, 32, SampleType::Float, SAMPLE_RATE as usize, 2, None);
    client
        .initialize_client(&format, Direction::Capture, StreamMode::EventsShared { autoconvert: true, buffer_duration_hns: 200_000 }, None)
        .map_err(|e| anyhow!("{e}"))?;
    let event = client.set_get_eventhandle().map_err(|e| anyhow!("{e}"))?;
    let capture = client.get_audiocaptureclient().map_err(|e| anyhow!("{e}"))?;
    client.start_stream().map_err(|e| anyhow!("{e}"))?;
    let mut queue = VecDeque::new();
    let rate = SAMPLE_RATE as u64;
    while !stop.load(Ordering::Acquire) {
        let _ = event.wait_for_event(100);
        if capture.read_from_device_to_deque(&mut queue).is_err() {
            break;
        }
        let whole = queue.len() / BLOCK * BLOCK;
        let pcm: Vec<u8> = queue.drain(..whole).collect();
        let mut guard = shared.lock().unwrap();
        let s = &mut *guard;
        let Some(first_at) = s.first_at else { continue };
        let Some(enc) = s.enc.as_mut().filter(|e| e.started()) else { continue };
        let expected = first_at.elapsed().as_micros() as u64 * rate / 1_000_000;
        let have = enc.audio_frames;
        let n = (pcm.len() / BLOCK) as u64;
        if have + n + rate / 10 < expected {
            let gap = expected - have - n;
            let _ = enc.sound(vec![0u8; gap as usize * BLOCK]);
        } else if have > expected + rate / 5 {
            continue;
        }
        let _ = enc.sound(pcm);
    }
    let _ = client.stop_stream();
    Ok(())
}

/// The game's window among its processes: the biggest visible one (GLFW's when there are several).
pub fn find_window(pids: &[u32]) -> Option<isize> {
    struct Find<'a> {
        pids: &'a [u32],
        best: Option<(isize, i64, bool)>,
    }
    unsafe extern "system" fn each(h: HWND, l: LPARAM) -> windows62::core::BOOL {
        // Safety: l is the &mut Find passed below, alive for the whole EnumWindows call.
        let find = unsafe { &mut *(l.0 as *mut Find) };
        // Safety: plain Win32 queries about a window EnumWindows handed over.
        unsafe {
            let mut pid = 0u32;
            GetWindowThreadProcessId(h, Some(&mut pid));
            if find.pids.contains(&pid) && IsWindowVisible(h).as_bool() {
                let mut r = RECT::default();
                if GetWindowRect(h, &mut r).is_ok() && r.right - r.left >= 200 && r.bottom - r.top >= 150 {
                    let mut class = [0u16; 32];
                    let n = GetClassNameW(h, &mut class).max(0) as usize;
                    let glfw = String::from_utf16_lossy(&class[..n]).starts_with("GLFW");
                    let area = (r.right - r.left) as i64 * (r.bottom - r.top) as i64;
                    let better = match find.best {
                        None => true,
                        Some((_, a, g)) => (glfw && !g) || (glfw == g && area > a),
                    };
                    if better {
                        find.best = Some((h.0 as isize, area, glfw));
                    }
                }
            }
        }
        true.into()
    }
    let mut find = Find { pids, best: None };
    // Safety: the callback only reads windows; `find` outlives the call.
    let _ = unsafe { EnumWindows(Some(each), LPARAM(&mut find as *mut Find as isize)) };
    find.best.map(|b| b.0)
}

/// The window's game area inside what Windows captures for it (its frame without the drop shadow).
fn client_crop(hwnd: isize) -> Option<Crop> {
    let h = HWND(hwnd as *mut _);
    // Safety: plain Win32 queries with locals that outlive them.
    unsafe {
        let mut frame = RECT::default();
        DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &mut frame as *mut RECT as *mut _, std::mem::size_of::<RECT>() as u32).ok()?;
        let mut client = RECT::default();
        GetClientRect(h, &mut client).ok()?;
        let mut origin = POINT { x: 0, y: 0 };
        if !ClientToScreen(h, &mut origin).as_bool() {
            return None;
        }
        let (w, hgt) = (client.right - client.left, client.bottom - client.top);
        if w < 2 || hgt < 2 {
            return None;
        }
        Some(Crop { x: (origin.x - frame.left).max(0) as u32, y: (origin.y - frame.top).max(0) as u32, w: w as u32, h: hgt as u32 })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_game_area_stays_inside_the_picture() {
        // A windowed game: 8 px borders, a 31 px title bar.
        let c = Crop { x: 8, y: 31, w: 1280, h: 720 };
        assert_eq!(c.fit(1296, 759), Crop { x: 8, y: 31, w: 1280, h: 720 });
        assert!(!c.fit(1296, 759).whole(1296, 759));
        // The window grew before the crop was read again: never outside the frame, sides even.
        assert_eq!(c.fit(1000, 600), Crop { x: 8, y: 31, w: 992, h: 568 });
        // Fullscreen: the whole picture.
        let full = Crop { x: 0, y: 0, w: 1920, h: 1080 };
        assert!(full.fit(1920, 1080).whole(1920, 1080));
        // Unknown crop: the whole frame.
        assert_eq!(Crop::default().fit(1921, 1081), Crop { x: 0, y: 0, w: 1920, h: 1080 });
    }
}
