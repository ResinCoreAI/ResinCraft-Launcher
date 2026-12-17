// FreeMcHosting in the browser preview, like the engine's own stand-in (fmch/mock.rs): open the Servers page with
// ?fmch (or ?fmch=banned, ?fmch=token, ?fmch=down, ?fmch=offline for an account that isn't a Microsoft one,
// ?fmch=sendfail for a mod install that fails while sending, ?fmch=relay for linking as through ResinCraft Relay,
// ?fmch=signin for an offline account with the relay (offered a Resin Account), ?fmch=unavailable for a relay without FMCH, ?fmch=nooptions for FMCH's create options that can't be read,
// ?fmch=allfeatures for a relay where FMCH also offers the earn link, accounts for players and deleting files,
// ?fmch=oldrelay for a relay from before files, properties and players (those tabs grey out), ?fmch=linked for an
// account linked from the start with a few servers, ?fmch=price for create options that say what a server costs,
// ?fmch=low for that with too few credits, ?fmch=noscope for a link without the console and file scopes, ?fmch=eula for stopped servers without the EULA accepted; several go together with commas, e.g. ?fmch=linked,allfeatures). Like the
// relay today, servers start, stop, restart and are killed, the console connects for a moment and then streams lines
// with the server's state and usage, commands change the whitelist, operators and bans, and each server has a small
// file tree to browse, edit, upload to and download from; deleting files, the earn link and accounts made for players
// are off, and each account has a server made on FMCH's dashboard that can't be deleted here. Pretend data only;
// nothing is sent anywhere.
import type { AddonSource, FmchAccount, FmchAddon, FmchConsoleLine, FmchCreateOptions, FmchFeatures, FmchFileEntry, FmchJob, FmchListing, FmchPlan, FmchPlanFile, FmchRelayName, FmchServer, FmchServerStats, ResinApi } from '@shared/types'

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
/** What FMCH offers through the relay today (the relay's `features`). */
const FMCH_NOW: FmchFeatures = {
  createServer: true,
  deleteServer: true,
  console: true,
  command: true,
  power: true,
  earnLink: false,
  createAccount: false,
  files: true,
  fileDelete: false,
  properties: true,
  players: true
}
/** A relay from before files, properties and players: it doesn't list them. */
const OLD_RELAY: FmchFeatures = { createServer: true, deleteServer: true, console: true, command: true, power: true, earnLink: false, createAccount: false }

