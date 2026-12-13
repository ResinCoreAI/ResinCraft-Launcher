// FreeMcHosting in the browser preview, like the engine's own stand-in (fmch/mock.rs): open the Servers page with
// ?fmch (or ?fmch=banned, ?fmch=token, ?fmch=down, ?fmch=offline for an account that isn't a Microsoft one,
// ?fmch=sendfail for a mod install that fails while sending, ?fmch=relay for linking as through ResinCraft Relay,
// ?fmch=unavailable for a relay without FMCH, ?fmch=nooptions for FMCH's create options that can't be read,
// ?fmch=allfeatures for a relay where FMCH offers start/stop and the console, ?fmch=linked for an account linked from the
// start with a few servers, ?fmch=price for create options that say what a server costs, ?fmch=low for that with too few
// credits; several go together with commas, e.g. ?fmch=linked,allfeatures). Like FMCH's partner API today, start/stop,
// the console, the earn link and accounts made for players are off, and each account has a server made on FMCH's
// dashboard that can't be deleted here. Pretend data only; nothing is sent anywhere.
import type { AddonSource, FmchAccount, FmchAddon, FmchConsoleLine, FmchCreateOptions, FmchFeatures, FmchJob, FmchPlan, FmchPlanFile, FmchServer, ResinApi } from '@shared/types'

interface Item {
  id: string
  title: string
  description: string
  author: string
  downloads: number
  source: AddonSource
  version: string
  size: number
  needs?: string[]
  clientOnly?: boolean
}

// A few real server mods and plugins, for the look of it; versions and sizes are rough.
const CATALOG: Record<'mods' | 'plugins', Item[]> = {
  mods: [
    { id: 'lithium', title: 'Lithium', description: 'Makes the server faster without changing how the game plays.', author: 'CaffeineMC', downloads: 48_000_000, source: 'modrinth', version: '0.15.0', size: 720_000, needs: ['fabric-api'] },
    { id: 'ferrite-core', title: 'FerriteCore', description: 'Uses less memory.', author: 'malte0811', downloads: 52_000_000, source: 'modrinth', version: '7.0.2', size: 120_000 },
    { id: 'chunky', title: 'Chunky', description: 'Pre-generates the world so players load it faster.', author: 'pop4959', downloads: 9_800_000, source: 'modrinth', version: '1.4.16', size: 380_000, needs: ['fabric-api'] },
    { id: 'spark', title: 'spark', description: 'Finds what is slowing the server down.', author: 'lucko', downloads: 30_000_000, source: 'modrinth', version: '1.10.109', size: 1_900_000 },
    { id: 'voicechat', title: 'Simple Voice Chat', description: 'Proximity voice chat.', author: 'henkelmax', downloads: 40_000_000, source: 'curseforge', version: '2.5.26', size: 2_900_000, needs: ['fabric-api'] },
    { id: 'fabric-api', title: 'Fabric API', description: 'The library most Fabric mods need.', author: 'FabricMC', downloads: 120_000_000, source: 'modrinth', version: '0.116.0', size: 2_300_000 },
    { id: 'sodium', title: 'Sodium', description: 'Faster rendering for players.', author: 'CaffeineMC', downloads: 90_000_000, source: 'modrinth', version: '0.6.5', size: 1_100_000, clientOnly: true }
  ],
  plugins: [
    { id: 'essentialsx', title: 'EssentialsX', description: 'Homes, warps, kits and the basics.', author: 'EssentialsX', downloads: 12_000_000, source: 'modrinth', version: '2.20.1', size: 1_200_000 },
    { id: 'essentialsx-chat', title: 'EssentialsX Chat', description: 'Chat formatting for EssentialsX.', author: 'EssentialsX', downloads: 6_000_000, source: 'modrinth', version: '2.20.1', size: 400_000, needs: ['essentialsx'] },
    { id: 'luckperms', title: 'LuckPerms', description: 'Permissions and groups.', author: 'Luck', downloads: 9_000_000, source: 'modrinth', version: '5.4.141', size: 1_400_000 },
    { id: 'worldedit', title: 'WorldEdit', description: 'Builds and edits the world in bulk.', author: 'EngineHub', downloads: 25_000_000, source: 'curseforge', version: '7.3.9', size: 3_100_000 },
    { id: 'geyser', title: 'Geyser', description: 'Lets Bedrock players join.', author: 'GeyserMC', downloads: 15_000_000, source: 'geysermc', version: '2.6.0', size: 15_400_000 },
    { id: 'floodgate', title: 'Floodgate', description: 'Bedrock players join without a Java account.', author: 'GeyserMC', downloads: 8_000_000, source: 'geysermc', version: '2.2.4', size: 3_000_000, needs: ['geyser'] }
  ]
}
/** What FMCH's partner API offers today (the relay's `features`). */
const FMCH_NOW: FmchFeatures = { createServer: true, deleteServer: true, console: false, command: false, power: false, earnLink: false, createAccount: false }
/** Test rates in credits a day, giving FMCH's own example (0.25 GB RAM, 0.25 GB disk, 25% CPU = 0.275 a day). */
const PRICE = { memoryGb: 0.5, diskGb: 0.1, cpuPercent: 0.005, renewDays: 3 }
const OPTIONS: FmchCreateOptions = {
  known: true,
  pool: 'free',
  pools: [{ id: 'free', name: 'Free' }],
  nameMax: 32,
  memoryMb: { choices: [512, 1024, 2048], default: 1024 },
  diskMb: { min: 1024, max: 4096, default: 2048, step: 512, choices: [] },
  cpu: { choices: [50, 100], default: 100 },
  databases: { min: 0, max: 1, default: 0, choices: [] },
  backups: { min: 0, max: 1, default: 0, choices: [] }
}
const kindOf = (s?: FmchServer) => (s?.software === 'paper' ? 'plugins' : s && s.software !== 'vanilla' ? 'mods' : null)
const fileOf = (x: Item) => `${x.id}-${x.version}.jar`

