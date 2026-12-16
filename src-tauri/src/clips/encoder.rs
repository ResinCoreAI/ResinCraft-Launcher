//! One MP4 piece of the replay buffer: the game window's frames and its sound, encoded by Windows' own H.264 and AAC
//! encoders (Media Foundation, on the graphics card where it has one). Built like windows-capture's `VideoEncoder`, with
//! one difference that matters here: the frames come in at the window's size and Windows scales them to the clip's
//! size (720p, 1080p) while encoding, so a big window doesn't make a big file.
//!
//! Frames go in as Direct3D surfaces (never read back to the CPU); sound as 48 kHz stereo 32-bit float PCM. Each piece
//! starts its clock at its first frame.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread::JoinHandle;

use anyhow::{anyhow, Result};
use windows62::core::{Interface, HSTRING};
use windows62::Foundation::{TimeSpan, TypedEventHandler};
use windows62::Graphics::DirectX::Direct3D11::IDirect3DSurface;
use windows62::Media::Core::{
    AudioStreamDescriptor, MediaStreamSample, MediaStreamSource, MediaStreamSourceSampleRequestedEventArgs, MediaStreamSourceStartingEventArgs, VideoStreamDescriptor,
};
use windows62::Media::MediaProperties::{AudioEncodingProperties, ContainerEncodingProperties, MediaEncodingProfile, MediaEncodingSubtypes, VideoEncodingProperties};
use windows62::Media::Transcoding::{MediaTranscoder, MediaVideoProcessingAlgorithm};
use windows62::Security::Cryptography::CryptographicBuffer;
use windows62::Storage::{FileAccessMode, StorageFile};
use windows62::System::Threading::{ThreadPool, WorkItemHandler, WorkItemOptions, WorkItemPriority};

pub const SAMPLE_RATE: u32 = 48_000;
pub const CHANNELS: u32 = 2;
/// Bytes per sample frame: two 32-bit floats.
pub const BLOCK: usize = 8;

/// A Direct3D surface the encoder's thread pool may hold (COM ref-counted; the media pipeline only reads it).
struct Surface(IDirect3DSurface);
// Safety: Direct3D 11 surfaces are free-threaded COM objects; windows-capture hands them across threads the same way.
unsafe impl Send for Surface {}

/// The transcode's objects, moved to the thread that waits for it to finish.
struct Held<T>(T);
// Safety: the transcode result, its output stream and the transcoder are WinRT objects that may be used from any
// thread (windows-capture's encoder waits for them on a thread of its own the same way).
unsafe impl<T> Send for Held<T> {}

type Video = Option<(Surface, TimeSpan)>;
type Audio = Option<(Vec<u8>, TimeSpan)>;

/// What a piece is encoded as.
#[derive(Clone, Copy, Debug)]
pub struct Format {
    /// The frames' size as they come in (the window's).
    pub in_w: u32,
    pub in_h: u32,
    /// The file's picture size.
    pub out_w: u32,
    pub out_h: u32,
    pub fps: u32,
    /// Bits per second of picture.
    pub bitrate: u32,
    pub audio: bool,
}

/// The profile both a piece and a saved clip are encoded with.
pub fn profile(out_w: u32, out_h: u32, fps: u32, bitrate: u32, audio: bool) -> Result<MediaEncodingProfile> {
    let video = VideoEncodingProperties::new()?;
    video.SetSubtype(&MediaEncodingSubtypes::H264()?)?;
    video.SetWidth(out_w)?;
    video.SetHeight(out_h)?;
    video.SetBitrate(bitrate)?;
    video.FrameRate()?.SetNumerator(fps)?;
    video.FrameRate()?.SetDenominator(1)?;
    video.PixelAspectRatio()?.SetNumerator(1)?;
    video.PixelAspectRatio()?.SetDenominator(1)?;
    let profile = MediaEncodingProfile::new()?;
    profile.SetVideo(&video)?;
    if audio {
        profile.SetAudio(&AudioEncodingProperties::CreateAac(SAMPLE_RATE, CHANNELS, 192_000)?)?;
    }
    let container = ContainerEncodingProperties::new()?;
    container.SetSubtype(&MediaEncodingSubtypes::Mpeg4()?)?;
    profile.SetContainer(&container)?;
    Ok(profile)
}

