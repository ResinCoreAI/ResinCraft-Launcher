// Browser preview of the public server list (relay protocol 8): a handful of listings to filter, like, report and
// ask to join, plus each hosted server's own listing. ?list=old previews a relay without the list.
import type {
  Instance,
  TaskInfo,
  AskJoinOutcome,
  JoinAnsweredEvent,
  JoinState,
  ListedServer,
  ListingInfo,
  ListingPack,
  ListingStatus,
  MyListing,
  ServerInfo,
  ServerListing,
  ServerListPage,
  ServerListQuery
} from '@shared/types'
import { mockMailAdmin, mockWelcomeAdmin } from './mock-mail'
import { mockCommunityAdmin } from './mock-community'
import { mockSharesAdmin } from './mock-sharedinst'
import { mockChatAdmin, mockDriveAdmin } from './mock-chat'
import { mockConsoleLoginsAdmin, mockResinAdmin } from './mock-resin'
import { mockStreamAdmin } from './mock-stream'
import { mockFmchAdmin } from './mock-fmch'
import { mockCapesAdmin } from './mock-capes'
import { mockWalletAdmin, walletAdminOn } from './mock-wallet'
import { mockEngine } from './mock-engine'

const CATEGORIES = ['smp', 'survival', 'pvp', 'minigames', 'creative', 'modded', 'skyblock', 'anarchy', 'roleplay', 'economy', 'factions', 'prison', 'parkour', 'hardcore', 'vanilla', 'towny', 'lifesteal', 'bedwars']

const wait = <T>(v: T, ms = 450) => new Promise<T>((r) => setTimeout(() => r(v), ms))
const old = () => new URLSearchParams(location.search).get('list') === 'old'
const now = () => Math.floor(Date.now() / 1000)

const LISTED: ListedServer[] = [
  { id: 'rc-puirkle3', title: 'Puirkle SMP', description: 'A friendly survival server for friends and friends of friends. No griefing, weekly build contests, and a shared nether hub.', tags: ['smp', 'survival', 'friends'], region: 'asia', language: 'th', version: '1.21.1', version_min: '1.7.2', version_max: '26.3', bedrock_min: '26.30', bedrock_max: '26.52', edition: 'java', modded: false, address: 'puirkle3.rscraft.resincore.tech', crossplay: true, bedrock_address: 'puirkle3.rscraft.resincore.tech:24011', resincraft: true, online: true, players: 3, max_players: 20, motd: 'Welcome back!', icon: null, likes: 12, join_requests: true, website: null, discord: 'https://discord.gg/example', listed_at: now() - 86400 * 3, last_seen: now() },
  { id: 's-a1', title: 'Skyward Isles', description: 'Skyblock with custom islands, an economy and seasonal events.', tags: ['skyblock', 'economy'], region: 'eu', language: 'en', version: '1.20.4', edition: 'java', modded: false, address: 'play.skyward.example', crossplay: true, offline: true, promo: 'sponsored', resincraft: false, online: true, players: 148, max_players: 500, motd: 'Season 7 is live', icon: null, likes: 340, join_requests: false, website: 'https://skyward.example', discord: null, listed_at: now() - 86400 * 40, last_seen: now() },
  { id: 'rc-create-lab', title: 'Create Lab', description: 'Modded server running Create and friends. Big factories, trains everywhere.', tags: ['modded', 'smp', 'create'], region: 'na', language: 'en', version: '1.20.1', edition: 'java', modded: true, address: 'create-lab.rscraft.resincore.tech', modpack: { name: 'Create: Above and Beyond', source: 'curseforge', project_id: '542763', version: '1.3' }, pack: { url: 'https://rscraft.resincore.tech/packs/rc-create-lab.mrpack', size: 5_200_000, sha256: 'cd34', name: 'Create Lab pack', version: '1.3', mc_version: '1.20.1', loader: 'forge', updated_at: now() - 3600 }, pinned: true, promo: 'recommended', resincraft: true, online: false, players: 0, max_players: 10, motd: null, icon: null, likes: 27, join_requests: true, website: null, discord: null, listed_at: now() - 86400 * 9, last_seen: now() - 7200 },
  { id: 's-b2', title: 'Arena Rush', description: 'Fast PvP minigames: bedwars, duels and kit battles.', tags: ['pvp', 'minigames', 'bedwars'], region: 'sa', language: 'pt-BR', version: '1.8', edition: 'java', modded: false, address: 'arenarush.example', offline: true, resincraft: false, online: true, players: 61, max_players: 200, motd: 'Duels 2x XP', icon: null, likes: 88, join_requests: false, website: null, discord: 'https://discord.gg/arena', listed_at: now() - 86400, last_seen: now() },
  { id: 'rc-pack-smp', title: 'Puirkle Pack SMP', description: 'Our own Fabric pack: Create, Farmer’s Delight and a few client mods. The launcher installs it for you and keeps it up to date.', tags: ['modded', 'smp'], region: 'asia', language: 'en', version: '1.21.1', edition: 'java', modded: true, address: 'pack-smp.rscraft.resincore.tech', pack: { url: 'https://rscraft.resincore.tech/packs/rc-pack-smp.json', format: 2, size: 4_100, sha256: 'ef56', name: 'Puirkle Pack', version: '2026.12.03-1200', mc_version: '1.21.1', loader: 'fabric', updated_at: now() - 1800 }, pack_required: true, resincraft: true, online: true, players: 5, max_players: 20, motd: 'Pack v12 is out!', icon: null, likes: 19, join_requests: false, website: null, discord: null, listed_at: now() - 86400 * 5, last_seen: now() },
  { id: 's-c3', title: 'Pocket Valley', description: 'Bedrock survival with land claims, for phones, consoles and PC.', tags: ['survival', 'towny'], region: 'oceania', language: 'en', version: '1.21.40', edition: 'bedrock', modded: false, address: 'valley.example:19132', resincraft: false, online: true, players: 9, max_players: 40, motd: 'Pocket Valley', icon: null, likes: 15, join_requests: false, website: null, discord: null, listed_at: now() - 86400 * 2, last_seen: now() }
]

const clientPacks: Record<string, ListingPack | undefined> = {}

/** "Players must use my pack": the player's instance of each listing's pack and the version it has (engine
 * clientplan.rs). `?pack=old` starts with an older Puirkle Pack installed, to preview update-then-join. */