export function mockFmch(): Pick<ResinApi, 'fmch'> {
  const params = new URLSearchParams(location.search)
  const on = params.has('fmch')
  const cases = new Set((params.get('fmch') ?? '').split(','))
  const kase = (k: string) => cases.has(k)
  const priced = kase('price') || kase('low')
  let linked: FmchAccount | null = kase('linked') || priced ? { id: 'acc_mock', name: 'Puirkle' } : null
  let balance = kase('low') ? 1 : 120
  let relayChecks = 0
  let n = 0
  const features = kase('allfeatures') ? { ...FMCH_NOW, console: true, command: true, power: true } : FMCH_NOW
  const notYet = (feature: keyof FmchFeatures) => (features[feature] ? null : fail(`notAvailableYet:${feature}`))
  const servers: { s: FmchServer; since: number; log: FmchConsoleLine[]; addons: FmchAddon[]; dashboard?: boolean }[] = [
    {
      s: { id: '9001', name: 'Dashboard SMP', status: 'unknown', address: 'free.fmch.invalid', port: 25601, joinAddress: 'free.fmch.invalid:25601', minecraftVersion: '', software: '', tier: 'free', playersOnline: 0, maxPlayers: 0, memoryMb: 1024, diskMb: 2048, cpu: 100 },
      since: Date.now(),
      log: [],
      addons: [],
      dashboard: true
    },
    // ?fmch=linked: two made in ResinCraft as well, one running and one stopped.
    ...(linked
      ? [
          {
            s: { id: '101', name: 'Puirkle SMP', status: 'online' as const, address: 'free.fmch.invalid', port: 25571, joinAddress: 'free.fmch.invalid:25571', minecraftVersion: '1.21.4', software: 'paper', tier: 'free', playersOnline: 2, maxPlayers: 10, memoryMb: 1024, diskMb: 2048, cpu: 100 },
            since: Date.now(),
            log: [
              { seq: 1, text: '[12:03:10 INFO]: Starting minecraft server version 1.21.4' },
              { seq: 2, text: '[12:03:16 INFO]: Done (5.812s)! For help, type "help"' },
              { seq: 3, text: '[12:04:51 INFO]: Steve joined the game' }
            ],
            addons: []
          },
          {
            s: { id: '102', name: 'Modded with Sam', status: 'offline' as const, address: 'free.fmch.invalid', port: 25584, joinAddress: 'free.fmch.invalid:25584', minecraftVersion: '1.21.1', software: 'fabric', tier: 'free', playersOnline: 0, maxPlayers: 10, memoryMb: 2048, diskMb: 4096, cpu: 100 },
            since: Date.now(),
            log: [],
            addons: []
          }
        ]
      : [])
  ]
  n = servers.length
  const jobs = new Map<string, { job: FmchJob; plan: FmchPlan; since: number; restart: boolean }>()
  const wait = <T>(v: T, ms = 200) => new Promise<T>((r) => setTimeout(() => r(v), ms))
  const fail = (code: string) => Promise.reject(new Error(`fmch:${code}`))
  const gate = () => (kase('banned') ? fail('bannedIp') : kase('down') ? fail('unreachable') : linked ? null : fail('notLinked'))
  const push = (x: (typeof servers)[number], text: string) => x.log.push({ seq: (x.log.at(-1)?.seq ?? 0) + 1, text })
  const settle = () => {
    for (const x of servers) {
      const after = Date.now() - x.since
      const next =
        x.s.status === 'creating' && after > 3000 ? 'offline' : x.s.status === 'starting' && after > 3000 ? 'online' : x.s.status === 'stopping' && after > 2000 ? 'offline' : null
      if (!next) continue
      push(x, next === 'online' ? '[Server thread/INFO]: Done (2.913s)! For help, type "help"' : next === 'offline' && x.s.status === 'creating' ? '[FMCH] Server created.' : '[FMCH] Server stopped.')
      x.s = { ...x.s, status: next }
      x.since = Date.now()
    }
  }
  const find = (id: string) => servers.find((x) => x.s.id === id)
  const catalog = (id: string) => CATALOG[kindOf(find(id)?.s) ?? 'mods']
  const planFor = (id: string, add: string[], remove: string[]): FmchPlan => {
    const x = find(id)
    const items = catalog(id)
    const have = new Set((x?.addons ?? []).map((a) => a.projectId))
    const out: FmchPlanFile[] = []
    const skipped: FmchPlan['skipped'] = []
    const file = (it: Item, requiredBy?: string[]): FmchPlanFile => ({ projectId: it.id, title: it.title, version: it.version, file: fileOf(it), size: it.size, source: it.source, requiredBy })
    for (const pid of add) {
      const it = items.find((i) => i.id === pid)
      if (!it) continue
      if (it.clientOnly) {
        skipped.push({ title: it.title, reason: 'clientOnly' })
        continue
      }
      if (!have.has(pid) && !out.some((o) => o.projectId === pid)) out.push(file(it))
      for (const dep of it.needs ?? []) {
        if (have.has(dep) || add.includes(dep)) continue
        const d = items.find((i) => i.id === dep)
        const seen = out.find((o) => o.projectId === dep)
        if (seen) seen.requiredBy = [...(seen.requiredBy ?? []), it.title]
        else if (d) out.push(file(d, [it.title]))
      }
    }
    // Removing one also removes what was only there for it.
    const gone = (x?.addons ?? []).filter((a) => remove.includes(a.projectId))
    const goneTitles = new Set(gone.map((g) => g.title))
    for (const a of x?.addons ?? []) {
      if (!gone.includes(a) && a.requiredBy?.length && a.requiredBy.every((r) => goneTitles.has(r))) gone.push(a)
    }
    const rm = gone.map((a) => ({ projectId: a.projectId, title: a.title, version: a.version, file: a.file, size: 0, source: a.source, requiredBy: a.requiredBy }))
    return { add: out, remove: rm, skipped, bytes: out.reduce((n, f) => n + f.size, 0), restart: !!x && x.s.status !== 'offline' }
  }
  // A job moves on with time: stopping, sending each file (about 6 MB/s), removing, starting, done.
  const advance = (j: { job: FmchJob; plan: FmchPlan; since: number; restart: boolean }) => {
    if (j.job.stage === 'done' || j.job.stage === 'failed') return
    const x = find(j.job.serverId)
    let t = Date.now() - j.since - 600
    const set = (p: Partial<FmchJob>) => (j.job = { ...j.job, ...p })
    if (t < 0) return set({ stage: 'queued' })
    if (j.restart) {
      if (t < 1500) return set({ stage: 'stopping' })
      t -= 1500
      if (x && x.s.status !== 'offline') x.s = { ...x.s, status: 'offline' }
    }
    let bytes = 0
    for (let i = 0; i < j.plan.add.length; i++) {
      const f = j.plan.add[i]
      const ms = Math.max(350, f.size / 6000)
      if (kase('sendfail') && i === 1) return set({ stage: 'failed', error: 'relaySend', done: i, bytes, current: f.file })
      if (t < ms) return set({ stage: 'sending', done: i, bytes: bytes + Math.round((f.size * t) / ms), current: f.file })
      t -= ms
      bytes += f.size
    }
    if (j.plan.remove.length) {
      if (t < 700) return set({ stage: 'removing', done: j.plan.add.length, bytes, current: null })
      t -= 700
    }
    if (x && j.job.stage !== 'starting') {
      const added = j.plan.add.map((f) => ({ projectId: f.projectId, title: f.title, version: f.version, source: f.source, file: f.file, requiredBy: f.requiredBy }))
      const removed = new Set(j.plan.remove.map((f) => f.projectId))
      x.addons = [...x.addons.filter((a) => !removed.has(a.projectId)), ...added]
    }
    if (j.restart) {
      if (t < 1500) {
        if (x && x.s.status === 'offline') x.s = { ...x.s, status: 'starting' }
        return set({ stage: 'starting', done: j.plan.add.length, bytes, current: null })
      }
      if (x) x.s = { ...x.s, status: 'online' }
    }
    set({ stage: 'done', done: j.plan.add.length, bytes: j.job.totalBytes, current: null })
  }
  return {
    fmch: {
      status: () =>
        wait(
          on
            ? kase('unavailable')
              ? { enabled: true, mock: false, available: false }
              : { enabled: true, mock: !kase('relay'), available: true, addons: !kase('relay'), signedIn: true, canCreate: false, linked, features }
            : { enabled: false },
          50
        ),
      createAccount: () => {
        const no = notYet('createAccount')
        if (no) return no
        if (kase('banned')) return fail('bannedIp')
        linked = { id: 'acc_mock', name: 'Puirkle' }
        return wait(linked, 400)
      },
      linkStart: () =>
        kase('banned')
          ? fail('bannedIp')
          : wait(kase('token') ? { method: 'token' as const, url: 'https://fmch.invalid/account/link', state: '' } : { method: 'authorize' as const, url: 'https://fmch.invalid/authorize', state: 'mock' }),
      linkFinish: (code) => {
        if (kase('token') && code.trim().length < 6) return fail("api:invalidLink: That link code isn't valid or has expired.")
        // ?fmch=relay: as through ResinCraft Relay, the player approves in the browser a few seconds later.
        if (kase('relay') && ++relayChecks < 3) return fail('pending')
        linked = { id: 'acc_mock', name: 'MockPlayer' }
        return wait(linked)
      },
      unlink: () => {
        linked = null
        return wait(undefined)
      },
      servers: () => gate() ?? (settle(), wait(servers.map((x) => x.s))),
      options: (pool = 'free') => gate() ?? (kase('nooptions') ? fail('api:badAnswer: FreeMcHosting answered something unreadable') : wait({ ...OPTIONS, pool, price: priced ? PRICE : null }, 300)),
      create: (req) => {
        const g = gate()
        if (g) return g
        if (servers.filter((x) => !x.dashboard).length >= 4) return fail('notEnoughCredits')
        if (priced) {
          const now = ((req.memoryMb / 1024) * PRICE.memoryGb + (req.diskMb / 1024) * PRICE.diskGb + req.cpu * PRICE.cpuPercent) * PRICE.renewDays
          if (now > balance) return fail('notEnoughCredits')
          balance = Math.round((balance - now) * 1000) / 1000
        }
        n += 1
        const port = 25565 + n
        // Paper, so the stand-in's plugin installs have something to show.
        const s: FmchServer = { id: String(100 + n), name: req.name, status: 'creating', address: 'free.fmch.invalid', port, joinAddress: `free.fmch.invalid:${port}`, minecraftVersion: '1.21.1', software: 'paper', tier: req.poolType, playersOnline: 0, maxPlayers: 10, memoryMb: req.memoryMb, diskMb: req.diskMb, cpu: req.cpu }
        servers.push({ s, since: Date.now(), log: [{ seq: 1, text: '[FMCH] Creating server…' }], addons: [] })
        return wait(s, 400)
      },
      delete: (id, confirmName) => {
        const g = gate()
        if (g) return g
        const x = find(id)
        if (!x) return fail('notFound')
        if (x.s.name !== confirmName.trim()) return fail('nameMismatch')
        if (x.dashboard) return fail('notOurs')
        servers.splice(servers.indexOf(x), 1)
        return wait(undefined, 300)
      },
      start: (id) => {
        const no = notYet('power')
        if (no) return no
        const x = find(id)
        if (x?.s.status === 'offline') {
          x.s = { ...x.s, status: 'starting' }
          x.since = Date.now()
          push(x, '[FMCH] Starting server…')
        }
        return gate() ?? wait(undefined)
      },
      stop: (id) => {
        const no = notYet('power')
        if (no) return no
        const x = find(id)
        if (x && (x.s.status === 'online' || x.s.status === 'starting')) {
          x.s = { ...x.s, status: 'stopping' }
          x.since = Date.now()
          push(x, '[Server thread/INFO]: Stopping the server')
        }
        return gate() ?? wait(undefined)
      },
      console: (id, after = 0) => notYet('console') ?? gate() ?? (settle(), wait((find(id)?.log ?? []).filter((l) => l.seq > after), 80)),
      command: (id, command) => {
        const no = notYet('command')
        if (no) return no
        const x = find(id)
        if (x) push(x, `> ${command}`)
        return gate() ?? wait(undefined)
      },
      credits: () => gate() ?? wait({ balance }),
      earn: () => notYet('earnLink') ?? gate() ?? wait('https://fmch.invalid/rewards?login=mock'),
      addons: (id) => gate() ?? wait(find(id)?.addons ?? []),
      addonSearch: (id, query) => {
        const g = gate()
        if (g) return g
        const q = query.trim().toLowerCase()
        const hits = catalog(id)
          .filter((i) => !q || i.title.toLowerCase().includes(q) || i.description.toLowerCase().includes(q))
          .map((i) => ({ projectId: i.id, title: i.title, description: i.description, author: i.author, downloads: i.downloads, source: i.source, url: `https://modrinth.com/project/${i.id}` }))
        return wait(hits, 250)
      },
      plan: (id, add, remove) => gate() ?? wait(planFor(id, add, remove), 350),
      install: (id, add, remove) => {
        const g = gate()
        if (g) return g
        const plan = planFor(id, add, remove)
        const job: FmchJob = { id: `job_${Date.now()}`, serverId: id, stage: 'queued', done: 0, total: plan.add.length, removing: plan.remove.length, restart: plan.restart, bytes: 0, totalBytes: plan.bytes }
        jobs.set(job.id, { job, plan, since: Date.now(), restart: plan.restart })
        return wait(job)
      },
      job: (jobId) => {
        const j = jobs.get(jobId)
        if (!j) return fail('notFound')
        advance(j)
        return wait(j.job, 60)
      }
    }
  }
}