/// Windows' file object for a path (made empty first). WinRT wants a plain absolute path, without `\\?\`.
pub fn storage_file(path: &std::path::Path, create: bool) -> Result<StorageFile> {
    if create {
        std::fs::File::create(path)?;
    }
    let full = std::fs::canonicalize(path)?;
    let text = full.to_string_lossy();
    let plain = text.strip_prefix(r"\\?\").unwrap_or(&text);
    Ok(StorageFile::GetFileFromPathAsync(&HSTRING::from(plain))?.join()?)
}

pub struct Encoder {
    pub format: Format,
    /// The piece's file.
    pub path: std::path::PathBuf,
    video: mpsc::Sender<Video>,
    audio: mpsc::Sender<Audio>,
    source: MediaStreamSource,
    tokens: (i64, i64),
    worker: Option<JoinHandle<Result<()>>>,
    failed: Arc<AtomicBool>,
    /// The first frame's capture time (100 ns), the piece's zero.
    first: Option<i64>,
    /// The newest frame's time in the piece (100 ns).
    pub last: i64,
    /// Sample frames of sound sent so far.
    pub audio_frames: u64,
}

// Safety: the WinRT objects kept here (the stream source and its event tokens) are agile; only `finish` touches them.
unsafe impl Send for Encoder {}

impl Encoder {
    /// Starts a piece written to `path`. Returns once Windows has the encoder ready (a few dozen milliseconds).
    pub fn start(path: &std::path::Path, format: Format) -> Result<Encoder> {
        let input = VideoEncodingProperties::CreateUncompressed(&MediaEncodingSubtypes::Bgra8()?, format.in_w, format.in_h)?;
        let video_desc = VideoStreamDescriptor::Create(&input)?;
        let source = if format.audio {
            let pcm = AudioEncodingProperties::CreatePcm(SAMPLE_RATE, CHANNELS, 32)?;
            pcm.SetSubtype(&MediaEncodingSubtypes::Float()?)?;
            MediaStreamSource::CreateFromDescriptors(&video_desc, &AudioStreamDescriptor::Create(&pcm)?)?
        } else {
            MediaStreamSource::CreateFromDescriptor(&video_desc)?
        };
        source.SetBufferTime(TimeSpan { Duration: 300_000 })?;

        let starting = source.Starting(&TypedEventHandler::<MediaStreamSource, MediaStreamSourceStartingEventArgs>::new(|_, args| {
            if let Some(args) = args.as_ref() {
                args.Request()?.SetActualStartPosition(TimeSpan { Duration: 0 })?;
            }
            Ok(())
        }))?;

        let (video_tx, video_rx) = mpsc::channel::<Video>();
        let (audio_tx, audio_rx) = mpsc::channel::<Audio>();
        let video_rx = Arc::new(Mutex::new(video_rx));
        let audio_rx = Arc::new(Mutex::new(audio_rx));
        let requested = source.SampleRequested(&TypedEventHandler::<MediaStreamSource, MediaStreamSourceSampleRequestedEventArgs>::new(move |_, args| {
            let Some(args) = args.as_ref() else { return Ok(()) };
            let request = args.Request()?;
            let is_audio = request.StreamDescriptor()?.cast::<AudioStreamDescriptor>().is_ok();
            // The wait for the next sample happens on the thread pool, never on the media source's own thread.
            let deferral = request.GetDeferral()?;
            let (video_rx, audio_rx) = (video_rx.clone(), audio_rx.clone());
            ThreadPool::RunWithPriorityAndOptionsAsync(
                &WorkItemHandler::new(move |_| {
                    let sample = if is_audio {
                        match audio_rx.lock().unwrap().recv() {
                            Ok(Some((bytes, at))) => {
                                let frames = (bytes.len() / BLOCK) as i64;
                                let s = MediaStreamSample::CreateFromBuffer(&CryptographicBuffer::CreateFromByteArray(&bytes)?, at)?;
                                s.SetDuration(TimeSpan { Duration: frames * 10_000_000 / SAMPLE_RATE as i64 })?;
                                Some(s)
                            }
                            _ => None,
                        }
                    } else {
                        match video_rx.lock().unwrap().recv() {
                            Ok(Some((surface, at))) => Some(MediaStreamSample::CreateFromDirect3D11Surface(&surface.0, at)?),
                            _ => None,
                        }
                    };
                    // No sample: the stream has ended.
                    request.SetSample(sample.as_ref())?;
                    deferral.Complete()?;
                    Ok(())
                }),
                WorkItemPriority::Normal,
                WorkItemOptions::None,
            )?;
            Ok(())
        }))?;

        let transcoder = MediaTranscoder::new()?;
        transcoder.SetHardwareAccelerationEnabled(true)?;
        transcoder.SetVideoProcessingAlgorithm(MediaVideoProcessingAlgorithm::Default)?;
        let file = storage_file(path, true)?;
        let output = file.OpenAsync(FileAccessMode::ReadWrite)?.join()?;
        let prepared = transcoder
            .PrepareMediaStreamSourceTranscodeAsync(&source, &output, &profile(format.out_w, format.out_h, format.fps, format.bitrate, format.audio)?)?
            .join()?;
        if !prepared.CanTranscode()? {
            anyhow::bail!("Windows can't encode this video here ({:?})", prepared.FailureReason()?);
        }
        let failed = Arc::new(AtomicBool::new(false));
        let held = Held((prepared, output, transcoder));
        let worker = std::thread::Builder::new().name("clip-piece".into()).spawn({
            let failed = failed.clone();
            move || -> Result<()> {
                let held = held;
                let r = held.0 .0.TranscodeAsync().and_then(|op| op.join());
                drop(held);
                if r.is_err() {
                    failed.store(true, Ordering::Release);
                }
                r.map_err(|e| anyhow!("{e}"))
            }
        })?;
        Ok(Encoder { format, path: path.to_path_buf(), video: video_tx, audio: audio_tx, source, tokens: (starting, requested), worker: Some(worker), failed, first: None, last: 0, audio_frames: 0 })
    }

    /// Whether the first frame is in (the piece's clock runs from it).
    pub fn started(&self) -> bool {
        self.first.is_some()
    }

    /// Windows stopped encoding this piece (it then takes no more frames).
    pub fn failed(&self) -> bool {
        self.failed.load(Ordering::Acquire)
    }

    /// A frame captured at `time` (100 ns, the capture's clock).
    pub fn frame(&mut self, surface: &IDirect3DSurface, time: i64) -> Result<()> {
        let first = *self.first.get_or_insert(time);
        let at = (time - first).max(self.last);
        self.last = at;
        self.video.send(Some((Surface(surface.clone()), TimeSpan { Duration: at }))).map_err(|_| anyhow!("the piece has ended"))
    }

    /// Sound that follows the sound already sent.
    pub fn sound(&mut self, pcm: Vec<u8>) -> Result<()> {
        if !self.format.audio || pcm.is_empty() {
            return Ok(());
        }
        let at = (self.audio_frames as i64) * 10_000_000 / SAMPLE_RATE as i64;
        self.audio_frames += (pcm.len() / BLOCK) as u64;
        self.audio.send(Some((pcm, TimeSpan { Duration: at }))).map_err(|_| anyhow!("the piece has ended"))
    }

    /// How long the piece is so far, in milliseconds.
    pub fn length_ms(&self) -> u64 {
        (self.last / 10_000) as u64
    }

    /// Ends the piece and waits for its file to be complete.
    pub fn finish(mut self) -> Result<()> {
        let _ = self.video.send(None);
        let _ = self.audio.send(None);
        // Closed channels: any later request ends at once instead of waiting.
        self.video = mpsc::channel().0;
        self.audio = mpsc::channel().0;
        let r = match self.worker.take() {
            Some(w) => w.join().map_err(|_| anyhow!("the encoder's thread panicked"))?,
            None => Ok(()),
        };
        let _ = self.source.RemoveStarting(self.tokens.0);
        let _ = self.source.RemoveSampleRequested(self.tokens.1);
        r
    }
}

impl Drop for Encoder {
    fn drop(&mut self) {
        let _ = self.video.send(None);
        let _ = self.audio.send(None);
        self.video = mpsc::channel().0;
        self.audio = mpsc::channel().0;
        if let Some(w) = self.worker.take() {
            let _ = w.join();
        }
    }
}

/// The clip's picture size for a window of `w`×`h` and the chosen height (0: the window's own), never bigger than the
/// window, both sides even (H.264 wants that).
pub fn out_size(w: u32, h: u32, height: u32) -> (u32, u32) {
    let even = |n: u32| (n & !1).max(2);
    if height == 0 || h <= height {
        return (even(w), even(h));
    }
    let ow = (w as u64 * height as u64 / h.max(1) as u64) as u32;
    (even(ow), even(height))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clip_sizes_keep_the_window_shape_and_stay_even() {
        assert_eq!(out_size(1920, 1080, 720), (1280, 720));
        assert_eq!(out_size(2560, 1440, 1080), (1920, 1080));
        // Smaller than the chosen height: the window's own size, never scaled up.
        assert_eq!(out_size(1280, 720, 1080), (1280, 720));
        assert_eq!(out_size(1281, 721, 0), (1280, 720));
        // An odd shape (a tall window).
        assert_eq!(out_size(854, 1001, 720), (614, 720));
    }
}
