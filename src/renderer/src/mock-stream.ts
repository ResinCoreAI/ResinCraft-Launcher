// Preview stand-in for streamer chat and alerts (src-tauri/src/stream): Twitch starts connected, YouTube connects with
// a fake Google page after a few seconds, and chat lines and alerts arrive every few seconds while Stream chat and
// alerts is on (Settings → Streaming), so the settings' preview and the panel (?stream) both move. Admin → Streaming's
// relay side is `mockStreamAdmin`.
import type { ResinApi, StreamEvent, StreamPlatform, StreamSettings, StreamStatus } from '@shared/types'
import { hookTikTok, mockTikTok } from './mock-tiktok'

type Cb<T> = (v: T) => void
const listeners = { event: new Set<Cb<StreamEvent>>(), status: new Set<Cb<StreamStatus>>(), settings: new Set<Cb<StreamSettings>>() }
const on =
  <T>(set: Set<Cb<T>>) =>
  (cb: Cb<T>) => {
    set.add(cb)
    return () => void set.delete(cb)
  }

let settings: StreamSettings = {
  // ?stream (the panel alone) shows chat at once.
  enabled: new URLSearchParams(location.search).has('stream'),
  twitch: { chat: true, follows: true, gifts: true, raids: true },
  youtube: { chat: true, follows: true, gifts: true, raids: false },
  tiktok: { chat: true, follows: true, gifts: true, raids: false },
  panel: { enabled: true, corner: 'top-right', width: 340, height: 420, opacity: 0.85, fontSize: 14, chat: true, alerts: true, key: 'Ctrl+Shift+L', showOnStream: false },
  obs: { enabled: false, port: 0, token: '' },
  extensions: { enabled: false, port: 0, key: '', commands: false }
}
const off = (available: boolean) => ({ available, connected: false, user: null, state: 'off' as const, error: null, quota: null, signedIn: false })
let status: StreamStatus = {
  twitch: { ...off(true), connected: true, user: 'Puirkle' },
  youtube: off(true),
  tiktok: off(true),
  obsUrl: null,
  obsError: null,
  extensionsUrl: null,
  extensionsError: null,
  followsGame: true,
  capture: 'windows',
  twitchSignIn: true
}
const recent: StreamEvent[] = []

function setStatus(next: Partial<StreamStatus>) {
  status = { ...status, ...next }
  const live = (p: 'twitch' | 'youtube') => (status[p].connected ? (settings.enabled ? 'live' : 'off') : 'off')
  status.twitch = { ...status.twitch, state: status.twitch.error ? 'error' : live('twitch') }
  status.youtube = { ...status.youtube, state: status.youtube.error ? 'error' : live('youtube'), quota: status.youtube.connected ? { used: 214, budget: 1800 } : null }
  if (!settings.enabled && status.tiktok.connected) status.tiktok = { ...status.tiktok, state: 'off' }
  status.obsUrl = settings.enabled && settings.obs.enabled ? `http://127.0.0.1:47620/stream/${settings.obs.token}` : null
  status.extensionsUrl = settings.enabled && settings.extensions.enabled ? 'ws://127.0.0.1:47621/events' : null
  listeners.status.forEach((cb) => cb(status))
}

function emit(e: StreamEvent, filtered = true) {
  if (filtered && e.kind !== 'custom' && e.kind !== 'goal') {
    const s = settings[e.platform]
    const group = e.kind === 'chat' ? 'chat' : ['follow', 'sub', 'resub', 'member', 'milestone', 'share'].includes(e.kind)
          ? 'follows'
          : ['raid', 'shoutout', 'hypetrain', 'hypetrainend', 'poll', 'prediction'].includes(e.kind)
            ? 'raids'
            : 'gifts'
    if (!s[group]) return
  }
  recent.push(e)
  if (recent.length > 60) recent.shift()
  listeners.event.forEach((cb) => cb(e))
}

