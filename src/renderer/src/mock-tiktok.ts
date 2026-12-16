// Preview stand-in for TikTok LIVE and TikTok actions (src-tauri/src/stream/tiktok). Connecting any @username works
// after a moment; mock events (Settings → Streaming → TikTok actions → Try it) go through a small copy of the engine's
// rules (rules.rs: matching, repeats, cooldowns, the allow-list, goals), and "ran" lines show the commands a game would
// get. The real engine is the one that counts; this only lets the editor be tried in a browser.
import type { StreamEvent, StreamStatus, TikTokAction, TikTokApi, TikTokGoalView, TikTokLog, TikTokMockEvent, TikTokRule, TikTokSettings, TikTokTarget } from '@shared/types'

type Cb<T> = (v: T) => void
const on =
  <T>(set: Set<Cb<T>>) =>
  (cb: Cb<T>) => {
    set.add(cb)
    return () => void set.delete(cb)
  }
const listeners = { settings: new Set<Cb<TikTokSettings>>(), log: new Set<Cb<TikTokLog>>(), goals: new Set<Cb<TikTokGoalView[]>>(), queue: new Set<Cb<number>>() }

const ALLOW = ['summon', 'give', 'effect', 'weather', 'time', 'playsound', 'title', 'tellraw', 'say', 'particle', 'xp', 'experience']
const NEVER = ['op', 'deop', 'stop', 'ban', 'ban-ip', 'pardon', 'kick', 'whitelist', 'reload', 'datapack', 'save-off', 'debug']

let settings: TikTokSettings = {
  username: '',
  actions: true,
  paused: false,
  target: 'game',
  player: '',
  perMinute: 30,
  queue: 50,
  allow: [...ALLOW],
  pauseKey: 'Ctrl+Shift+K',
  rules: [
    {
      id: 'rose',
      name: 'Rose → zombie',
      enabled: true,
      trigger: { type: 'gift', gift: 'Rose', minCount: 0, minCoins: 0 },
      who: 'anyone',
      cooldown: 0,
      userCooldown: 0,
      repeat: true,
      maxRepeats: 10,
      actions: [
        { type: 'summon', mob: 'zombie', count: 1 },
        { type: 'alert', text: '{nickname} sent {count} × Rose: zombies!' }
      ]
    },
    {
      id: 'likes',
      name: 'Every 100 likes → night',
      enabled: true,
      trigger: { type: 'likes', every: 100 },
      who: 'anyone',
      cooldown: 3,
      userCooldown: 0,
      repeat: false,
      maxRepeats: 10,
      actions: [{ type: 'time', time: 'night' }]
    }
  ],
  goals: [{ id: 'likegoal', name: 'Like goal', counts: 'likes', target: 1000, again: true, show: true }]
}
const log: TikTokLog[] = []
const goals: Record<string, number> = {}
const lastRule: Record<string, number> = {}
const likes: Record<string, number> = {}

let streamHooks: { emit: (e: StreamEvent) => void; status: () => StreamStatus; setTiktok: (p: Partial<StreamStatus['tiktok']>) => void } | null = null
/** mock-stream.ts hands over its event and status plumbing. */
export function hookTikTok(h: typeof streamHooks) {
  streamHooks = h
}

const push = (l: Omit<TikTokLog, 'at' | 'rule' | 'by' | 'detail' | 'count'> & Partial<TikTokLog>) => {
  const full: TikTokLog = { at: Date.now(), rule: '', by: '', detail: '', count: 0, ...l }
  log.push(full)
  if (log.length > 150) log.shift()
  listeners.log.forEach((cb) => cb(full))
}
const goalsView = (): TikTokGoalView[] => settings.goals.map((g) => ({ id: g.id, name: g.name, value: goals[g.id] ?? 0, target: g.target, show: g.show }))
const goalsChanged = () => listeners.goals.forEach((cb) => cb(goalsView()))

