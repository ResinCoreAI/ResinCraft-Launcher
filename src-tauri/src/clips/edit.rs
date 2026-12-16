//! Making clip files with Windows' video editing (Windows.Media.Editing): the replay buffer's pieces joined into one
//! clip and cut to its length, a clip cut shorter (trim), and a clip's thumbnail. Everything is encoded again with the
//! clip's own settings, on the graphics card where it can.

use std::path::{Path, PathBuf};

use anyhow::{anyhow, bail, Result};
use windows62::Foundation::TimeSpan;
use windows62::Graphics::Imaging::ImageStream;
use windows62::Media::Editing::{MediaClip, MediaComposition, MediaTrimmingPreference, VideoFramePrecision};
use windows62::Media::Transcoding::TranscodeFailureReason;
use windows62::Storage::Streams::DataReader;

use super::encoder::{profile, storage_file};

const TICKS_PER_MS: i64 = 10_000;

/// Which part of the joined pieces to keep.
#[derive(Clone, Copy, Debug)]
pub enum Keep {
    /// The last milliseconds (a saved clip).
    Last(u64),
    /// From and to, in milliseconds (a trim).
    Between(u64, u64),
}

/// What to make: pieces (in order) and which part of them.
pub struct Cut {
    pub pieces: Vec<PathBuf>,
    pub keep: Keep,
    pub out_w: u32,
    pub out_h: u32,
    pub fps: u32,
    pub bitrate: u32,
    pub audio: bool,
}

/// What was made.
pub struct Made {
    pub duration_ms: u64,
}

fn composition(pieces: &[PathBuf]) -> Result<(MediaComposition, Vec<MediaClip>)> {
    let comp = MediaComposition::new()?;
    let clips = comp.Clips()?;
    let mut all = Vec::new();
    for p in pieces {
        let clip = MediaClip::CreateFromFileAsync(&storage_file(p, false)?)?.join()?;
        clips.Append(&clip)?;
        all.push(clip);
    }
    if all.is_empty() {
        bail!("No video to make a clip of");
    }
    Ok((comp, all))
}

/// The pieces' length together, in milliseconds.
#[cfg_attr(not(test), allow(dead_code))]
pub fn length_ms(pieces: &[PathBuf]) -> Result<u64> {
    let (comp, _) = composition(pieces)?;
    Ok((comp.Duration()?.Duration / TICKS_PER_MS).max(0) as u64)
}

/// Makes `out` from the cut: the first pieces' start and the last ones' end trimmed off.
pub fn render(cut: &Cut, out: &Path) -> Result<Made> {
    let (comp, clips) = composition(&cut.pieces)?;
    let total = (comp.Duration()?.Duration / TICKS_PER_MS).max(0) as u64;
    let (from, to) = match cut.keep {
        Keep::Last(ms) => (total.saturating_sub(ms), total),
        Keep::Between(a, b) => (a.min(total), b.clamp(a.min(total), total)),
    };
    if to <= from + 500 {
        bail!("The part to keep is too short");
    }
    // Trims are per clip: walk from the front for the start, from the back for the end.
    let mut left = from as i64 * TICKS_PER_MS;
    for c in &clips {
        if left <= 0 {
            break;
        }
        let d = c.OriginalDuration()?.Duration;
        let take = left.min((d - TICKS_PER_MS).max(0));
        c.SetTrimTimeFromStart(TimeSpan { Duration: take })?;
        left -= d;
    }
    let mut right = (total - to) as i64 * TICKS_PER_MS;
    for c in clips.iter().rev() {
        if right <= 0 {
            break;
        }
        let d = c.OriginalDuration()?.Duration - c.TrimTimeFromStart()?.Duration;
        let take = right.min((d - TICKS_PER_MS).max(0));
        c.SetTrimTimeFromEnd(TimeSpan { Duration: take })?;
        right -= d;
    }
    // A clip fully trimmed away would still be a frame long: leave it out.
    let list = comp.Clips()?;
    let mut i = 0;
    while i < list.Size()? {
        if list.GetAt(i)?.TrimmedDuration()?.Duration <= TICKS_PER_MS && list.Size()? > 1 {
            list.RemoveAt(i)?;
        } else {
            i += 1;
        }
    }
    let duration_ms = (comp.Duration()?.Duration / TICKS_PER_MS).max(0) as u64;
    let file = storage_file(out, true)?;
    let reason = comp
        .RenderToFileWithProfileAsync(&file, MediaTrimmingPreference::Precise, &profile(cut.out_w, cut.out_h, cut.fps, cut.bitrate, cut.audio)?)?
        .join()?;
    if reason != TranscodeFailureReason::None {
        let _ = std::fs::remove_file(out);
        bail!("Windows couldn't make the clip ({reason:?})");
    }
    Ok(Made { duration_ms })
}

