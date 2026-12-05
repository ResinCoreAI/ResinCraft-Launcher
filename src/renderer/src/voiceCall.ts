// Voice calls and screen share in chat, like Discord: a friend's chat has a call, a group has a voice channel. The
// relay gives a pass (chat.voicePass, relay voice.rs) and the sound and screens go through its voice server (LiveKit,
// an SFU) — never player to player, so nobody sees another player's IP address. One call at a time; it goes on while the
// Inbox is closed (CallDock shows it). livekit-client loads only when a call starts.
// In the browser preview the pass is mock://: people and their talking are played here, and screens are drawn.
import { useSyncExternalStore } from 'react'
import type { Room, RemoteTrack } from 'livekit-client'
import type { ChatVoicePass } from '@shared/types'
import { api } from './api'
import { chat, chatNow } from './chatState'
import { playRingtone } from './ringtone'

export interface CallPerson {
  uuid: string
  me: boolean
  speaking: boolean
  /** Their microphone is on. */
  mic: boolean
  /** They turned their sound off (deafened); only known for me. */
  deaf: boolean
  sharing: boolean
  /** Their camera is on. */
  cam: boolean
}

export interface CallView {
  state: 'idle' | 'connecting' | 'connected' | 'reconnecting'
  conv: string | null
  /** Why the last call ended or couldn't start (shown once). */
  error: string
  /** When I joined (ms). */
  since: number
  people: CallPerson[]
  mic: boolean
  deaf: boolean
  sharing: boolean
  /** My camera is on. */
  cam: boolean
  /** This account's screen-share quality. */
  screen: ChatVoicePass['screen'] | null
  /** The webview blocked the call's sound until a click. */
  needsClick: boolean
  /** Bumps when screens come or go, so their <video>s attach again. */
  screensV: number
}

const IDLE: CallView = { state: 'idle', conv: null, error: '', since: 0, people: [], mic: true, deaf: false, sharing: false, cam: false, screen: null, needsClick: false, screensV: 0 }
let view: CallView = IDLE
const listeners = new Set<() => void>()
function set(next: Partial<CallView>) {
  view = { ...view, ...next }
  listeners.forEach((l) => l())
}
const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
export function useCall(): CallView {
  return useSyncExternalStore(subscribe, () => view)
}
export const callNow = () => view

/** This webview can make calls (WebKitGTK on Linux often can't). */
export const callsSupported = () => typeof RTCPeerConnection !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

// ----- Settings (this computer) -----
const SETTINGS_KEY = 'resin.voice.settings'
export interface VoiceSettings {
  mic: string
  speaker: string
  camera: string
  noise: boolean
  /** 0–2 per person (1: as sent). */
  volumes: Record<string, number>
}
function readSettings(): VoiceSettings {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<VoiceSettings>
    return { mic: s.mic ?? '', speaker: s.speaker ?? '', camera: s.camera ?? '', noise: s.noise ?? true, volumes: s.volumes ?? {} }
  } catch {
    return { mic: '', speaker: '', camera: '', noise: true, volumes: {} }
  }
}
let settings = readSettings()
const settingsListeners = new Set<() => void>()
export function useVoiceSettings(): VoiceSettings {
  return useSyncExternalStore(
    (cb) => {
      settingsListeners.add(cb)
      return () => settingsListeners.delete(cb)
    },
    () => settings
  )
}
function saveSettings(next: Partial<VoiceSettings>) {
  settings = { ...settings, ...next }
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {}
  settingsListeners.forEach((l) => l())
}