const CHATTERS = [
  { user: 'SteveMines', color: '#7dd3fc' },
  { user: 'Alex_Builds', color: '#fca5a5' },
  { user: 'creeper_kid', color: '#86efac' },
  { user: 'RedstoneRita', color: '#fcd34d' },
  { user: 'Notchling', color: '#c4b5fd' }
]
const LINES = ['that castle is huge', 'what shaders are these?', 'gg', 'LUL the creeper', 'how many hours on this world?', 'first time here, hi!', 'build a moat next', 'which modpack is this?']
let n = 0
function tick() {
  if (!settings.enabled) return
  n++
  const at = Date.now()
  const id = `mock-${at}`
  const yt = status.youtube.connected && n % 3 === 0
  const who = CHATTERS[n % CHATTERS.length]
  emit({ id, platform: yt ? 'youtube' : 'twitch', kind: 'chat', user: who.user, color: yt ? undefined : who.color, text: LINES[n % LINES.length], at, badges: n % 5 === 0 ? ['moderator'] : undefined })
  if (n % 4 !== 0) return
  const alerts: Omit<StreamEvent, 'id' | 'at'>[] = [
    { platform: 'twitch', kind: 'follow', user: 'creeper_kid' },
    { platform: 'twitch', kind: 'resub', user: 'SteveMines', months: 7, tier: '1', text: 'still the comfiest stream' },
    { platform: 'twitch', kind: 'bits', user: 'RedstoneRita', count: 500, amount: '500', text: 'for the diamonds' },
    { platform: 'twitch', kind: 'giftsub', user: '', count: 5, tier: '1' },
    { platform: 'twitch', kind: 'raid', user: 'Notchling', count: 42 },
    { platform: 'youtube', kind: 'superchat', user: 'Alex_Builds', amount: '$5.00', text: 'love this build' }
  ]
  emit({ ...alerts[(n / 4) % alerts.length], id: `${id}-a`, at })
}
setInterval(tick, 3500)

hookTikTok({
  emit: (e) => emit(e),
  status: () => status,
  setTiktok: (p) => setStatus({ tiktok: { ...status.tiktok, ...p } })
})

function testEvents() {
  const at = Date.now()
  emit({ id: `test-${at}-c`, platform: 'twitch', kind: 'chat', user: 'ResinCraft', color: '#9ec5ff', text: 'Hello from ResinCraft! 👋', at, badges: ['moderator'] }, false)
  emit({ id: `test-${at}-r`, platform: 'twitch', kind: 'raid', user: 'ResinCraft', count: 42, at }, false)
  emit({ id: `test-${at}-f`, platform: 'twitch', kind: 'follow', user: 'ResinCraft', at }, false)
  if (!status.twitch.signedIn) return
  emit({ id: `test-${at}-p`, platform: 'twitch', kind: 'points', user: 'ResinCraft', amount: 'Hydrate!', count: 500, text: 'drink water', at }, false)
  emit({ id: `test-${at}-h`, platform: 'twitch', kind: 'hypetrain', user: '', count: 2, at }, false)
}

const wait = <T>(v: T, ms = 250) => new Promise<T>((r) => setTimeout(() => r(v), ms))

