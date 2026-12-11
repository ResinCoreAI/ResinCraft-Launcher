// Streamer chat and alerts (src-tauri/src/stream): Settings → Streaming, the panel over the game
// (pages/StreamPanel.tsx) and the OBS browser source. Errors and status errors are `stream.err.<code>` keys.

export type StreamPlatform = 'twitch' | 'youtube' | 'tiktok'
export type StreamCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
/** Which settings switch an event kind belongs to. */
export type StreamGroup = 'chat' | 'follows' | 'gifts' | 'raids'
export type StreamKind = 'chat' | 'follow' | 'sub' | 'resub' | 'giftsub' | 'member' | 'milestone' | 'bits' | 'superchat' | 'supersticker' | 'gift' | 'raid'

/** Which of a platform's events show. */
export interface StreamShows {
  chat: boolean
  /** Follows, subs and resubs, YouTube members and milestones. */
  follows: boolean
  /** Gifted subs and memberships, bits, Super Chats and Super Stickers, TikTok gifts. */
  gifts: boolean
  /** Twitch only (YouTube has none in its API). */
  raids: boolean
}

export interface StreamPanelSettings {
  enabled: boolean
  corner: StreamCorner
  /** CSS pixels, scaled with the game's monitor. */
  width: number
  height: number
  /** 0.2–1: the panel's background. */
  opacity: number
  fontSize: number
  chat: boolean
  alerts: boolean
  /** Shows or hides the panel while the game is in front, such as "Ctrl+Shift+L"; "" for none. */
  key: string
  /** Captures (OBS) see the panel; off, Windows and macOS keep it out of them. */
  showOnStream: boolean
}

export interface StreamSettings {
  /** The whole feature: off, nothing connects and nothing shows. */
  enabled: boolean
  twitch: StreamShows
  youtube: StreamShows
  tiktok: StreamShows
  panel: StreamPanelSettings
  obs: { enabled: boolean; port: number; token: string }
}

/** Any part of the settings; the engine merges it in. */
export type StreamSettingsPatch = {
  enabled?: boolean
  twitch?: Partial<StreamShows>
  youtube?: Partial<StreamShows>
  tiktok?: Partial<StreamShows>
  panel?: Partial<StreamPanelSettings>
  obs?: Partial<Pick<StreamSettings['obs'], 'enabled' | 'port'>>
}

/** One chat line or alert, the same for every platform. */
export interface StreamEvent {
  id: string
  platform: StreamPlatform
  kind: StreamKind
  /** "" for an anonymous gift or cheer. */
  user: string
  color?: string
  text?: string
  /** As the platform shows it: "$5.00", "500". */
  amount?: string
  /** Gifted subs or memberships, bits, raiders. */
  count?: number
  /** A resub's or milestone's months. */
  months?: number
  /** Twitch's tier ("1", "2", "3", "prime") or YouTube's membership level name. */
  tier?: string
  badges?: ('broadcaster' | 'moderator' | 'vip' | 'subscriber' | 'member')[]
  /** Unix milliseconds. */
  at: number
  /** From before the connection: chat only, no pop-up. */
  backlog?: boolean
}

export interface StreamPlatformStatus {
  /** This build can connect it (Twitch: a client id; YouTube: a relay; TikTok: not yet). */
  available: boolean
  connected: boolean
  user: string | null
  state: 'off' | 'connecting' | 'live' | 'waiting' | 'quota' | 'error'
  /** A `stream.err.<code>` key, or the platform's own words. */
  error: string | null
  /** YouTube: polls this account used today, of its budget. */
  quota: { used: number; budget: number } | null
}

export interface StreamStatus {
  twitch: StreamPlatformStatus
  youtube: StreamPlatformStatus
  tiktok: StreamPlatformStatus
  /** The OBS page's address while it's served. */
  obsUrl: string | null
  obsError: string | null
  /** The panel follows the game's window (Windows); elsewhere it sits on the main monitor. */
  followsGame: boolean
  /** How "Show on stream" off hides the panel: Windows' or macOS' capture exclusion, or not at all (Linux). */
  capture: 'windows' | 'macos' | 'none'
}

export interface TwitchDeviceCode {
  userCode: string
  /** Twitch's activation page with the code filled in. */
  verificationUri: string
  expiresIn: number
}

export interface StreamApi {
  settings(): Promise<StreamSettings>
  setSettings(patch: StreamSettingsPatch): Promise<StreamSettings>
  status(): Promise<StreamStatus>
  /** The last events, for a panel that opens later. */
  recent(): Promise<StreamEvent[]>
  /** Starts Twitch's device-code sign-in; the account arrives as a status change. */
  connectTwitch(): Promise<TwitchDeviceCode>
  /** Opens Google's sign-in (through ResinCraft Relay) in the browser; the account arrives as a status change. */
  connectYoutube(): Promise<{ url: string }>
  cancelConnect(): Promise<void>
  disconnect(platform: StreamPlatform): Promise<StreamStatus>
  /** A chat line and two alerts, to see where the panel sits. */
  test(): Promise<void>
  /** A new OBS page address (the old one stops working). */
  obsReset(): Promise<StreamStatus>
  /** The alert strings in the UI language, for the OBS page: `{ lang, messages: { key: Msg } }`. */
  setStrings(strings: { lang: string; messages: Record<string, unknown> }): Promise<void>
  onEvent(cb: (e: StreamEvent) => void): () => void
  onStatus(cb: (s: StreamStatus) => void): () => void
  onSettings(cb: (s: StreamSettings) => void): () => void
}