// ----- Sounds: joining, leaving, a ring -----
let audio: AudioContext | null = null
function tones(notes: [number, number][], gain = 0.06) {
  try {
    audio ??= new AudioContext()
    let t = audio.currentTime + 0.01
    for (const [freq, secs] of notes) {
      const o = audio.createOscillator()
      const g = audio.createGain()
      o.type = 'sine'
      o.frequency.value = freq
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(gain, t + 0.015)
      g.gain.exponentialRampToValueAtTime(0.0001, t + secs)
      o.connect(g).connect(audio.destination)
      o.start(t)
      o.stop(t + secs + 0.02)
      t += secs * 0.8
    }
  } catch {}
}
// Each action has its own short sound, like Discord's: up for on, down for off.
export const playJoin = () => tones([[523, 0.12], [784, 0.18]])
export const playLeave = () => tones([[659, 0.12], [440, 0.2]])
/** A friend calling me: the next bar of the ResinCraft ringtone (again every 2.5 seconds while it rings). */
export const playRing = () => playRingtone()
/** My call ringing on the other side (every 3 seconds until someone joins). */
export const playRingback = () => tones([[440, 0.45], [494, 0.6]], 0.03)
const playMute = () => tones([[620, 0.07], [420, 0.1]], 0.05)
const playUnmute = () => tones([[420, 0.07], [620, 0.1]], 0.05)
const playDeafen = () => tones([[520, 0.08], [330, 0.08], [260, 0.12]], 0.05)
const playUndeafen = () => tones([[260, 0.08], [330, 0.08], [520, 0.12]], 0.05)
const playCamOn = () => tones([[698, 0.08], [1047, 0.14]], 0.045)
const playCamOff = () => tones([[1047, 0.08], [698, 0.14]], 0.045)
const playShareOn = () => tones([[523, 0.09], [659, 0.09], [784, 0.09], [1047, 0.16]], 0.045)
const playShareOff = () => tones([[1047, 0.09], [784, 0.09], [659, 0.09], [523, 0.16]], 0.045)

// ----- The call -----
let room: Room | null = null
let lk: typeof import('livekit-client') | null = null
/** Remote sound, one <audio> per track. */
const sounds = new Map<string, HTMLMediaElement>()
let mock: { timer: number; screens: Map<string, MediaStream>; people: CallPerson[] } | null = null
/** Ends the call this many ms after it was asked to start (a newer join wins). */
let attempt = 0

function volumeOf(uuid: string) {
  return view.deaf ? 0 : (settings.volumes[uuid] ?? 1)
}

function refresh() {
  if (mock) {
    set({ people: mock.people.map((p) => (p.me ? { ...p, mic: view.mic, deaf: view.deaf, sharing: view.sharing, cam: view.cam, speaking: p.speaking && view.mic } : p)) })
    return
  }
  if (!room || !lk) return
  const { Track } = lk
  const me = room.localParticipant
  const people: CallPerson[] = [
    { uuid: me.identity, me: true, speaking: me.isSpeaking, mic: me.isMicrophoneEnabled, deaf: view.deaf, sharing: me.isScreenShareEnabled, cam: me.isCameraEnabled },
    ...[...room.remoteParticipants.values()].map((p) => ({
      uuid: p.identity,
      me: false,
      speaking: p.isSpeaking,
      mic: !!p.getTrackPublication(Track.Source.Microphone) && !p.getTrackPublication(Track.Source.Microphone)?.isMuted,
      deaf: false,
      sharing: !!p.getTrackPublication(Track.Source.ScreenShare)?.track,
      cam: !!p.getTrackPublication(Track.Source.Camera)?.track && !p.getTrackPublication(Track.Source.Camera)?.isMuted
    }))
  ]
  set({ people, mic: me.isMicrophoneEnabled, sharing: me.isScreenShareEnabled, cam: me.isCameraEnabled, needsClick: !room.canPlaybackAudio })
}

function clearSounds() {
  sounds.forEach((el) => el.remove())
  sounds.clear()
}

