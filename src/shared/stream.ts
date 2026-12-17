// Streamer chat and alerts (src-tauri/src/stream): Settings → Streaming, the panel over the game
// (pages/StreamPanel.tsx) and the OBS browser source. Errors and status errors are `stream.err.<code>` keys.

export type StreamPlatform = 'twitch' | 'youtube' | 'tiktok'
export type StreamCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
/** Which settings switch an event kind belongs to. */
export type StreamGroup = 'chat' | 'follows' | 'gifts' | 'raids'
export type StreamKind =
  | 'chat'
  | 'follow'
  | 'sub'
  | 'resub'
  | 'giftsub'
  | 'member'
  | 'milestone'
  | 'bits'
  | 'superchat'
  | 'supersticker'
  | 'gift'
  | 'raid'
  /** Twitch, signed in: a channel point reward (its title is `amount`, its cost `count`, what the viewer typed `text`). */
  | 'points'
  /** Twitch, signed in: a hype train started or ended at level `count`. */
  | 'hypetrain'
  | 'hypetrainend'
  /** Twitch, signed in: a poll or prediction started; its title is `amount`. */
  | 'poll'
  | 'prediction'
  /** Twitch, signed in: a charity donation of `amount` ("100.00 USD") to `text`. */
  | 'charity'
  /** Twitch, signed in: another channel shouted this one out to `count` viewers. */
  | 'shoutout'
  /** TikTok. */
  | 'share'
  /** A TikTok action's own alert: its words are `text`. */
  | 'custom'
  /** A TikTok goal reached: its name is `text`. */
  | 'goal'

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
  /** The event feed for the streamer's own extension programs (stream/extensions.rs). */
  extensions: { enabled: boolean; port: number; key: string; commands: boolean }
}

/** Any part of the settings; the engine merges it in. */
export type StreamSettingsPatch = {
  enabled?: boolean
  twitch?: Partial<StreamShows>
  youtube?: Partial<StreamShows>
  tiktok?: Partial<StreamShows>
  panel?: Partial<StreamPanelSettings>
  obs?: Partial<Pick<StreamSettings['obs'], 'enabled' | 'port'>>
  extensions?: Partial<Pick<StreamSettings['extensions'], 'enabled' | 'port' | 'commands'>>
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
  /** As the platform shows it: "$5.00", "500"; a TikTok gift's name. */
  amount?: string
  /** Gifted subs or memberships, bits, raiders, a TikTok gift's count. */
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
  /** TikTok's "check": its page wants a check or a sign-in the streamer has to do (Show TikTok's page). */
  state: 'off' | 'connecting' | 'live' | 'waiting' | 'quota' | 'error' | 'check'
  /** A `stream.err.<code>` key, or the platform's own words. */
  error: string | null
  /** YouTube: polls this account used today, of its budget. */
  quota: { used: number; budget: number } | null
  /** Signed in with the platform's own sign-in (Twitch: not just a channel name). */
  signedIn: boolean
}

export interface StreamStatus {
  twitch: StreamPlatformStatus
  youtube: StreamPlatformStatus
  tiktok: StreamPlatformStatus
  /** The OBS page's address while it's served. */
  obsUrl: string | null
  obsError: string | null
  /** The extensions' feed address while it's served (without the key). */
  extensionsUrl: string | null
  extensionsError: string | null
  /** The panel follows the game's window (Windows); elsewhere it sits on the main monitor. */
  followsGame: boolean
  /** How "Show on stream" off hides the panel: Windows' or macOS' capture exclusion, or not at all (Linux). */
  capture: 'windows' | 'macos' | 'none'
  /** This build has a Twitch app id: Twitch sign-in (follows, channel points, hype trains…) is offered. */
  twitchSignIn: boolean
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
  /** Twitch chat by channel name ("@name", a twitch.tv link): read with no sign-in. */
  connectTwitchChannel(name: string): Promise<StreamStatus>
  /** Opens Google's sign-in (through ResinCraft Relay) in the browser; the account arrives as a status change. */
  connectYoutube(): Promise<{ url: string }>
  cancelConnect(): Promise<void>
  disconnect(platform: StreamPlatform): Promise<StreamStatus>
  /** A chat line and two alerts, to see where the panel sits. */
  test(): Promise<void>
  /** A new OBS page address (the old one stops working). */
  obsReset(): Promise<StreamStatus>
  /** A new key for the extensions' feed; the old one stops working. */
  extensionsReset(): Promise<StreamSettings>
  /** One of each event, marked test, to the extensions listening. */
  extensionsTest(): Promise<void>
  /** The alert strings in the UI language, for the OBS page: `{ lang, messages: { key: Msg } }`. */
  setStrings(strings: { lang: string; messages: Record<string, unknown> }): Promise<void>
  onEvent(cb: (e: StreamEvent) => void): () => void
  onStatus(cb: (s: StreamStatus) => void): () => void
  onSettings(cb: (s: StreamSettings) => void): () => void
  /** TikTok LIVE (beta) and TikTok actions. */
  tiktok: TikTokApi
}

// ---------- TikTok actions (src-tauri/src/stream/tiktok) ----------