/** Admin → FreeMcHosting (`/api/fmch-admin…` over adminCall), as the relay's fmch.rs answers. */
const nowSecs = () => Math.floor(Date.now() / 1000)
let fmchAdmin = {
  configured: true,
  partnerReady: false,
  missing: ['api_key', 'partner_id'],
  apiHost: 'api.rscraft.resincore.tech',
  redirectUrl: 'https://api.rscraft.resincore.tech/api/fmch/callback',
  apiBase: 'https://dash.freemchosting.com/api/partner/v1',
  apiBaseFixed: true,
  features: { account: true, credits: true, servers: true, createServer: true, deleteServer: true, console: false, command: false, power: false, earnLink: false, createAccount: false } as Record<string, boolean>,
  shapes: [
    { call: 'GET /me', at: nowSecs() - 90, status: 200, shape: '{data:{email,id,username}}' },
    { call: 'GET /servers', at: nowSecs() - 90, status: 200, shape: '{data:[{cpu,disk_mb,id,memory_mb,name,pool_type,status}]}' },
    { call: 'GET /servers/options', at: nowSecs() - 300, status: 200, shape: '{data:{cpu:{options:[value]},disk_mb:{max,min},limits:{backups,databases},memory_mb:[value],pools:[{name,type}]}}' },
    { call: 'DELETE /servers/{id}', at: nowSecs() - 600, status: 403, shape: '{error,error_code}' }
  ],
  callsToday: 1284,
  errors: [
    { at: nowSecs() - 600, uuid: '1f2e3d4c5b6a49788796a5b4c3d2e1f0', name: 'SteveMines', what: 'GET /servers: 403 this IP address is banned on FreeMcHosting\'s network' },
    { at: nowSecs() - 5400, uuid: '', name: '', what: 'refresh: FreeMcHosting didn\'t answer' }
  ],
  accounts: [
    { uuid: '8667ba71b85a4004af54457a9734eed7', name: 'Puirkle', fmchId: 'fm_10422', fmchName: 'PuirkleFM', linkedAt: nowSecs() - 86400 * 3, lastUsed: nowSecs() - 90 },
    { uuid: '1f2e3d4c5b6a49788796a5b4c3d2e1f0', name: 'SteveMines', fmchId: 'fm_10431', fmchName: 'steve.mines', linkedAt: nowSecs() - 86400, lastUsed: nowSecs() - 600 },
    { uuid: '2a3b4c5d6e7f88818293a4b5c6d7e8f9', name: 'Alex_Builds', fmchId: 'fm_10460', fmchName: 'alexb', linkedAt: nowSecs() - 3600, lastUsed: null }
  ]
}
export function mockFmchAdmin(method: string, path: string, b: Record<string, unknown>): unknown {
  if (method === 'POST' && path === '/api/fmch-admin/unlink') {
    const uuid = String(b.uuid ?? '').replace(/-/g, '')
    if (!fmchAdmin.accounts.some((a) => a.uuid === uuid)) throw new Error('The relay refused: that account has no FreeMcHosting link')
    fmchAdmin = { ...fmchAdmin, accounts: fmchAdmin.accounts.filter((a) => a.uuid !== uuid) }
  }
  return { ...fmchAdmin, linked: fmchAdmin.accounts.length, day: new Date().toISOString().slice(0, 10) }
}