/** Joins `conv`'s call (leaving another one first). */
export async function joinCall(conv: string): Promise<void> {
  if (view.conv === conv && view.state !== 'idle') return
  if (view.state !== 'idle') await leaveCall(true)
  const mine = ++attempt
  set({ ...IDLE, state: 'connecting', conv, since: Date.now(), mic: true, screensV: view.screensV + 1 })
  try {
    const pass = await chat.voicePass(conv)
    if (mine !== attempt) return
    if (pass.url.startsWith('mock:')) return startMock(conv, pass)
    lk ??= await import('livekit-client')
    if (mine !== attempt) return
    const { Room: LkRoom, RoomEvent, Track, DisconnectReason } = lk
    const r = new LkRoom({
      adaptiveStream: true,
      dynacast: true,
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: settings.noise, autoGainControl: true, deviceId: settings.mic || undefined },
      audioOutput: settings.speaker ? { deviceId: settings.speaker } : undefined,
      videoCaptureDefaults: { resolution: { width: 1280, height: 720, frameRate: 30 }, deviceId: settings.camera || undefined },
      publishDefaults: {
        dtx: true,
        red: true,
        screenShareEncoding: { maxBitrate: pass.screen.height >= 1080 ? 4_500_000 : 2_000_000, maxFramerate: pass.screen.fps }
      }
    })
    room = r
    r.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, p) => {
      if (track.kind === Track.Kind.Audio) {
        const el = track.attach()
        el.style.display = 'none'
        document.body.appendChild(el)
        sounds.set(track.sid ?? String(sounds.size), el)
        p.setVolume(volumeOf(p.identity), track.source === Track.Source.ScreenShareAudio ? Track.Source.ScreenShareAudio : Track.Source.Microphone)
      } else set({ screensV: view.screensV + 1 })
      refresh()
    })
      .on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        track.detach().forEach((el) => el.remove())
        if (track.sid) sounds.delete(track.sid)
        if (track.kind === Track.Kind.Video) set({ screensV: view.screensV + 1 })
        refresh()
      })
      .on(RoomEvent.ParticipantConnected, () => {
        playJoin()
        refresh()
      })
      .on(RoomEvent.ParticipantDisconnected, () => {
        playLeave()
        refresh()
      })
      .on(RoomEvent.ActiveSpeakersChanged, refresh)
      .on(RoomEvent.TrackMuted, () => {
        set({ screensV: view.screensV + 1 })
        refresh()
      })
      .on(RoomEvent.TrackUnmuted, () => {
        set({ screensV: view.screensV + 1 })
        refresh()
      })
      .on(RoomEvent.LocalTrackPublished, () => {
        set({ screensV: view.screensV + 1 })
        refresh()
      })
      .on(RoomEvent.LocalTrackUnpublished, () => {
        set({ screensV: view.screensV + 1 })
        refresh()
      })
      .on(RoomEvent.AudioPlaybackStatusChanged, refresh)
      .on(RoomEvent.Reconnecting, () => set({ state: 'reconnecting' }))
      .on(RoomEvent.Reconnected, () => set({ state: 'connected' }))
      .on(RoomEvent.Disconnected, (reason) => {
        if (room !== r) return
        stopNative()
        room = null
        clearSounds()
        playLeave()
        const removed = reason === DisconnectReason.PARTICIPANT_REMOVED || reason === DisconnectReason.ROOM_DELETED
        set({ ...IDLE, error: removed ? 'removed' : reason === DisconnectReason.CLIENT_INITIATED ? '' : 'lost', screensV: view.screensV + 1 })
      })
    await r.connect(pass.url, pass.token)
    if (mine !== attempt) {
      void r.disconnect()
      return
    }
    set({ state: 'connected', screen: pass.screen })
    playJoin()
    try {
      await r.localParticipant.setMicrophoneEnabled(true)
    } catch {
      // No microphone, or it's not allowed: in the call, listening.
      set({ mic: false })
    }
    refresh()
  } catch (e) {
    if (mine !== attempt) return
    const r = room
    room = null
    if (r) void r.disconnect()
    clearSounds()
    set({ ...IDLE, error: e instanceof Error ? e.message.replace(/^ResinCraft Relay:\s*/, '') : String(e) })
  }
}

/** Leaves the call. `quiet`: no sound (switching calls). */
export async function leaveCall(quiet = false): Promise<void> {
  attempt++
  const conv = view.conv
  if (mock) {
    clearInterval(mock.timer)
    mock.screens.forEach(stopDrawn)
    mock = null
    if (conv) void api.chat.call('POST', '/api/chat/voice/leave', { conv }).catch(() => {})
  }
  stopNative()
  const r = room
  room = null
  if (r) await r.disconnect().catch(() => {})
  clearSounds()
  if (!quiet && conv) playLeave()
  set({ ...IDLE, screensV: view.screensV + 1 })
}