/// A JPEG of the video at `at_ms`, `w` pixels wide.
pub fn thumbnail(video: &Path, at_ms: u64, w: u32, h: u32) -> Result<Vec<u8>> {
    let (comp, _) = composition(&[video.to_path_buf()])?;
    let at = (at_ms as i64 * TICKS_PER_MS).min((comp.Duration()?.Duration - TICKS_PER_MS).max(0));
    let image: ImageStream = comp.GetThumbnailAsync(TimeSpan { Duration: at }, w as i32, h as i32, VideoFramePrecision::NearestKeyFrame)?.join()?;
    let size = image.Size()? as u32;
    if size == 0 {
        return Err(anyhow!("No picture"));
    }
    let reader = DataReader::CreateDataReader(&image)?;
    reader.LoadAsync(size)?.join()?;
    let mut bytes = vec![0u8; size as usize];
    reader.ReadBytes(&mut bytes)?;
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clips::encoder::{Encoder, Format, BLOCK, SAMPLE_RATE};
    use windows62::core::Interface;
    use windows62::Graphics::DirectX::Direct3D11::IDirect3DSurface;
    use windows62::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
    use windows62::Win32::Graphics::Direct3D11::*;
    use windows62::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
    use windows62::Win32::Graphics::Dxgi::IDXGISurface;
    use windows62::Win32::System::WinRT::Direct3D11::CreateDirect3D11SurfaceFromDXGISurface;

    /// Frames made on the graphics card (no window, nothing on screen): a colour that changes every frame.
    fn frames(w: u32, h: u32, n: usize) -> Vec<IDirect3DSurface> {
        let mut device = None;
        let mut ctx = None;
        unsafe {
            D3D11CreateDevice(None, D3D_DRIVER_TYPE_HARDWARE, Default::default(), D3D11_CREATE_DEVICE_BGRA_SUPPORT, None, D3D11_SDK_VERSION, Some(&mut device), None, Some(&mut ctx)).unwrap();
        }
        let (device, ctx) = (device.unwrap(), ctx.unwrap());
        let desc = D3D11_TEXTURE2D_DESC {
            Width: w,
            Height: h,
            MipLevels: 1,
            ArraySize: 1,
            Format: DXGI_FORMAT_B8G8R8A8_UNORM,
            SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
            Usage: D3D11_USAGE_DEFAULT,
            BindFlags: (D3D11_BIND_RENDER_TARGET.0 | D3D11_BIND_SHADER_RESOURCE.0) as u32,
            CPUAccessFlags: 0,
            MiscFlags: 0,
        };
        (0..n)
            .map(|i| {
                let mut tex = None;
                unsafe { device.CreateTexture2D(&desc, None, Some(&mut tex)).unwrap() };
                let tex = tex.unwrap();
                let v = ((i * 7) % 255) as u8;
                let px: Vec<u8> = (0..(w * h)).flat_map(|_| [v, 255 - v, 128, 255]).collect();
                unsafe { ctx.UpdateSubresource(&tex, 0, None, px.as_ptr() as *const _, w * 4, 0) };
                let dxgi: IDXGISurface = tex.cast().unwrap();
                unsafe { CreateDirect3D11SurfaceFromDXGISurface(&dxgi).unwrap() }.cast().unwrap()
            })
            .collect()
    }

    /// The whole path a clip takes, without a game: three 2-second pieces at 1600x900 (scaled to 1280x720 while
    /// encoding) with a tone, joined and cut to their last 3 seconds, then a thumbnail. Run by hand (needs Windows'
    /// media encoders): cargo test --lib clips::edit -- --ignored --nocapture
    #[test]
    #[ignore]
    fn pieces_become_a_clip() {
        let dir = std::env::temp_dir().join(format!("clip-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let surfaces = frames(1600, 900, 30);
        let fmt = Format { in_w: 1600, in_h: 900, out_w: 1280, out_h: 720, fps: 30, bitrate: 6_000_000, audio: true };
        let mut pieces = Vec::new();
        let t = std::time::Instant::now();
        for p in 0..3 {
            let path = dir.join(format!("piece-{p}.mp4"));
            let mut enc = Encoder::start(&path, fmt).unwrap();
            for f in 0..60u64 {
                enc.frame(&surfaces[(f % 30) as usize], 1_000_000_000 + f as i64 * 333_333).unwrap();
                // 1/30 s of a 440 Hz tone.
                let frames = (SAMPLE_RATE / 30) as usize;
                let mut pcm = Vec::with_capacity(frames * BLOCK);
                for i in 0..frames {
                    let n = (f as usize * frames + i) as f32;
                    let v = (n * 440.0 * std::f32::consts::TAU / SAMPLE_RATE as f32).sin() * 0.2;
                    pcm.extend_from_slice(&v.to_le_bytes());
                    pcm.extend_from_slice(&v.to_le_bytes());
                }
                enc.sound(pcm).unwrap();
            }
            assert!(enc.length_ms() >= 1900, "{}", enc.length_ms());
            enc.finish().unwrap();
            assert!(std::fs::metadata(&path).unwrap().len() > 10_000);
            pieces.push(path);
        }
        eprintln!("3 pieces in {:?}", t.elapsed());
        let joined = length_ms(&pieces).unwrap();
        assert!((5_800..=6_200).contains(&joined), "{joined}");
        let out = dir.join("clip.mp4");
        let t = std::time::Instant::now();
        let made = render(&Cut { pieces: pieces.clone(), keep: Keep::Last(3_000), out_w: 1280, out_h: 720, fps: 30, bitrate: 6_000_000, audio: true }, &out).unwrap();
        eprintln!("clip of {} ms in {:?}", made.duration_ms, t.elapsed());
        assert!((2_900..=3_100).contains(&made.duration_ms), "{}", made.duration_ms);
        let again = length_ms(&[out.clone()]).unwrap();
        let tracks = MediaClip::CreateFromFileAsync(&storage_file(&out, false).unwrap()).unwrap().join().unwrap().EmbeddedAudioTracks().unwrap().Size().unwrap();
        assert_eq!(tracks, 1, "the clip has its sound");
        assert!((2_800..=3_200).contains(&again), "{again}");
        // Trim: the middle second.
        let trimmed = dir.join("trim.mp4");
        let t2 = render(&Cut { pieces: vec![out.clone()], keep: Keep::Between(1_000, 2_000), out_w: 1280, out_h: 720, fps: 30, bitrate: 6_000_000, audio: true }, &trimmed).unwrap();
        assert!((900..=1_100).contains(&t2.duration_ms), "{}", t2.duration_ms);
        let jpg = thumbnail(&out, 1_500, 480, 270).unwrap();
        assert_eq!(&jpg[..2], &[0xFF, 0xD8], "a JPEG");
        let img = image::load_from_memory(&jpg).unwrap();
        assert_eq!((img.width(), img.height()), (480, 270));
        eprintln!("ok: {} ({} bytes), thumbnail {} bytes", out.display(), std::fs::metadata(&out).unwrap().len(), jpg.len());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
