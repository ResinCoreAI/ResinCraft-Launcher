// Fake server hosting for the browser preview (see mock.ts): a couple of servers, a simulated boot log,
// console commands, players joining, and the router port opening.
import type {
  RelayNameAccount,
  AntiXray,
  ServerRequestsEvent,
  AddonSource,
  BedrockJoin,
  DnsCheck,
  DnsRecord,
  DomainInfo,
  DomainOwnership,
  EngineText,
  LogLine,
  PlayerListKind,
  PropEntry,
  ResinApi,
  ServerMulticorePlan,
  ResinNet,
  ServerAddon,
  ServerAddonHit,
  ServerAddonVersion,
  ServerEvent,
  ServerInfo,
  ServerListEntry,
  ServerLogEvent,
  ServerNet
} from '@shared/types'

import { MOCK_PACK, mockServerPacks } from './mock-packswitch'
import { mockRequests } from './mock-requests'
import { mockBackups, mockServerList } from './mock-serverlist'
import { mockCancelCredit, mockQuoteWallet, mockWallet, mockWalletBalance, mockWalletRefresh, mockWalletRefund, mockWalletSpend, mockWalletTopup, walletOn } from './mock-wallet'

type Listener<T> = (e: T) => void

/** The relay's ban for ?relay=banned (3 days, with a reason) or ?relay=banned-forever, as the engine words it. */
function mockRelayBan(): EngineText | undefined {
  const mode = new URLSearchParams(location.search).get('relay')
  if (mode !== 'banned' && mode !== 'banned-forever') return undefined
  const until = Math.floor(Date.now() / 1000) + 3 * 86400 + 3600
  const base: EngineText =
    mode === 'banned'
      ? {
          key: 'hostRelay.bannedUntil',
          text: "You're banned from ResinCraft Relay until 2026-10-24 18:00 UTC (in 3 days).",
          params: { date: { dateTime: until }, left: { timeLeft: until } }
        }
      : { key: 'hostRelay.bannedForever', text: "You're banned from ResinCraft Relay permanently." }
  const reason = 'Griefing other servers through the relay'
  return { key: 'hostRelay.bannedReason', text: `${base.text} Reason: ${reason}`, params: { ban: base, reason } }
}

let bbbSigned = false