export async function toggleMic(): Promise<void> {
  if (view.state === 'idle') return
  const on = !view.mic
  ;(on ? playUnmute : playMute)()
  // Turning the microphone on hears everyone again too.
  if (on && view.deaf) setDeaf(false)
  if (mock) {
    set({ mic: on })
    return refresh()
  }
  try {
    await room?.localParticipant.setMicrophoneEnabled(on)
  } catch {}
  refresh()
}

function setDeaf(deaf: boolean) {
  set({ deaf })
  if (room && lk) for (const p of room.remoteParticipants.values()) for (const s of [lk.Track.Source.Microphone, lk.Track.Source.ScreenShareAudio] as const) p.setVolume(volumeOf(p.identity), s)
}

/** Sound off (and the microphone with it, like Discord), or back on. */
export async function toggleDeaf(): Promise<void> {
  if (view.state === 'idle') return
  const deaf = !view.deaf
  ;(deaf ? playDeafen : playUndeafen)()
  setDeaf(deaf)
  if (deaf && view.mic) {
    if (mock) set({ mic: false })
    else await room?.localParticipant.setMicrophoneEnabled(false).catch(() => {})
  }
  refresh()
}

/** How to share a screen (the Go Live picker): a window or a whole screen, its quality and its sound. `source` is
 * the window or screen the launcher's own picker chose (screenshare.rs). `systemSound`: a window shares the whole
 * PC's sound (but the launcher's) instead of its app's alone; a screen always does. */
export interface ShareOptions {
  surface: 'window' | 'monitor'
  height: number
  fps: number
  audio: boolean
  systemSound?: boolean
  source?: string
}

/** Inside WebView2 (the launcher on Windows): screen share never goes through the browser's own "Choose what to
 * share" box, only through the launcher's picker. */
export const inWebView2 = () => !!(window as unknown as { chrome?: { webview?: unknown } }).chrome?.webview

/** Whether the launcher shares windows and screens itself here (Windows), so its own picker is used: the page gets
 * frames through WebView2 shared buffers and the engine can capture. */
let nativeOk: Promise<boolean> | null = null
export function nativeShareSupported(): Promise<boolean> {
  nativeOk ??= mock
    ? Promise.resolve(true)
    : inWebView2()
      ? api.screen.supported().then(
          (ok) => (ok || console.warn('[share] Windows screen capture is not available here'), ok),
          (e) => (console.warn('[share] screen.supported failed', e), false)
        )
      : Promise.resolve(false)
  return nativeOk
}

interface TrackWriter {
  desiredSize: number | null
  write(chunk: unknown): Promise<void>
  close(): Promise<void>
}
interface Generator extends MediaStreamTrack {
  writable: { getWriter(): TrackWriter }
}
type GeneratorCtor = new (o: { kind: 'video' | 'audio' }) => Generator
interface SharedBufferEvent extends Event {
  additionalData: { screen?: number; w: number; h: number; t: number } | null
  getBuffer(): ArrayBuffer
}
interface WebView {
  addEventListener(type: 'sharedbufferreceived', cb: (e: SharedBufferEvent) => void): void
  removeEventListener(type: 'sharedbufferreceived', cb: (e: SharedBufferEvent) => void): void
  releaseBuffer(b: ArrayBuffer): void
}

/** The page's track generator, where it has one (WebView2 versions differ). */
const trackGenerator = () => (window as unknown as { MediaStreamTrackGenerator?: GeneratorCtor }).MediaStreamTrackGenerator