interface MockNode {
  dir: boolean
  data: string
  /** Unix seconds. */
  modified: number
}
const PROPERTIES = (max: number) => `#Minecraft server properties
#Mon Dec 15 12:03:10 UTC 2026
accepts-transfers=false
allow-flight=false
allow-nether=true
broadcast-console-to-ops=true
difficulty=easy
enable-command-block=false
enforce-whitelist=false
gamemode=survival
generate-structures=true
hardcore=false
level-name=world
level-seed=
level-type=minecraft\\:normal
max-players=${max}
motd=A Minecraft Server
online-mode=true
pvp=true
server-port=25565
simulation-distance=10
spawn-protection=16
view-distance=10
white-list=false
`
/** A made-up UUID from a name (no Mojang lookups here). */
const mockUuid = (name: string) => {
  let h = 2166136261
  for (const c of name.toLowerCase()) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0
  const x = Array.from({ length: 4 }, (_, i) => (Math.imul(h, i + 7) >>> 0).toString(16).padStart(8, '0')).join('')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`
}
/** A server's files: server.properties, the player lists, logs, a world, and mods or plugins for its software. */
function seedFiles(s: FmchServer): Map<string, MockNode> {
  const now = Math.floor(Date.now() / 1000)
  const m = new Map<string, MockNode>()
  const dir = (p: string) => m.set(p, { dir: true, data: '', modified: now - 3600 })
  const file = (p: string, data: string, ago = 1800) => m.set(p, { dir: false, data, modified: now - ago })
  dir('/')
  file('/server.properties', PROPERTIES(s.maxPlayers || 10), 600)
  file('/eula.txt', '#By changing the setting below to TRUE you are indicating your agreement to our EULA.\neula=true\n', 86400)
  file('/whitelist.json', JSON.stringify([{ uuid: mockUuid('Sam'), name: 'Sam' }], null, 2))
  file('/ops.json', JSON.stringify([{ uuid: mockUuid('Puirkle'), name: 'Puirkle', level: 4, bypassesPlayerLimit: false }], null, 2))
  file('/banned-players.json', '[]')
  file('/banned-ips.json', '[]')
  dir('/logs')
  file('/logs/latest.log', '[12:03:10] [Server thread/INFO]: Starting minecraft server version 1.21.4\n[12:03:16] [Server thread/INFO]: Done (5.812s)! For help, type "help"\n', 60)
  file('/logs/2026-12-14-1.log.gz', '\u0000gz', 86400)
  dir('/world')
  file('/world/level.dat', '\u0000binary', 300)
  dir('/world/region')
  file('/world/region/r.0.0.mca', '\u0000binary', 300)
  const kind = kindOf(s)
  if (kind) {
    dir(`/${kind}`)
    const jars = kind === 'plugins' ? ['EssentialsX-2.20.1.jar', 'LuckPerms-Bukkit-5.4.141.jar'] : ['fabric-api-0.116.0.jar', 'lithium-0.15.0.jar']
    for (const j of jars) file(`/${kind}/${j}`, 'PK\u0003\u0004'.padEnd(180_000, '.'), 7200)
  }
  return m
}
const parentOf = (p: string) => (p.lastIndexOf('/') <= 0 ? '/' : p.slice(0, p.lastIndexOf('/')))
const joinPath = (dir: string, name: string) => (dir === '/' ? `/${name}` : `${dir}/${name}`)
/** As the relay normalizes a path: absolute, no `.` or `..`. */
const cleanPath = (p: string) => {
  if (!p.startsWith('/') || p.includes('\\')) return null
  const parts = p.split('/').filter(Boolean)
  if (parts.some((x) => x === '.' || x === '..')) return null
  return `/${parts.join('/')}`
}
const CHATTER = [
  '[Server thread/INFO]: Saving the game (this may take a moment!)',
  '[Server thread/INFO]: Saved the game',
  '[Server thread/INFO]: [Not Secure] <Steve> anyone up for the nether?',
  "[Server thread/WARN]: Can't keep up! Is the server overloaded? Running 2047ms or 40 ticks behind"
]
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
  const features: FmchFeatures = kase('allfeatures') ? { ...FMCH_NOW, earnLink: true, createAccount: true, fileDelete: true } : kase('oldrelay') ? OLD_RELAY : FMCH_NOW
  // ?fmch=noscope: the relay lists console and files, but the player's FMCH link lacks their scopes, so the calls
  // answer notAvailableYet (the relay's fmch.rs scope_missing).
  const noScope = (feature: keyof FmchFeatures) => kase('noscope') && (feature === 'console' || feature === 'command' || feature === 'files')
  const notYet = (feature: keyof FmchFeatures) => (features[feature] && !noScope(feature) ? null : fail(`notAvailableYet:${feature}`))
  type MockServer = { s: FmchServer; since: number; log: FmchConsoleLine[]; addons: FmchAddon[]; dashboard?: boolean; files?: Map<string, MockNode>; polled?: number; connectedAt?: number; chatter?: number; players?: string[] }
  const servers: MockServer[] = [
    {
      s: { id: '9001', name: 'Dashboard SMP', status: 'unknown', statusLabel: 'Ready', address: 'free.fmch.invalid', port: 25601, joinAddress: 'free.fmch.invalid:25601', minecraftVersion: '', software: '', tier: 'free', playersOnline: 0, maxPlayers: 0, memoryMb: 1024, diskMb: 2048, cpu: 100 },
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
            ].map((l) => ({ ...l, seq: l.seq + 4_200_000_000 })),
            addons: [],
            players: ['Steve', 'Alex']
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
  const relayNames = new Map<string, FmchRelayName>()
  // Find servers (relay 2.1.9): each server's listing, waiting for approval for 8 seconds after it's sent.
  const listings = new Map<string, { l: FmchListing; at: number; hidden?: boolean }>()
  // Host this instance: which instance each preview server was hosted from (its Sync button).
  const hostedFrom = new Map<string, string>()
  const wait = <T>(v: T, ms = 200) => new Promise<T>((r) => setTimeout(() => r(v), ms))
  const fail = (code: string) => Promise.reject(new Error(`fmch:${code}`))
  const gate = () => (kase('banned') ? fail('bannedIp') : kase('down') ? fail('unreachable') : linked ? null : fail('notLinked'))
  // Seqs are large, like the relay's (unique across the relay process).
  const push = (x: MockServer, text: string) => x.log.push({ seq: (x.log.at(-1)?.seq ?? 4_200_000_000) + 1, text })
  // ?fmch=eula: stopped servers whose eula.txt says false (Start asks for the EULA; the server page shows a banner).
  const filesOf = (x: MockServer) =>
    (x.files ??= (() => {
      const m = seedFiles(x.s)
      if (kase('eula') && x.s.status !== 'online') m.set('/eula.txt', { dir: false, data: '#By changing the setting below to TRUE you are indicating your agreement to our EULA.\neula=false\n', modified: Math.floor(Date.now() / 1000) })
      return m
    })())
  const tree = (id: string) => {
    const x = find(id)
    return x ? filesOf(x) : null
  }
  const editList = (x: MockServer, path: string, fn: (l: Record<string, unknown>[]) => Record<string, unknown>[]) => {
    const files = filesOf(x)
    let list: Record<string, unknown>[] = []
    try {
      list = JSON.parse(files.get(path)?.data ?? '[]')
    } catch {
      /* a broken file starts again */
    }
    files.set(path, { dir: false, data: JSON.stringify(fn(list), null, 2), modified: Math.floor(Date.now() / 1000) })
  }
  const same = (v: Record<string, unknown>, key: string, n: string) => String(v[key] ?? '').toLowerCase() === n.toLowerCase()
  /** What a command does to the files, and the server's answer. */
  const runCommand = (x: MockServer, command: string): string => {
    const w = command.trim().split(/\s+/)
    const name = w[1] ?? ''
    const created = '2026-12-15 12:00:00 +0000'
    const players = x.players ?? []
    switch (w[0]) {
      case 'list':
        return `There are ${players.length} of a max of ${x.s.maxPlayers} players online: ${players.join(', ')}`
      case 'whitelist':
        if (name === 'on' || name === 'off') {
          const files = filesOf(x)
          const text = (files.get('/server.properties')?.data ?? '').replace(/^white-list=.*$/m, `white-list=${name === 'on'}`)
          files.set('/server.properties', { dir: false, data: text, modified: Math.floor(Date.now() / 1000) })
          return `Whitelist is now turned ${name}`
        }
        if ((name === 'add' || name === 'remove') && w[2]) {
          editList(x, '/whitelist.json', (l) => [...l.filter((v) => !same(v, 'name', w[2])), ...(name === 'add' ? [{ uuid: mockUuid(w[2]), name: w[2] }] : [])])
          return name === 'add' ? `Added ${w[2]} to the whitelist` : `Removed ${w[2]} from the whitelist`
        }
        return 'Unknown or incomplete command'
      case 'op':
      case 'deop':
        editList(x, '/ops.json', (l) => [...l.filter((v) => !same(v, 'name', name)), ...(w[0] === 'op' ? [{ uuid: mockUuid(name), name, level: 4, bypassesPlayerLimit: false }] : [])])
        return w[0] === 'op' ? `Made ${name} a server operator` : `Made ${name} no longer a server operator`
      case 'ban':
      case 'pardon': {
        const reason = w.slice(2).join(' ') || 'Banned by an operator.'
        editList(x, '/banned-players.json', (l) => [...l.filter((v) => !same(v, 'name', name)), ...(w[0] === 'ban' ? [{ uuid: mockUuid(name), name, created, source: 'Server', expires: 'forever', reason }] : [])])
        if (w[0] === 'ban') x.players = players.filter((p) => p.toLowerCase() !== name.toLowerCase())
        return w[0] === 'ban' ? `Banned ${name}: ${reason}` : `Unbanned ${name}`
      }
      case 'ban-ip':
      case 'pardon-ip':
        editList(x, '/banned-ips.json', (l) => [...l.filter((v) => !same(v, 'ip', name)), ...(w[0] === 'ban-ip' ? [{ ip: name, created, source: 'Server', expires: 'forever', reason: 'Banned by an operator.' }] : [])])
        return w[0] === 'ban-ip' ? `Banned IP ${name}` : `Unbanned IP ${name}`
      case 'kick':
        x.players = players.filter((p) => p.toLowerCase() !== name.toLowerCase())
        return `Kicked ${name}: Kicked by an operator`
      case 'say':
        return `[Server] ${w.slice(1).join(' ')}`
      default:
        return `Unknown or incomplete command, see below for error`
    }
  }
  const stats = (x: MockServer): FmchServerStats => {
    const disk = [...filesOf(x).values()].reduce((n, f) => n + f.data.length, 0) + 180 * 1048576
    if (x.s.status !== 'online') return { diskBytes: disk }
    const up = Date.now() - x.since
    const wobble = Math.floor(up / 1500) % 7
    const limit = (x.s.memoryMb ?? 1024) * 1048576
    return { memoryBytes: limit / 2 + wobble * 9 * 1048576, memoryLimitBytes: limit, cpuPercent: 4 + wobble * 2.5, diskBytes: disk, uptimeMs: up, networkRxBytes: Math.floor(up / 1000) * 2400, networkTxBytes: Math.floor(up / 1000) * 5100 }
  }
  const stateWord = (st: FmchServer['status']) => (st === 'online' || st === 'offline' || st === 'starting' || st === 'stopping' ? st : null)
  const settle = () => {
    for (const x of servers) {
      const after = Date.now() - x.since
      const next =
        x.s.status === 'creating' && after > 3000 ? 'offline' : x.s.status === 'starting' && after > 3000 ? 'online' : x.s.status === 'stopping' && after > 2000 ? 'offline' : null
      if (!next) continue
      push(x, next === 'online' ? '[Server thread/INFO]: Done (2.913s)! For help, type "help"' : next === 'offline' && x.s.status === 'creating' ? '[FMCH] Server created.' : '[FMCH] Server stopped.')
      if (next !== 'online') x.players = []
      x.s = { ...x.s, status: next, playersOnline: next === 'online' ? (x.players?.length ?? 0) : 0 }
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
  const api: Pick<ResinApi, 'fmch'> = {
    fmch: {
      status: () =>
        wait(
          on
            ? kase('unavailable')
              ? { enabled: true, mock: false, available: false }
              : { enabled: true, mock: !kase('relay') && !kase('signin'), available: true, addons: !kase('relay'), signedIn: !kase('signin'), canCreate: false, linked, features }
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
      // ?fmchcase=nocreate: FMCH says the account has no room for a server.
      options: (pool = 'free') => gate() ?? (kase('nooptions') ? fail('api:badAnswer: FreeMcHosting answered something unreadable') : wait({ ...OPTIONS, pool, price: priced ? PRICE : null, canCreate: !kase('nocreate') }, 300)),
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
      power: (id, action) => {
        const no = notYet('power')
        if (no) return no
        const g = gate()
        if (g) return g
        const x = find(id)
        if (!x) return fail('notFound')
        settle()
        const up = x.s.status === 'online' || x.s.status === 'starting'
        const set = (status: FmchServer['status'], line: string) => {
          x.s = { ...x.s, status, playersOnline: 0 }
          x.since = Date.now()
          x.players = []
          push(x, line)
        }
        if (action === 'start' && x.s.status === 'offline') set('starting', '[FMCH] Starting server…')
        else if (action === 'stop' && up) set('stopping', '[Server thread/INFO]: Stopping the server')
        else if (action === 'restart' && (up || x.s.status === 'offline')) {
          if (up) push(x, '[Server thread/INFO]: Stopping the server')
          set('starting', '[FMCH] Restarting server…')
        } else if (action === 'kill' && (up || x.s.status === 'stopping')) set('offline', '[FMCH] Server killed.')
        return wait(undefined, 250)
      },
      start: (id) => api.fmch.power(id, 'start'),
      stop: (id) => api.fmch.power(id, 'stop'),
      console: (id, after = 0) => {
        const no = notYet('console') ?? gate()
        if (no) return no
        settle()
        const x = find(id)
        if (!x) return fail('notFound')
        // ?fmch=consolefail: FMCH's console socket answers something the relay can't read.
        if (kase('consolefail')) return fail("api:consoleUnreadable: FreeMcHosting's console answered something unreadable")
        // Like the relay: the console socket opens on the first poll (or after a pause) and takes a moment.
        const now = Date.now()
        if (!x.polled || now - x.polled > 10_000) x.connectedAt = now + 1500
        x.polled = now
        if (x.connectedAt && now < x.connectedAt) return wait({ lines: [], connected: false, state: null, stats: null }, 80)
        if (x.s.status === 'online' && now - (x.chatter ?? 0) > 5000) {
          x.chatter = now
          push(x, CHATTER[(x.log.at(-1)?.seq ?? 0) % CHATTER.length])
        }
        return wait({ lines: x.log.filter((l) => l.seq > after), connected: true, state: stateWord(x.s.status), stats: stats(x) }, 80)
      },
      command: (id, command) => {
        const no = notYet('command') ?? gate()
        if (no) return no
        settle()
        const x = find(id)
        if (!x) return fail('notFound')
        if (x.s.status !== 'online') return fail("api:offline: The server isn't running.")
        push(x, `> ${command}`)
        push(x, `[Server thread/INFO]: ${runCommand(x, command)}`)
        x.s = { ...x.s, playersOnline: x.players?.length ?? 0 }
        return wait(undefined, 150)
      },
      files: (id, directory = '/', page = 1, perPage = 100) => {
        const no = notYet('files') ?? gate()
        if (no) return no
        const t = tree(id)
        const dir = cleanPath(directory)
        if (!t) return fail('notFound')
        if (!dir) return fail('api:badRequest: That isn\'t a path on the server.')
        if (!t.get(dir)?.dir) return fail('notFound')
        // The relay sorts by name only; folders first is the launcher's job.
        const all: FmchFileEntry[] = [...t.entries()]
          .filter(([p]) => p !== '/' && parentOf(p) === dir)
          .map(([p, n]) => ({ name: p.split('/').pop()!, path: p, dir: n.dir, size: n.dir ? null : n.data.length, modified: n.modified, mime: n.dir ? null : /\.(jar|gz|dat|mca)$/.test(p) ? 'application/octet-stream' : 'text/plain' }))
          .sort((a, b) => a.name.localeCompare(b.name))
        const start = (page - 1) * perPage
        const entries = all.slice(start, start + perPage)
        return wait({ directory: dir, page, perPage, entries, total: all.length, hasMore: start + entries.length < all.length }, 180)
      },
      readFile: (id, path) => {
        const no = notYet('files') ?? gate()
        if (no) return no
        const p = cleanPath(path)
        const n = p ? tree(id)?.get(p) : undefined
        if (!n) return fail('notFound')
        if (n.dir) return fail("api:badRequest: That's a folder.")
        if (n.data.length > 2 * 1048576) return fail('tooLarge')
        return wait({ path: p!, content: n.data, size: n.data.length }, 150)
      },
      writeFile: (id, path, content) => {
        const no = notYet('files') ?? gate()
        if (no) return no
        const t = tree(id)
        const p = cleanPath(path)
        if (!t || !p) return fail('notFound')
        if (content.length > 2 * 1048576) return fail('tooLarge')
        if (!t.get(parentOf(p))?.dir || t.get(p)?.dir) return fail("api:badRequest: There's no such folder, or that's a folder.")
        t.set(p, { dir: false, data: content, modified: Math.floor(Date.now() / 1000) })
        return wait(undefined, 200)
      },
      mkdir: (id, root, name) => {
        const no = notYet('files') ?? gate()
        if (no) return no
        const t = tree(id)
        const r = cleanPath(root)
        if (!t || !r || !t.get(r)?.dir) return fail('notFound')
        const p = joinPath(r, name)
        if (t.has(p)) return fail('api:badRequest: Something with that name is already there.')
        t.set(p, { dir: true, data: '', modified: Math.floor(Date.now() / 1000) })
        return wait(undefined, 200)
      },
      rename: (id, root, from, to) => {
        const no = notYet('files') ?? gate()
        if (no) return no
        const t = tree(id)
        const r = cleanPath(root)
        const a = r && cleanPath(joinPath(r, from))
        const b = r && cleanPath(joinPath(r, to))
        if (!t || !a || !b || !t.has(a)) return fail('notFound')
        if (t.has(b)) return fail('api:badRequest: Something with that name is already there.')
        for (const [p, n] of [...t.entries()]) {
          if (p !== a && !p.startsWith(`${a}/`)) continue
          t.delete(p)
          t.set(b + p.slice(a.length), n)
        }
        return wait(undefined, 200)
      },
      deleteFiles: (id, root, names) => {
        const no = notYet('fileDelete') ?? gate()
        if (no) return no
        const t = tree(id)
        const r = cleanPath(root)
        if (!t || !r) return fail('notFound')
        for (const name of names) {
          const a = joinPath(r, name)
          for (const p of [...t.keys()]) if (p === a || p.startsWith(`${a}/`)) t.delete(p)
        }
        return wait(undefined, 200)
      },
      // The browser has no file dialogs: a pretend file is "picked".
      upload: (id, directory, _title, jars) => {
        const no = notYet('files') ?? gate()
        if (no) return no
        const t = tree(id)
        const d = cleanPath(directory)
        if (!t || !d || !t.get(d)?.dir) return fail('notFound')
        let name = jars ? 'example-mod-1.0.0.jar' : 'notes.txt'
        for (let i = 2; t.has(joinPath(d, name)); i++) name = jars ? `example-mod-1.0.${i - 1}.jar` : `notes-${i}.txt`
        const data = jars ? 'PK\u0003\u0004'.padEnd(240_000, '.') : 'Uploaded from this PC.\n'
        t.set(joinPath(d, name), { dir: false, data, modified: Math.floor(Date.now() / 1000) })
        return wait({ name, bytes: data.length, sha256: '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08' }, 700)
      },
      download: (id, path) => {
        const no = notYet('files') ?? gate()
        if (no) return no
        const p = cleanPath(path)
        const n = p ? tree(id)?.get(p) : undefined
        if (!n || n.dir) return fail('notFound')
        return wait(`C:\\Users\\you\\Downloads\\${p!.split('/').pop()}`, 500)
      },
      credits: () => gate() ?? wait({ balance }),
      earn: () => notYet('earnLink') ?? gate() ?? wait('https://fmch.invalid/rewards?login=mock'),
      setSoftware: (id, software, version) => {
        const x = find(id)
        if (x) Object.assign(x.s, { software: software.toLowerCase(), minecraftVersion: version ?? '' })
        return gate() ?? wait(undefined)
      },
      relayName: (id) => gate() ?? wait(relayNames.get(id) ?? { name: null, baseDomain: 'rscraft.invalid' }),
      setRelayName: (id, name) => {
        const n = name.toLowerCase()
        if (n === 'taken') return fail('api:nameNotYours')
        const r: FmchRelayName = { name: n, address: `${n}.rscraft.invalid`, baseDomain: 'rscraft.invalid', wake: relayNames.get(id)?.wake ?? 'friends' }
        relayNames.set(id, r)
        return gate() ?? wait(r)
      },
      clearRelayName: (id) => (relayNames.delete(id), gate() ?? wait({ name: null, baseDomain: 'rscraft.invalid' })),
      setWake: (id, who) => {
        const r = relayNames.get(id)
        if (r) relayNames.set(id, { ...r, wake: who })
        return gate() ?? wait({ wake: who })
      },
      listing: (id) => {
        const kept = listings.get(id)
        if (kept && kept.l.state === 'pending' && Date.now() - kept.at > 8000) kept.l = { ...kept.l, state: 'listed', message: null, url: `https://rscraft.invalid/api/servers/fm-${id}` }
        return gate() ?? wait<FmchListing>(kept?.l ?? { id: `fm-${id}`, state: 'off' })
      },
      setListing: (id, input) => {
        const x = find(id)
        if (!x) return fail('api:notFound')
        const title = input.title.trim()
        if (!title || title.length > 48) return fail('api:invalid: title: give the server a name (1–48 characters)')
        const tags = (input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean)
        if (tags.length > 5) return fail('api:invalid: tags: at most 5 of your own tags besides the categories')
        const name = relayNames.get(id)
        const before = listings.get(id)?.l
        // ?fmch=hiddenlisting: the relay's admin hid it, and it stays hidden when it's saved again.
        const hidden = kase('hiddenlisting') || before?.state === 'hidden' || !!listings.get(id)?.hidden
        const listed = before?.state === 'listed' && before.title === title && before.description === (input.description ?? '')
        const l: FmchListing = {
          id: `fm-${id}`,
          state: hidden ? 'hidden' : listed ? 'listed' : 'pending',
          message: hidden ? 'Hidden by the relay’s admin.' : listed ? null : 'Waiting for the relay admin’s approval.',
          url: listed ? `https://rscraft.invalid/api/servers/fm-${id}` : null,
          address: name?.address ?? x.s.joinAddress ?? undefined,
          relayName: name?.name ?? null,
          title,
          description: input.description ?? '',
          tags,
          online: x.s.status === 'online',
          players: x.s.playersOnline,
          likes: 0
        }
        listings.set(id, { l, at: Date.now() })
        return gate() ?? wait(l, 500)
      },
      clearListing: (id) => {
        const before = listings.get(id)?.l
        // A hidden one stays on file, off (listing it again keeps it hidden).
        if (before?.state === 'hidden') listings.set(id, { l: { ...before, state: 'off', message: null, url: null }, at: Date.now(), hidden: true })
        else listings.delete(id)
        return gate() ?? wait<FmchListing>({ id: `fm-${id}`, state: 'off' })
      },
      // The preview's Host this instance: a few seconds of "uploading", and a Fabric pack's usual client-only mods left out.
      host: (id, instanceId) => {
        if (!find(id)) return fail('api:notFound')
        hostedFrom.set(id, instanceId)
        return gate() ?? wait({ files: 214, bytes: 187_000_000, dropped: ['Sodium', 'Iris Shaders'], software: 'fabric', version: '1.21.4' }, 2500)
      },
      hostedFrom: (id) => gate() ?? wait({ instanceId: hostedFrom.get(id) ?? null }),
      // The preview's software switch: a few seconds of "uploading", then the server runs it.
      changeSoftware: (id, software, version) => {
        const x = find(id)
        if (!x) return fail('api:notFound')
        const g = gate()
        if (g) return g
        const restarted = x.s.status === 'online'
        Object.assign(x.s, { software, minecraftVersion: version })
        hostedFrom.delete(id)
        return wait({ software, version, build: software === 'paper' ? '130' : null, restarted }, 2500)
      },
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
  return api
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
  features: {
    account: true,
    credits: true,
    servers: true,
    createServer: true,
    deleteServer: true,
    console: true,
    command: true,
    power: true,
    earnLink: false,
    createAccount: false,
    files: true,
    fileDelete: false,
    properties: true,
    players: true
  } as Record<string, boolean>,
  consoles: { open: 2, max: 50, perPlayer: 3, idleSecs: 60 },
  limits: { uploadMb: 100, downloadMb: 256, textKb: 2048 },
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
  ],
  forwards: [{ name: 'puirklesmp', address: 'puirklesmp.rscraft.resincore.tech', uuid: '8667ba71b85a4004af54457a9734eed7', playerName: 'Puirkle', server: '101', target: '45.13.237.208:5025', at: nowSecs() - 7200, wake: 'friends' as const, wakes: [{ who: 'Sprout', uuid: '4566e69f-c907-48ee-8d71-d7ba5aa00d20', at: nowSecs() - 1800, result: 'started' as const }, { who: 'randomguy', at: nowSecs() - 5400, result: 'notAllowed' as const }] }]
}
// Find servers: FreeMcHosting's partner key (relay fmch_partner.rs). The relay keeps only its hash, so the key is in
// the create and rotate answers alone.
let fmchPartner: { clientId: string; created: number; createdBy: string; rotated: number | null; lastUsed: number | null; callsToday: number; callsTotal: number; perHour: number } | null = null
const mockKey = (prefix: string, n: number) => prefix + Array.from({ length: n }, () => '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 62)]).join('')
export function mockFmchAdmin(method: string, path: string, b: Record<string, unknown>): unknown {
  if (method === 'POST' && path === '/api/fmch-admin/unlink') {
    const uuid = String(b.uuid ?? '').replace(/-/g, '')
    if (!fmchAdmin.accounts.some((a) => a.uuid === uuid)) throw new Error('The relay refused: that account has no FreeMcHosting link')
    fmchAdmin = { ...fmchAdmin, accounts: fmchAdmin.accounts.filter((a) => a.uuid !== uuid) }
  }
  if (method === 'POST' && path.startsWith('/api/fmch-admin/partner/')) {
    const what = path.slice('/api/fmch-admin/partner/'.length)
    if (what === 'create') {
      if (fmchPartner) throw new Error('The relay refused: FreeMcHosting has a key already: rotate it or revoke it first')
      fmchPartner = { clientId: mockKey('rscl_fmch_', 24), created: nowSecs(), createdBy: 'Admin Puirkle_Gamer', rotated: null, lastUsed: null, callsToday: 0, callsTotal: 0, perHour: 600 }
      return { clientId: fmchPartner.clientId, key: mockKey('rscl_fmch_pk_', 40), partner: fmchPartner }
    }
    if (!fmchPartner) throw new Error('The relay refused: FreeMcHosting has no key: make one first')
    if (what === 'rotate') {
      fmchPartner = { ...fmchPartner, rotated: nowSecs() }
      return { clientId: fmchPartner.clientId, key: mockKey('rscl_fmch_pk_', 40), partner: fmchPartner }
    }
    if (what === 'revoke') {
      fmchPartner = null
      return { ok: true, partner: null }
    }
    throw new Error('The relay refused: not found')
  }
  if (method === 'POST' && path === '/api/fmch-admin/forward/remove') {
    if (!fmchAdmin.forwards.some((f) => f.name === b.name)) throw new Error("The relay refused: that name isn't pointed at a FreeMcHosting server")
    fmchAdmin = { ...fmchAdmin, forwards: fmchAdmin.forwards.filter((f) => f.name !== b.name) }
  }
  return { ...fmchAdmin, partner: fmchPartner, linked: fmchAdmin.accounts.length, day: new Date().toISOString().slice(0, 10) }
}