const packInstalls: Record<string, { instanceId: string; version: string }> = {}
let addInstance: ((inst: Instance) => void) | undefined
/** mock.ts hands over how to add an instance to its list (a pack installed as an instance of its own). */
export function setMockPackInstanceMaker(add: (inst: Instance) => void) {
  addInstance = add
  if (new URLSearchParams(location.search).get('pack') === 'old' && !packInstalls['rc-pack-smp']) {
    add(packInstance('rc-pack-smp'))
    packInstalls['rc-pack-smp'] = { instanceId: 'pack-rc-pack-smp', version: '2026.11.20-0900' }
  }
}
function packInstance(listing: string): Instance {
  const s = LISTED.find((l) => l.id === listing)!
  return { id: `pack-${listing}`, name: s.pack?.name || s.title, mcVersion: s.pack?.mc_version || s.version, loader: 'fabric', loaderVersion: '0.16.10', color: '#a78bfa', createdAt: Date.now(), playtime: 0 }
}
/** Brings the pack's instance to the listing's version, in the dock like the engine's task. */
async function updatePack(listing: string): Promise<string> {
  const s = LISTED.find((l) => l.id === listing)!
  const known = packInstalls[listing]
  if (known && known.version === s.pack!.version) return known.instanceId
  const name = s.pack!.name || s.title
  const task: TaskInfo = { id: `pack-${Date.now()}`, title: `Installing ${name}'s files`, titleText: { key: 'clientPack.installing', text: `Installing ${name}'s files`, params: { name } }, state: 'running', instanceId: known?.instanceId, cancellable: true }
  const emit = (patch: Partial<TaskInfo>) => mockEngine.emitTask({ ...task, ...patch })
  for (let done = 0; done <= 12; done += 3) {
    emit({ detail: `Files (${done}/12)`, detailText: { key: 'clientPack.files', text: `Files (${done}/12)`, params: { done, total: 12 } }, progress: done / 12 })
    await wait(null, 300)
  }
  emit({ state: 'done', progress: 1 })
  if (!known) addInstance?.(packInstance(listing))
  packInstalls[listing] = { instanceId: known?.instanceId ?? `pack-${listing}`, version: s.pack!.version }
  return packInstalls[listing].instanceId
}
/** The engine's packgate.rs before a join: another instance is refused; the pack's own is updated first. */
export async function mockPackGate(address: string, instanceId: string | undefined): Promise<void> {
  const key = (a: string) => a.trim().toLowerCase().replace(/:25565$/, '')
  const s = LISTED.find((l) => l.pack_required && l.pack && key(l.address) === key(address))
  if (!s || !s.pack) return
  const mine = packInstalls[s.id]?.instanceId
  if (mine !== instanceId) {
    const pack = s.pack.name || s.title
    const text = `${s.title} only lets players join with its own pack, ${pack}.`
    throw Object.assign(new Error(text), {
      key: 'packGate.needsPack',
      params: { server: s.title, pack, listing: s.id, address: s.address, url: s.pack.url, sha256: s.pack.sha256, format: s.pack.format ?? 0, version: s.pack.version, instance: mine ?? '' }
    })
  }
  await updatePack(s.id)
}