/** Where the frames go: a track generator, or else a canvas whose stream is the track. */
interface VideoSink {
  track: MediaStreamTrack
  push(buf: ArrayBuffer, w: number, h: number, t: number): void
  close(): void
}
function videoSink(fps: number): VideoSink {
  const Gen = trackGenerator()
  if (Gen) {
    const gen = new Gen({ kind: 'video' })
    const writer = gen.writable.getWriter()
    return {
      track: gen,
      push(buf, w, h, t) {
        // Busy: this frame is dropped, the next one comes soon.
        if (writer.desiredSize !== null && writer.desiredSize <= 0) return
        const frame = new VideoFrame(new Uint8Array(buf, 0, w * h * 4), { format: 'RGBA', codedWidth: w, codedHeight: h, timestamp: t })
        void writer.write(frame).catch(() => frame.close())
      },
      close() {
        void writer.close().catch(() => {})
        gen.stop()
      }
    }
  }
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 2
  const ctx = canvas.getContext('2d', { alpha: false })!
  const track = canvas.captureStream(fps).getVideoTracks()[0]
  return {
    track,
    push(buf, w, h) {
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      ctx.putImageData(new ImageData(new Uint8ClampedArray(buf, 0, w * h * 4), w, h), 0, 0)
    },
    close() {
      track.stop()
    }
  }
}

/** Where the sound goes (48 kHz stereo float): a track generator, or else Web Audio played into a stream. */
interface AudioSink {
  track: MediaStreamTrack
  push(pcm: Float32Array<ArrayBuffer>): void
  close(): void
}
function audioSink(): AudioSink {
  const Gen = trackGenerator()
  if (Gen) {
    const gen = new Gen({ kind: 'audio' })
    const writer = gen.writable.getWriter()
    let at = 0
    return {
      track: gen,
      push(data) {
        const frames = data.length / 2
        try {
          void writer.write(new AudioData({ format: 'f32', sampleRate: 48_000, numberOfFrames: frames, numberOfChannels: 2, timestamp: at, data })).catch(() => {})
        } catch {
          // Not taken.
        }
        at += (frames / 48_000) * 1_000_000
      },
      close() {
        void writer.close().catch(() => {})
        gen.stop()
      }
    }
  }
  const ctx = new AudioContext({ sampleRate: 48_000 })
  void ctx.resume().catch(() => {})
  const dest = ctx.createMediaStreamDestination()
  let at = 0
  return {
    track: dest.stream.getAudioTracks()[0],
    push(data) {
      const frames = data.length / 2
      const b = ctx.createBuffer(2, frames, 48_000)
      const l = b.getChannelData(0)
      const r = b.getChannelData(1)
      for (let i = 0; i < frames; i++) {
        l[i] = data[2 * i]
        r[i] = data[2 * i + 1]
      }
      const src = ctx.createBufferSource()
      src.buffer = b
      src.connect(dest)
      // Pieces play back to back, a little ahead; after a gap (or a stall) it starts again just ahead of now.
      const now = ctx.currentTime
      if (at < now + 0.02 || at > now + 0.4) at = now + 0.06
      src.start(at)
      at += frames / 48_000
    },
    close() {
      dest.stream.getTracks().forEach((t) => t.stop())
      void ctx.close().catch(() => {})
    }
  }
}

/** The share the launcher captures itself: its tracks, and how to stop feeding them. */
let native: { video: MediaStreamTrack; audio: MediaStreamTrack | null; end: () => void } | null = null

/** Shares a window or screen the launcher captures itself: its frames come as shared buffers and become a video
 * track, its sound a second track, both published as the screen share. */
