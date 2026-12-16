// Clips (beta, src-tauri/src/clips): a replay buffer while a game runs; the hotkey saves its last seconds as a clip.

export type ClipQuality = '720p' | '1080p' | '1440p' | 'source'
export type ClipTrigger = 'hotkey' | 'button' | 'kill' | 'death' | 'advancement' | 'trim' | ''

export interface ClipSettings {
  /** The whole feature (beta): off, nothing is recorded. */
  enabled: boolean
  /** Saves a clip while a game is in front, such as "F8"; "" for none. */
  key: string
  /** A clip's length in seconds: 15, 30, 60, 90 or 120. */
  seconds: number
  quality: ClipQuality
  fps: 30 | 60
  /** The game's own sound in clips. */
  audio: boolean
  /** Clips that save themselves (read from the game's chat, English messages). */
  auto: { kills: boolean; deaths: boolean; advancements: boolean }
  /** Where clips go; "" for Videos\ResinCraft Clips. */
  folder: string
}

export type ClipSettingsPatch = Partial<Omit<ClipSettings, 'auto'>> & { auto?: Partial<ClipSettings['auto']> }

export interface Clip {
  /** The file name without .mp4. */
  id: string
  /** Its full path. */
  file: string
  /** Where the page plays it from, and its thumbnail. */
  video: string
  thumb: string | null
  size: number
  title: string
  instanceId: string
  instanceName: string
  mcVersion: string
  loader: string
  /** The server's address, when it was made on one. */
  server: string
  username: string
  created: number
  durationMs: number
  width: number
  height: number
  trigger: ClipTrigger
}

export interface ClipsStatus {
  /** This PC can record (Windows 10 2004 and newer). */
  supported: boolean
  /** The game being recorded now. */
  recording: { instanceId: string; runId: string; since: number; bufferedMs: number } | null
  /** Clips being saved now. */
  saving: number
  folder: string
}

export type ClipsEvent =
  | { state: 'saving'; trigger: ClipTrigger }
  | { state: 'saved'; clip: Clip }
  | { state: 'failed'; error: { message: string; key?: string; params?: Record<string, unknown> } }
  | { state: 'removed'; id: string }

export interface ClipsApi {
  settings(): Promise<ClipSettings>
  setSettings(patch: ClipSettingsPatch): Promise<ClipSettings>
  status(): Promise<ClipsStatus>
  list(): Promise<Clip[]>
  /** Saves the last seconds of the game being recorded now. */
  save(): Promise<Clip>
  rename(id: string, title: string): Promise<Clip>
  /** To the Recycle Bin. */
  remove(id: string): Promise<void>
  /** Cuts to `fromMs`..`toMs` as a new clip, or in place of it (`replace`). */
  trim(id: string, fromMs: number, toMs: number, replace: boolean): Promise<Clip>
  reveal(id: string): Promise<void>
  openFolder(): Promise<void>
  /** A folder dialog; the settings with the new folder (unchanged when cancelled). */
  pickFolder(): Promise<ClipSettings>
  /** The Windows notification's texts in the UI language. */
  setStrings(strings: { saved: string; savedBody: string; failed: string }): Promise<void>
  onEvent(cb: (e: ClipsEvent) => void): () => void
  onStatus(cb: (s: ClipsStatus) => void): () => void
  onSettings(cb: (s: ClipSettings) => void): () => void
}