/** A few backups of `world` for the preview's Restore lists: two auto backups and one made by hand. */
export function mockBackups(world: string) {
  const at = (hoursAgo: number) => Date.now() - hoursAgo * 3_600_000
  const name = (ms: number, auto: boolean) => {
    const d = new Date(ms)
    const p = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-00_${world}${auto ? '_auto' : ''}.zip`
  }
  return [
    { file: name(at(0.5), true), world, at: at(0.5), size: 48_200_000, auto: true },
    { file: name(at(1), true), world, at: at(1), size: 47_900_000, auto: true },
    { file: name(at(26), false), world, at: at(26), size: 45_100_000, auto: false }
  ]
}
const isAdmin = () => new URLSearchParams(location.search).get('admin') === '1'
let adminUnlocked = false
/** The relay dashboard's JSON API as the Admin page calls it (GET /api/listings, POST /api/listings/<route>). */
const bans: { uuid: string; name: string; reason: string; at: number; until: number | null }[] = []
const reports = [{ id: 'r1', listing: 's-b2', title: 'Arena Rush', address: 'arenarush.example', reporterName: 'Steve', reason: 'Asks for passwords in chat', at: now() - 3600 }]
const pendingList = [{ id: 's-p1', title: 'Ocean Kingdoms', description: 'Roleplay towns by the sea.', tags: ['roleplay', 'towny'], address: 'ocean.example' }]
const asItem = (s: ListedServer, state: string) => ({
  ...s,
  kind: s.resincraft ? 'resincraft' : s.id.startsWith('a-') ? 'admin' : 'submitted',
  owner: s.id.startsWith('a-') ? '' : 'uuid-' + s.id,
  ownerName: s.id.startsWith('a-') ? undefined : 'Owner of ' + s.title,
  ownerBanned: bans.some((b) => b.uuid === 'uuid-' + s.id),
  promo: s.promo ? { kind: s.promo, until: null, order: 0, active: true } : null,
  state,
  reports: reports.filter((r) => r.listing === s.id).length,
  maxPlayers: s.max_players
})
async function mockAdminCall(method: string, path: string, body?: unknown): Promise<unknown> {
  if (!adminUnlocked) throw new Error('The relay refused: unlock the admin API first')
  await wait(null, 300)
  const b = (body ?? {}) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  const find = (id: string) => LISTED.find((s) => s.id === id)
  const relay = relayMock(method, path, b)
  if (relay !== undefined) return relay
  if (method === 'GET') {
    return {
      settings: adminSettings,
      settingsOverridden: false,
      counts: { listed: LISTED.length, pending: pendingList.length, hidden: 0 },
      pending: pendingList.map((p) => ({ ...p, kind: 'submitted', edition: 'java', version: '1.21.1', modded: false, pinned: false, owner: 'uuid-p', ownerName: 'Alex', state: 'pending', likes: 0, reports: 0, online: true, players: 4, maxPlayers: 30 })),
      featured: LISTED.filter((s) => s.promo).map((s) => asItem(s, 'listed')),
      listings: LISTED.map((s) => asItem(s, 'listed')),
      bans,
      reports
    }
  }
  const route = path.replace('/api/listings/', '')
  const s = b.id ? find(b.id) : undefined
  if (route === 'approve' || route === 'reject') pendingList.splice(pendingList.findIndex((p) => p.id === b.id), 1)
  else if (route === 'pin' && s) s.pinned = true
  else if (route === 'unpin' && s) s.pinned = false
  else if (route === 'promo' && s) s.promo = b.promo?.kind ?? null
  else if (route === 'remove' && s) LISTED.splice(LISTED.indexOf(s), 1)
  else if (route === 'ban') bans.push({ uuid: b.uuid ?? 'uuid-' + (b.id ?? b.name), name: b.name ?? (s ? 'Owner of ' + s.title : b.uuid), reason: b.reason ?? '', at: now(), until: b.hours ? now() + b.hours * 3600 : null })
  else if (route === 'unban') bans.splice(bans.findIndex((x) => x.uuid === b.uuid), 1)
  else if (route === 'reports/dismiss' || route === 'reports/hide') reports.splice(reports.findIndex((r) => r.id === b.id), 1)
  else if (route === 'settings') Object.assign(adminSettings, b.settings)
  else if (route === 'tags' && s) s.tags = b.tags
  else if (route === 'edit' && s) Object.assign(s, b.listing, { address: b.address || s.address })
  else if (route === 'add') {
    const l = b.listing as ListingInfo
    LISTED.push({ ...l, id: 'a-' + Math.random().toString(36).slice(2, 6), address: b.address, resincraft: false, online: false, players: 0, max_players: 0, likes: 0, join_requests: false, listed_at: now(), pinned: !!b.pinned, promo: b.promo?.kind ?? null } as ListedServer)
  }
  return { ok: true }
}
/** The relay dashboard's other routes for the preview (undefined: not one of them). */
let twoFactorDone = false
let service = { state: 'on', message: null as string | null, since: now() - 86400 }
const relayEvents = [
  { id: 1, at: now() - 3600, kind: 'online', text: 'puirkle3 came online (Puirkle_Gamer)', ip: '203.0.113.9' },
  { id: 2, at: now() - 1800, kind: 'join', text: 'a player joined puirkle3' },
  { id: 3, at: now() - 600, kind: 'admin', text: 'admin Puirkle_Gamer (Puirkle_Gamer) via launcher: approved Ocean Kingdoms' }
]
const relayReports = [
  { id: '1044', type: 'down', title: 'Can’t join any server through the relay', message: 'Every server says “Connection timed out” since about 20 minutes ago.', steps: '', expected: '', service: 'java,console', address: 'mc.example.net', since: 'hour', version: '1.6.1', os: 'windows', name: 'Alex', email: '', at: Math.floor(Date.now() / 1000) - 600, seen: false },
  { id: '1043', type: 'crash', title: 'Crash when opening Discover on a modpack', message: 'The launcher closes as soon as I click Discover inside my Fabric pack.', steps: '1. Open the pack\n2. Click Discover', expected: 'The mod list opens.', service: '', address: '', since: '', version: '1.6.1', os: 'windows', name: 'Puirkle_Gamer', email: '', at: Math.floor(Date.now() / 1000) - 7200, seen: false },
  { id: '1041', type: 'idea', title: 'Let me pin instances to the top', message: 'I play two packs a lot; pinning them above the rest would save a scroll.', steps: '', expected: '', service: '', address: '', since: '', version: '1.6.0', os: 'macos', name: '', email: 'player@example.com', at: Math.floor(Date.now() / 1000) - 86400 * 2, seen: true }
]

// Admin → Dev: invites and the Dev build.
let devInvites = [
  { uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: 'Alex', addedAt: now() - 86400 * 3, addedBy: 'Admin Puirkle_Gamer', developer: false },
  { uuid: '8667ba71-b85a-4004-af54-457a9734eed7', name: 'Puirkle', addedAt: now() - 86400 * 9, addedBy: 'Admin Puirkle_Gamer', developer: true }
]
// ?developer=1 previews a developer (not an admin): the Admin page shows only Dev.
const isDeveloper = () => new URLSearchParams(location.search).get('developer') === '1'
let devBuild: { version: string; notes: string; uploadedAt: number; platforms: { target: string; size: number; uploadedAt: number }[] } | null = {
  version: '1.6.2-dev.202611221530',
  notes: 'New skins page',
  uploadedAt: now() - 5400,
  platforms: [{ target: 'windows-x86_64', size: 14_200_000, uploadedAt: now() - 5400 }]
}
// Our mods' Dev builds (relay devmods.rs, uploaded by release-dev-mod.bat); Resin Controller is half uploaded.
let devMods = [
  { id: 'ResinHUD', version: '0.2.0', notes: 'Armor and potion widgets', uploadedAt: now() - 3 * 3600, files: 5, ready: 5, size: 1_840_000 },
  { id: 'ResinSkyblock', version: '0.1.0', notes: '', uploadedAt: now() - 86400 * 2, files: 4, ready: 4, size: 2_310_000 },
  { id: 'ResinController', version: '0.1.1', notes: 'Rumble on Forge', uploadedAt: now() - 600, files: 19, ready: 12, size: 7_420_000 }
]
function devMock(method: string, p: string, b: Record<string, any>, admin = true): unknown { // eslint-disable-line @typescript-eslint/no-explicit-any
  const by = admin ? 'Admin Puirkle_Gamer' : 'Developer Puirkle'
  if (method === 'POST' && p === '/api/devs/add') {
    const who = String(b.who ?? '').trim()
    if (devInvites.some((a) => a.name.toLowerCase() === who.toLowerCase())) throw new Error('The relay refused: that account is invited already')
    devInvites = [...devInvites, { uuid: crypto.randomUUID(), name: who, addedAt: now(), addedBy: by, developer: false }]
  } else if (method === 'POST' && p === '/api/devs/remove') {
    if (!admin && devInvites.some((a) => a.uuid === b.uuid && a.developer)) throw new Error("The relay refused: only an admin can take back a developer's invite")
    devInvites = devInvites.filter((a) => a.uuid !== b.uuid)
  } else if (method === 'POST' && p === '/api/devs/developer') {
    if (!admin) throw new Error('The relay refused: only an admin can make a developer')
    devInvites = devInvites.map((a) => (a.uuid === b.uuid ? { ...a, developer: !!b.on } : a))
  } else if (method === 'POST' && p === '/api/devs/build/remove') devBuild = null
  else if (method === 'POST' && p === '/api/devs/mods/remove') devMods = devMods.filter((m) => m.id !== b.id)
  return { invites: devInvites, build: devBuild, uploads: true, mods: devMods, ...(admin ? {} : { you: { uuid: '8667ba71-b85a-4004-af54-457a9734eed7', name: 'Puirkle' } }) }
}

function relayMock(method: string, path: string, b: Record<string, any>): unknown { // eslint-disable-line @typescript-eslint/no-explicit-any
  const p = path.split('?')[0]
  const limits = { tunnels_per_account: 3, names_per_account: 5, connections_per_tunnel: 50, connections_per_ip: 0, agents_per_ip: 0, monthly_gb_per_account: 100, handshake_timeout_secs: 10, idle_timeout_secs: 300, logins_per_ip_per_hour: 30, name_expiry_days: 180, session_days: 30, max_pending_handshakes: 200, session_minutes: 120, session_warn_minutes: [15, 5, 1], session_continue_minutes: 15, topup_gb: 30, topups_per_month: 3, topup_low_gb: 1, max_domains: 3, join_requests_per_ip: 5, join_requests_per_server: 30 }
  // ?require2fa=1: the relay wants 2FA before anything else (until it's set up here).
  if (new URLSearchParams(location.search).get('require2fa') === '1' && !twoFactorDone && !p.startsWith('/api/users/2fa')) throw new Error('The relay refused: set up two-factor sign-in first')
  if (p === '/api/mail' || p.startsWith('/api/mail/')) return mockMailAdmin(method, p, b)
  if (p === '/api/welcome' || p.startsWith('/api/welcome/')) return mockWelcomeAdmin(method, p, b)
  if (p === '/api/chat-admin' || p.startsWith('/api/chat-admin/')) return mockChatAdmin(method, p, b)
  if (p === '/api/resin-admin' || p.startsWith('/api/resin-admin/')) return mockResinAdmin(method, path, b)
  if (p === '/api/console-logins-admin' || p.startsWith('/api/console-logins-admin/')) return mockConsoleLoginsAdmin(method, path, b)
  if (p === '/api/stream-admin' || p.startsWith('/api/stream-admin/')) return mockStreamAdmin(method, p, b)
  if (p === '/api/fmch-admin' || p.startsWith('/api/fmch-admin/')) return mockFmchAdmin(method, p, b)
  if (p === '/api/capes-admin' || p.startsWith('/api/capes-admin/')) return mockCapesAdmin(method, path, b)
  if (p === '/api/shares' || p.startsWith('/api/shares/')) return mockSharesAdmin(method, p, b)
  if (p === '/api/community-admin' || p.startsWith('/api/community-admin/')) return mockCommunityAdmin(method, p === '/api/community-admin' ? '/api/community-admin/queue' : p, b)
  if (p === '/api/storage' || p.startsWith('/api/storage/')) return mockDriveAdmin(method, p, b, new URLSearchParams(path.split('?')[1] ?? '').get('folder'))
  if (method === 'POST' && p === '/api/users/2fa/setup')
    return { secret: 'JBSWY3DPEHPK3PXPJBSWY3DP', uri: 'otpauth://totp/ResinCraft%20Relay:Puirkle_Gamer?secret=JBSWY3DPEHPK3PXPJBSWY3DP&issuer=ResinCraft%20Relay&algorithm=SHA1&digits=6&period=30' }
  if (method === 'POST' && p === '/api/users/2fa/confirm') {
    if (b.code !== '123456') throw new Error('The relay refused: that code isn’t right (set it up again if it keeps failing)')
    twoFactorDone = true
    return { ...(relayMock('GET', '/api/users', {}) as object), recoveryCodes: ['k7qm-2xpa', 'p3nd-8wqe', 'a9vz-4tkr', 'm2cx-7yhb', 'q8fe-1nsd', 'w4lg-6uop', 'z1rt-5mkc', 'h6bn-3ejv', 'c5ys-9adw', 'v2qp-0gtx'] }
  }
  if (method === 'POST' && p === '/api/service') return (service = { ...service, state: b.state, message: b.message || null, since: now() })
  if (p.startsWith('/api/payments/wallet')) return mockWalletAdmin(method, path, b, pay.subs, pay.products)
  if (p === '/api/payments' || p.startsWith('/api/payments/')) return { ...(paymentsMock(method, p, b) as object), walletOn: walletAdminOn() }
  // Admin → Status → Relay: the relay's health and its status notices (relay status.rs).
  if (p === '/api/status' || p.startsWith('/api/status/')) return relayStatusMock(method, p, b)
  // SkyBlock prices for Resin Skyblock (admin card on the Status page).
  if (p === '/api/skyblock') {
    const now = Math.floor(Date.now() / 1000)
    const src = (ttlSecs: number, ago: number, extra = {}) => ({ ttlSecs, okAt: now - ago, updatedMs: (now - ago - 20) * 1000, failing: false, error: null, ...extra })
    return {
      enabled: true, path: '/api/skyblock/prices', served: 4821, refreshing: false, lastRefreshAt: now - 74, lastRefreshMs: 6400,
      bodyBytes: 1_840_000, bodyGzipBytes: 412_000,
      counts: { bazaar: 1389, lbin: 6120, npc: 2210, unreadable: 3, pages: 43 },
      sources: {
        bazaar: src(120, 74), auctions: src(300, 74, { error: { text: 'page 12: timed out', at: now - 3600 } }),
        items: src(21600, 9000), election: src(1800, 600)
      },
      mayor: { name: 'Diana', perks: ['Lucky!', 'Mythological Ritual'], minister: 'Foxy', year: 412 }
    }
  }
  if (p === '/api/devs' || p.startsWith('/api/devs/')) return devMock(method, p, b)
  if (method === 'POST' && p.startsWith('/api/reports/')) {
    const r = relayReports.find((x) => x.id === b.id)
    if (p === '/api/reports/email') {
      // Written back through the status checker's mailbox (relay reports.rs email_reporter).
      if (!r) throw new Error('no such report')
      if (!r.email) throw new Error('this report has no email to write to')
      if (!String(b.subject ?? '').trim() || !String(b.message ?? '').trim()) throw new Error('a subject and a message are needed')
      ;(r as { mails?: { at: number; subject: string }[] }).mails = [...((r as { mails?: { at: number; subject: string }[] }).mails ?? []), { at: Math.floor(Date.now() / 1000), subject: String(b.subject) }]
      r.seen = true
      return { ok: true }
    }
    if (p === '/api/reports/seen-all') relayReports.forEach((x) => (x.seen = true))
    else if (p === '/api/reports/delete' && r) relayReports.splice(relayReports.indexOf(r), 1)
    else if (r) r.seen = p === '/api/reports/seen'
    return { ok: true }
  }
  if (method === 'POST' && !p.startsWith('/api/listings')) return { ok: true }
  switch (p) {
    case '/api/service':
      return service
    case '/api/overview':
      return { version: '0.9.0', baseDomain: 'rscraft.resincore.tech', uptimeSecs: 93_600, tunnels: 2, players: 7, names: 41, bans: 2, month: '2026-10', trafficMonth: 48_300_000_000, capPerAccount: 100_000_000_000, launchers: 5, forwardedTotal: 1200, offlineAnswered: 30, signInFailures: 1, service, sessionMinutes: 120 }
    case '/api/tunnels':
      return [
        { name: 'puirkle3', address: 'puirkle3.rscraft.resincore.tech', owner: '8667ba71-b85a-4004-af54-457a9734eed7', ownerName: 'Puirkle_Gamer', since: now() - 3600, players: 3, bytesIn: 21_000_000, bytesOut: 310_000_000, secsLeft: null, unlimited: true, unlimitedTime: false, continues: 0, bedrockPort: 24011, bedrockOnly: false },
        { name: 'create-lab', address: 'create-lab.rscraft.resincore.tech', owner: '069a79f4-44e9-4726-a5be-fca90e38aaf5', ownerName: 'Alex', since: now() - 5400, players: 4, bytesIn: 9_000_000, bytesOut: 120_000_000, secsLeft: 480, unlimited: false, unlimitedTime: false, continues: 1, bedrockPort: null, bedrockOnly: false, ownData: { extra: 20_000_000_000, used: 3_500_000_000 } }
      ]
    case '/api/names':
      return {
        total: 2,
        names: [
          { name: 'puirkle3', owner: '8667ba71-b85a-4004-af54-457a9734eed7', ownerName: 'Puirkle_Gamer', created: now() - 86400 * 30, lastUsed: now(), online: true, assigned: false, domain: { domain: 'play.puirkle.com', state: 'verified', routeOk: true, https: { serving: true } } },
          { name: 'create-lab', owner: '069a79f4-44e9-4726-a5be-fca90e38aaf5', ownerName: 'Alex', created: now() - 86400 * 9, lastUsed: now(), online: true, assigned: false, domain: null }
        ],
        reserved: ['hypixel'],
        builtinReserved: ['about', 'abuse', 'admin', 'relay']
      }
    case '/api/bans':
      return { uuids: [{ uuid: '11111111-2222-3333-4444-555566667777', name: 'Griefer42', reason: 'spam', at: now() - 7200, expires: now() + 86400 }], ips: [], fromConfig: { uuids: [], ips: [] } }
    case '/api/usage':
      return {
        accountUnlimited: ['tunnels_per_account', 'session_minutes', 'monthly_gb_per_account'],
        accountKeys: ['tunnels_per_account', 'names_per_account', 'monthly_gb_per_account', 'session_minutes', 'max_domains'],
        limits,
        special: [{ uuid: '8667ba71-b85a-4004-af54-457a9734eed7', name: 'Puirkle_Gamer', own: { tunnels_per_account: 5, session_minutes: 'unlimited' }, since: now() - 86400 }],
        month: '2026-10',
        cap: 100_000_000_000,
        total: 48_300_000_000,
        topupBytes: 30_000_000_000,
        topupsPerMonth: 3,
        lowBytes: 1_000_000_000,
        accounts: [
          { uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: 'Alex', bytes: 82_000_000_000, cap: 100_000_000_000, extra: 0, topups: 0, servers: [{ name: 'create-lab', extra: 20_000_000_000, used: 3_500_000_000 }], unlimited: false, unlimitedTime: false, percent: 82, online: 1 },
          { uuid: '8667ba71-b85a-4004-af54-457a9734eed7', name: 'Puirkle_Gamer', bytes: 12_000_000_000, cap: 0, extra: 0, topups: 0, unlimited: true, unlimitedTime: false, percent: 0, online: 1 }
        ]
      }
    case '/api/limits/clear':
      return { ok: true }
    case '/api/settings':
      return { limits, fileLimits: { ...limits, session_minutes: 90 }, limitsOverridden: true, noServer: { message: true, version: 'Offline', title: 'This server is offline' }, restartOnly: ['max_pending_handshakes'] }
    case '/api/reports':
      return { reports: relayReports, unseen: relayReports.filter((r) => !r.seen).length, keepDays: 90, keep: 500 }
    case '/api/events':
      return relayEvents.filter((e) => e.id > Number(new URLSearchParams(path.split('?')[1] ?? '').get('since') ?? 0))
    case '/api/users':
      return {
        users: [
          { name: 'Puirkle_Gamer', minecraftUuid: '8667ba71-b85a-4004-af54-457a9734eed7', minecraftName: 'Puirkle_Gamer', createdAt: now() - 86400 * 2, createdBy: 'relay.toml', lastLogin: now() - 60, you: true, twoFactor: false, recoveryLeft: 0, microsoft: true, microsoftOff: false, launchers: [{ id: 'abc', device: 'PUIRKLE-PC', account: '8667ba71', createdAt: now() - 3600, lastUsed: now() - 60 }] },
          { name: 'Alex', minecraftUuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', minecraftName: 'Alex', createdAt: now() - 86400, createdBy: 'Puirkle_Gamer', lastLogin: null, you: false, twoFactor: true, recoveryLeft: 9, microsoft: true, microsoftOff: false, launchers: [] }
        ],
        legacy: [],
        you: 'Puirkle_Gamer',
        passwordSet: true,
        require2fa: false,
        microsoft: true
      }
  }
  return undefined
}

/** Admin → Payments for the preview: the relay's /api/payments with a few changes kept. */
type Row = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const pay = {
  enabled: true,
  switchFromFile: false,
  creditUnused: false,
  moves: { on: false, fromFile: true },
  storeOpen: { on: true, fromFile: true },
  free: { servers: 1, names: 1, monthly_gb: 20, bonus_gb: 0, session_minutes: 120 },
  freeFromFile: false,
  fileFree: { servers: 1, names: 1, monthly_gb: 10, bonus_gb: 0, session_minutes: 120 },
  currency: 'thb',
  stripe: { secretKey: true, publishableKey: true, webhookSecret: true, testMode: true, ready: true, webhookUrl: 'https://rscraft.resincore.tech/stripe/webhook' },
  products: [
    { id: 'addon-server', name: '+1 server', description: '', kind: 'addon', grants: { servers: 1 }, monthly: 6900, yearly: 69000, on_sale: true, order: 1, stripe_product: 'prod_Mock1', stripe_price_monthly: 'price_M1', stripe_price_yearly: 'price_Y1', active: 4, icon: 'server' },
    { id: 'addon-unlimited-traffic', name: 'Unlimited traffic', description: '', kind: 'addon', grants: { unlimited_traffic: true }, monthly: 16900, yearly: 169000, on_sale: true, order: 3, stripe_product: '', active: 2 },
    { id: 'pack-219', name: 'Creator pack', description: 'Two servers, unlimited traffic', kind: 'pack', grants: { servers: 1, names: 1, unlimited_traffic: true, no_session_limit: true }, monthly: 21900, yearly: 219000, on_sale: false, order: 10, stripe_product: 'prod_Mock3', active: 0, badge: 'Popular', highlight: true, icon: 'star' },
    // The relay's two default add-ons (seeded off sale).
    { id: 'addon-session-120', name: 'Longer sessions +120 min', description: '', kind: 'addon', grants: { servers: 0, names: 0, traffic_gb: 0, session_minutes: 120, unlimited_traffic: false, no_session_limit: false, whitelist_page: false }, monthly: 1900, yearly: 19000, on_sale: false, order: 20, stripe_product: '', active: 1, refundable: true, icon: 'clock' },
    { id: 'addon-session-240', name: 'Longer sessions +240 min', description: '', kind: 'addon', grants: { servers: 0, names: 0, traffic_gb: 0, session_minutes: 240, unlimited_traffic: false, no_session_limit: false, whitelist_page: false }, monthly: 3500, yearly: 35000, on_sale: false, order: 21, stripe_product: '', active: 0, refundable: true, icon: 'clock' }
  ] as Row[],
  productIcons: ['clock', 'database', 'server', 'tag', 'infinity', 'globe', 'star', 'gift', 'shield', 'bolt'],
  subs: [
    { id: 'pi_mock1', uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: 'Alex', product: 'addon-server', yearly: false, status: 'paid', period_end: now() + 86400 * 12, cancel_at_period_end: false, amount: 6900, source: 'once', method: 'promptpay', active: true },
    { id: 'sub_mock2', uuid: '8667ba71-b85a-4004-af54-457a9734eed7', name: 'Puirkle_Gamer', product: 'addon-unlimited-traffic', yearly: true, status: 'active', period_end: now() + 86400 * 200, cancel_at_period_end: false, amount: 169000, source: 'stripe', active: true },
    { id: 'grant-abc', uuid: '11111111-2222-3333-4444-555566667777', name: 'Steve', product: 'pack-219', yearly: false, status: 'active', period_end: 0, cancel_at_period_end: false, amount: 0, source: 'admin', active: true, note: 'Thanks for testing the relay' }
  ] as Row[],
  promos: [{ code: 'SUMMER25', percent_off: 25, duration: 'once', products: ['addon-server'], active: true, usable: true, uses: 3, max_redemptions: 50, expires_at: now() + 86400 * 20, below_minimum: [] }] as Row[],
  gifts: [{ code: 'STREAM-7QX2', product: 'addon-unlimited-traffic', days: 30, max_uses: 1, active: true, usable: false, note: 'giveaway', redeemed: [{ uuid: 'x', name: 'Alex', at: now() - 3600 }] }] as Row[],
  access: {
    cutoff: true,
    graceDays: 3,
    grace: [{ uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: 'Alex', until: now() + 86400 * 2, servers: 2, names: 2, serversAfter: 1, namesAfter: 1, willPause: ['create-lab'] }],
    cut: [{ uuid: '22222222-2222-3333-4444-555566667777', name: 'Notch', since: now() - 86400, paused: ['old-smp'] }]
  },
  angpao: [
    { at: now() - 7200, uuid: 'x', name: 'Alex', voucher: '019a2b…', amount: 10000, price: 6900, items: ['addon-server'], result: 'ok', overpaid: 3100, sub: 'pi_tm1' },
    { at: now() - 3600, uuid: 'y', name: 'Steve', voucher: '77ab01…', amount: 0, price: 6900, items: ['addon-server'], result: 'this angpao has been claimed already', overpaid: 0, sub: '' }
  ],
  promptpayRefused: false,
  truemoney: { on: true, phone: '0369', enabled: true, fromFile: true }
}
function paymentsMock(method: string, p: string, b: Row): unknown {
  const product = pay.products.find((x) => x.id === b.id)
  if (method !== 'POST') return pay
  if (p.endsWith('/switch')) pay.enabled = !!b.on
  else if (p.endsWith('/credit')) pay.creditUnused = !!b.on
  else if (p.endsWith('/store')) pay.storeOpen = b.reset ? { on: true, fromFile: true } : { on: !!b.on, fromFile: false }
  else if (p.endsWith('/moves')) pay.moves = b.reset ? { on: false, fromFile: true } : { on: !!b.on, fromFile: false }
  else if (p.endsWith('/free')) pay.free = b.reset ? { ...pay.fileFree } : { ...pay.free, ...b }
  else if (p.endsWith('/product/sale') && product) {
    if (b.on && !product.monthly && !product.yearly) throw new Error('The relay refused: on_sale: it needs a monthly or a yearly price first')
    product.on_sale = !!b.on
  } else if (p.endsWith('/product/duplicate') && product) {
    let made = b.new_id || `${product.id}-copy`
    for (let n = 2; pay.products.some((x) => x.id === made); n++) made = `${product.id}-copy-${n}`
    pay.products.push({ ...product, id: made, name: `${product.name} (copy)`, on_sale: false, stripe_product: '', stripe_price_monthly: '', stripe_price_yearly: '', active: 0 })
    return { ...pay, made }
  }
  else if (p.endsWith('/product/remove')) pay.products = pay.products.filter((x) => x.id !== b.id)
  else if (p.endsWith('/product/stripe') && product) product.stripe_product = 'prod_Made'
  else if (p.endsWith('/product')) {
    if (!product && !/^[a-z0-9][a-z0-9-]{1,39}$/.test(String(b.id ?? ''))) throw new Error('The relay refused: id: 2-40 lowercase letters, digits and dashes')
    if (String(b.badge ?? '').length > 20) throw new Error('The relay refused: badge: at most 20 characters')
    if ((b.grants?.session_minutes ?? 0) > 43200) throw new Error('The relay refused: grants.session_minutes: at most 43200 (use no_session_limit for no limit)')
    if (b.on_sale && !b.monthly && !b.yearly) throw new Error('The relay refused: on_sale: it needs a monthly or a yearly price')
    const cents = { monthly: Math.round(b.monthly * 100), yearly: Math.round(b.yearly * 100) }
    if (product) Object.assign(product, b, cents)
    else pay.products.push({ ...b, ...cents, active: 0 })
  } else if (p.endsWith('/promo')) {
    if (pay.promos.some((x) => x.code === String(b.code).toUpperCase())) throw new Error('The relay refused: that code is taken')
    pay.promos.unshift({ ...b, code: String(b.code).toUpperCase(), amount_off: b.amount_off ? b.amount_off * 100 : undefined, active: true, usable: true, uses: 0, products: b.products ?? [] })
  } else if (p.endsWith('/sale')) {
    const list = ((pay as unknown as { sales?: Record<string, unknown>[] }).sales ??= [])
    const now = Math.floor(Date.now() / 1000)
    const sale = { ...b, id: b.id ?? `sale-${now}`, active: true, created: now, by: 'Admin Puirkle', live: b.repeat === 'once' ? Number(b.start) <= now && now < Number(b.end) : false, ends: null, next: null, ended: false, items: b.items ?? {} }
    const i = list.findIndex((x) => x.id === sale.id)
    if (i >= 0) list[i] = sale
    else list.unshift(sale)
  } else if (p.endsWith('/sale/off') || p.endsWith('/sale/remove')) {
    const list = ((pay as unknown as { sales?: Record<string, unknown>[] }).sales ??= [])
    const i = list.findIndex((x) => x.id === b.id)
    if (i >= 0) {
      if (p.endsWith('/remove')) list.splice(i, 1)
      else Object.assign(list[i], { active: false, live: false, ended: true })
    }
  } else if (p.endsWith('/gift/send')) {
    if (!b.player) throw new Error('The relay refused: player: a Minecraft name or UUID')
  } else if (p.endsWith('/promo/off') || p.endsWith('/gift/off')) {
    const c = [...pay.promos, ...pay.gifts].find((x) => x.code === b.code)
    if (c) Object.assign(c, { active: false, usable: false })
  } else if (p.endsWith('/gift')) {
    const made: string[] = b.code ? [String(b.code).toUpperCase()] : Array.from({ length: b.count ?? 1 }, () => Math.random().toString(36).slice(2, 10).toUpperCase())
    for (const code of made) pay.gifts.unshift({ code, product: b.product, days: b.days, max_uses: b.max_uses, active: true, usable: true, note: b.note, redeemed: [] })
    return { ...pay, made }
  } else if (p.endsWith('/access')) {
    if (b.cutoff !== undefined) pay.access.cutoff = !!b.cutoff
    if (b.grace_days !== undefined) pay.access.graceDays = b.grace_days
  } else if (p.endsWith('/truemoney')) {
    const phone = String(b.phone ?? '').replace(/[- ]/g, '')
    if (b.phone !== undefined && !/^0\d{9}$/.test(phone)) throw new Error("The relay refused: phone: the wallet's 10-digit number, like 0812345678")
    if (b.reset) pay.truemoney = { on: true, phone: '0369', enabled: true, fromFile: true }
    else pay.truemoney = { ...pay.truemoney, ...(b.on !== undefined ? { on: !!b.on, enabled: !!b.on } : {}), ...(phone ? { phone: phone.slice(-4) } : {}), fromFile: false }
  } else if (p.endsWith('/note')) {
    const s = pay.subs.find((x) => x.id === b.id)
    if (s) s.note = String(b.note ?? '').trim() || undefined
  } else if (p.endsWith('/grant')) {
    pay.subs.unshift({ id: 'grant-' + Math.random().toString(36).slice(2, 6), uuid: b.uuid ?? 'uuid-' + b.name, name: b.name ?? '', product: b.product, yearly: false, status: 'active', period_end: b.days ? now() + b.days * 86400 : 0, cancel_at_period_end: false, amount: 0, source: 'admin', active: true, note: b.note || undefined })
  } else if (p.endsWith('/end')) {
    const s = pay.subs.find((x) => x.id === b.id)
    if (s) Object.assign(s, b.at_period_end ? { cancel_at_period_end: true } : { status: 'canceled', active: false })
  }
  return pay
}

const adminSettings = { enabled: true, resincraft_approval: 'auto', submitted_approval: 'manual', max_submissions: 3, report_hide_threshold: 5, max_pack_mb: 50, pack_downloads_per_hour: 60 }

const listings: Record<string, { enabled: boolean; info: ListingInfo; state: ListingStatus['state'] }> = {}
const mine: MyListing[] = []

const score = (s: ListedServer) => (s.online ? 100 : 0) + 20 * Math.log2(1 + s.players) + 10 * Math.log2(1 + s.likes) + (s.resincraft ? 15 : 0)

export function mockServerList(find: (id: string) => ServerInfo) {
  const defaults = (s: ServerInfo): ListingInfo => ({
    title: s.name.slice(0, 48),
    description: '',
    tags: ['survival'],
    region: '',
    language: '',
    version: s.mcVersion,
    edition: s.type === 'bedrock' ? 'bedrock' : 'java',
    modded: false
  })
  const listingOf = (id: string): ServerListing => {
    const s = find(id)
    const l = listings[id]
    return {
      available: !!s.relayName || s.tunnel === 'resin' || s.tunnel === 'auto',
      enabled: !!l?.enabled,
      info: l?.info ?? defaults(s),
      status: l?.enabled ? { id: `rc-${s.relayName ?? 'smp'}`, state: l.state } : undefined,
      unsupported: old(),
      categories: CATEGORIES
    }
  }
  return {
    listing: (id: string) => wait(listingOf(id)),
    setListing: async (id: string, req: { enabled: boolean; info: ListingInfo }) => {
      await wait(null, 700)
      if (req.info.website && !req.info.website.startsWith('https://')) throw new Error('The server list can’t take this: links must start with https://')
      // Like the engine: only its own switch changes "Players must use my pack".
      listings[id] = { ...req, info: { ...req.info, pack_required: listings[id]?.info.pack_required }, state: 'listed' }
      return listingOf(id)
    },
    browseList: async (q: ServerListQuery): Promise<ServerListPage> => {
      if (old()) throw new Error('ResinCraft Relay doesn’t have the server list yet.')
      const text = (q.q ?? '').trim().toLowerCase()
      let list = LISTED.filter(
        (s) =>
          (!text || `${s.title} ${s.description} ${s.tags.join(' ')}`.toLowerCase().includes(text)) &&
          (q.tags ?? []).every((t) => s.tags.includes(t)) &&
          (!q.edition || s.edition === q.edition) &&
          (!q.version || s.version.startsWith(q.version)) &&
          (!q.region || s.region === q.region) &&
          (!q.lang || s.language === q.lang) &&
          (q.modded === undefined || s.modded === q.modded) &&
          (!q.online || s.online) &&
          (!q.crossplay || s.edition === 'bedrock' || !!s.crossplay) &&
          (!q.offline || !!s.offline) &&
          (!q.modpack || (!!s.modpack && (q.modpack.includes(':') ? `${s.modpack.source}:${s.modpack.project_id}` === q.modpack : s.modpack.name.toLowerCase().includes(q.modpack.toLowerCase()))))
      )
      const by: Record<string, (a: ListedServer, b: ListedServer) => number> = {
        best: (a, b) => score(b) - score(a),
        players: (a, b) => b.players - a.players,
        likes: (a, b) => b.likes - a.likes,
        new: (a, b) => b.listed_at - a.listed_at
      }
      // Pinned first in every sort, like the relay.
      list = [...list].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || by[q.sort ?? 'best'](a, b))
      const featured = (q.page ?? 0) === 0 ? LISTED.filter((s) => s.promo) : undefined
      return wait({ total: list.length, page: q.page ?? 0, servers: list.slice((q.page ?? 0) * 24, (q.page ?? 0) * 24 + 24), featured }, 600)
    },
    submitListing: async (req: { address: string; info: ListingInfo }): Promise<ListingStatus> => {
      await wait(null, 1200)
      if (/^(localhost|127\.|192\.168\.|10\.)/.test(req.address)) throw new Error('The server list can’t take this: that’s a private address.')
      const status: ListingStatus = { id: `s-${Math.random().toString(36).slice(2, 8)}`, state: 'pending', message: 'Waiting for the relay’s admin to approve it.' }
      mine.push({ status, address: req.address, info: req.info, likes: 0, resincraft: false })
      return status
    },
    // The Admin page: ?admin=1 previews an admin account (password "admin").
    adminStatus: () => wait({ admin: isAdmin(), unlocked: adminUnlocked, username: 'Puirkle', dashboardUser: adminUnlocked ? 'Puirkle_Gamer' : undefined, developer: !isAdmin() && isDeveloper() }),
    adminUnlock: async (req: { password?: string; code?: string; remember: boolean }) => {
      await wait(null, 500)
      // ?admin=1&twofa=1 previews a user with 2FA on (code 123456).
      if (new URLSearchParams(location.search).get('twofa') === '1') {
        if (!req.code) return { admin: true, unlocked: false, username: 'Puirkle', needCode: true }
        if (req.code !== '123456') throw new Error('That 2FA code didn’t work. Use the newest code from your authenticator app.')
      } else if (req.password !== 'admin') {
        throw new Error('The relay didn’t accept that. Check the password, or wait a few minutes after several wrong tries.')
      }
      adminUnlocked = true
      return { admin: true, unlocked: true, username: 'Puirkle', dashboardUser: 'Puirkle_Gamer', remembered: req.remember }
    },
    adminLock: async () => void (adminUnlocked = false),
    adminCall: (method: 'GET' | 'POST', path: string, body?: unknown) => mockAdminCall(method, path, body),
    devPickBuild: () =>
      wait({ path: 'C:/builds/ResinCraft Launcher_1.6.2-dev.202611231200_x64-setup.exe', name: 'ResinCraft Launcher_1.6.2-dev.202611231200_x64-setup.exe', size: 14_300_000, version: '1.6.2-dev.202611231200', signature: true, target: 'windows-x86_64' }),
    devCall: async (method: 'GET' | 'POST', path: string, body?: unknown) => {
      await wait(null, 200)
      if (!isDeveloper()) throw new Error("The relay refused: this account isn't a developer")
      return devMock(method, path, (body ?? {}) as Record<string, unknown>, false)
    },
    devUpload: async (req: { version: string; target: string; notes?: string }) => {
      await wait(null, 900)
      devBuild = { version: req.version, notes: req.notes ?? '', uploadedAt: now(), platforms: [{ target: req.target, size: 14_300_000, uploadedAt: now() }] }
      return { ok: true, version: req.version, target: req.target }
    },
    clientPack: (id: string) =>
      wait({
        modded: find(id).type !== 'vanilla' && find(id).type !== 'paper' && find(id).type !== 'bedrock',
        available: find(id).type !== 'bedrock',
        instances: [{ id: 'tech', name: 'Tech & Automation' }],
        defaultInstance: 'tech',
        published: clientPacks[id]
      }),
    clientPackChoices: () => wait({ resourcepacks: ['Faithful 32x.zip', 'Create Dark Mode.zip'], shaderpacks: ['ComplementaryReimagined_r5.3.zip'] }),
    publishClientPack: async (id: string) => {
      await wait(null, 1800)
      clientPacks[id] = { url: 'https://rscraft.resincore.tech/packs/rc-smp.json', format: 2, size: 3_400, sha256: 'ab12', name: find(id).name, version: '2026.10.27-1200', mc_version: find(id).mcVersion, loader: 'fabric', updated_at: Math.floor(Date.now() / 1000) }
      return clientPacks[id]!
    },
    removeClientPack: async (id: string) => void delete clientPacks[id],
    installListingPack: (req: { id: string }) => (LISTED.some((l) => l.id === req.id && l.pack?.format === 2) ? updatePack(req.id) : wait('tech', 2000)),
    setPackRequired: async (id: string, on: boolean) => {
      await wait(null, 500)
      const l = listings[id] ?? { enabled: false, info: defaults(find(id)), state: 'off' as const }
      listings[id] = { ...l, info: { ...l.info, pack_required: on } }
      return listingOf(id)
    },
    listAnnouncements: async (addresses: string[]) => ({
      announcements: addresses.includes('play.example.com')
        ? [{ id: 'rc-smp', title: 'Friends SMP', address: 'play.example.com', announcement: 'Halloween event tonight at 8 PM! New map, prizes for the top 3.', announced_at: Math.floor(Date.now() / 1000) - 3600 }]
        : []
    }),
    listModpacks: () =>
      wait({
        modpacks: [{ name: 'Create: Above and Beyond', source: 'curseforge', project_id: '542763', servers: 1, online: 0 }]
      }),
    myListings: () => wait([...mine]),
    removeListing: async (id: string): Promise<ListingStatus> => {
      const i = mine.findIndex((m) => m.status.id === id)
      if (i >= 0) mine.splice(i, 1)
      return wait({ id, state: 'off' as const })
    },
    likeListing: async (id: string, on: boolean) => {
      const s = LISTED.find((x) => x.id === id)
      if (s && !!s.liked !== on) {
        s.likes += on ? 1 : -1
        s.liked = on
      }
      return wait({ likes: s?.likes ?? 0, liked: on }, 250)
    },
    reportListing: (_id: string, _reason: string) => wait(undefined, 500),
    askToJoin: (id: string, title?: string): Promise<AskJoinOutcome> => {
      const ok = !!LISTED.find((x) => x.id === id)?.online
      if (ok) {
        joinStates[id] = 'waiting'
        statesListeners.forEach((l) => l({ ...joinStates }))
        // The host answers a few seconds later.
        setTimeout(() => {
          joinStates[id] = 'accepted'
          statesListeners.forEach((l) => l({ ...joinStates }))
          answeredListeners.forEach((l) => l({ id, title: title ?? id, accepted: true }))
        }, 6000)
      }
      return wait(ok ? 'received' : 'closed', 800)
    },
    joinStates: () => wait({ ...joinStates }, 100)
  }
}

const joinStates: Record<string, JoinState> = {}
const statesListeners = new Set<(e: Record<string, JoinState>) => void>()
const answeredListeners = new Set<(e: JoinAnsweredEvent) => void>()
export const onJoinStates = (cb: (e: Record<string, JoinState>) => void) => (statesListeners.add(cb), () => void statesListeners.delete(cb))
export const onJoinAnswered = (cb: (e: JoinAnsweredEvent) => void) => (answeredListeners.add(cb), () => void answeredListeners.delete(cb))

// The relay's /api/status for the preview: its health, and the notices players see (saved and removed here).
type MockNotice = { id: string; level: string; title: string; body: string; startsAt: number; endsAt: number; createdAt: number; updatedAt: number; by: string; state: string }
let relayNotices: MockNotice[] = [
  { id: 'n1', level: 'maintenance', title: 'Relay maintenance tonight', body: 'Hosting pauses for about 20 minutes.', startsAt: Math.floor(Date.now() / 1000) + 3600, endsAt: Math.floor(Date.now() / 1000) + 4800, createdAt: Math.floor(Date.now() / 1000) - 600, updatedAt: Math.floor(Date.now() / 1000) - 600, by: 'Puirkle_Gamer', state: 'scheduled' }
]
function relayStatusMock(method: string, p: string, b: Record<string, unknown>) {
  const sec = () => Math.floor(Date.now() / 1000)
  if (method === 'POST' && p === '/api/status/notices/save') {
    const old = relayNotices.find((n) => n.id === b.id)
    const n: MockNotice = { id: old?.id ?? `n${sec()}`, level: String(b.level ?? 'info'), title: String(b.title ?? ''), body: String(b.body ?? ''), startsAt: Number(b.startsAt) || 0, endsAt: Number(b.endsAt) || 0, createdAt: old?.createdAt ?? sec(), updatedAt: sec(), by: 'Puirkle_Gamer', state: 'active' }
    if (n.startsAt > sec()) n.state = 'scheduled'
    relayNotices = [n, ...relayNotices.filter((x) => x.id !== n.id)]
  } else if (method === 'POST' && p === '/api/status/notices/remove') relayNotices = relayNotices.filter((x) => x.id !== b.id)
  return {
    health: { version: '2.1.0', startedAt: sec() - 86400 * 3, uptimeSecs: 86400 * 3 + 4200, ports: [{ name: 'agents', port: 7000 }, { name: 'java', port: 25565 }, { name: 'dashboard', port: 443 }], players: 41, servers: 17, sessions: 230, memoryMb: 182, dataFileBytes: 4_200_000, recentErrors: [] },
    notices: relayNotices
  }
}