async function shareNative(o: ShareOptions): Promise<void> {
  if (!room || !lk || !o.source) return
  const webview = (window as unknown as { chrome: { webview: WebView } }).chrome.webview
  // Made before anything is awaited: still part of the click, so the sound may start.
  const video = videoSink(o.fps)
  video.track.contentHint = o.fps >= 60 ? 'motion' : 'detail'
  const audio = o.audio ? audioSink() : null
  const onBuffer = (e: SharedBufferEvent) => {
    const d = e.additionalData
    if (!d || typeof d.screen !== 'number') return
    const buf = e.getBuffer()
    try {
      video.push(buf, d.w, d.h, d.t)
    } catch {
      // A frame the page couldn't take.
    } finally {
      webview.releaseBuffer(buf)
    }
  }
  webview.addEventListener('sharedbufferreceived', onBuffer)
  const offAudio = audio
    ? api.on.screenAudio((pcm) => {
        const bytes = Uint8Array.from(atob(pcm), (c) => c.charCodeAt(0))
        audio.push(new Float32Array(bytes.buffer))
      })
    : () => {}
  const offEnded = api.on.screenShare(() => void stopShare())
  const end = () => {
    webview.removeEventListener('sharedbufferreceived', onBuffer)
    offAudio()
    offEnded()
    video.close()
    audio?.close()
    void api.screen.stop().catch(() => {})
  }
  native = { video: video.track, audio: audio?.track ?? null, end }
  try {
    await api.screen.start({ id: o.source, height: o.height, fps: o.fps, audio: o.audio, systemSound: o.systemSound ?? false })
    const { Track, AudioPresets } = lk
    await room.localParticipant.publishTrack(video.track, {
      source: Track.Source.ScreenShare,
      name: 'screen',
      simulcast: false,
      videoEncoding: { maxBitrate: shareBitrate(o.height, o.fps), maxFramerate: o.fps },
      degradationPreference: o.fps >= 60 ? 'maintain-framerate' : 'maintain-resolution'
    })
    if (audio) await room.localParticipant.publishTrack(audio.track, { source: Track.Source.ScreenShareAudio, name: 'screen-audio', dtx: false, red: false, forceStereo: true, audioPreset: AudioPresets.musicHighQualityStereo })
  } catch (e) {
    console.warn("[share] the launcher couldn't share it", e)
    stopNative()
    throw e
  }
}

/** Stops the launcher's own capture and takes its tracks out of the call. */
function stopNative() {
  const n = native
  if (!n) return
  native = null
  n.end()
  const me = room?.localParticipant
  if (me) {
    void me.unpublishTrack(n.video).catch(() => {})
    if (n.audio) void me.unpublishTrack(n.audio).catch(() => {})
  }
}

/** Bitrate for a screen at this quality: text stays sharp, games stay smooth. */
const shareBitrate = (height: number, fps: number) => Math.round((height >= 1080 ? 3_500_000 : height >= 720 ? 2_000_000 : 1_000_000) * (fps >= 60 ? 1.6 : fps <= 15 ? 0.7 : 1))

/** Stops sharing my screen. */
export async function stopShare(): Promise<void> {
  if (view.sharing) await toggleShare()
}

/** Starts sharing my screen with `opts`, or stops sharing it. In the launcher on Windows `opts.source` is the window
 * or screen picked in its own picker (a failed start throws); elsewhere the browser asks which one. The quality is
 * held to this account's limit (more with a Store plan). */
export async function toggleShare(opts?: ShareOptions): Promise<void> {
  if (view.state !== 'connected') return
  const on = !view.sharing
  const limit = view.screen ?? { height: 720, fps: 30, plan: false }
  // `source` must come along: without it the share went to the browser's picker (WebView2's "Choose what to share").
  const o: ShareOptions = {
    surface: opts?.surface ?? 'window',
    height: Math.min(opts?.height ?? limit.height, limit.height),
    fps: Math.min(opts?.fps ?? limit.fps, limit.fps),
    audio: opts?.audio ?? true,
    systemSound: opts?.systemSound,
    source: opts?.source
  }
  if (mock) {
    ;(on ? playShareOn : playShareOff)()
    if (on) mock.screens.set('me', drawnScreen('Your screen', '#3b82f6'))
    else {
      stopDrawn(mock.screens.get('me'))
      mock.screens.delete('me')
    }
    void api.chat.call('POST', '/api/chat/voice/share', { conv: view.conv, on }).catch(() => {})
    set({ sharing: on, screensV: view.screensV + 1 })
    return refresh()
  }
  if (native || (on && o.source)) {
    try {
      if (on) await shareNative(o)
      else stopNative()
      ;(on ? playShareOn : playShareOff)()
    } catch (e) {
      // The window closed, or capturing it failed: the picker says so.
      set({ screensV: view.screensV + 1 })
      refresh()
      throw e
    }
    set({ screensV: view.screensV + 1 })
    return refresh()
  }
  // Never WebView2's own picker: without a window or screen from the launcher's, nothing starts.
  if (on && inWebView2()) {
    console.warn('[share] no window or screen picked; not asking the browser')
    return
  }
  try {
    await room?.localParticipant.setScreenShareEnabled(
      on,
      on
        ? {
            audio: o.audio,
            systemAudio: o.audio ? 'include' : 'exclude',
            video: { displaySurface: o.surface },
            resolution: { width: Math.round((o.height * 16) / 9), height: o.height, frameRate: o.fps },
            contentHint: o.fps >= 60 ? 'motion' : 'detail'
          }
        : undefined,
      on ? { screenShareEncoding: { maxBitrate: shareBitrate(o.height, o.fps), maxFramerate: o.fps } } : undefined
    )
    if (room?.localParticipant.isScreenShareEnabled === on) (on ? playShareOn : playShareOff)()
  } catch {
    // Cancelled in the picker.
  }
  set({ screensV: view.screensV + 1 })
  refresh()
}