export function mockStream(): Pick<ResinApi, 'stream'> {
  return {
    stream: {
      settings: () => wait(settings, 50),
      setSettings: async (patch) => {
        settings = {
          ...settings,
          ...patch,
          twitch: { ...settings.twitch, ...patch.twitch },
          youtube: { ...settings.youtube, ...patch.youtube, raids: false },
          tiktok: { ...settings.tiktok, ...patch.tiktok, raids: false },
          panel: { ...settings.panel, ...patch.panel },
          obs: { ...settings.obs, ...patch.obs },
          extensions: { ...settings.extensions, ...patch.extensions }
        }
        if (settings.obs.enabled && !settings.obs.token) settings.obs.token = Math.random().toString(16).slice(2).padEnd(32, '7')
        if (settings.extensions.enabled && !settings.extensions.key) settings.extensions.key = Math.random().toString(16).slice(2).padEnd(64, '5')
        listeners.settings.forEach((cb) => cb(settings))
        setStatus({})
        return settings
      },
      status: () => wait((setStatus({}), status), 50),
      recent: () => wait([...recent], 50),
      connectTwitch: async () => {
        setTimeout(() => setStatus({ twitch: { ...status.twitch, connected: true, signedIn: true, user: 'Puirkle', error: null } }), 6000)
        return wait({ userCode: 'WDJB-MJHT', verificationUri: 'https://www.twitch.tv/activate?device-code=WDJBMJHT', expiresIn: 1800 })
      },
      connectTwitchChannel: async (name: string) => {
        const login = name.trim().replace(/[?#].*$/, '').split('/').filter(Boolean).pop()?.replace(/^@/, '').toLowerCase() ?? ''
        if (!/^[a-z0-9_]{3,25}$/.test(login)) throw new Error('stream.err.twitchChannel')
        setStatus({ twitch: { ...status.twitch, connected: true, signedIn: false, user: login, error: null } })
        return wait(status)
      },
      connectYoutube: async () => {
        setTimeout(() => setStatus({ youtube: { ...status.youtube, connected: true, user: 'Puirkle Plays', error: null } }), 5000)
        return wait({ url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=preview' })
      },
      cancelConnect: async () => {},
      disconnect: async (p: StreamPlatform) => {
        if (p === 'tiktok') await tiktok.setSettings({ username: '' })
        setStatus({ [p]: { ...status[p], connected: false, signedIn: false, user: null, error: null, state: 'off' } })
        return status
      },
      test: async () => testEvents(),
      extensionsReset: async () => {
        settings = { ...settings, extensions: { ...settings.extensions, key: Math.random().toString(16).slice(2).padEnd(64, '9') } }
        return wait(settings)
      },
      extensionsTest: async () => {},
      obsReset: async () => {
        settings = { ...settings, obs: { ...settings.obs, token: Math.random().toString(16).slice(2).padEnd(32, '3') } }
        setStatus({})
        return status
      },
      setStrings: async () => {},
      onEvent: on(listeners.event),
      onStatus: on(listeners.status),
      onSettings: on(listeners.settings),
      tiktok
    }
  }
}

const tiktok = mockTikTok()

/** Admin → Streaming (`/api/stream-admin…` over adminCall), as the relay's stream.rs answers. */
const admin = {
  configured: true,
  settings: { perUserPolls: 1800, minIntervalSecs: 8, dailyQuota: 10000, unitsPerPoll: 5, unitsPerLookup: 100 },
  streamers: [
    { uuid: '8667ba71b85a4004af54457a9734eed7', name: 'Puirkle', channel: 'Puirkle Plays', connectedAt: 1765400000, polls: 214, lookups: 3, units: 1370, lastAt: Math.floor(Date.now() / 1000) - 40 },
    { uuid: '1f2e3d4c5b6a49788796a5b4c3d2e1f0', name: 'SteveMines', channel: 'Steve Mines', connectedAt: 1765300000, polls: 611, lookups: 1, units: 3155, lastAt: Math.floor(Date.now() / 1000) - 7200 },
    { uuid: '2a3b4c5d6e7f40818293a4b5c6d7e8f9', name: 'Alex_Builds', channel: 'Alex Builds', connectedAt: 1765200000, polls: 0, lookups: 0, units: 0, lastAt: null }
  ]
}
export function mockStreamAdmin(method: string, path: string, b: Record<string, unknown>): unknown {
  if (method === 'POST' && path === '/api/stream-admin/settings') {
    admin.settings = { ...admin.settings, ...(b as Partial<typeof admin.settings>) }
  }
  const used = admin.streamers.reduce((n, s) => n + s.units, 0)
  return { ...admin, day: new Date().toISOString().slice(0, 10), used, quota: admin.settings.dailyQuota }
}