export function mockServers(): {
  server: ResinApi['server']
  onServer: ResinApi['on']['server']
  onServerLog: ResinApi['on']['serverLog']
  onServerRequests: ResinApi['on']['serverRequests']
} {
  const now = Date.now()
  const wait = <T>(v: T, ms = 250) => new Promise<T>((r) => setTimeout(() => r(v), ms))
  const base = {
    launch: { jar: 'server.jar' },
    public: true,
    optimizedFlags: true,
    tunnel: 'auto' as const,
    dnsAuto: false,
    players: [] as string[],
    state: 'stopped' as const,
    eulaAccepted: true
  }
  const PUBLIC_IP = '203.0.113.7'
  const RELAY_DOMAIN = 'rscraft.resincore.tech'
  const PUIRKLE = '069a79f4-44e9-4726-a5be-fca90e38aaf5'
  /** The preview's second account with relay names (Sprout_R, a Resin Account). */
  const SPROUT = '1f0c3a2b-9d4e-8a11-b2c3-0123456789ab'
  const ACCOUNT_NAME: Record<string, string> = { [PUIRKLE]: 'Puirkle', [SPROUT]: 'Sprout_R' }
  /** Mirrors proto::suggest_name in the relay crate. */
  const suggestRelayName = (text: string) => {
    let n = text
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24)
      .replace(/-+$/, '')
    if (n.length < 3) n = n ? `${n}-mc` : 'my-server'
    return n
  }
  const checks: Record<string, DnsCheck | undefined> = {}
  const cfTokens: Record<string, boolean> = {}
  const owns: Record<string, DomainOwnership> = {}
  const grim: Record<string, boolean> = {}
  const vrOn: Record<string, boolean> = {}
  /** Mirrors domain.rs: the records the server's domain needs for its current route. */
  const domainInfo = (id: string): DomainInfo => {
    const s = find(id)
    // Stopped but set to ResinCraft Relay with a reserved name: the address is known in advance (domain.rs stopped_route).
    const stoppedResin = s.net?.state !== 'open' && s.tunnel === 'resin' && s.relayName ? `${s.relayName}.${RELAY_DOMAIN}` : undefined
    const net = s.net?.state === 'open' ? s.net : stoppedResin ? { ...s.net, via: 'resin', address: stoppedResin } : undefined
    const route: DomainInfo['route'] = !net
      ? 'none'
      : net.via === 'playit'
        ? 'playit'
        : net.via === 'relay'
          ? 'relay'
          : net.via === 'resin'
            ? 'resin'
            : 'direct'
    const d = s.domain
    const srv = (value: string, port: number): DnsRecord => ({ kind: 'SRV', name: `_minecraft._tcp.${d}`, value, port, priority: 0, weight: 5 })
    const records: DnsRecord[] = !d
      ? []
      : route === 'direct'
        ? [{ kind: 'A', name: d, value: PUBLIC_IP }, ...(s.port !== 25565 ? [srv(d, s.port)] : [])]
        : route === 'playit'
          ? [srv('tidy-fern.ply.gg', 41982)]
          : route === 'resin' && net?.address
            ? [{ kind: 'CNAME', name: d, value: net.address }]
            : []
    return {
      domain: d,
      route,
      records,
      altRecords: d && route === 'resin' && net?.address ? [srv(net.address, 25565)] : undefined,
      hostsLine: d && route === 'direct' ? `${PUBLIC_IP} ${d}` : undefined,
      playitGuest: route === 'playit',
      check:
        checks[id]?.records.length && records.every((r) => checks[id]!.records.some((c) => JSON.stringify(c.record) === JSON.stringify(r)))
          ? checks[id]
          : undefined,
      cloudflareToken: !!cfTokens[id],
      ownership: d && s.relayName && (route === 'resin' || (route === 'none' && s.tunnel === 'resin')) ? owns[id] : undefined,
      cloudflareStatus:
        s.dnsAuto && route !== 'none'
          ? cfTokens[id]
            ? { key: 'hostDomain.cfUpToDate', text: 'Cloudflare: the records were already up to date.' }
            : { key: 'hostDomain.cfNoToken', text: 'Cloudflare: no API token saved yet.' }
          : undefined
    }
  }
  let servers: ServerInfo[] = [
    {
      ...base,
      id: 'smp',
      name: 'Friends SMP',
      relayAccount: '069a79f4-44e9-4726-a5be-fca90e38aaf5',
      domain: 'play.example.com',
      type: 'paper',
      mcVersion: '1.21.1',
      loaderVersion: '133',
      memoryMb: 4096,
      port: 25565,
      createdAt: now - 6e8,
      lastStarted: now - 8.4e7,
      launch: { jar: 'paper.jar' }
    },
    {
      ...base,
      id: 'create-server',
      name: 'Create: Above and Beyond',
      type: 'fabric',
      mcVersion: '1.20.1',
      loaderVersion: '0.16.10',
      memoryMb: 6144,
      port: 25566,
      createdAt: now - 2e9,
      modpack: { name: 'Create: Above and Beyond', projectId: MOCK_PACK, versionId: 'tech-1.5.0' },
      launch: { jar: 'fabric-server-launch.jar' },
      builtPack: true,
      pendingDownloads: [
        { title: 'Species', fileName: 'species-3.5.jar', url: 'https://www.curseforge.com/minecraft/mc-mods/species/files/5016536', folder: 'mods' }
      ]
    },
    {
      ...base,
      id: 'fresh',
      name: 'Vanilla 1.21.4',
      type: 'vanilla',
      mcVersion: '1.21.4',
      memoryMb: 2048,
      port: 25567,
      createdAt: now - 3e6,
      eulaAccepted: false,
      relayName: 'sprout-vanilla',
      relayAccount: SPROUT
    },
    {
      ...base,
      id: 'hybrid',
      name: 'Modded with plugins',
      type: 'arclight',
      loader: 'neoforge',
      mcVersion: '1.21.1',
      loaderVersion: '1.0.1-8ec9529',
      memoryMb: 6144,
      port: 25568,
      createdAt: now - 9e6,
      launch: { jar: 'arclight.jar' }
    },
    {
      ...base,
      id: 'bedrock',
      name: 'Bedrock world',
      type: 'bedrock',
      mcVersion: '1.26.52.3',
      memoryMb: 2048,
      port: 19132,
      createdAt: now - 4e6,
      launch: { exe: 'bedrock_server.exe' }
    }
  ]
  /** Geyser + Floodgate per server (preview: the SMP starts with them). */
  const geyser: Record<string, boolean> = { smp: true }
  const bedrockJoin = (id: string): BedrockJoin => {
    const s = find(id)
    const on = !!geyser[id]
    return { supported: !['vanilla', 'forge', 'bedrock'].includes(s.type), geyser: on, floodgate: on, port: 19132 }
  }
  const logs: Record<string, LogLine[]> = {}
  const listeners: Listener<ServerEvent>[] = []
  const logListeners: Listener<ServerLogEvent>[] = []
  const requestListeners: Listener<ServerRequestsEvent>[] = []
  const timers: Record<string, number[]> = {}
  const antiXray: Record<string, AntiXray> = {}
  let props: PropEntry[] = [
    ['motd', 'A Minecraft Server'],
    ['max-players', '20'],
    ['gamemode', 'survival'],
    ['difficulty', 'easy'],
    ['pvp', 'true'],
    ['white-list', 'false'],
    ['online-mode', 'true'],
    ['view-distance', '10'],
    ['level-name', 'world'],
    ['level-seed', ''],
    ['spawn-protection', '16'],
    ['allow-flight', 'false'],
    ['server-port', '25565']
  ].map(([key, value]) => ({ key, value }))
  const lists: Record<PlayerListKind, ServerListEntry[]> = {
    whitelist: [{ name: 'Puirkle', uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5' }],
    ops: [{ name: 'Puirkle', uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', level: 4 }],
    bans: [],
    ipBans: []
  }
  /** An Arclight server's mods (its plugins are `addons`). */
  let modAddons: ServerAddon[] = [
    {
      filename: 'create-1.21.1-6.0.4.jar',
      enabled: true,
      size: 15_800_000,
      kind: 'mod',
      title: 'Create',
      projectId: 'LNytGWDc',
      versionId: 'c1',
      versionNumber: '6.0.4',
      source: 'modrinth'
    }
  ]
  let addons: ServerAddon[] = [
    {
      filename: 'LuckPerms-Bukkit-5.4.130.jar',
      enabled: true,
      size: 1_400_000,
      kind: 'mod',
      title: 'LuckPerms',
      projectId: 'Vebnzrzj',
      versionId: 'v1',
      versionNumber: '5.4.130',
      source: 'modrinth'
    },
    {
      filename: 'EssentialsX-2.21.0.jar',
      enabled: true,
      size: 3_100_000,
      kind: 'mod',
      title: 'EssentialsX',
      projectId: 'spigot:9089',
      versionId: '639442',
      versionNumber: '2.21.0',
      source: 'spigot'
    },
    {
      filename: 'worldedit-bukkit-7.3.6.jar.disabled',
      enabled: false,
      size: 5_900_000,
      kind: 'mod',
      title: 'WorldEdit',
      projectId: 'cf:31043',
      versionId: 'w1',
      versionNumber: '7.3.6',
      source: 'curseforge'
    },
    { filename: 'MyHomes.jar', enabled: true, size: 120_000, kind: 'mod', title: 'MyHomes', versionNumber: '1.2' }
  ]
  const VERSIONS: ServerAddonVersion[] = [
    {
      id: 'v3',
      name: '5.4.150 (1.21.4)',
      versionNumber: '5.4.150',
      gameVersions: ['1.21.4'],
      loaders: ['paper'],
      type: 'release',
      published: new Date(now - 1e8).toISOString(),
      downloads: 1200,
      compatible: false,
      changelogUrl: 'https://modrinth.com'
    },
    {
      id: 'v2',
      name: '5.4.141',
      versionNumber: '5.4.141',
      gameVersions: ['1.21', '1.21.1'],
      loaders: ['paper', 'spigot'],
      type: 'release',
      published: new Date(now - 4e8).toISOString(),
      downloads: 9000,
      compatible: true,
      changelogUrl: 'https://modrinth.com'
    },
    {
      id: 'v2b',
      name: '5.4.141-beta',
      versionNumber: '5.4.141-beta',
      gameVersions: ['1.21.1'],
      loaders: ['paper'],
      type: 'beta',
      published: new Date(now - 5e8).toISOString(),
      downloads: 300,
      compatible: true
    },
    {
      id: 'v1',
      name: '5.4.130',
      versionNumber: '5.4.130',
      gameVersions: ['1.21', '1.21.1'],
      loaders: ['paper', 'spigot'],
      type: 'release',
      published: new Date(now - 9e8).toISOString(),
      downloads: 40000,
      compatible: true
    }
  ]

  const find = (id: string) => servers.find((s) => s.id === id)!
  // The server folder's size: a steady sample per server (?svlimits: Friends SMP has a 3 GB limit it's past, and a
  // 50 % CPU limit).
  const folderBytes = (id: string) => {
    let h = 7
    for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
    return Math.round((0.6 + (h % 1000) / 400) * 2 ** 30)
  }
  const withStorage = (s: ServerInfo): ServerInfo => ({ ...s, storageBytes: s.id === 'smp' && s.storageLimitMb ? 3.4 * 2 ** 30 : folderBytes(s.id) })
  if (new URLSearchParams(location.search).has('svlimits'))
    servers = servers.map((s) => (s.id === 'smp' ? { ...s, storageLimitMb: 3072, cpuLimitPercent: 50 } : s))
  // Relay names no server here uses, and the preview's request for more.
  let spareNames = ['old-smp', 'sprout-lobby']
  /** Whose each name is (Puirkle's when not said). */
  const nameOwner: Record<string, string> = { 'sprout-lobby': SPROUT, 'sprout-vanilla': SPROUT }
  const ownerOf = (name: string) => nameOwner[name] ?? PUIRKLE
  // ResinCraft Relay plans (?plans=off: the relay sells nothing).
  const plansOn = new URLSearchParams(location.search).get('plans') !== 'off'
  const g = (servers: number, names: number, traffic_gb: number, unlimited_traffic = false, no_session_limit = false, whitelist_page = false, session_minutes = 0) => ({
    servers,
    names,
    traffic_gb,
    unlimited_traffic,
    no_session_limit,
    whitelist_page,
    session_minutes
  })
  // The card's look the relay's admin picks (badge, highlight, icon); left out like the relay does when unset.
  type Look = { badge?: string; highlight?: boolean; icon?: string }
  type MockProduct = { id: string; kind: string; name: string; description: string; grants: ReturnType<typeof g>; monthly: number } & Look
  const PLAN_PRODUCTS = (<MockProduct[]>[
    {
      id: 'addon-server',
      kind: 'addon',
      name: '+1 server online',
      description: 'One more server online through the relay at once',
      grants: g(1, 0, 0),
      monthly: 6900,
      icon: 'server'
    },
    { id: 'addon-name', kind: 'addon', name: '+1 name', description: 'One more reserved name', grants: g(0, 1, 0), monthly: 4900 },
    { id: 'addon-traffic-20', kind: 'addon', name: '+20 GB traffic', description: '20 GB more traffic every month', grants: g(0, 0, 20), monthly: 1900 },
    { id: 'addon-traffic-50', kind: 'addon', name: '+50 GB traffic', description: '50 GB more traffic every month', grants: g(0, 0, 50), monthly: 3900 },
    { id: 'addon-traffic-100', kind: 'addon', name: '+100 GB traffic', description: '100 GB more traffic every month', grants: g(0, 0, 100), monthly: 7500 },
    { id: 'addon-unlimited-traffic', kind: 'addon', name: 'Unlimited traffic', description: 'No monthly data cap', grants: g(0, 0, 0, true), monthly: 16900 },
    {
      id: 'addon-no-session-limit',
      kind: 'addon',
      name: 'No session limit',
      description: 'Servers stay online without pressing Continue',
      grants: g(0, 0, 0, false, true),
      monthly: 9900,
      icon: 'infinity'
    },
    {
      id: 'addon-session-120',
      kind: 'addon',
      name: 'Longer sessions +120 min',
      description: '120 more minutes in every session before Continue',
      grants: g(0, 0, 0, false, false, false, 120),
      monthly: 1900,
      icon: 'clock'
    },
    {
      id: 'addon-session-240',
      kind: 'addon',
      name: 'Longer sessions +240 min',
      description: '240 more minutes in every session before Continue',
      grants: g(0, 0, 0, false, false, false, 240),
      monthly: 3500,
      icon: 'clock',
      badge: 'Best value',
      highlight: true
    },
    {
      id: 'addon-whitelist-page',
      kind: 'addon',
      name: 'Whitelist page',
      description: 'A whitelist request page for every name of the account',
      grants: g(0, 0, 0, false, false, true),
      monthly: 1900
    },
    { id: 'pack-99', kind: 'pack', name: '+1 server, +1 name', description: 'One more server online and one more name', grants: g(1, 1, 0), monthly: 9900 },
    {
      id: 'pack-199',
      kind: 'pack',
      name: '+1 server, +1 name, unlimited traffic',
      description: 'One more server online, one more name and no data cap',
      grants: g(1, 1, 0, true),
      monthly: 19900,
      badge: 'Popular',
      highlight: true,
      icon: 'star'
    },
    {
      id: 'pack-219',
      kind: 'pack',
      name: 'Unlimited traffic + no session limit',
      description: 'No data cap and no session time limit',
      grants: g(0, 0, 0, true, true),
      monthly: 21900
    },
    {
      id: 'pack-259',
      kind: 'pack',
      name: '+1 server, +1 name, unlimited traffic, no session limit',
      description: 'Everything but the whitelist page',
      grants: g(1, 1, 0, true, true),
      monthly: 25900
    }
  ]).map((p) => ({ ...p, yearly: p.monthly * 10, owned: false }))
  type MockSub = import('@shared/types').PlanSub
  const planAccounts: { account: string; accountName: string; subs: MockSub[] }[] = [
    {
      account: PUIRKLE,
      accountName: 'Puirkle',
      // Paid with Resin Credit; the second one the relay's admin refunded as credit. The admin also gave longer sessions.
      subs: [
        {
          id: 'grant_mock_session',
          product: 'addon-session-120',
          name: 'Longer sessions +120 min',
          yearly: false,
          status: 'granted',
          active: true,
          period_end: 0,
          cancel_at_period_end: false,
          amount: 0,
          paid: false
        },
        {
          id: 'wallet-mock-b',
          product: 'addon-name',
          name: '+1 name',
          yearly: false,
          status: 'canceled',
          active: false,
          period_end: Math.floor(Date.now() / 1000) - 5 * 86400,
          cancel_at_period_end: false,
          amount: 4900,
          paid: false,
          once: true,
          method: 'wallet',
          refunded: 3200
        },
        {
          id: 'wallet-mock-a',
          product: 'addon-server',
          name: '+1 server online',
          yearly: false,
          status: 'paid',
          active: true,
          period_end: Math.floor(Date.now() / 1000) + 22 * 86400,
          cancel_at_period_end: false,
          amount: 6900,
          paid: false,
          once: true,
          method: 'wallet'
        }
      ]
    },
    {
      account: '2b7c1a56-0d1e-4f7a-9a51-6f2f5d1d0b77',
      accountName: 'Puirkle_Gamer',
      subs: [
        {
          id: 'sub_mock_alt',
          product: 'addon-unlimited-traffic',
          name: 'Unlimited traffic',
          yearly: false,
          status: 'active',
          active: true,
          period_end: Math.floor(Date.now() / 1000) + 20 * 86400,
          cancel_at_period_end: false,
          amount: 16900,
          paid: true
        },
        {
          id: 'once_mock_alt',
          product: 'addon-traffic-20',
          name: '+20 GB traffic',
          yearly: false,
          status: 'paid',
          active: true,
          period_end: Math.floor(Date.now() / 1000) + 18 * 86400,
          cancel_at_period_end: false,
          amount: 1900,
          paid: false,
          once: true,
          method: 'truemoney'
        },
        {
          id: 'grant_mock_alt',
          product: 'addon-no-session-limit',
          name: 'No session limit',
          yearly: false,
          status: 'granted',
          active: true,
          period_end: 0,
          cancel_at_period_end: false,
          amount: 0,
          paid: false,
          note: 'Thanks for helping test the relay'
        }
      ]
    }
  ]
  let planSeq = 0
  const planPriority: Record<string, string[]> = {}
  const mockPlan = (a: (typeof planAccounts)[number]): import('@shared/types').PlanInfo => {
    const have = g(0, 0, 0)
    for (const s of a.subs.filter((x) => x.active)) {
      for (const id of s.items?.length ? s.items.map((i) => i.product) : [s.product]) {
        const p = PLAN_PRODUCTS.find((x) => x.id === id)!.grants
        have.servers += p.servers
        have.names += p.names
        have.traffic_gb += p.traffic_gb
        have.session_minutes += p.session_minutes
        have.unlimited_traffic ||= p.unlimited_traffic
        have.no_session_limit ||= p.no_session_limit
        have.whitelist_page ||= p.whitelist_page
      }
    }
    const owned = (p: (typeof PLAN_PRODUCTS)[number]) => {
      const x = p.grants
      const counts = x.servers > 0 || x.names > 0 || x.traffic_gb > 0 || (x.session_minutes > 0 && !have.no_session_limit)
      return (
        !counts &&
        !((x.unlimited_traffic && !have.unlimited_traffic) || (x.no_session_limit && !have.no_session_limit) || (x.whitelist_page && !have.whitelist_page))
      )
    }
    const on = plansOn
    return {
      enabled: on,
      currency: 'thb',
      publishable_key: on ? 'pk_mock' : '',
      test_mode: true,
      free: { servers: 1, names: 2, monthly_bytes: 30e9, bonus_bytes: 10e9, session_secs: 7200 },
      // ?plans=closed: selling is on but the Store is closed (gift codes still work).
      store_closed: on && new URLSearchParams(location.search).get('plans') === 'closed',
      products: on && new URLSearchParams(location.search).get('plans') !== 'closed' ? PLAN_PRODUCTS.map((p) => ({ ...p, owned: owned(p) })) : [],
      mine: a.subs
        .filter((x) => x.status !== 'pending')
        .map((x) => ({ ...x, movable: x.active && x.status !== 'granted' && x.status !== 'credited', cancel_credit: mockCancelCredit(x) }))
        .reverse(),
      // ?plans=nomove: the relay's admin hasn't switched moving purchases on.
      moves: on && new URLSearchParams(location.search).get('plans') !== 'nomove',
      // Resin Credit (?wallet=off: a relay without it).
      wallet: on && walletOn(),
      wallet_balance: on && walletOn() ? mockWalletBalance(a.account, a.accountName) : 0,
      // ?plans=notm: the relay doesn't take TrueMoney and this account is its admin (greyed out, with how).
      truemoney: new URLSearchParams(location.search).get('plans') !== 'notm',
      admin: new URLSearchParams(location.search).get('plans') === 'notm',
      promptpay: true,
      access: {
        cutoff: true,
        grace_days: 3,
        // ?plans=grace: an add-on just ended.
        grace_until: new URLSearchParams(location.search).get('plans') === 'grace' ? Math.floor(Date.now() / 1000) + 2 * 86400 : 0,
        will_pause: new URLSearchParams(location.search).get('plans') === 'grace' ? ['old-smp'] : [],
        servers: 1,
        paused: [],
        names: (planPriority[a.account] ?? ['friends-smp', 'cozy', 'old-smp']).map((name) => ({
          name,
          online: name === 'friends-smp',
          paused: false,
          assigned: false
        }))
      },
      totals: on
        ? {
            servers: 1 + have.servers,
            names: 2 + have.names,
            monthly_bytes: have.unlimited_traffic ? 0 : (40 + have.traffic_gb) * 1e9,
            unlimited_traffic: have.unlimited_traffic,
            no_session_limit: have.no_session_limit,
            whitelist_page: have.whitelist_page,
            session_secs: have.no_session_limit ? 0 : 7200 + have.session_minutes * 60,
            session_minutes: have.no_session_limit ? 0 : 120 + have.session_minutes,
            session_minutes_added: have.no_session_limit ? 0 : have.session_minutes
          }
        : { servers: 3, names: 5, monthly_bytes: 0, unlimited_traffic: true, no_session_limit: true, whitelist_page: true, session_secs: 0, session_minutes: 0, session_minutes_added: 0 }
    }
  }
  let nameRequest: RelayNameAccount['request']
  /** Session fields for a mock relay tunnel; ?relay=warn|soon|low|out|unlimited|paused|off previews those states. */
  const previewSession = (): Partial<ResinNet> => {
    const mode = new URLSearchParams(location.search).get('relay')
    const topups = { topupBytes: 30_000_000_000, topupsLeft: 3, continueSecs: 900 }
    if (mode === 'warn') return { ...topups, endsAt: Date.now() + 10 * 60_000, warning: 10, continues: 0 }
    if (mode === 'soon') return { ...topups, endsAt: Date.now() + 14 * 60_000, soon: true, continues: 0 }
    if (mode === 'low') return { ...topups, usedBytes: 99_400_000_000, data: 'low', canTopUp: true, endsAt: Date.now() + 2 * 3600_000, continues: 0 }
    if (mode === 'out') return { ...topups, usedBytes: 100_000_000_000, data: 'out', canTopUp: true, endsAt: Date.now() + 2 * 3600_000, continues: 0 }
    if (mode === 'unlimited') return { usedBytes: 140_000_000_000, limitBytes: 0, unlimited: true, continues: 0 }
    if (mode === 'paused') return { endsAt: Date.now() + 95 * 60_000, continues: 1, paused: 'Maintenance until 20:00' }
    if (mode === 'off') return { off: true, paused: 'Moving to a new server tonight' }
    return { ...topups, endsAt: Date.now() + 2 * 3600_000, continues: 0 }
  }
  const continueSession = (id: string) => {
    const net = find(id).net
    if (!net?.resin) return
    patch(id, {
      net: { ...net, resin: { ...net.resin, warning: undefined, soon: false, endsAt: Date.now() + 2 * 3600_000, continues: (net.resin.continues ?? 0) + 1 } }
    })
    fire(id)
  }
  const patch = (id: string, p: Partial<ServerInfo>) => (servers = servers.map((s) => (s.id === id ? { ...s, ...p } : s)))
  const fire = (id: string) => {
    const s = find(id)
    listeners.forEach((l) => l({ serverId: id, state: s.state, players: s.players, online: s.online, net: s.net }))
  }
  const say = (id: string, text: string, level: LogLine['level'] = 'info') => {
    const line = { text, level }
    logs[id] = [...(logs[id] ?? []), line]
    logListeners.forEach((l) => l({ serverId: id, lines: [line] }))
  }
  const later = (id: string, ms: number, f: () => void) => (timers[id] = [...(timers[id] ?? []), window.setTimeout(f, ms)])
  const ts = () => new Date().toTimeString().slice(0, 8)

  const hit = (id: string, title: string, description: string, downloads: number, source: ServerAddonHit['source'], external = false): ServerAddonHit => ({
    id: source === 'modrinth' ? id : `${source}:${id}`,
    title,
    description,
    author: source === 'spigot' ? '' : 'someone',
    downloads: source === 'github' ? 0 : downloads,
    stars: source === 'github' ? Math.round(downloads / 900) : undefined,
    source,
    url: 'https://example.com/' + id,
    external
  })
  const PLUGIN_TYPES = ['paper', 'purpur', 'folia', 'spigot', 'leaf']
  const sourcesOf = (id: string, area?: string): AddonSource[] => {
    const type = find(id).type
    if (type === 'vanilla' || type === 'bedrock') return []
    if (PLUGIN_TYPES.includes(type)) return ['modrinth', 'resincraft', 'hangar', 'spigot', 'bukkit', 'builtbybit', 'github', 'geysermc']
    if (type === 'arclight' && area !== 'mods') return ['modrinth', 'resincraft', 'spigot', 'bukkit', 'github', 'geysermc']
    return type === 'forge' ? ['modrinth', 'curseforge', 'github'] : ['modrinth', 'curseforge', 'github', 'geysermc']
  }
  const listOf = (area?: string) => (area === 'mods' ? modAddons : addons)
  const setList = (area: string | undefined, f: (l: ServerAddon[]) => ServerAddon[]) => {
    if (area === 'mods') modAddons = f(modAddons)
    else addons = f(addons)
  }

  const server: ResinApi['server'] = {
    ...mockServerPacks(
      (id) => servers.find((s) => s.id === id),
      (next) => (servers = servers.map((s) => (s.id === next.id ? next : s)))
    ),
    list: () => wait(servers.map(withStorage), 150),
    get: async (id) => withStorage(find(id)),
    machine: () => wait({ ramMb: 32768, cores: 16, storageFree: 412 * 1024 ** 3, storageTotal: 953 * 1024 ** 3 }, 80),
    usage: async (id) => {
      const s = withStorage(find(id))
      const run = s.state === 'running' || s.state === 'starting'
      const bytes = s.storageBytes ?? 0
      return {
        cpuPercent: run ? Math.min(s.cpuLimitPercent ?? 100, 6 + Math.random() * 18) : undefined,
        cpuCapped: run && s.cpuLimitPercent ? true : undefined,
        storageBytes: bytes,
        storageLimitMb: s.storageLimitMb,
        cpuLimitPercent: s.cpuLimitPercent,
        storageOver: !!s.storageLimitMb && bytes > s.storageLimitMb * 2 ** 20
      }
    },
    setIcon: async (id, dataUrl) => {
      servers = servers.map((s) => (s.id === id ? { ...s, iconUrl: dataUrl ?? undefined } : s))
      return wait(find(id), 300)
    },
    versions: (type) =>
      wait(
        type === 'vanilla'
          ? []
          : type === 'bedrock'
            ? ['1.26.52.3', '1.26.51.1', '1.26.45.1', '1.26.40.2']
            : type === 'arclight'
              ? ['1.21.11', '1.21.1', '1.20.4', '1.20.2', '1.20.1', '1.19.4', '1.19.2', '1.18.2', '1.17.1', '1.16.5']
              : type === 'leaf'
                ? ['26.3', '26.2', '26.1.2', '1.21.11', '1.21.8', '1.21.4']
                : ['1.21.4', '1.21.3', '1.21.1', '1.20.6', '1.20.4', '1.20.1', '1.19.4', '1.18.2']
      ),
    // The preview asks Modrinth itself (its API allows that from a browser).
    softwareIcons: async () => {
      try {
        const tags = (await (await fetch('https://api.modrinth.com/v2/tag/loader')).json()) as { name: string; icon: string }[]
        return Object.fromEntries(tags.filter((t) => t.icon?.trim().startsWith('<svg')).map((t) => [t.name, t.icon]))
      } catch {
        return {}
      }
    },
    builds: (type, mc) =>
      wait(
        type !== 'arclight'
          ? []
          : mc === '1.21.1'
            ? [
                { id: 'neoforge@1.0.1-8ec9529', label: 'NeoForge · 1.0.1-8ec9529', stable: true },
                { id: 'forge@1.0.1-8ec9529', label: 'Forge · 1.0.1-8ec9529', stable: true },
                { id: 'fabric@1.0.1-8ec9529', label: 'Fabric · 1.0.1-8ec9529', stable: true },
                { id: 'neoforge@1.0.2-SNAPSHOT-d27101f', label: 'NeoForge · 1.0.2-SNAPSHOT-d27101f', stable: false }
              ]
            : [{ id: 'forge@1.0.5-1a8925b1', label: 'Forge · 1.0.5-1a8925b1', stable: true }]
      ),
    create: async (data) => {
      const id = `server-${servers.length + 1}`
      const s: ServerInfo = {
        ...base,
        id,
        name: data.name || 'New server',
        relayAccount: PUIRKLE,
        type: data.type ?? 'fabric',
        mcVersion: data.mcVersion ?? '1.20.1',
        memoryMb: data.memoryMb ?? 4096,
        storageLimitMb: data.storageLimitMb || undefined,
        cpuLimitPercent: data.cpuLimitPercent || undefined,
        port: data.type === 'bedrock' ? 19134 : 25565 + servers.length,
        ...(data.type === 'arclight'
          ? { loader: (data.loaderVersion?.split('@')[0] ?? 'neoforge') as ServerInfo['loader'], loaderVersion: data.loaderVersion?.split('@')[1] }
          : {}),
        ...(data.type === 'bedrock' ? { launch: { exe: 'bedrock_server.exe' } } : {}),
        createdAt: Date.now(),
        eulaAccepted: false,
        tunnel: 'auto',
        ...(data.source ? { modpack: { name: data.name || 'Modpack' } } : {}),
        // Modpacks from the mock catalogue have no official server pack.
        ...(data.source && data.source.kind !== 'instance' ? { builtPack: true } : {})
      }
      await wait(null, 1500)
      servers = [s, ...servers]
      return { server: s, dropped: data.source?.kind === 'instance' ? ['Sodium', 'Iris Shaders', 'Mod Menu'] : [], pending: [], builtPack: !!s.builtPack }
    },
    update: async (id, p) => {
      const { storageLimitMb, cpuLimitPercent, ...rest } = p
      patch(id, {
        ...rest,
        ...('storageLimitMb' in p ? { storageLimitMb: storageLimitMb || undefined } : {}),
        ...('cpuLimitPercent' in p ? { cpuLimitPercent: cpuLimitPercent ? Math.min(100, Math.max(1, cpuLimitPercent)) : undefined } : {})
      })
      return withStorage(find(id))
    },
    remove: async (id) => void (servers = servers.filter((s) => s.id !== id)),
    openFolder: async () => {},
    acceptEula: async (id) => void patch(id, { eulaAccepted: true }),
    start: async (id) => {
      const s = find(id)
      logs[id] = []
      patch(id, { state: 'starting', players: [], online: undefined, net: undefined })
      fire(id)
      say(id, `ResinCraft is starting ${s.name}`)
      const bedrock = s.type === 'bedrock'
      const boot = bedrock
        ? [
            `Version: ${s.mcVersion}`,
            'Session ID: 2b5e9a1c',
            'Level Name: Bedrock level',
            'Game mode: 0 Survival',
            'Difficulty: 1 EASY',
            `IPv4 supported, port: ${s.port}: Used for gameplay and LAN discovery`,
            `IPv6 supported, port: ${s.port + 1}: Used for gameplay`
          ]
        : [
            `Starting minecraft server version ${s.mcVersion}`,
            'Loading properties',
            'Default game type: SURVIVAL',
            `Starting Minecraft server on *:${s.port}`,
            'Preparing level "world"',
            'Preparing spawn area: 42%',
            'Preparing spawn area: 91%'
          ]
      const line = (t: string) => (bedrock ? `[2026-10-19 ${ts()}:120 INFO] ${t}` : `[${ts()}] [Server thread/INFO]: ${t}`)
      boot.forEach((t, i) => later(id, 300 + i * 260, () => say(id, line(t))))
      if (geyser[id])
        later(id, 300 + boot.length * 260 + 100, () => say(id, `[${ts()}] [Server thread/INFO]: [Geyser-Spigot] Started Geyser on UDP port 19132`))
      later(id, 300 + boot.length * 260, () => {
        say(id, bedrock ? line('Server started.') : `[${ts()}] [Server thread/INFO]: Done (4.212s)! For help, type "help"`)
        patch(id, { state: 'running', net: s.public ? { state: 'opening' } : undefined })
        fire(id)
      })
      later(id, 3800, () => {
        const cur = find(id)
        if (cur.state !== 'running' || !cur.public) return
        const relayName = cur.relayName ?? suggestRelayName(cur.name)
        const resin: ServerNet = {
          state: 'open',
          address: `${relayName}.${RELAY_DOMAIN}`,
          via: 'resin',
          resin: { name: relayName, usedBytes: 2_400_000_000, limitBytes: 100_000_000_000, ...previewSession() }
        }
        if (!cur.relayName && (cur.tunnel === 'resin' || (cur.tunnel === 'auto' && cur.port % 2 === 0))) patch(id, { relayName, relayAccount: PUIRKLE })
        const net: ServerNet =
          cur.type === 'bedrock'
            ? {
                state: 'open',
                address: cur.tunnel === 'playit' ? 'bright-oak.at.ply.gg:19132' : `${PUBLIC_IP}:${cur.port}`,
                via: cur.tunnel === 'playit' ? 'playit' : cur.tunnel === 'manual' ? 'manual' : 'router'
              }
            : cur.tunnel === 'resin'
              ? resin
              : cur.tunnel === 'playit'
                ? { state: 'open', address: 'tidy-fern.joinmc.link', via: 'playit' }
                : cur.tunnel === 'relay'
                  ? { state: 'open', address: 'bore.pub:41234', via: 'relay' }
                  : cur.tunnel === 'auto' && cur.port % 2 === 0
                    ? // A router without UPnP: ResinCraft Relay (a Microsoft account is signed in).
                      resin
                    : { state: 'open', address: `${PUBLIC_IP}:${cur.port}`, via: cur.tunnel === 'manual' ? 'manual' : 'router' }
        // The sample domain checks out on the direct route.
        if (cur.domain && net.via !== 'relay') net.domainOk = net.via !== 'playit'
        // ?relay=ended shows a finished session.
        if (net.via === 'resin' && new URLSearchParams(location.search).get('relay') === 'ended') {
          patch(id, {
            net: { state: 'failed', error: 'The ResinCraft Relay session ended.', resin: { name: relayName, usedBytes: 0, limitBytes: 0, ended: true } }
          })
          fire(id)
          return
        }
        // ?relay=banned (or banned-forever) shows the relay's admin banning the account mid-session.
        const ban = mockRelayBan()
        if (net.via === 'resin' && ban) {
          patch(id, { net })
          fire(id)
          later(id, 2500, () => {
            patch(id, {
              net: { state: 'failed', error: ban.text, errorText: ban, resin: { name: relayName, usedBytes: 0, limitBytes: 0, banned: true, error: ban } }
            })
            fire(id)
          })
          return
        }
        if (geyser[id]) net.bedrockAddress = `${PUBLIC_IP}:19132`
        if (net.via === 'resin' && net.resin?.warning)
          say(id, `[${ts()}] [Server thread/INFO]: [Server] ResinCraft Relay closes in ${net.resin.warning} minutes unless the host continues.`)
        patch(id, { net })
        fire(id)
      })
      later(id, 6000, () => {
        if (find(id).state !== 'running') return
        say(id, bedrock ? line('Player connected: Cool Gamer 21, xuid: 2535411234567890') : `[${ts()}] [Server thread/INFO]: Steve joined the game`)
        patch(id, { players: [bedrock ? 'Cool Gamer 21' : 'Steve'], online: bedrock ? 1 : 3 })
        fire(id)
      })
    },
    stop: async (id) => {
      patch(id, { state: 'stopping' })
      fire(id)
      say(id, '> stop', 'debug')
      say(id, `[${ts()}] [Server thread/INFO]: Stopping server`)
      later(id, 900, () => {
        ;(timers[id] ?? []).forEach((t) => clearTimeout(t))
        say(id, 'Server exited (0)')
        patch(id, { state: 'stopped', players: [], online: undefined, net: undefined })
        fire(id)
      })
    },
    kill: async (id) => {
      ;(timers[id] ?? []).forEach((t) => clearTimeout(t))
      say(id, 'Server exited (killed)')
      patch(id, { state: 'stopped', players: [], net: undefined })
      fire(id)
    },
    command: async (id, cmd) => {
      const net = find(id).net
      if (cmd.trim().toLowerCase() === 'continue' && net?.resin?.warning) {
        say(id, "> continue  (sent to ResinCraft Relay: the session goes on, it wasn't typed into the server)", 'info')
        continueSession(id)
        return
      }
      say(id, `> ${cmd}`, 'debug')
      const players = find(id).players
      if (cmd.trim() === 'list') say(id, `[${ts()}] [Server thread/INFO]: There are ${players.length} of a max of 20 players online: ${players.join(', ')}`)
      else say(id, `[${ts()}] [Server thread/INFO]: Unknown or incomplete command, see below for error`, 'warn')
    },
    log: async (id) => logs[id] ?? [],
    ...mockRequests(find, (e) => requestListeners.forEach((l) => l(e))),
    downloadsCheck: async (id) => ({ found: [], remaining: find(id).pendingDownloads ?? [] }),
    downloadsForget: async (id, fileName) => {
      const s = find(id)
      s.pendingDownloads = (s.pendingDownloads ?? []).filter((p) => p.fileName !== fileName)
      return s.pendingDownloads
    },
    antiXray: async (id) => (['paper', 'purpur', 'folia', 'leaf'].includes(find(id).type) ? (antiXray[id] ?? { enabled: false, mode: 1 }) : null),
    setAntiXray: async (id, v) => void (antiXray[id] = v),
    packFlags: async (id) => (find(id).modpack ? ['-Xmx6G', '-Xms6G', '-XX:+UseG1GC', '-Dfml.readTimeout=180'] : []),
    launchArgs: async (id) => {
      const s = find(id)
      const mem = `${s.memoryMb}M`
      const pack = s.packFlags && s.modpack ? ['-Xmx6G', '-Xms6G', '-XX:+UseG1GC', '-Dfml.readTimeout=180'] : undefined
      const flags = pack
        ? pack
        : s.optimizedFlags
          ? [
              `-Xmx${mem}`,
              '-Xms1024M',
              '-XX:+UseG1GC',
              '-XX:+ParallelRefProcEnabled',
              '-XX:MaxGCPauseMillis=200',
              '-XX:+UnlockExperimentalVMOptions',
              '-XX:+DisableExplicitGC',
              '-XX:+AlwaysPreTouch',
              '-Dusing.aikars.flags=https://mcflags.emc.gs'
            ]
          : [`-Xmx${mem}`, '-Xms1024M']
      return [...flags, ...(s.jvmArgs ? s.jvmArgs.split(' ') : []), '-jar', s.launch.jar ?? 'server.jar', 'nogui']
    },
    properties: () => wait(props),
    setProperties: async (_id, entries) => void (props = entries),
    playerList: (_id, kind) => wait(lists[kind]),
    playerAdd: async (_id, kind, name) => void (lists[kind] = [...lists[kind], { name, level: kind === 'ops' ? 4 : undefined }]),
    playerRemove: async (_id, kind, name) => void (lists[kind] = lists[kind].filter((e) => e.name !== name)),
    backup: () => wait('C:/…/servers/smp/backups/2026-10-18_14-02-11_world.zip', 1200),
    regenerateWorld: () => wait(3, 1400),
    backups: (id) => wait(mockBackups('world').map((b) => ({ ...b, file: b.file }))),
    restoreBackup: () => wait(undefined, 1500),
    deleteBackup: () => wait(undefined, 300),
    multicorePlan: async (id) => mockMulticore(find(id).type),
    multicoreApply: async (id) => ({ ...mockMulticore(find(id).type), undo: ['Lithium', 'C2ME'] }),
    multicoreUndo: async (id) => mockMulticore(find(id).type),
    moveToFolia: async () => ({ reason: 'folia', items: [], undo: [], moved: { kind: 'paper' } }),
    undoFolia: async (id) => mockMulticore(find(id).type),
    vr: async (id) => ({ supported: find(id).type !== 'vanilla', installed: !!vrOn[id], enabled: !!vrOn[id] }),
    setVr: async (id, on) => {
      await wait(null, on ? 1600 : 500)
      vrOn[id] = on
      return { supported: true, installed: on, enabled: on }
    },
    antiCheat: async (id) => ({ supported: find(id).type !== 'vanilla', installed: !!grim[id], enabled: !!grim[id] }),
    setAntiCheat: async (id, on) => {
      await wait(null, on ? 1600 : 500)
      grim[id] = on
      return { supported: true, installed: on, enabled: on }
    },
    ...mockServerList(find),
    reinstall: () => wait(undefined, 1500),
    reinstallPack: () => wait({ versionName: 'current', added: 0, updated: 2, removed: 0, kept: [], pending: 0 } as never, 1500),
    addonSources: async (id, area) => sourcesOf(id, area),
    bbbStatus: async () => ({ configured: true, signedIn: bbbSigned, username: bbbSigned ? 'Puirkle' : null }),
    bbbSignIn: async () => {
      await new Promise((r) => setTimeout(r, 800))
      bbbSigned = true
      return { configured: true, signedIn: true, username: 'Puirkle' }
    },
    bbbSetToken: async (token) => {
      await new Promise((r) => setTimeout(r, 600))
      if (token.trim().length < 10) throw new Error("That doesn't look like a BuiltByBit API token.")
      bbbSigned = true
      return { configured: false, token: true, signedIn: true, username: 'Puirkle' }
    },
    bbbSignOut: async () => {
      bbbSigned = false
      return { configured: true, signedIn: false }
    },
    addons: (_id, area) => wait(listOf(area)),
    addonSearch: (_id, _q, source, offset = 0, area) => {
      if (source === 'geysermc') {
        const q = _q.trim().toLowerCase()
        const geyser: ServerAddonHit[] = [
          {
            id: 'geysermc:geyser',
            title: 'Geyser',
            description: 'Lets Bedrock Edition players join this Java server.',
            author: 'GeyserMC',
            downloads: 0,
            source,
            url: 'https://geysermc.org/download'
          },
          {
            id: 'geysermc:floodgate',
            title: 'Floodgate',
            description: 'Lets Bedrock players join with no Java account (works with Geyser).',
            author: 'GeyserMC',
            downloads: 0,
            source,
            url: 'https://geysermc.org/download'
          }
        ].filter((h) => !q || ['geyser', 'floodgate', 'bedrock'].some((w) => w.includes(q) || q.includes(w)))
        return wait({ hits: offset > 0 ? [] : geyser, total: geyser.length }, 200)
      }
      if (source === 'resincraft') {
        // Players' plugins on ResinCraft Relay (Discover → My projects), ids "rc:<id>".
        const q = _q.trim().toLowerCase()
        const own: ServerAddonHit[] = [
          ['simple-homes', 'Simple Homes', 'Set up to five homes and go back with /home', 4210],
          ['trade-signs', 'Trade Signs', 'Chest shops made from a sign, no economy plugin needed', 1830],
          ['afk-guard', 'AFK Guard', 'Moves idle players to a quiet corner and back', 412]
        ]
          .filter(([, title]) => !q || String(title).toLowerCase().includes(q))
          .map(([slug, title, description, downloads]) => ({
            id: `rc:${slug}`,
            title: String(title),
            description: String(description),
            author: 'Alex_Builds',
            downloads: Number(downloads),
            source,
            url: `https://rscraft.resincore.tech/mod/rc:${slug}`
          }))
        return wait({ hits: offset > 0 ? [] : own, total: own.length }, 350)
      }
      const mods = area === 'mods' || ['fabric', 'quilt', 'forge', 'neoforge'].includes(find(_id).type)
      const page = mods
        ? [
            hit('create', 'Create', 'Building tools and aesthetic technology.', 9_100_000, source),
            hit('lithium', 'Lithium', 'No-compromises game logic optimisation.', 18_000_000, source),
            hit(`only-${source}`, `${source[0].toUpperCase()}${source.slice(1)} pick`, 'Only on this site.', 210_000, source)
          ]
        : [
            hit('luckperms', 'LuckPerms', 'A permissions plugin for Minecraft servers.', 3_400_000, source),
            hit('essentialsx', 'EssentialsX', 'The essential plugin suite for Minecraft servers.', 5_900_000, source, source === 'spigot'),
            hit('chunky', 'Chunky', 'Pre-generates chunks, quickly and efficiently.', 1_200_000, source),
            hit(`only-${source}`, `${source[0].toUpperCase()}${source.slice(1)} pick`, 'Only on this site.', 210_000, source),
            hit('premium', 'MythicMobs Premium', 'Create custom mobs, items and skills.', 980_000, source, true)
          ]
      // A second page for the first site, so "load more" has something to do in "All".
      const second = offset > 0 ? [] : source === 'modrinth' ? [hit('spark', 'spark', 'A performance profiler.', 2_800_000, source)] : []
      return wait({ hits: offset > 0 ? second : page, total: page.length + (source === 'modrinth' ? 1 : 0) }, source === 'github' ? 700 : 400)
    },
    addonVersions: () => wait(VERSIONS, 400),
    addonChangeVersion: async (id, filename, versionId, area) => {
      await wait(null, 900)
      const v = VERSIONS.find((x) => x.id === versionId)
      const running = find(id).state !== 'stopped' && find(id).state !== 'crashed'
      setList(area, (list) =>
        list.map((a) =>
          a.filename !== filename
            ? a
            : running
              ? { ...a, pending: 'update', pendingVersion: v?.versionNumber ?? a.update?.versionNumber ?? versionId, update: undefined }
              : { ...a, versionId, versionNumber: v?.versionNumber ?? versionId, update: undefined, pending: undefined }
        )
      )
      return running
    },
    addonUpdateMany: async (id, list, area) => {
      await wait(null, 1200)
      const running = find(id).state !== 'stopped' && find(id).state !== 'crashed'
      const by = new Map(list.map((x) => [x.filename, x.versionId]))
      setList(area, (all) =>
        all.map((a) => {
          const versionId = by.get(a.filename)
          if (!versionId) return a
          const number = VERSIONS.find((x) => x.id === versionId)?.versionNumber ?? a.update?.versionNumber ?? versionId
          return running
            ? { ...a, pending: 'update', pendingVersion: number, update: undefined }
            : { ...a, versionId, versionNumber: number, update: undefined, pending: undefined }
        })
      )
      const names = list.map((x) => x.filename)
      return running ? { now: [], queued: names, failed: [] } : { now: names, queued: [], failed: [] }
    },
    addonCheckUpdates: async (_id, area) => {
      await wait(null, 700)
      setList(area, (list) =>
        list.map((a) =>
          a.title === 'LuckPerms' && a.versionId !== 'v2'
            ? { ...a, update: { versionId: 'v2', versionNumber: '5.4.141' }, updateUrl: 'https://modrinth.com' }
            : a.title === 'WorldEdit'
              ? { ...a, update: { versionId: 'w2', versionNumber: '7.3.8' } }
              : a
        )
      )
      return listOf(area)
    },
    addonCancelPending: async (_id, filename, area) =>
      setList(area, (list) => list.map((a) => (a.filename === filename ? { ...a, pending: undefined, pendingVersion: undefined } : a))),
    addonInstall: async (_id, projectId, _v, area) => {
      await wait(null, 900)
      const name = projectId.replace(/^[a-z]+:/, '')
      const source = projectId.includes(':') ? (projectId.split(':')[0] as AddonSource) : 'modrinth'
      setList(area, (list) => [
        ...list,
        {
          filename: `${name}.jar`,
          enabled: true,
          size: 800_000,
          kind: 'mod',
          title: name,
          projectId,
          source: source === ('gh' as AddonSource) ? 'github' : source === ('rc' as AddonSource) ? 'resincraft' : source
        }
      ])
    },
    addonToggle: async (_id, filename, area) =>
      setList(area, (list) =>
        list.map((a) =>
          a.filename === filename ? { ...a, enabled: !a.enabled, filename: a.enabled ? `${filename}.disabled` : filename.replace(/\.disabled$/, '') } : a
        )
      ),
    addonRemove: async (_id, filename, area) => setList(area, (list) => list.filter((a) => a.filename !== filename)),
    addonFromSite: async (_id, url, options) => {
      await new Promise((r) => setTimeout(r, 1500))
      return { file: `${(options?.title ?? new URL(url).hostname).replace(/\W+/g, '-')}.jar`, title: options?.title ?? new URL(url).hostname, queued: false }
    },
    addonFromLink: async (_id, url, area) => {
      await wait(null, 1100)
      if (!/^https?:\/\//.test(url)) throw new Error("That isn't a web address")
      const name = url.split('/').filter(Boolean).pop() ?? 'plugin.jar'
      setList(area, (list) => [
        ...list,
        { filename: name.endsWith('.jar') ? name : `${name}.jar`, enabled: true, size: 640_000, kind: 'mod', title: name.replace(/\.jar$/, '') }
      ])
    },
    bedrockJoin: async (id) => wait(bedrockJoin(id), 200),
    setBedrockJoin: async (id, on) => {
      await wait(null, 1400)
      geyser[id] = on
      addons = on
        ? [
            ...addons.filter((a) => !/^(geyser|floodgate)/i.test(a.filename)),
            {
              filename: 'floodgate-spigot.jar',
              enabled: true,
              size: 11_500_000,
              kind: 'mod',
              title: 'Floodgate',
              projectId: 'geysermc:floodgate',
              versionId: '2.2.5-b141',
              versionNumber: '2.2.5 (build 141)',
              source: 'geysermc'
            },
            {
              filename: 'Geyser-Spigot.jar',
              enabled: true,
              size: 19_800_000,
              kind: 'mod',
              title: 'Geyser',
              projectId: 'geysermc:geyser',
              versionId: '2.9.0-b900',
              versionNumber: '2.9.0 (build 900)',
              source: 'geysermc'
            }
          ]
        : addons.filter((a) => !/^(geyser|floodgate)/i.test(a.filename))
      return bedrockJoin(id)
    },
    network: async () => ({ lanIp: '192.168.1.42' }),
    relayInfo: async (id) => ({
      available: true,
      domain: RELAY_DOMAIN,
      account: 'Puirkle',
      name: find(id).relayName,
      suggested: suggestRelayName(find(id).name)
    }),
    relayCheck: async (id, name) => {
      await wait(null, 450)
      const ban = mockRelayBan()
      if (ban) throw { message: ban.text, key: ban.key, params: ban.params }
      if (['smp', 'survival', 'test-server'].includes(name)) {
        return {
          name,
          available: false,
          mine: false,
          reason: { key: 'hostRelay.nameTaken', text: `"${name}" belongs to another player. Pick another name.`, params: { name } }
        }
      }
      return { name, available: true, mine: name === find(id).relayName }
    },
    relayContinue: async (id) => {
      const resin = find(id).net?.resin
      if (!resin?.warning && !(resin?.endsAt && resin.endsAt - Date.now() <= 15 * 60_000))
        throw new Error("This server isn't online through ResinCraft Relay right now.")
      continueSession(id)
    },
    relayTopUp: async (id) => {
      await wait(null, 500)
      const net = find(id).net
      const resin = net?.resin
      if (!net || !resin?.canTopUp) {
        throw new Error("There's still enough ResinCraft Relay data left this month. You can get more once it runs low.")
      }
      const added = resin.topupBytes ?? 30_000_000_000
      const limitBytes = resin.limitBytes + added
      const topupsLeft = Math.max(0, (resin.topupsLeft ?? 1) - 1)
      patch(id, { net: { ...net, resin: { ...resin, limitBytes, topupsLeft, data: undefined, canTopUp: false } } })
      fire(id)
      return added
    },
    relayRestart: async (id) => {
      const cur = find(id)
      const name = cur.relayName ?? suggestRelayName(cur.name)
      patch(id, { net: { state: 'opening' } })
      fire(id)
      await wait(null, 700)
      patch(id, {
        net: {
          state: 'open',
          address: `${name}.${RELAY_DOMAIN}`,
          via: 'resin',
          resin: { name, usedBytes: 2_400_000_000, limitBytes: 100_000_000_000, endsAt: Date.now() + 2 * 3600_000, continues: 0 }
        }
      })
      fire(id)
    },
    relayNames: async () => {
      const used = [...new Set(servers.filter((s) => s.relayName).map((s) => s.relayName!))]
      const list = [...used, ...spareNames].sort()
      const entry = (name: string) => ({
        name,
        address: `${name}.${RELAY_DOMAIN}`,
        account: ownerOf(name),
        accountName: ACCOUNT_NAME[ownerOf(name)],
        online: servers.some((s) => s.relayName === name && s.net?.via === 'resin'),
        assigned: false,
        servers: servers.filter((s) => s.relayName === name).map((s) => ({ id: s.id, name: s.name }))
      })
      // A name on a FreeMcHosting server: listed, but not counted.
      const fmch = { ...entry('puirkle-fm'), fmch: true }
      return {
        available: true,
        names: [...list.map(entry), fmch],
        accounts: [PUIRKLE, SPROUT].map((account) => {
          const used = list.filter((n) => ownerOf(n) === account).length
          return account === PUIRKLE
            ? { account, accountName: ACCOUNT_NAME[account], used, limit: used, requestsOn: true, request: nameRequest }
            : { account, accountName: ACCOUNT_NAME[account], used, limit: 3, requestsOn: true }
        })
      }
    },
    relayPlans: async () => {
      await wait(null, 300)
      return { available: true, accounts: planAccounts.map((a) => ({ account: a.account, accountName: a.accountName, unsupported: false, plan: mockPlan(a) })) }
    },
    relayPlanQuote: async (account, items, yearly, promo, renewOf) => {
      await wait(null, 150)
      const code = (promo ?? '').trim().toUpperCase()
      const lines = items.map((id) => {
        const p = PLAN_PRODUCTS.find((x) => x.id === id)!
        const price = yearly ? p.yearly : p.monthly
        return {
          product: id,
          name: p.name,
          price,
          discount: code === 'TEST50' && id === 'addon-whitelist-page' ? Math.round(price / 2) : 0,
          ...(p.grants.session_minutes ? { session_minutes: p.grants.session_minutes } : {})
        }
      })
      const promoError =
        code && code !== 'TEST50'
          ? 'no such promo code'
          : code === 'TEST50' && !items.includes('addon-whitelist-page')
            ? 'TEST50 is only for Whitelist page'
            : null
      const dupe = items.find((x, i) => items.indexOf(x) !== i)
      const subtotal = lines.reduce((n, l) => n + l.price, 0)
      const discount = lines.reduce((n, l) => n + l.discount, 0)
      const credit =
        new URLSearchParams(location.search).get('plans') === 'credit' && items.some((id) => PLAN_PRODUCTS.find((x) => x.id === id)?.grants.unlimited_traffic)
          ? Math.min(11267, subtotal - discount)
          : 0
      const name = planAccounts.find((x) => x.account === account)?.accountName ?? ''
      const walletFields = mockQuoteWallet(account, name, subtotal - discount - credit, !dupe && !promoError && (items.length > 0 || !!renewOf))
      return {
        ...walletFields,
        lines,
        subtotal,
        discount,
        // ?plans=credit: unused days of a covered add-on come off (the relay admin's switch).
        ...(new URLSearchParams(location.search).get('plans') === 'credit' &&
        items.some((id) => PLAN_PRODUCTS.find((x) => x.id === id)?.grants.unlimited_traffic)
          ? { credit: 11267, credits: [{ sub: 'pi_mock_unlimited', name: 'Unlimited traffic', days_left: 20, amount: 11267 }] }
          : { credit: 0, credits: [] }),
        total:
          subtotal -
          discount -
          (new URLSearchParams(location.search).get('plans') === 'credit' &&
          items.some((id) => PLAN_PRODUCTS.find((x) => x.id === id)?.grants.unlimited_traffic)
            ? Math.min(11267, subtotal - discount)
            : 0),
        currency: 'thb',
        min_charge: 1000,
        promo_error: promoError,
        error: dupe ? 'That item is in the cart twice' : null
      }
    },
    relayPlanAngpao: async (account, items, yearly, link, _promo, renewOf) => {
      await wait(null, 700)
      if (!link.includes('v=')) throw new Error("That code doesn't work: that isn't a TrueMoney angpao link")
      const a = planAccounts.find((x) => x.account === account)!
      const end = (from: number) => from + (yearly ? 365 : 30) * 86400
      const now = Math.floor(Date.now() / 1000)
      if (renewOf) {
        const s = a.subs.find((x) => x.id === renewOf)!
        s.period_end = end(Math.max(s.period_end, now))
        return mockPlan(a)
      }
      const ps = items.map((id) => PLAN_PRODUCTS.find((x) => x.id === id)!)
      a.subs.push({
        id: `tm_mock_${++planSeq}`,
        product: items[0],
        name: ps.map((p) => p.name).join(' + '),
        yearly,
        status: 'paid',
        active: true,
        period_end: end(now),
        cancel_at_period_end: false,
        amount: ps.reduce((n, p) => n + (yearly ? p.yearly : p.monthly), 0),
        paid: false,
        once: true,
        method: 'truemoney',
        items: items.length > 1 ? ps.map((p) => ({ product: p.id, name: p.name, amount: yearly ? p.yearly : p.monthly })) : []
      })
      return mockPlan(a)
    },
    relayPlanPriority: async (account, names) => {
      await wait(null, 300)
      planPriority[account] = names
      return mockPlan(planAccounts.find((x) => x.account === account)!)
    },
    relayPlanCart: async (account, items, yearly, promo, renew, renewOf) => {
      if (!renew) {
        await wait(null, 500)
        const a = planAccounts.find((x) => x.account === account)!
        const renewed = renewOf ? a.subs.find((x) => x.id === renewOf) : undefined
        const ids = renewed ? (renewed.items?.length ? renewed.items.map((i) => i.product) : [renewed.product]) : items
        const ps = ids.map((id) => PLAN_PRODUCTS.find((x) => x.id === id)!)
        const amount = ps.reduce((n, p) => n + (yearly ? p.yearly : p.monthly), 0)
        const id = `pi_mock_${++planSeq}`
        a.subs.push({
          id,
          product: ids[0],
          name: ps.map((p) => p.name).join(' + '),
          yearly,
          status: 'pending',
          active: false,
          period_end: 0,
          cancel_at_period_end: false,
          amount,
          paid: false,
          once: true,
          method: 'card',
          items: ids.length > 1 ? ps.map((p) => ({ product: p.id, name: p.name, amount: yearly ? p.yearly : p.monthly })) : [],
          renewOf
        } as never)
        return {
          sub: id,
          client_secret: 'mock_secret',
          intent: 'payment',
          publishable_key: 'pk_mock',
          amount,
          currency: 'thb',
          subtotal: amount,
          discount: 0,
          once: true,
          methods: ['card', 'promptpay']
        }
      }
      await wait(null, 500)
      const a = planAccounts.find((x) => x.account === account)!
      const ps = items.map((id) => PLAN_PRODUCTS.find((x) => x.id === id)!)
      const amount = ps.reduce((n, p) => n + (yearly ? p.yearly : p.monthly), 0)
      const off = (promo ?? '').toUpperCase() === 'TEST50' && items.includes('addon-whitelist-page') ? Math.round((yearly ? 19000 : 1900) / 2) : 0
      const id = `sub_mock_${++planSeq}`
      a.subs.push({
        id,
        product: items[0],
        name: ps.map((p) => p.name).join(' + '),
        yearly,
        status: 'incomplete',
        active: false,
        period_end: 0,
        cancel_at_period_end: false,
        amount,
        paid: true,
        items: items.length > 1 ? ps.map((p) => ({ product: p.id, name: p.name, amount: yearly ? p.yearly : p.monthly })) : []
      })
      const total = amount - off
      const carried = total > 0 && total < 1000 ? total : 0
      return {
        sub: id,
        client_secret: 'mock_secret',
        intent: carried ? 'setup' : 'payment',
        publishable_key: 'pk_mock',
        amount: carried ? 0 : total,
        currency: 'thb',
        subtotal: amount,
        discount: off,
        carried,
        period_end: Math.floor(Date.now() / 1000) + 30 * 86400
      }
    },
    relayPlanRedeem: async (account, code) => {
      await wait(null, 400)
      if (code !== 'GIFT-2026') throw new Error("That code doesn't work: no such gift code")
      const a = planAccounts.find((x) => x.account === account)!
      a.subs.push({
        id: `gift_mock_${++planSeq}`,
        product: 'addon-whitelist-page',
        name: 'Whitelist page',
        yearly: false,
        status: 'granted',
        active: true,
        period_end: Math.floor(Date.now() / 1000) + 30 * 86400,
        cancel_at_period_end: false,
        amount: 0,
        paid: false
      })
      return mockPlan(a)
    },
    relayPlanBuy: async (account, product, yearly) => {
      await wait(null, 500)
      const a = planAccounts.find((x) => x.account === account)!
      const p = PLAN_PRODUCTS.find((x) => x.id === product)
      if (!p) throw new Error("That isn't for sale, or this account has it already.")
      const id = `sub_mock_${++planSeq}`
      a.subs.push({
        id,
        product,
        name: p.name,
        yearly,
        status: 'incomplete',
        active: false,
        period_end: 0,
        cancel_at_period_end: false,
        amount: yearly ? p.yearly : p.monthly,
        paid: true
      })
      return { sub: id, client_secret: 'mock_secret', intent: 'payment', publishable_key: 'pk_mock', amount: yearly ? p.yearly : p.monthly, currency: 'thb' }
    },
    relayPlanChange: async (account, sub, product, yearly) => {
      await wait(null, 500)
      const s = planAccounts.find((x) => x.account === account)!.subs.find((x) => x.id === sub)!
      const p = PLAN_PRODUCTS.find((x) => x.id === product)!
      Object.assign(s, { product, name: p.name, yearly, amount: yearly ? p.yearly : p.monthly })
      return { sub, client_secret: null, intent: 'none', publishable_key: 'pk_mock', amount: 0, currency: 'thb' }
    },
    relayPlanCancel: async (account, sub, resume) => {
      await wait(null, 400)
      const a = planAccounts.find((x) => x.account === account)!
      const s = a.subs.find((x) => x.id === sub)!
      // Resin Credit refunds cancels: the unused time comes back as credit and it ends now.
      const credit = resume ? 0 : mockCancelCredit(s)
      if (credit) {
        mockWalletRefund(account, a.accountName, credit, s.id, `Cancelled ${s.name}`)
        Object.assign(s, { status: 'canceled', active: false, period_end: Math.floor(Date.now() / 1000), refunded: credit })
        return mockPlan(a)
      }
      s.cancel_at_period_end = !resume
      return mockPlan(a)
    },
    relayWallet: async (account, before) => {
      await wait(null, 250)
      const a = planAccounts.find((x) => x.account === account)!
      return mockWallet(account, a.accountName, before)
    },
    relayWalletTopup: async (account, amount, method, link) => {
      await wait(null, 500)
      return mockWalletTopup(account, planAccounts.find((x) => x.account === account)!.accountName, amount, method, link)
    },
    relayWalletRefresh: async (account, id) => {
      await wait(null, 400)
      return mockWalletRefresh(account, planAccounts.find((x) => x.account === account)!.accountName, id)
    },
    relayWalletPay: async (account, items, yearly, promo, renewOf) => {
      await wait(null, 600)
      const a = planAccounts.find((x) => x.account === account)!
      const end = (from: number) => from + (yearly ? 365 : 30) * 86400
      const now = Math.floor(Date.now() / 1000)
      const renewed = renewOf ? a.subs.find((x) => x.id === renewOf) : undefined
      const ids = renewed ? (renewed.items?.length ? renewed.items.map((i) => i.product) : [renewed.product]) : items
      const ps = ids.map((id) => PLAN_PRODUCTS.find((x) => x.id === id)!)
      const subtotal = ps.reduce((n, p) => n + (yearly ? p.yearly : p.monthly), 0)
      const off = !renewed && (promo ?? '').toUpperCase() === 'TEST50' && ids.includes('addon-whitelist-page') ? Math.round((yearly ? 19000 : 1900) / 2) : 0
      const id = `wallet-mock-${++planSeq}`
      const what = `${ps.map((p) => p.name).join(' + ')} (${yearly ? '1 year' : '1 month'})`
      mockWalletSpend(account, a.accountName, subtotal - off, renewed ? renewed.id : id, renewed ? `Renewal of ${what}` : what)
      if (renewed) {
        renewed.period_end = end(Math.max(renewed.period_end, now))
        return mockPlan(a)
      }
      a.subs.push({
        id,
        product: ids[0],
        name: ps.map((p) => p.name).join(' + '),
        yearly,
        status: 'paid',
        active: true,
        period_end: end(now),
        cancel_at_period_end: false,
        amount: subtotal - off,
        paid: false,
        once: true,
        method: 'wallet',
        items: ids.length > 1 ? ps.map((p) => ({ product: p.id, name: p.name, amount: yearly ? p.yearly : p.monthly })) : []
      })
      return mockPlan(a)
    },
    relayPlanMove: async (account, sub, to) => {
      await wait(null, 500)
      const from = planAccounts.find((x) => x.account === account)!
      const target = planAccounts.find((x) => x.account === to)!
      const s = from.subs.find((x) => x.id === sub)!
      from.subs = from.subs.filter((x) => x.id !== sub)
      target.subs.push(s)
      return mockPlan(from)
    },
    relayPlanPay: async (_account, sub) => ({
      sub,
      client_secret: 'mock_secret',
      intent: 'payment',
      publishable_key: 'pk_mock',
      amount: 6900,
      currency: 'thb'
    }),
    relayPlanRefresh: async (account, sub) => {
      await wait(null, 400)
      const a = planAccounts.find((x) => x.account === account)!
      const s = a.subs.find((x) => x.id === sub)!
      const renewOf = (s as { renewOf?: string }).renewOf
      if (s.status === 'pending' && renewOf) {
        // A renewal: the purchase gets another period from its end.
        const old = a.subs.find((x) => x.id === renewOf)!
        old.period_end = Math.max(old.period_end, Math.floor(Date.now() / 1000)) + (s.yearly ? 365 : 30) * 86400
        a.subs = a.subs.filter((x) => x.id !== sub)
        return mockPlan(a)
      }
      if (s.status === 'pending') {
        Object.assign(s, { status: 'paid', active: true, period_end: Math.floor(Date.now() / 1000) + (s.yearly ? 365 : 30) * 86400 })
        return mockPlan(a)
      }
      Object.assign(s, { status: 'active', active: true, period_end: Math.floor(Date.now() / 1000) + (s.yearly ? 365 : 30) * 86400 })
      return mockPlan(a)
    },
    relayRevoke: async (_account, name) => {
      await wait(null, 400)
      spareNames = spareNames.filter((n) => n !== name)
      servers.filter((s) => s.relayName === name).forEach((s) => patch(s.id, { relayName: undefined }))
    },
    relayRename: async (_account, name, newName) => {
      await wait(null, 400)
      spareNames = spareNames.map((n) => (n === name ? newName : n))
      servers.filter((s) => s.relayName === name).forEach((s) => patch(s.id, { relayName: newName }))
    },
    relayMoveName: async (_from, name, to) => {
      await wait(null, 700)
      if (servers.some((s) => s.relayName === name && (s.state === 'running' || s.state === 'starting'))) throw new Error(`${name} is online right now. Stop the server that uses it, then move it.`)
      nameOwner[name] = to
      servers.filter((s) => s.relayName === name).forEach((s) => patch(s.id, { relayAccount: to }))
    },
    moveAccount: async (id, to) => {
      await wait(null, 700)
      const s = find(id)
      if (s.state === 'running' || s.state === 'starting') throw new Error(`Stop ${s.name} before you change its ResinCraft address.`)
      if (s.relayName) nameOwner[s.relayName] = to
      servers.filter((x) => x.id === id || (s.relayName && x.relayName === s.relayName)).forEach((x) => patch(x.id, { relayAccount: to }))
    },
    appealListing: async () => undefined,
    relayRequestNames: async (_account, wanted) => {
      await wait(null, 400)
      nameRequest = { wanted, state: 'pending' }
    },
    relayName: async (id, name) => {
      await wait(null, 600)
      const cur = find(id)
      const net = cur.net?.via === 'resin' ? { ...cur.net, address: `${name}.${RELAY_DOMAIN}`, resin: { ...cur.net.resin!, name } } : cur.net
      patch(id, { relayName: name, relayAccount: PUIRKLE, net })
      fire(id)
      return find(id)
    },
    domain: async (id) => domainInfo(id),
    checkDns: async (id) => {
      const s = find(id)
      // ResinCraft Relay's ownership check: pending at first, verified once the (pretend) TXT record shows up.
      if (s.domain && s.relayName && (s.net?.via === 'resin' || s.tunnel === 'resin')) {
        await wait(null, 500)
        const verified = !!owns[id] && owns[id]!.state !== 'unknown'
        owns[id] = {
          supported: true,
          state: verified ? 'verified' : 'pending',
          txt: { kind: 'TXT', name: `_rscraft.${s.domain}`, value: 'rscraft-verify=7f3c9a1e2b' },
          routeOk: verified,
          https: verified,
          elsewhere: false,
          checkedAt: Math.floor(Date.now() / 1000),
          message: verified ? undefined : 'No TXT record found yet.'
        }
      }
      const info = domainInfo(id)
      if (!info.records.length) return info
      await wait(null, 900)
      const ok = find(id).net?.via !== 'playit'
      checks[id] = {
        at: Date.now(),
        ok,
        resolver: '1.1.1.1',
        records: info.records.map((record) => ({
          record,
          ok,
          found: ok ? [record.kind === 'SRV' ? `0 5 ${record.port} ${record.value}` : record.value] : []
        }))
      }
      patch(id, { net: { ...find(id).net!, domainOk: ok } })
      fire(id)
      return domainInfo(id)
    },
    setDnsToken: async (id, token) => {
      cfTokens[id] = !!token
      return domainInfo(id)
    },
    play: () => wait(undefined, 1200)
  }

  const subscribe =
    <T>(list: Listener<T>[]) =>
    (cb: Listener<T>) => {
      list.push(cb)
      return () => void list.splice(list.indexOf(cb), 1)
    }
  return { server, onServer: subscribe(listeners), onServerLog: subscribe(logListeners), onServerRequests: subscribe(requestListeners) }
}

function mockMulticore(type: string): ServerMulticorePlan {
  if (['paper', 'purpur', 'leaf', 'spigot'].includes(type)) {
    return { reason: 'plugins', items: [], undo: [], folia: { available: true, ready: ['Grim'], blocked: ['EssentialsX', 'WorldEdit'] } }
  }
  if (!['fabric', 'quilt', 'forge', 'neoforge'].includes(type)) return { reason: 'vanilla', items: [], undo: [] }
  return {
    items: [
      { slot: 'chunks', state: 'install', title: 'C2ME', version: '0.3.0', test: true },
      { slot: 'logic', state: 'install', title: 'Lithium', version: '0.15.0', test: false }
    ],
    undo: []
  }
}