/** Turns my camera on or off. */
export async function toggleCam(): Promise<void> {
  if (view.state !== 'connected') return
  const on = !view.cam
  if (mock) {
    ;(on ? playCamOn : playCamOff)()
    if (on) mock.screens.set('cam:me', drawnScreen('', '#16a34a', true))
    else {
      stopDrawn(mock.screens.get('cam:me'))
      mock.screens.delete('cam:me')
    }
    set({ cam: on, screensV: view.screensV + 1 })
    return refresh()
  }
  try {
    await room?.localParticipant.setCameraEnabled(on)
    ;(on ? playCamOn : playCamOff)()
  } catch {
    // No camera, or it's not allowed.
  }
  set({ screensV: view.screensV + 1 })
  refresh()
}

/** Shows `uuid`'s screen in `el` (mine too); the returned function stops. */
export function attachScreen(uuid: string, el: HTMLVideoElement): () => void {
  return attachVideo(uuid, el, 'screen')
}

/** Shows `uuid`'s camera in `el` (mine too); the returned function stops. */
export function attachCamera(uuid: string, el: HTMLVideoElement): () => void {
  return attachVideo(uuid, el, 'camera')
}

function attachVideo(uuid: string, el: HTMLVideoElement, what: 'screen' | 'camera'): () => void {
  if (mock) {
    const mine = uuid === mock.people.find((p) => p.me)?.uuid
    const stream = mock.screens.get(what === 'screen' ? (mine ? 'me' : uuid) : `cam:${mine ? 'me' : uuid}`)
    el.srcObject = stream ?? null
    void el.play().catch(() => {})
    return () => {
      el.srcObject = null
    }
  }
  if (!room || !lk) return () => {}
  const p = room.localParticipant.identity === uuid ? room.localParticipant : room.remoteParticipants.get(uuid)
  const track = p?.getTrackPublication(what === 'screen' ? lk.Track.Source.ScreenShare : lk.Track.Source.Camera)?.track
  if (!track) return () => {}
  track.attach(el)
  return () => {
    track.detach(el)
  }
}

/** The webview held back the call's sound: a click lets it play. */
export function allowSound() {
  void room?.startAudio().then(refresh)
}

export interface VoiceDevices {
  mics: MediaDeviceInfo[]
  speakers: MediaDeviceInfo[]
  cameras: MediaDeviceInfo[]
}
export async function voiceDevices(): Promise<VoiceDevices> {
  try {
    const all = await navigator.mediaDevices.enumerateDevices()
    const of = (kind: MediaDeviceKind) => all.filter((d) => d.kind === kind && d.deviceId)
    return { mics: of('audioinput'), speakers: of('audiooutput'), cameras: of('videoinput') }
  } catch {
    return { mics: [], speakers: [], cameras: [] }
  }
}

export async function setVoiceDevice(kind: 'mic' | 'speaker' | 'camera', id: string) {
  saveSettings({ [kind]: id })
  const device = kind === 'mic' ? 'audioinput' : kind === 'speaker' ? 'audiooutput' : 'videoinput'
  await room?.switchActiveDevice(device, id || 'default').catch(() => {})
}