const clean = (s: string, max: number) => [...s].filter((c) => !/["'\\§@{}[\]\p{Cc}]/u.test(c)).slice(0, max).join('').trim()
const name = (s: string) => s.replace(/[^A-Za-z0-9_]/g, '').slice(0, 24) || 'viewer'
const fill = (t: string, e: TikTokMockEvent, cmd: boolean) =>
  t.replace(/\{(\w+)\}/g, (all, k: string) => {
    const v: Record<string, string> = {
      user: cmd ? name(e.user) : e.user,
      nickname: cmd ? clean(e.nickname ?? e.user, 40) : (e.nickname ?? e.user),
      message: cmd ? clean(e.text ?? '', 100) : (e.text ?? ''),
      gift: e.gift ?? '',
      count: String(e.count ?? 1),
      coins: String(e.coins ?? 0),
      total: String((e.coins ?? 0) * (e.count ?? 1)),
      likes: e.type === 'like' ? String(e.count ?? 1) : '0'
    }
    return k in v ? v[k] : all
  })
const text = (t: string) => JSON.stringify({ text: t })
function commands(a: TikTokAction, e: TikTokMockEvent): string[] {
  const n = (c: number) => Math.min(20, Math.max(1, c))
  switch (a.type) {
    case 'command':
      return [fill(a.command, e, true)]
    case 'summon':
      return Array(n(a.count)).fill(`summon ${a.mob} ~ ~1 ~`)
    case 'give':
      return [`give @s ${a.item} ${n(a.count)}`]
    case 'effect':
      return [`effect give @s ${a.effect} ${a.seconds} ${a.level - 1}`]
    case 'weather':
      return [`weather ${a.weather}`]
    case 'time':
      return [`time set ${a.time}`]
    case 'sound':
      return [`playsound ${a.sound} master @s ~ ~ ~ 1 1`]
    case 'title':
      return [...(a.subtitle ? [`title @s subtitle ${text(fill(a.subtitle, e, true))}`] : []), `title @s title ${text(fill(a.title, e, true))}`]
    case 'message':
      return [`tellraw @a ${text(fill(a.text, e, true))}`]
    case 'particle':
      return [`particle ${a.particle} ~ ~1 ~ 0.5 0.5 0.5 0.1 40`]
    default:
      return []
  }
}
const allowed = (c: string) => {
  let r = c.trim().replace(/^\//, '').split(/\s+/)[0].toLowerCase().replace(/^minecraft:/, '')
  if (r === 'execute') {
    const m = / run (.*)$/.exec(c)
    if (!m) return 'ok'
    r = m[1].split(/\s+/)[0].toLowerCase()
  }
  return NEVER.includes(r) ? 'Never' : settings.allow.includes(r) ? 'ok' : 'NotAllowed'
}

function times(r: TikTokRule, e: TikTokMockEvent): number {
  const cap = (n: number) => (r.repeat ? Math.min(n, r.maxRepeats) : n > 0 ? 1 : 0)
  const t = r.trigger
  if (t.type === 'gift' && e.type === 'gift') {
    const ok = (!t.gift.trim() || t.gift.trim().toLowerCase() === (e.gift ?? '').toLowerCase()) && (e.count ?? 1) >= t.minCount && (e.coins ?? 0) * (e.count ?? 1) >= t.minCoins
    return ok ? cap(e.count ?? 1) : 0
  }
  if (t.type === 'likes' && e.type === 'like') {
    likes[r.id] = (likes[r.id] ?? 0) + (e.count ?? 1)
    const n = Math.floor(likes[r.id] / Math.max(1, t.every))
    likes[r.id] %= Math.max(1, t.every)
    return cap(n)
  }
  if (t.type === 'chat' && e.type === 'chat') {
    const want = t.text.trim().toLowerCase()
    const got = (e.text ?? '').trim().toLowerCase()
    return !want || (t.mode === 'exact' ? got === want : t.mode === 'starts' ? got.startsWith(want) : got.includes(want)) ? 1 : 0
  }
  return t.type === e.type ? 1 : 0
}

const whoOk = (r: TikTokRule, e: TikTokMockEvent) =>
  r.who === 'anyone' || (r.who === 'followers' && (e.follower || e.subscriber || e.moderator)) || (r.who === 'subscribers' && e.subscriber) || (r.who === 'moderators' && e.moderator)

let alertN = 0
const alert = (t: string, kind: 'custom' | 'goal') => streamHooks?.emit({ id: `tt-alert-${Date.now()}-${alertN++}`, platform: 'tiktok', kind, user: '', text: t, at: Date.now() })

function run(r: TikTokRule, e: TikTokMockEvent, n: number) {
  if (!settings.actions) return
  if (settings.paused) return push({ kind: 'paused', rule: r.name, by: e.nickname ?? e.user })
  const sent: string[] = []
  for (let i = 0; i < n; i++)
    for (const a of r.actions) {
      if (a.type === 'alert' && i === 0) alert(fill(a.text, e, false), 'custom') // once a run, like rules.rs
      if (a.type === 'goal') addGoal(a.goal, a.add, e, false)
      for (const c of commands(a, e)) {
        const why = allowed(c)
        if (why !== 'ok') push({ kind: 'blocked', rule: r.name, by: e.nickname ?? e.user, detail: `${why}: ${c}` })
        else sent.push(c)
      }
    }
  if (sent.length && settings.target === 'off') return push({ kind: 'failed', rule: r.name, by: e.nickname ?? e.user, detail: 'no-target' })
  push({ kind: 'ran', rule: r.name, by: e.nickname ?? e.user, count: sent.length, detail: sent.slice(0, 3).join(' · ') + (sent.length > 3 ? ` · +${sent.length - 3}` : '') })
}

function addGoal(id: string, add: number, e: TikTokMockEvent, fromRule = true) {
  const g = settings.goals.find((x) => x.id === id)
  if (!g) return
  const before = goals[id] ?? 0
  if (!g.again && before >= g.target) return
  let v = before + add
  if (v >= g.target) {
    v = g.again ? v % g.target : g.target
    alert(g.name, 'goal')
    for (const r of settings.rules.filter((x) => x.enabled && x.trigger.type === 'goal' && x.trigger.goal === id)) run({ ...r, actions: r.actions.filter((a) => a.type !== 'goal') }, e, 1)
  }
  goals[id] = v
  goalsChanged()
  void fromRule
}

function incoming(e: TikTokMockEvent) {
  const at = Date.now()
  const nick = e.nickname ?? e.user
  const base = { id: `tt-${at}-${Math.random().toString(16).slice(2, 8)}`, platform: 'tiktok' as const, user: nick, at }
  if (e.type === 'chat') streamHooks?.emit({ ...base, kind: 'chat', text: e.text })
  if (e.type === 'gift') streamHooks?.emit({ ...base, kind: 'gift', amount: e.gift, count: e.count ?? 1 })
  if (e.type === 'follow' || e.type === 'share') streamHooks?.emit({ ...base, kind: e.type })
  if (e.type === 'subscribe') streamHooks?.emit({ ...base, kind: 'sub' })
  for (const r of settings.rules.filter((x) => x.enabled && x.trigger.type !== 'goal')) {
    const n = times(r, e)
    if (!n || !whoOk(r, e)) continue
    if (lastRule[r.id] && at - lastRule[r.id] < r.cooldown * 1000) {
      push({ kind: 'cooldown', rule: r.name })
      continue
    }
    lastRule[r.id] = at
    run(r, e, n)
  }
  for (const g of settings.goals) {
    const add =
      (g.counts === 'likes' && e.type === 'like') || (g.counts === 'gifts' && e.type === 'gift')
        ? (e.count ?? 1)
        : g.counts === 'coins' && e.type === 'gift'
          ? (e.coins ?? 0) * (e.count ?? 1)
          : (g.counts === 'follows' && e.type === 'follow') || (g.counts === 'shares' && e.type === 'share') || (g.counts === 'subscribes' && e.type === 'subscribe')
            ? 1
            : 0
    if (add) addGoal(g.id, add, e)
  }
}

const wait = <T>(v: T, ms = 120) => new Promise<T>((r) => setTimeout(() => r(v), ms))
const setAll = (next: TikTokSettings) => {
  settings = next
  listeners.settings.forEach((cb) => cb(settings))
}

export function mockTikTok(): TikTokApi {
  return {
    settings: () => wait(settings, 40),
    setSettings: async (patch) => {
      const rules = (patch.rules ?? settings.rules).map((r) => ({ ...r, id: r.id || Math.random().toString(16).slice(2, 14) }))
      const goalsNext = (patch.goals ?? settings.goals).map((g) => ({ ...g, id: g.id || Math.random().toString(16).slice(2, 14), target: Math.max(1, g.target) }))
      const allow = (patch.allow ?? settings.allow).map((a) => a.trim().replace(/^\//, '').toLowerCase()).filter((a, i, all) => a && !NEVER.includes(a) && all.indexOf(a) === i)
      setAll({ ...settings, ...patch, rules, goals: goalsNext, allow })
      goalsChanged()
      return wait(settings, 40)
    },
    connect: async (username) => {
      const u = username.trim().replace(/^.*tiktok\.com\/@/, '').replace(/^@/, '').split(/[/?#]/)[0].toLowerCase()
      if (!/^[a-z0-9_.]{2,24}$/.test(u)) throw new Error('stream.err.tiktokName')
      setAll({ ...settings, username: u })
      streamHooks?.setTiktok({ connected: true, user: `@${u}`, state: 'connecting', error: null })
      setTimeout(() => streamHooks?.setTiktok({ state: 'live' }), 2500)
      return wait(streamHooks!.status())
    },
    showPage: async (v) => wait(v),
    mock: async (e) => incoming(e),
    testRule: async (r) => {
      const t = r.trigger
      const e: TikTokMockEvent =
        t.type === 'gift'
          ? { type: 'gift', user: 'resincraft', nickname: 'ResinCraft', gift: t.gift || 'Rose', count: Math.max(1, t.minCount), coins: 1 }
          : t.type === 'likes'
            ? { type: 'like', user: 'resincraft', nickname: 'ResinCraft', count: t.every }
            : t.type === 'chat'
              ? { type: 'chat', user: 'resincraft', nickname: 'ResinCraft', text: t.text || 'hello' }
              : { type: t.type === 'goal' ? 'follow' : t.type, user: 'resincraft', nickname: 'ResinCraft' }
      run({ ...r, name: r.name || 'Test' }, e, t.type === 'gift' && r.repeat ? Math.min(e.count ?? 1, r.maxRepeats) : 1)
    },
    log: () => wait([...log], 40),
    goals: () => wait(goalsView(), 40),
    resetGoal: async (id) => {
      delete goals[id]
      goalsChanged()
      return goalsView()
    },
    clearQueue: async () => {},
    pause: async (v) => {
      setAll({ ...settings, paused: v })
      push({ kind: v ? 'paused' : 'resumed' })
      return settings
    },
    targets: (): Promise<TikTokTarget[]> =>
      wait([
        { id: 'game', name: '', running: true },
        { id: 'server:survival', name: 'Survival with friends', running: true },
        { id: 'server:creative', name: 'Creative build', running: false }
      ]),
    queue: () => wait(0, 20),
    onSettings: on(listeners.settings),
    onLog: on(listeners.log),
    onGoals: on(listeners.goals),
    onQueue: on(listeners.queue)
  }
}