export type TikTokMatch = 'contains' | 'starts' | 'exact'
export type TikTokWho = 'anyone' | 'followers' | 'subscribers' | 'moderators'
export type TikTokCounts = 'likes' | 'coins' | 'gifts' | 'follows' | 'shares' | 'subscribes' | 'nothing'

/** Which events a rule takes. */
export type TikTokTrigger =
  /** `gift` "" is any gift; `minCoins` is the event's whole value (coins × count). */
  | { type: 'gift'; gift: string; minCount: number; minCoins: number }
  /** Every `every` likes (the rest carries over). */
  | { type: 'likes'; every: number }
  | { type: 'follow' }
  | { type: 'share' }
  | { type: 'subscribe' }
  | { type: 'join' }
  /** `text` "" is any message. */
  | { type: 'chat'; mode: TikTokMatch; text: string }
  | { type: 'goal'; goal: string }
export type TikTokTriggerType = TikTokTrigger['type']

/** One thing a rule does. Text takes placeholders: {user} {nickname} {message} {gift} {count} {coins} {total} {likes}. */
export type TikTokAction =
  | { type: 'command'; command: string }
  | { type: 'summon'; mob: string; count: number }
  | { type: 'give'; item: string; count: number }
  | { type: 'effect'; effect: string; seconds: number; level: number }
  | { type: 'weather'; weather: 'clear' | 'rain' | 'thunder' }
  | { type: 'time'; time: 'day' | 'noon' | 'night' | 'midnight' }
  | { type: 'sound'; sound: string }
  | { type: 'title'; title: string; subtitle: string }
  | { type: 'message'; text: string }
  | { type: 'particle'; particle: string }
  | { type: 'alert'; text: string }
  | { type: 'goal'; goal: string; add: number }
  | { type: 'wait'; seconds: number }
export type TikTokActionType = TikTokAction['type']

export interface TikTokRule {
  id: string
  name: string
  enabled: boolean
  trigger: TikTokTrigger
  who: TikTokWho
  /** Seconds before the rule runs again. */
  cooldown: number
  /** Seconds before the same viewer can set it off again. */
  userCooldown: number
  /** Once per gift in a combo / per `every` likes, at most `maxRepeats`. */
  repeat: boolean
  maxRepeats: number
  actions: TikTokAction[]
}

export interface TikTokGoal {
  id: string
  name: string
  counts: TikTokCounts
  target: number
  /** Starts over when reached. */
  again: boolean
  /** On the panel and the OBS page. */
  show: boolean
}

export interface TikTokSettings {
  /** The @username, lowercase without the @; "" when not connected. */
  username: string
  actions: boolean
  paused: boolean
  /** "off" | "game" | "server:<id>" */
  target: string
  /** The Minecraft name commands run as; "" for the account the game runs with. */
  player: string
  perMinute: number
  queue: number
  allow: string[]
  pauseKey: string
  rules: TikTokRule[]
  goals: TikTokGoal[]
}

export type TikTokSettingsPatch = Partial<TikTokSettings>

export interface TikTokGoalView {
  id: string
  name: string
  value: number
  target: number
  show: boolean
}

export interface TikTokLog {
  at: number
  kind: 'ran' | 'failed' | 'blocked' | 'cooldown' | 'userCooldown' | 'dropped' | 'paused' | 'resumed' | 'cleared'
  rule: string
  by: string
  /** A failure's reason ("no-world", "no-game", "server-off", "no-target"), a blocked command, a count cleared. */
  detail: string
  count: number
}

export interface TikTokTarget {
  /** "game" | "server:<id>" */
  id: string
  name: string
  running: boolean
}

/** A mock TikTok event (Settings' test buttons): the same shape the page sends. */
export interface TikTokMockEvent {
  type: 'chat' | 'gift' | 'like' | 'follow' | 'share' | 'subscribe' | 'join'
  user: string
  nickname?: string
  text?: string
  gift?: string
  count?: number
  coins?: number
  follower?: boolean
  subscriber?: boolean
  moderator?: boolean
}

export interface TikTokApi {
  settings(): Promise<TikTokSettings>
  setSettings(patch: TikTokSettingsPatch): Promise<TikTokSettings>
  /** Connects @username (a link works too); errors are stream.err keys. */
  connect(username: string): Promise<StreamStatus>
  /** Brings TikTok's page on screen (a check, a sign-in) or back off-screen. */
  showPage(on: boolean): Promise<boolean>
  mock(e: TikTokMockEvent): Promise<void>
  /** Runs a rule (saved or not) once with a made-up event that fits it. */
  testRule(rule: TikTokRule): Promise<void>
  log(): Promise<TikTokLog[]>
  goals(): Promise<TikTokGoalView[]>
  resetGoal(id: string): Promise<TikTokGoalView[]>
  clearQueue(): Promise<void>
  pause(on: boolean): Promise<TikTokSettings>
  targets(): Promise<TikTokTarget[]>
  queue(): Promise<number>
  onSettings(cb: (s: TikTokSettings) => void): () => void
  onLog(cb: (l: TikTokLog) => void): () => void
  onGoals(cb: (g: TikTokGoalView[]) => void): () => void
  onQueue(cb: (n: number) => void): () => void
}