export async function setNoiseSuppression(on: boolean) {
  saveSettings({ noise: on })
  if (!room || !lk) return
  const track = room.localParticipant.getTrackPublication(lk.Track.Source.Microphone)?.audioTrack
  await track?.restartTrack({ echoCancellation: true, noiseSuppression: on, autoGainControl: true, deviceId: settings.mic || undefined }).catch(() => {})
}

export function setPersonVolume(uuid: string, volume: number) {
  saveSettings({ volumes: { ...settings.volumes, [uuid]: volume } })
  const p = room?.remoteParticipants.get(uuid)
  if (p && lk) for (const s of [lk.Track.Source.Microphone, lk.Track.Source.ScreenShareAudio] as const) p.setVolume(volumeOf(uuid), s)
}

// ----- The preview -----
/** A drawn, moving "screen" for the preview. */
function drawnScreen(label: string, color: string, face = false): MediaStream {
  const c = document.createElement('canvas')
  c.width = 1280
  c.height = 720
  const g = c.getContext('2d')!
  let t = 0
  const draw = () => {
    t++
    const grad = g.createLinearGradient(0, 0, 1280, 720)
    grad.addColorStop(0, color)
    grad.addColorStop(1, '#0b0b10')
    g.fillStyle = grad
    g.fillRect(0, 0, 1280, 720)
    // Blocks drifting by, like a world flying past.
    for (let i = 0; i < 18; i++) {
      const x = ((i * 173 + t * (1 + (i % 3))) % 1460) - 90
      const y = 120 + ((i * 97) % 460)
      g.fillStyle = `rgba(255,255,255,${0.05 + (i % 4) * 0.04})`
      g.fillRect(x, y, 70, 70)
    }
    if (face) {
      // A camera: a blocky head bobbing a little.
      const y = 330 + Math.sin(t / 12) * 14
      g.fillStyle = 'rgba(255,255,255,0.85)'
      g.fillRect(540, y - 120, 200, 200)
      g.fillStyle = 'rgba(0,0,0,0.75)'
      g.fillRect(585, y - 60, 30, 30)
      g.fillRect(665, y - 60, 30, 30)
      g.fillRect(610, y + 10, 60, 20)
    }
    g.fillStyle = 'rgba(255,255,255,0.9)'
    g.font = 'bold 44px sans-serif'
    g.fillText(label, 56, 660)
  }
  draw()
  const stream = c.captureStream(30)
  drawing.set(stream, window.setInterval(draw, 1000 / 30))
  return stream
}
const drawing = new Map<MediaStream, number>()
function stopDrawn(stream: MediaStream | undefined) {
  if (!stream) return
  clearInterval(drawing.get(stream))
  drawing.delete(stream)
  stream.getTracks().forEach((t) => t.stop())
}

function startMock(conv: string, pass: ChatVoicePass) {
  const others = (chatPeople(conv) ?? []).filter((p) => p.uuid !== chatMe())
  const screens = new Map<string, MediaStream>()
  for (const p of others) if (p.sharing) screens.set(p.uuid, drawnScreen('Alex_Builds is building', '#7c3aed'))
  // The first one has a camera on.
  if (others[0]) screens.set(`cam:${others[0].uuid}`, drawnScreen('', '#0e7490', true))
  mock = {
    timer: 0,
    screens,
    people: [{ uuid: chatMe(), me: true, speaking: false, mic: true, deaf: false, sharing: false, cam: false }, ...others.map((p, i) => ({ uuid: p.uuid, me: false, speaking: false, mic: true, deaf: false, sharing: p.sharing, cam: i === 0 }))]
  }
  mock.timer = window.setInterval(() => {
    if (!mock) return
    mock.people = mock.people.map((p) => ({ ...p, speaking: p.mic && Math.random() < (p.me ? 0.35 : 0.3) }))
    refresh()
  }, 900)
  set({ state: 'connected', screen: pass.screen, screensV: view.screensV + 1 })
  playJoin()
  refresh()
}

const chatMe = () => chatNow().me
const chatPeople = (conv: string) => chatNow().voice[conv]
