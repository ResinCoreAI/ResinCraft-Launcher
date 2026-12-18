// A fake backend so the UI can be designed and previewed in a normal browser (npm run dev, then open the Vite URL).
import type { AccountView, BackupFormat, ContentItem,Instance, InstanceMemory, McVersion, MemoryCheck, ModDepsEvent, ProjectHit, RemoteGrant, ConsoleLogin, ConsoleLogins, ResinApi, Settings, SyncInfo } from '@shared/types'
import { mockInstanceTabs } from './mock-instance-tabs'
import { mockEngine } from './mock-engine'
import { crashfix } from './mock-crashfix'
import { mockProfile } from './mock-profile'
import { mockServers } from './mock-servers'
import { onJoinAnswered, onJoinStates, setMockPackInstanceMaker } from './mock-serverlist'
import { mockFiles, mockModConfigs } from './mock-files'
import { mockUpdate } from './mock-update'
import { mockMigrate } from './mock-migrate'
import { mockStorage } from './mock-storage'
import { mockRuns } from './mock-runs'
import { mockQuickJoin } from './mock-quickjoin'
import { mockFriends } from './mock-friends'
import { mockBedrock } from './mock-bedrock'
import { mockCurseForgeHits, mockDuplicates, mockInstallMany } from './mock-content'
import { mockDetails, mockVersionInfo } from './mock-details'
import { MOCK_PACK, mockPackUpdates, mockPackVersions, mockSwitchPack } from './mock-packswitch'
import { mockVersions } from './mock-versions'
import { mockBoostInstall, mockBoostPlan, mockBoostRemove } from './mock-boost'
import { mockCheckServices, mockStatusNotices } from './mock-status'
import { mockStatusSite } from './mock-statussite'
import { mockMailCall } from './mock-mail'
import { mockCommunity } from './mock-community'
import { mockChat } from './mock-chat'
import { mockScan } from './mock-scan'
import { mockOverlay } from './mock-overlay'
import { mockFmch } from './mock-fmch'
import { mockClient } from './mock-client'
import { mockShare } from './mock-send'
import { mockSharedInst } from './mock-sharedinst'
import { mockOwnerReports } from './mock-ownerreports'
import { mockCapes } from './mock-capes'
import { mockSharePage } from './mock-sharepage'
import { mockShareLinks } from './mock-sharelinks'
import { mockStream } from './mock-stream'
import { mockClips } from './mock-clips'
import { mockMsLogin, mockResinAccounts } from './mock-resin'
import { engineError } from './i18n'

/** Players' plugins on ResinCraft in the preview: slug, name, summary, the server platforms its files run on. */
const MOCK_PLUGINS: [string, string, string, string[]][] = [
  ['simple-homes', 'Simple Homes', 'Set up to five homes and go back with /home', ['paper', 'spigot', 'folia']],
  ['trade-signs', 'Trade Signs', 'Chest shops made from a sign, no economy plugin needed', ['paper', 'spigot', 'bukkit']],
  ['lobby-portal', 'Lobby Portal', 'Walk through a portal to switch servers behind a proxy', ['velocity', 'bungeecord', 'waterfall']],
  ['afk-guard', 'AFK Guard', 'Moves idle players to a quiet corner and back', ['paper', 'purpur']]
]
const PLATFORM_IDS = ['paper', 'spigot', 'bukkit', 'purpur', 'folia', 'velocity', 'bungeecord', 'waterfall']

export function mockApi(): ResinApi {
  // The modDeps event (mods added, updated or held back for a newer loader by an install).
  const modDepsListeners = new Set<(e: ModDepsEvent) => void>()
  const modDepsNews = (instanceId: string, e: Partial<ModDepsEvent>) => modDepsListeners.forEach((cb) => cb({ instanceId, added: [], notFound: [], ...e }))
  const servers = mockServers()
  const migrate = mockMigrate((inst) => {
    instances = [inst, ...instances]
  })
  // Settings → Remote control → People who can use your servers.
  let grants: RemoteGrant[] = [{ uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: 'Steve', role: 'operator', servers: null }]
  // Console logins (a server's Web access tab): one helper on the first mock server.
  let logins: ConsoleLogin[] = [
    { id: '1f0c3a2b9d4e8a11b2c30123456789ab', username: 'helper', created: Math.floor(Date.now() / 1000) - 86400 * 3, lastSignin: Math.floor(Date.now() / 1000) - 7200, mustChange: false, sessions: 1, access: [{ server: 'smp', role: 'operator' }, { server: 'create-server', role: 'viewer', fullControl: true }] }
  ]
  const consoleLogins = (): ConsoleLogins => ({ owner: 'Puirkle', consoleUrl: 'https://console.rscraft.resincore.tech', logins: structuredClone(logins) })
  const updates = mockUpdate()
  const now = Date.now()
  let instances: Instance[] = [
    {
      id: 'survival',
      name: 'Cozy Survival',
      mcVersion: '1.21.4',
      loader: 'fabric',
      loaderVersion: '0.16.10',
      color: '#39e58c',
      createdAt: now - 9e8,
      lastPlayed: now - 7.2e6,
      playtime: 186_000,
      playtimeBy: { Puirkle: 141_000, PuirkleBE: 31_000, Sprout: 14_000 }
    },
    {
      id: 'create',
      group: 'Modpacks',
      name: 'Tech & Automation',
      mcVersion: '1.20.1',
      loader: 'quilt',
      loaderVersion: '0.27.1',
      color: '#22d3ee',
      createdAt: now - 2e9,
      lastPlayed: now - 3e8,
      playtime: 54_000,
      modpack: { projectId: MOCK_PACK, versionId: 'tech-1.4.0', name: 'Tech & Automation' },
      packMemoryMb: 6144,
      // Files whose authors only allow downloads from CurseForge's website.
      pendingDownloads: [
        { title: 'Species', fileName: 'species-3.5.jar', url: 'https://www.curseforge.com/minecraft/mc-mods/species/files/5000001', folder: 'mods' },
        { title: 'Create Horse Power', fileName: 'createhorsepower-1.20.1-1.1.0.jar', url: 'https://www.curseforge.com/minecraft/mc-mods/create-horse-power/files/5000002', folder: 'mods' },
        { title: 'TFC Ambiental Refreshed', fileName: 'TFC_Ambiental_Refreshed_1.18-1.21.1.zip', url: 'https://www.curseforge.com/minecraft/texture-packs/tfc-ambiental/files/5000003', folder: 'resourcepacks' }
      ]
    },
    { id: 'vanilla', name: 'Vanilla Latest', mcVersion: '26.3', loader: 'vanilla', color: '#b26bff', createdAt: now - 5e8, playtime: 0 },
    // An old Technic pack: its bin/modpack.jar runs as a jar mod.
    {
      id: 'tekkit',
      group: 'Modpacks',
      name: 'Tekkit Classic',
      mcVersion: '1.2.5',
      loader: 'vanilla',
      color: '#facc15',
      createdAt: now - 4e8,
      playtime: 7_200,
      modpack: { projectId: 'technic:tekkit', versionId: '3.1.2', name: 'Tekkit Classic' },
      jarMods: [{ file: 'modpack.jar', name: 'modpack.jar' }]
    },
    {
      id: 'classic-forge',
      name: 'Forge + LiteLoader',
      mcVersion: '1.12.2',
      loader: 'forge',
      loaderVersion: '14.23.5.2860',
      liteloader: '1.12.2-SNAPSHOT',
      color: '#fb7185',
      createdAt: now - 3e8,
      playtime: 600
    },
    {
      id: 'skyblock',
      group: 'Modpacks',
      name: 'Skyblock Adventures',
      mcVersion: '1.20.4',
      loader: 'fabric',
      loaderVersion: '0.15.11',
      color: '#a78bfa',
      createdAt: now - 3e9,
      lastPlayed: now - 1.2e9,
      playtime: 9_000,
      library: 'lib-games'
    },
    // On a USB disk that isn't plugged in (Settings → Storage's E: library): "Disk not connected".
    {
      id: 'usb-pack',
      group: 'Modpacks',
      name: 'All the Mods (USB)',
      mcVersion: '1.20.1',
      loader: 'forge',
      loaderVersion: '47.3.0',
      color: '#2dd4bf',
      createdAt: now - 6e9,
      lastPlayed: now - 4e9,
      playtime: 52_000,
      library: 'lib-usb',
      diskMissing: true
    }
  ]
  // Files the mock browser has "downloaded" from CurseForge, waiting to be picked up.
  let mockBrowserDownloads = 0
  const mockThemeImages = new Map<string, string>()
  const mockSounds = new Map<string, string>()
  let accounts: AccountView[] = [
    { id: 'a1', type: 'msa', username: 'Puirkle', uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', active: true },
    // A Microsoft account without Java Edition.
    { id: 'a2', type: 'bedrock', username: 'PuirkleBE', uuid: '2535412345678901', active: false },
    // A second player on the same PC.
    { id: 'a3', type: 'offline', username: 'Sprout', uuid: '7c1e2a40-3d1b-3f5e-9a3c-5b8d2e7f4a10', active: false },
    // A Resin Account: a player without Minecraft, on the relay's online features only.
    { id: 'a4', type: 'resin', username: 'Sprout_R', uuid: '1f0c3a2b-9d4e-8a11-b2c3-0123456789ab', active: false }
  ]
  const friends = mockFriends()
  const scan = mockScan(() => instances)
  // Safety Mode's sandbox in the preview: the localhost exemption, and `?sandbox=blocked` for a blocked-mod card.
  let safetyLoopback = false
  const onSandboxBlocked = (cb: (e: import('@shared/types').SandboxBlocked) => void) => {
    if (!new URLSearchParams(location.search).has('sandbox')) return () => {}
    const timer = setTimeout(() => {
      const inst = instances[0]
      if (inst) cb({ instanceId: inst.id, runId: `${inst.id}#1`, kind: 'file', path: 'C:\\Users\\you\\Documents\\litematica\\castle.litematic', folder: 'C:\\Users\\you\\Documents\\litematica', modName: 'Litematica' })
    }, 1500)
    return () => clearTimeout(timer)
  }
  const runs = mockRuns(
    () => instances,
    () => accounts
  )
  // Games whose process has started, for the fake "window is up" below (by run id; gone when they stop).
  const startedGames = new Map<string, { instanceId: string; runId: string }>()
  runs.onGame((e) => {
    if (e.state === 'running') startedGames.set(e.runId, { instanceId: e.instanceId, runId: e.runId })
    else startedGames.delete(e.runId)
  })
  const profileMock = mockProfile(
    () => accounts,
    (list) => (accounts = list)
  )
  const resinMock = mockResinAccounts(
    () => accounts,
    (list) => (accounts = list)
  )
  const msLogin = mockMsLogin(
    () => accounts,
    (list) => (accounts = list)
  )
  let settings: Settings = {
    // ?fmch (mock-fmch.ts) turns on FreeMcHosting's preview, as Settings → About does.
    fmch: new URLSearchParams(location.search).has('fmch'),
    theme: 'dark',
    seasonalThemes: true,
    seasonOff: '',
    snowfall: true,
    customCss: '',
    remoteControl: false,
    remoteFullControl: false,
    language: 'system',
    memoryMb: 4096,
    autoMemory: true,
    jvmArgs: '',
    optimizedFlags: true,
    useZgc: false,
    friendsOffline: false,
    friendsJoin: true,
    liveMods: false,
    vrMode: true,
    autoController: true,
    liveMixins: false,
    safetySandbox: true,
    safetyAutoScan: true,
    safetyFolders: ['C:\\Users\\you\\Documents\\schematics'],
    safetyHideToken: false,
    safetyLoopbackAsked: false,
    javaPath: '',
    autoJava: true,
    onLaunch: 'minimize',
    gameWidth: 1280,
    gameHeight: 720,
    overlayKey: 'Ctrl+Shift+M',
    msClientId: '',
    curseforgeKey: '',
    concurrency: 16,
    showSnapshots: false,
    autoUpdate: false,
    preferredModSource: 'ask',
    watchFolders: [],
    autoCheckPacks: true,
    showMemoryOnHome: false,
    discordPresence: true,
    gamepad: true,
    updateChannel: 'stable',
    discordShowServer: false,
    discordInLauncher: true,
    env: [],
    commands: { preLaunch: '', wrapper: '', postExit: '' },
    syncSettings: false,
    syncGroups: [{ id: 'pvp', name: 'PvP packs' }],
    syncServers: true,
    syncCommandHistory: true,
    syncHotbars: true
  }
  // Shared game settings (player/settingsync.rs): nothing until an instance is played or picked.
  const syncInfos: Record<string, SyncInfo> = {}
  const noSyncInfo: SyncInfo = { settings: 0, files: [], from: '', updated: 0 }
  const ownSettings = new Set<string>()
  const defaultSettings: Settings = { ...settings }
  const versions: McVersion[] = [
    { id: '26.3', type: 'release', releaseTime: '2026-09-15T00:00:00Z' },
    { id: '26.3-pre2', type: 'snapshot', releaseTime: '2026-09-05T00:00:00Z' },
    { id: '26.2', type: 'release', releaseTime: '2026-06-10T00:00:00Z' },
    { id: '1.21.4', type: 'release', releaseTime: '2024-12-03T00:00:00Z' },
    { id: '1.21.1', type: 'release', releaseTime: '2024-08-08T00:00:00Z' },
    { id: '1.20.4', type: 'release', releaseTime: '2023-12-07T00:00:00Z' },
    { id: '1.20.1', type: 'release', releaseTime: '2023-06-12T00:00:00Z' },
    { id: '1.16.5', type: 'release', releaseTime: '2021-01-14T00:00:00Z' },
    { id: '1.12.2', type: 'release', releaseTime: '2017-09-18T00:00:00Z' },
    { id: '1.8.9', type: 'release', releaseTime: '2015-12-09T00:00:00Z' },
    { id: '1.6.4', type: 'release', releaseTime: '2013-09-19T00:00:00Z' },
    { id: '1.5.2', type: 'release', releaseTime: '2013-04-25T00:00:00Z' },
    { id: '1.2.5', type: 'release', releaseTime: '2012-03-29T00:00:00Z' }
  ]
  const hits: ProjectHit[] = [
    ['sodium', 'Sodium', 'The fastest and most compatible rendering optimization mod for Minecraft.', 'jellysquid3', 72e6, ['optimization']],
    ['fabric-api', 'Fabric API', 'Lightweight and modular API providing common hooks and intercompatibility measures.', 'modmuss50', 98e6, ['library']],
    [
      'iris',
      'Iris Shaders',
      'A modern shader pack loader for Minecraft intended to be compatible with OptiFine shaders.',
      'coderbot',
      51e6,
      ['decoration', 'optimization']
    ],
    [
      'lithium',
      'Lithium',
      'No-compromises game logic optimization mod. Well suited for clients and servers of all kinds.',
      'jellysquid3',
      41e6,
      ['optimization']
    ],
    ['modmenu', 'Mod Menu', 'Adds a mod menu to view the list of mods you have installed.', 'Prospector', 60e6, ['utility']]
  ].map(([id, title, description, author, downloads, categories]) => ({
    id: id as string,
    slug: id as string,
    title: title as string,
    description: description as string,
    author: author as string,
    downloads: downloads as number,
    follows: Math.round((downloads as number) / 400),
    categories: categories as string[],
    kind: 'mod',
    updated: new Date(now - 4e8).toISOString(),
    source: 'modrinth',
    url: `https://modrinth.com/mod/${id}`
  }))
  // The player's own modpacks (instances with ownPack) start empty and keep their own content.
  const packContent = new Map<string, ContentItem[]>()
  /** Every result shown so far, so a details page (or a dependency's) can be built for it. */
  const seen = new Map<string, ProjectHit>()
  const contentOf = (id: string) => packContent.get(id) ?? mods
  // Like core/automemory.rs: a base for the loader, more per mod, shaders and the pack's own recommendation, at most
  // what this PC (16 GB here) safely gives: 10 GB.
  const mockMemory = (id: string): InstanceMemory => {
    const inst = instances.find((i) => i.id === id)!
    const on = contentOf(id).filter((c) => c.kind === 'mod' && c.enabled)
    const mods = on.length + (inst.modpack ? 180 : 0)
    const modern = !/^1\.([0-9]|1[0-2])(\.|$)/.test(inst.mcVersion)
    const [base, perMod] =
      inst.loader === 'fabric' || inst.loader === 'quilt' ? [2048, 12] : inst.loader === 'forge' || inst.loader === 'neoforge' ? (modern ? [3072, 16] : [2560, 12]) : inst.loader === 'liteloader' ? [2560, 12] : [2048, 0]
    const shaders = on.some((c) => /^(iris|oculus|optifine)/i.test(c.filename))
    let mb = Math.min(12288, Math.ceil((base + mods * perMod + (shaders ? 1024 : 0)) / 512) * 512)
    if (inst.packMemoryMb) mb = Math.max(mb, Math.ceil(inst.packMemoryMb / 512) * 512)
    const mostMb = 10240
    const autoMemory = { mb: Math.min(mb, mostMb), packMb: inst.packMemoryMb, mods, shaders, heavy: [], capped: mb > mostMb, mostMb }
    const mode = inst.memoryMb != null ? 'custom' : (inst.memoryAuto ?? settings.autoMemory) ? 'auto' : 'settings'
    const used = mode === 'custom' ? inst.memoryMb! : mode === 'auto' ? autoMemory.mb : settings.memoryMb
    return { mode, mb: used, settingsMb: settings.memoryMb, autoMemory }
  }
  // The engine's memory check before a start (core/automemory.rs `before_launch`). `?lowfree` in the address acts as
  // if only 2.5 GB were free right now.
  const memoryAllowed = new Set<string>()
  const memoryGate = (id: string) => {
    const inst = instances.find((i) => i.id === id)
    if (!inst || memoryAllowed.delete(id) || inst.memoryWarningOff) return
    const m = mockMemory(id)
    const safeMb = m.autoMemory.mostMb
    const lowFree = new URLSearchParams(location.search).has('lowfree')
    const needMb = m.mb + 768 + Math.floor(m.mb / 8)
    const base = { heapMb: m.mb, safeMb, needMb, freeMb: lowFree ? 2560 : 9000, packMb: inst.packMemoryMb }
    const stop = (key: string, message: string, check: MemoryCheck): never => {
      const params = { check, instance: id, name: inst.name, pack: inst.modpack?.name ?? inst.name, heap: check.heapMb, safe: safeMb, recommended: check.packMb ?? 0, free: check.freeMb, need: needMb }
      throw engineError({ message, key, params })
    }
    if (m.mb > safeMb)
      stop('memory.overPc', `${inst.name} is set to ${m.mb} MB, more than this PC can safely give a game (${safeMb} MB). It may freeze or crash.`, {
        ...base,
        warning: 'overPc',
        suggestMb: safeMb
      })
    if ((inst.packMemoryMb ?? 0) > safeMb)
      stop('memory.packTooBig', `${inst.modpack?.name ?? inst.name} recommends ${inst.packMemoryMb} MB, but this PC can safely give a game only ${safeMb} MB. It may run short of memory.`, {
        ...base,
        warning: 'packTooBig'
      })
    if (lowFree && needMb > 2560 + 2730)
      stop('memory.lowFree', `Only 2560 MB of memory is free right now, and ${inst.name} will use about ${needMb} MB. Close other programs first, or it may freeze or crash.`, {
        ...base,
        warning: 'lowFree',
        suggestMb: m.mode === 'auto' ? undefined : 2560
      })
  }
  const mods: ContentItem[] = [
    {
      filename: 'sodium-fabric-0.6.5.jar',
      enabled: true,
      size: 1_200_000,
      kind: 'mod',
      title: 'Sodium',
      versionNumber: '0.6.5',
      projectId: 'sodium',
      versionId: 'sodium-0.6.5'
    },
    { filename: 'fabric-api-0.110.jar', enabled: true, size: 2_400_000, kind: 'mod', title: 'Fabric API', versionNumber: '0.110.0', projectId: 'fabric-api' },
    { filename: 'journeymap-6.0.jar', enabled: false, size: 5_100_000, kind: 'mod' }
  ]
  let rtxOn = true
  const lookIn = new Map<string, { on: boolean; shader: string }>()
  const lookState = (id: string) => {
    const inst = instances.find((i) => i.id === id)
    const ok = !!inst && inst.loader !== 'vanilla'
    const l = lookIn.get(id)
    return {
      supported: ok,
      why: ok ? null : ('loader' as const),
      loader: ok ? ('iris' as const) : null,
      installed: !!l,
      on: !!l?.on,
      shader: l?.shader ?? null,
      spec: { vramMb: 12282, ramMb: 32_000, cores: 16 },
      recommendedShader: 'voxels',
      recommended: { pack: '256', renderDistance: 12, simulationDistance: 10, memoryMb: 5120 },
      shaders: [
        { key: 'voxels', title: 'Rethinking Voxels', minVram: 6 },
        { key: 'pathtraced', title: 'Dirt RT', minVram: 12 },
        { key: 'light', title: 'Shrimple', minVram: 0 }
      ],
      packs: [
        { key: '64', res: 64, title: 'Seraphic PBR', url: 'https://modrinth.com/resourcepack/seraphic-pbr', size: 15_000_000 },
        { key: '128', res: 128, title: 'AVPBR Retextured', url: 'https://modrinth.com/resourcepack/avpbr-retextured', size: 18_000_000 },
        { key: '256', res: 256, title: 'PBR JG', url: 'https://modrinth.com/resourcepack/pbr-jg', size: 379_000_000 }
      ]
    }
  }
  const rtxIn = new Set<string>()
  const wait = <T>(v: T, ms = 250) => new Promise<T>((r) => setTimeout(() => r(v), ms))
  const noop = () => () => {}

  // A listing's pack installed as an instance of its own (mock-serverlist.ts).
  setMockPackInstanceMaker((inst) => {
    instances = [inst, ...instances]
  })
  return {
    app: {
      rest: async () => {},
      // Plausible, slowly moving numbers for the RAM chips and the Home card.
      memory: async () => {
        const wobble = (base: number) => Math.round(base * (0.92 + Math.random() * 0.12))
        const games = (await runs.runs())
          .filter((r) => r.state === 'running')
          .map((r) => ({ instanceId: r.instanceId, runId: r.runId, username: r.username, bytes: wobble(2.7 * 2 ** 30), maxBytes: 4 * 2 ** 30 }))
        const live = (await servers.server.list()).filter((s) => s.state === 'running' || s.state === 'starting')
        return {
          launcher: wobble(330 * 2 ** 20),
          launcherProcesses: 6,
          games,
          servers: live.map((s) => ({ serverId: s.id, bytes: wobble(3.1 * 2 ** 30), maxBytes: s.type === 'bedrock' ? undefined : 6 * 2 ** 30 })),
          systemTotal: 32 * 2 ** 30,
          systemUsed: wobble(14 * 2 ** 30)
        }
      },
      info: () =>
        wait({
          version: '0.3.0',
          dataDir: 'C:\\Users\\you\\AppData\\Roaming\\ResinCraft Launcher',
          platform: 'win32',
          totalMemMb: 16384,
          dev: true,
          microsoft: true,
          curseforge: true,
          discord: true
        }),
      // A CurseForge download page "downloads" its file (collectPending picks it up); other links open for real.
      openExternal: async (u) => {
        if (/curseforge\.com\/.+\/download\/\d+$/.test(u)) mockBrowserDownloads++
        else window.open(u)
      },
      setTitleBar: async () => {},
      setZoom: async () => {},
      cancelTask: async (id) => mockEngine.cancelTask(id),
      saveThemeImage: async (id, url) => void (url ? mockThemeImages.set(id, url) : mockThemeImages.delete(id)),
      themeImage: async (id) => mockThemeImages.get(id) ?? null,
      saveSound: async (name, url) => void (url ? mockSounds.set(name, url) : mockSounds.delete(name)),
      sound: async (name) => mockSounds.get(name) ?? null,
      gameTexture: async () => null,
      pendingOpen: async () => null,
      // The preview's stand-in for a link that started the launcher: ?link=resincraft://… in the address.
      pendingLink: async () => new URLSearchParams(location.search).get('link'),
      copyPng: async () => {},
      savePng: async (name) => `C:\\Users\\you\\Downloads\\${name}.png`,
      discordPage: async () => {},
      sendReport: async () => {
        await new Promise((r) => setTimeout(r, 700))
        return { id: '1042' }
      },
      imageData: async (url) => url,
      artData: async (url) => url,
      checkServices: mockCheckServices,
      statusNotices: mockStatusNotices,
      ...mockStatusSite(),
      serviceStatus: async () => ({ website: 'operational', tools: 'operational', java: 'degraded', agents: 'operational', list: 'operational', console: 'major', payments: 'operational' }),
      mcpInfo: async () => ({ state: 'on' as const, port: 47615, url: 'http://127.0.0.1:47615/mcp', token: 'mock0123456789abcdef0123456789abcdef0123' }),
      mcpResetToken: async () => ({ state: 'on' as const, port: 47615, url: 'http://127.0.0.1:47615/mcp', token: 'mock0123456789abcdef0123456789abcdef0123' }),
      storageImport: async () => null,
      uninstall: async () => 'settings' as const,
      readThemeFile: async () => {
        throw new Error('The browser preview has no files to open.')
      },
      themeFromBytes: async () => {
        throw new Error("The browser preview can't open PRAR theme files.")
      },
      // The browser preview has no save dialog: a download stands in for it.
      // A placeholder square in the browser preview (the app draws the real code).
      qrSvg: async () =>
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29"><rect width="29" height="29" fill="#fff"/><rect x="4" y="4" width="7" height="7"/><rect x="18" y="4" width="7" height="7"/><rect x="4" y="18" width="7" height="7"/></svg>',
      saveText: async (name) => `C:\\Users\\you\\Downloads\\${name}`,
      exportTheme: async (name, contents) => {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(new Blob([contents], { type: 'application/json' }))
        a.download = `${name}.rctheme`
        a.click()
        return a.download
      },
      showItem: async () => {},
      pathForFile: (f: File) => f.name
    },
    // Saving takes a moment, as with the engine.
    settings: {
      get: () => wait(settings, 0),
      set: (p) => wait((settings = { ...settings, ...p }), 150),
      // Like settings.rs reset(): back to the defaults, the player's own themes kept.
      reset: () => wait((settings = { ...defaultSettings, customThemes: settings.customThemes }), 150),
      syncInfo: (group = 'main') => wait(syncInfos[group] ?? noSyncInfo, 80),
      syncFrom: (id, group = 'main') => {
        const inst = instances.find((i) => i.id === id)!
        syncInfos[group] = { settings: 112, files: ['servers.dat', 'command_history.txt'], from: inst.name, updated: Date.now() }
        // Every other instance in the group kept its own settings when it joined.
        instances.filter((i) => i.id !== id && i.syncGroup === group).forEach((i) => ownSettings.add(i.id))
        return wait(syncInfos[group], 400)
      },
      syncRemoveGroup: (group) => {
        settings = { ...settings, syncGroups: (settings.syncGroups ?? []).filter((g) => g.id !== group) }
        delete syncInfos[group]
        return wait(undefined, 150)
      }
    },
    // The launcher's own screen picker (screenshare.rs): made-up windows and screens with drawn pictures.
    screen: {
      supported: () => wait(true, 0),
      sources: () => wait(mockScreenSources(), 700),
      start: () => wait({ width: 1920, height: 1080 }, 200),
      stop: () => wait(undefined, 0)
    },
    storage: mockStorage(
      () => instances,
      (list) => (instances = list)
    ),
    // The preview can't open file dialogs: it pretends a backup was saved, and that one was picked.
    backup: {
      export: async (_dest, gameFiles, format = 'prar') => {
        await mockEngine.download({ key: 'backup.exporting', text: 'Making a backup', params: {} })
        const zip = format === 'zip'
        return { path: `C:\\Users\\you\\Downloads\\ResinCraft backup.${zip ? 'resincraft' : 'prar'}`, bytes: (gameFiles ? 3.4e9 : 1.2e9) * (zip ? 1 : 0.35), instances: instances.length, servers: 5 }
      },
      formats: () => wait<BackupFormat[]>(['prar', 'zip']),
      pick: () => wait('C:\\Users\\you\\Downloads\\ResinCraft backup.prar', 200),
      inspect: async (path) => ({
        path,
        kind: path.endsWith('.prar') ? 'prar' : 'zip',
        format: 'resincraft-backup',
        version: 1,
        appVersion: '1.1.0',
        created: Date.now() - 864e5,
        instances: instances.map((i) => ({ id: i.id, name: i.name })),
        servers: [{ id: 'smp', name: 'Friends SMP' }],
        gameFiles: false,
        bytes: 1.2e9,
        existing: instances.slice(0, 2).map((i) => i.id),
        freeBytes: 210e9,
        // Anything else is a .resinpack from chat (its manifest lists what's inside).
        ...(/\.(prar|resincraft)$/i.test(path)
          ? {}
          : {
              instances: [{ id: 'cozy', name: 'Cozy Farms' }],
              servers: [],
              bytes: 312e6,
              existing: [],
              send: {
                mc: '1.20.1',
                loader: 'fabric',
                items: [
                  { category: 'mods' as const, key: 'sodium-fabric-0.5.11+mc1.20.1.jar', name: 'Sodium', version: '0.5.11+mc1.20.1', bytes: 1_020_000, projectId: 'AANobbMI', versionId: 'OihdIimA' },
                  { category: 'mods' as const, key: 'farmers-delight-1.20.1-2.1.jar', name: "Farmer's Delight", version: '1.20.1-2.1', bytes: 3_400_000 },
                  { category: 'resourcepacks' as const, key: 'Faithful 32x.zip', name: 'Faithful 32x', bytes: 18_400_000 },
                  { category: 'config' as const, key: 'config', name: 'config', bytes: 840_000, folder: true }
                ]
              }
            })
      }),
      import: async () => {
        await mockEngine.download({ key: 'backup.importing', text: 'Importing a backup', params: {} })
        return { instances: instances.length, servers: 1, renamed: 2, skins: 3, quickJoin: 4, settings: true }
      },
      shareInstance: async (id) => {
        const inst = instances.find((i) => i.id === id)
        await mockEngine.download({ key: 'backup.sharing', text: `Packing ${inst?.name ?? id}`, params: { name: inst?.name ?? id } })
        return { path: `C:\\Users\\you\\AppData\\Roaming\\ResinCraft Launcher\\cache\\chat-send\\${inst?.name ?? id}.resinpack`, bytes: 31.2e6 }
      },
      dropShare: async () => {},
      importShare: async (path) => {
        const name = (path.split(/[\\/]/).pop() ?? 'Shared').replace(/\.resinpack$/i, '')
        await mockEngine.download({ key: 'backup.addingShare', text: `Adding ${name}`, params: { name } })
        const base = instances[0]
        const id = `${base.id}-shared-${instances.length}`
        instances = [...instances, { ...base, id, name, createdAt: Date.now(), playtime: 0, lastPlayed: undefined }]
        return { id, name }
      }
    },
    update: updates.update,
    versions: {
      list: () => wait(versions),
      ...mockVersions(
        () => instances,
        (list) => (instances = list)
      )
    },
    instances: {
      list: () => wait(instances, 0),
      create: async (d) => {
        const inst: Instance = { id: String(Date.now()), createdAt: Date.now(), playtime: 0, color: '#f472b6', ...d }
        instances = [inst, ...instances]
        return inst
      },
      update: async (id, p) => {
        // `group: null` means Ungrouped.
        // `null` removes a setting, like the engine does.
        const clean = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v === null ? undefined : v])) as Partial<Instance>
        if (p.ownPack && !packContent.has(id)) packContent.set(id, [])
        instances = instances.map((i) => (i.id === id ? { ...i, ...clean, group: p.group === null ? undefined : (p.group ?? i.group) } : i))
        return instances.find((i) => i.id === id)!
      },
      // Like core/automemory.rs: a base for the loader, more per mod, shaders and the pack's own recommendation.
      memory: async (id) => wait(mockMemory(id), 80),
      memoryOnce: async (id) => void memoryAllowed.add(id),
      lowEnd: () => wait(undefined, 300),
      addWatchFolder: async () => {
        settings = { ...settings, watchFolders: [...settings.watchFolders, 'D:\\Mods\\Browser downloads'] }
        return settings.watchFolders
      },
      // The preview's window "downloads" the file at once, like the browser's CurseForge page does here.
      pendingInWindow: async () => {
        mockBrowserDownloads++
        return true
      },
      collectPending: async (id) => {
        const list = instances.find((i) => i.id === id)?.pendingDownloads ?? []
        if (!mockBrowserDownloads || !list.length) return { found: [], remaining: list }
        mockBrowserDownloads--
        const [first, ...rest] = list
        instances = instances.map((i) => (i.id === id ? { ...i, pendingDownloads: rest } : i))
        return { found: [first.fileName], remaining: rest }
      },
      // Like the engine: a new instance (new id) with the same settings and content.
      setVersion: async (id, mcVersion, loader, loaderVersion) => {
        instances = instances.map((i) => (i.id === id ? { ...i, mcVersion, loader, loaderVersion: loader === 'vanilla' ? undefined : (loaderVersion ?? '0.16.10') } : i))
        return wait(instances.find((i) => i.id === id)!, 500)
      },
      reinstall: () => wait(undefined, 1500),
      duplicate: async (id) => {
        const src = instances.find((i) => i.id === id)!
        const copy: Instance = { ...src, id: String(Date.now()), name: `${src.name} (copy)`, createdAt: Date.now(), playtime: 0, lastPlayed: undefined }
        instances = [copy, ...instances]
        return copy
      },
      ownSettings: (id) => wait(ownSettings.has(id), 60),
      syncSettingsNow: () => wait(1, 100),
      restoreOwnSettings: async (id) => {
        await wait(null, 300)
        ownSettings.delete(id)
      },
      copyFrom: (_id, _from, picks) =>
        wait(
          {
            worlds: picks.worlds.map((w) => `${w} (2)`),
            mods: picks.mods ? 3 : 0,
            configs: picks.configs ? 14 : 0,
            shaders: picks.shaders ? 2 : 0,
            resourcePacks: picks.resourcePacks ? 1 : 0,
            settings: picks.settings ? 2 : 0
          },
          1200
        ),
      resetIcon: async (id) => {
        instances = instances.map((i) => (i.id === id ? { ...i, iconUrl: i.packIconUrl, packIconUrl: undefined } : i))
        return instances.find((i) => i.id === id)!
      },
      setImage: async (id, kind, dataUrl) => {
        instances = instances.map((i) => {
          if (i.id !== id) return i
          if (kind === 'banner') return { ...i, bannerUrl: dataUrl ?? undefined }
          if (!dataUrl) return { ...i, iconUrl: i.packIconUrl, packIconUrl: undefined }
          return { ...i, iconUrl: dataUrl, packIconUrl: i.iconUrl?.startsWith('data:') ? i.packIconUrl : i.iconUrl }
        })
        return instances.find((i) => i.id === id)!
      },
      remove: async (id) => void (instances = instances.filter((i) => i.id !== id)),
      shortcut: async (id) => `C:\\Users\\you\\Desktop\\${id}.lnk`,
      openFolder: async () => {},
      launch: async (id, accountId) => {
        memoryGate(id)
        return runs.launch(id, accountId)
      },
      crashFix: crashfix.fix,
      crashUndo: crashfix.undo,
      crashCheck: crashfix.check,
      bisect: crashfix.bisect,
      kill: runs.kill,
      running: runs.running,
      runs: runs.runs,
      restart: runs.restart,
      restartStates: runs.restartStates
    },
    accounts: {
      list: () => wait(accounts, 0),
      beginMicrosoft: () => wait({ userCode: 'RC7-4KQ2', verificationUri: 'https://microsoft.com/link', expiresIn: 900 }),
      // The preview can't open Microsoft's window; it shows the waiting state (with ?mslogin=1 a sign-in "succeeds").
      beginMicrosoftWindow: msLogin.window,
      cancelMicrosoft: async () => {},
      addOffline: async (username) => {
        const a: AccountView = { id: username, type: 'offline', username, uuid: '0', active: false }
        accounts = [...accounts, a]
        return a
      },
      setActive: async (id) => void (accounts = accounts.map((a) => ({ ...a, active: a.id === id }))),
      remove: async (id) => void (accounts = accounts.filter((a) => a.id !== id)),
      ...resinMock,
      ...profileMock.accounts
    },
    skins: profileMock.skins,
    java: {
      list: () =>
        wait([
          { path: 'C:\\Program Files\\Eclipse Adoptium\\jdk-21\\bin\\java.exe', version: '21.0.5', major: 21, managed: false },
          { path: 'C:\\…\\java-17\\bin\\java.exe', version: '17.0.13', major: 17, managed: true }
        ]),
      browse: async () => null
    },
    // Safety Mode (game/sandbox): Windows, not yet allowed to reach this PC; `?sandbox=blocked` shows a blocked card.
    safety: {
      status: async () => ({ supported: true, loopback: safetyLoopback, loopbackDeclined: false }),
      allowLoopback: async () => {
        await new Promise((r) => setTimeout(r, 600))
        safetyLoopback = true
        return { supported: true, loopback: true, loopbackDeclined: false }
      },
      addFolder: async () => {
        settings.safetyFolders = [...settings.safetyFolders, 'D:\\Minecraft\\shared-schematics']
        return settings.safetyFolders
      },
      allowFolder: async (id, folder) => {
        const inst = instances.find((i) => i.id === id)!
        inst.sandboxFolders = [...(inst.sandboxFolders ?? []), folder]
        return inst
      }
    },
    gamepad: { connected: async () => false },
    vr: {
      runtimes: () => wait({ steamvr: true, openxr: 'SteamVR', oculus: false }),
      install: async (id) => {
        if (!mods.some((m) => m.projectId === 'gh:ResinCoreAI/ResinVR'))
          mods.push({ filename: 'ResinVR-2.0.0-fabric-1.21-1.21.1.jar', enabled: true, size: 2_390_000, kind: 'mod', title: 'Resin VR', projectId: 'gh:ResinCoreAI/ResinVR', versionNumber: '2.0.0' })
        await wait(undefined, 800)
        runs.modsChanged(id)
        return 'Resin VR'
      },
      // ?vivecraftAddon in the preview: a mod that needs Vivecraft.
      needsVivecraft: async () => (new URLSearchParams(location.search).has('vivecraftAddon') ? ['vivecraft-addon-1.2.0-fabric.jar'] : [])
    },
    optifine: {
      browse: async () => 'C:\\Users\\you\\Downloads\\OptiFine_1.21.1_HD_U_J1.jar',
      inspect: async (path, mc) => {
        const m = /OptiFine_([\d.]+)_(HD\w*?)\.jar$/i.exec(path)
        if (!m) throw new Error(`${path.split(/[\\/]/).pop()} isn't an OptiFine jar.`)
        if (mc && m[1] !== mc) throw new Error(`This OptiFine is for Minecraft ${m[1]}, but the instance is Minecraft ${mc}.`)
        return wait({ version: `${m[1]}_${m[2]}`, mcVersion: m[1], edition: m[2].replace(/_/g, ' ') })
      },
      add: async (id, path) => {
        const version = /OptiFine_([\d.]+_HD\w*?)\.jar$/i.exec(path)?.[1] ?? 'unknown'
        instances = instances.map((i) => (i.id === id ? { ...i, optifine: { version, file: `OptiFine_${version}.jar` } } : i))
        return wait(instances.find((i) => i.id === id)!)
      },
      remove: async (id) => void (instances = instances.map((i) => (i.id === id ? { ...i, optifine: undefined } : i)))
    },
    community: mockCommunity(),
    content: {
      search: (q) => {
        const base =
          q.source === 'curseforge'
            ? mockCurseForgeHits(now)
            : q.source === 'horizon'
              ? hits.slice(0, 3).map((h, i) => ({
                  ...h,
                  id: `hz:sample_${i}`,
                  source: 'horizon' as const,
                  follows: 0,
                  horizon: { native: i === 2, signed: i === 0, games: ['26.3'] }
                }))
              : q.source === 'resin' && q.kind === 'plugin'
              ? MOCK_PLUGINS.filter(([, , , platforms]) => !q.categories?.some((c) => PLATFORM_IDS.includes(c) && !platforms.includes(c))).map(
                  ([slug, title, description, platforms], i) => ({
                    ...hits[i % hits.length],
                    id: `rc:${slug}`,
                    slug,
                    title,
                    description,
                    iconUrl: undefined,
                    categories: ['utility', ...platforms],
                    source: 'resin' as const,
                    author: ['Puirkle', 'Alex_Builds', 'SteveMines'][i % 3],
                    follows: 0,
                    downloads: [4210, 1830, 960, 412][i % 4],
                    url: `https://rscraft.resincore.tech/mod/rc:${slug}`
                  })
                )
              : q.source === 'resin'
              ? [
                  // ResinCore's own mods from GitHub come first (content/github.rs own_mods).
                  ...(q.kind === 'mod'
                    ? [
                        ['ResinVR', 'ResinVR: play Minecraft Java Edition in virtual reality (OpenXR). Written from scratch, AGPL-3.0-only.', 1840],
                        ['ResinController', 'Play Minecraft Java Edition with a gamepad: ResinCraft\'s controller mod for Fabric, NeoForge and Forge. AGPL-3.0.', 960],
                        ['ResinVR-Vivecraft', 'Resin VR 1.x: the earlier VR mod for Minecraft based on Vivecraft (LGPL-3.0). Resin VR 2 is at ResinCoreAI/ResinVR.', 410]
                      ].map(([name, description, downloads]) => ({
                        ...hits[0],
                        id: `gh:ResinCoreAI/${name}`,
                        slug: String(name),
                        title: String(name),
                        description: String(description),
                        author: 'ResinCoreAI',
                        iconUrl: undefined,
                        categories: [],
                        source: 'github' as const,
                        follows: 0,
                        downloads: Number(downloads)
                      }))
                    : []),
                  ...hits.slice(0, 5).map((h, i) => ({ ...h, id: `rc:${h.slug}`, source: 'resin' as const, author: ['Puirkle', 'Alex_Builds', 'SteveMines'][i % 3], follows: 0, downloads: Math.round(h.downloads / 900) }))
                ]
              : q.source === 'github'
              ? q.kind === 'mod'
                ? hits
                    .slice(0, 4)
                    .map((h) => ({ ...h, id: `gh:sample/${h.slug}`, source: 'github' as const, downloads: 0, follows: Math.round(h.downloads / 4000) }))
                : []
              : hits.map((h) => ({ ...h, source: q.source ?? 'modrinth' }))
        if (!base.length) return wait({ hits: [], total: 0, offset: q.offset ?? 0 }, 300)
        // Pages like the real sources do, so scrolling down loads more: the samples repeat up to 48 results.
        const all = Array.from({ length: Math.max(base.length, 48) }, (_, i) => {
          const h = base[i % base.length]
          return i < base.length ? h : { ...h, id: `${h.id}-${i}`, slug: `${h.slug}-${i}`, title: `${h.title} ${Math.floor(i / base.length) + 1}` }
        })
        const offset = q.offset ?? 0
        const page = all.slice(offset, offset + (q.limit ?? 20)).map((h) => ({ ...h, kind: q.kind }))
        for (const h of page) seen.set(h.id, h)
        // ?slowsite=curseforge: that site answers late (?slowsite=curseforge,down: never), to see "All" show the others first.
        const [slow, down] = (new URLSearchParams(location.search).get('slowsite') ?? '').split(',')
        if (slow && slow === q.source) {
          if (down === 'down') return new Promise((_, no) => setTimeout(() => no(new Error("The site didn't answer in time.")), 6000))
          return wait({ hits: page, total: all.length, offset }, 6000)
        }
        return wait({ hits: page, total: all.length, offset }, 400)
      },
      versions: (projectId) =>
        wait(
          (seen.get(projectId)?.kind === 'plugin'
            ? [
                ['2.1.0', 4, ['1.21', '1.21.4'], ['paper', 'purpur', 'folia']],
                ['2.0.3', 20, ['1.21'], ['paper', 'spigot']],
                ['1.9.0', 70, ['1.20.6', '1.20.4'], ['paper', 'spigot', 'bukkit']]
              ].map(([v, days, mc, platforms], i) => ({
                id: `pv${i}`,
                name: v as string,
                versionNumber: v as string,
                gameVersions: mc as string[],
                loaders: platforms as string[],
                type: 'release' as const,
                published: new Date(now - (days as number) * 864e5).toISOString(),
                downloads: 900 - i * 300
              }))
            : undefined) ??
          mockPackVersions(projectId) ??
          (
            [
              ['0.6.7-beta.1', 'beta', 2],
              ['0.6.6', 'release', 9],
              ['0.6.5', 'release', 30],
              ['0.6.4', 'release', 61],
              ['0.6.3-alpha', 'alpha', 75],
              ['0.6.2', 'release', 102]
            ] as const
          ).map(([v, type, days], i) => ({
            id: i === 2 ? 'sodium-0.6.5' : `v${i}`,
            name: `Sodium ${v}`,
            versionNumber: v,
            gameVersions: ['1.21.2', '1.21.3', '1.21.4'],
            loaders: ['fabric', 'quilt'],
            type,
            published: new Date(now - days * 864e5).toISOString(),
            downloads: 400_000 - i * 50_000
          }))
        ),
      details: async (projectId) => {
        const h = seen.get(projectId) ?? [...hits, ...mockCurseForgeHits(now)].find((x) => x.id === projectId)
        if (!h) throw new Error('Project not found')
        return wait(mockDetails(h), 500)
      },
      versionInfo: (projectId, versionId) => {
        const info = mockVersionInfo(projectId, versionId, [...hits, ...mockCurseForgeHits(now)])
        // Modpacks list their mods, not dependencies.
        return wait(seen.get(projectId)?.kind === 'modpack' ? { ...info, dependencies: [] } : info, 350)
      },
      packMods: (projectId) => {
        const names = ['Sodium', 'Lithium', 'Iris Shaders', 'Fabric API', 'Mod Menu', 'JourneyMap', 'Farmer\'s Delight', 'Create', 'Supplementaries', 'Waystones', 'Xaero\'s Minimap', 'Jade']
        return wait(
          names.map((title, i) => (i % 4 === 3 ? { title, file: `${title.replace(/\W/g, '')}-1.0.jar` } : { title, id: `${projectId}-mod${i}`, source: 'modrinth' as const })),
          600
        )
      },
      // The preview keeps what was added, so pages that look for a mod afterwards (the controller switch) find it.
      install: async (id, projectId, kind) => {
        const names: Record<string, string> = { DOUdJVEm: 'Controlify', bXX9h73M: 'MidnightControls' }
        const title = names[projectId] ?? projectId
        if (kind === 'mod' && !mods.some((m) => m.projectId === projectId))
          mods.push({ filename: `${title.replace(/\W/g, '').toLowerCase()}-2.0.jar`, enabled: true, size: 2_400_000, kind: 'mod', title, projectId, versionNumber: '2.0' })
        await wait(undefined, 800)
        if (kind === 'mod') runs.modsChanged(id)
      },
      multicorePlan: async () => ({ items: [{ slot: 'render', state: 'install', title: 'Sodium', version: '0.6.0', test: false }], undo: [] }),
      multicoreApply: async () => ({ items: [{ slot: 'render', state: 'have', title: 'Sodium', version: '0.6.0', test: false }], undo: ['Sodium'] }),
      multicoreUndo: async () => ({ items: [{ slot: 'render', state: 'install', title: 'Sodium', version: '0.6.0', test: false }], undo: [] }),
      rtxRemixCheck: () =>
        wait(
          {
            windows: true,
            gpus: [{ name: 'NVIDIA GeForce RTX 4070', driver: '621.05', rtx: true, driverOk: true, vramMb: 12282 }],
            ready: true,
            mcVersion: '1.21.1',
            version: 'v0.1.1',
            releaseUrl: 'https://github.com/NVIDIAGameWorks/rtx-remix-minecraft/releases/tag/v0.1.1',
            downloadSize: 1_055_224_500,
            worldSize: 216_325_990,
            spec: { vramMb: 12282, ramMb: 32_000, cores: 16 },
            recommended: { pack: '256', renderDistance: 16, simulationDistance: 10, memoryMb: 5120 },
            packs: [
              { key: '64', res: 64, title: 'Seraphic PBR', url: 'https://modrinth.com/resourcepack/seraphic-pbr', size: 15_000_000 },
              { key: '128', res: 128, title: 'AVPBR Retextured', url: 'https://modrinth.com/resourcepack/avpbr-retextured', size: 18_000_000 },
              { key: '256', res: 256, title: 'PBR JG', url: 'https://modrinth.com/resourcepack/pbr-jg', size: 379_000_000 }
            ]
          },
          500
        ),
      rtxRemixCreate: async (name) => {
        const inst: Instance = { ...instances[0], id: `rtx-remix-${Date.now()}`, name: name || 'RTX Remix', mcVersion: '1.21.1', loader: 'fabric', loaderVersion: '0.16.5', memoryMb: 2048 }
        instances = [...instances, inst]
        return wait(inst, 400)
      },
      rtxRemixInstall: (id) => (rtxIn.add(id), wait(instances.find((i) => i.id === id)!, 2500)),
      rtxRemixState: (id) =>
        wait(
          id.startsWith('rtx-remix') || rtxIn.has(id)
            ? { installed: true, on: rtxOn, file: 'rtx-remix-renderer-0.1.1.jar' + (rtxOn ? '' : '.disabled'), packs: ['JG.zip', 'RTX-Remix-Materials-0.61.0.zip'] }
            : { installed: false, on: false, packs: [] },
          200
        ),
      rtxRemixSet: (_id, on) => {
        rtxOn = on
        return wait({ installed: true, on, file: 'rtx-remix-renderer-0.1.1.jar' + (on ? '' : '.disabled'), packs: ['JG.zip', 'RTX-Remix-Materials-0.61.0.zip'] }, 400)
      },
      rtxLookState: (id) => wait(lookState(id), 250),
      rtxLookInstall: async (id, opts) => {
        await new Promise((r) => setTimeout(r, 2000))
        lookIn.set(id, { on: true, shader: opts?.shader && opts.shader !== 'auto' ? opts.shader : 'voxels' })
        return lookState(id)
      },
      rtxLookSet: async (id, on) => {
        const l = lookIn.get(id)
        if (l) l.on = on
        return wait(lookState(id), 300)
      },
      rtxPackPickOwn: () => wait('C:\\Users\\you\\Downloads\\Patrix 1024x PBR.zip', 300),
      exportList: (_i, kind) =>
        wait(`C:\\Users\\you\\Downloads\\cozy-survival ${kind === 'mod' ? 'mods' : kind === 'shader' ? 'shaders' : 'resource-packs'}.json`, 500),
      importList: (_i, kind) =>
        wait({ kind, installed: ['Sodium', 'Lithium', 'Iris Shaders'], skipped: ['Fabric API'], missing: ['handmade-test'], failed: [] }, 1500),
      installFromLink: async (_i, url) => {
        await wait(undefined, 900)
        if (!/^https?:\/\//.test(url)) throw new Error("That isn't a web address")
      },
      duplicates: (i, picks) => wait(mockDuplicates(picks, contentOf(i)), 500),
      installMany: (i, picks, replace) => wait(mockInstallMany(contentOf(i), picks, replace, (e) => modDepsNews(i, e)), 900),
      fitLoader: (i, _ranges, picks) => wait({ version: '0.17.2', result: mockInstallMany(contentOf(i), picks, [], (e) => modDepsNews(i, e), true) }, 1200),
      boostGroups: () => wait(['speed', 'looks', 'handy', 'pvp', 'skyblock'] as const).then((g) => [...g]),
      boostPlan: (i, groups) => wait(mockBoostPlan(instances.find((x) => x.id === i), groups, contentOf(i).map((m) => m.title ?? m.filename)), 700),
      boostInstall: (i, groups) => wait(mockBoostInstall(instances.find((x) => x.id === i), groups, contentOf(i).map((m) => m.title ?? m.filename)), 1500),
      boostRemove: (i) => wait(mockBoostRemove(i), 600),
      list: (i, kind) => wait(packContent.has(i) ? packContent.get(i)!.filter((m) => m.kind === kind) : kind === 'mod' ? [...mods] : []),
      toggle: async (_i, kind, filename) => {
        const m = mods.find((x) => x.kind === kind && x.filename === filename)
        if (m) m.enabled = !m.enabled
      },
      // Sample: turning Fabric API off takes the mods that need it along.
      related: (_i, filenames, on) =>
        wait(!on && filenames.some((f) => f.startsWith('fabric-api')) ? mods.filter((m) => m.enabled && !m.filename.startsWith('fabric-api') && m.projectId).map((m) => m.filename) : [], 150),
      modConfigs: () => wait(mockModConfigs(), 300),
      remove: async () => {},
      checkUpdates: () =>
        wait(
          mods.map((m, i) =>
            i === 0 ? { ...m, update: { versionId: 'x', versionNumber: '0.6.6' } } : i === 1 ? { ...m, update: { versionId: 'y', versionNumber: '0.110.1' } } : m
          ),
          600
        ),
      update: () => wait(undefined, 500),
      updateMany: (_i, filenames) => wait({ updated: filenames ?? [mods[0].filename, mods[1].filename], failed: [] }, 900),
      changeVersion: () => wait(undefined, 700),
      packUpdates: async () => mockPackUpdates(instances, await servers.server.list()),
      ...scan.api,
      reinstallPack: () => wait({ versionName: 'current', added: 0, updated: 3, removed: 0, kept: [], pending: 0 } as never, 1500),
      switchPack: async (id, versionId) =>
        mockSwitchPack(
          instances.find((i) => i.id === id),
          versionId,
          (await runs.running()).includes(id),
          (next) => (instances = instances.map((i) => (i.id === id ? next : i)))
        ),
      installModpack: async () => {
        await mockEngine.download({ key: 'modpack.installing', text: 'Installing TerraFirmaGreg-Modern', params: { name: 'TerraFirmaGreg-Modern' } })
        return instances[0]
      },
      installWorld: () =>
        wait({ folder: 'Skyblock', name: 'Skyblock', hardcore: false, cheats: false, size: 4_200_000 } as Awaited<ReturnType<ResinApi['content']['installWorld']>>, 1200),
      importModpack: async () => null,
      importModpackFile: () => wait(instances[0], 900),
      exportPreview: () =>
        wait([
          { name: 'config', isDir: true, suggested: true },
          { name: 'kubejs', isDir: true, suggested: true },
          { name: 'saves', isDir: true, suggested: false },
          { name: 'options.txt', isDir: false, suggested: false }
        ]),
      exportModpack: async (id, o) => {
        const own = packContent.get(id)
        // Like the engine: the player's own modpack keeps what it was exported with.
        instances = instances.map((i) =>
          i.id === id && i.ownPack
            ? {
                ...i,
                ownPack: {
                  name: o.name,
                  version: o.version,
                  author: o.author,
                  summary: o.summary,
                  bumpOnExport: o.bumpOnExport ?? i.ownPack.bumpOnExport,
                  exportedVersion: o.version,
                  exportedAt: Date.now()
                }
              }
            : i
        )
        return wait(
          {
            path: 'C:/Users/you/Downloads/' + o.name + '-' + o.version + (o.format === 'mrpack' ? '.mrpack' : '.zip'),
            linked: own ? own.length : 41,
            bundled: own ? [] : ['mods/my-handmade-mod.jar'],
            skippedDisabled: own ? 0 : 1,
            size: 2_400_000
          },
          900
        )
      },
      pickExportFolder: () => wait('C:/Users/you/Documents/Modpacks', 300),
      exportModpackTo: (id, o, folder) => {
        const own = packContent.get(id)
        const file = `${o.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${o.version}.${o.format === 'mrpack' ? 'mrpack' : 'zip'}`
        return wait({ path: `${folder}/${file}`, linked: own ? own.length : 41, bundled: [], skippedDisabled: 0, size: o.bundleAll ? 38_000_000 : 2_400_000 }, 900)
      }
    },
    ...mockInstanceTabs((id, iconUrl) => {
      // Like the engine: a modpack's own icon is kept for resetIcon.
      const keep = (i: Instance) => (i.iconUrl?.startsWith('data:') ? i.packIconUrl : i.iconUrl)
      instances = instances.map((i) => (i.id === id ? { ...i, iconUrl, packIconUrl: keep(i) } : i))
      return instances.find((i) => i.id === id)!
    }, runs.launch),
    ...mockQuickJoin(runs.launch),
    server: servers.server,
    bedrock: mockBedrock(now),
    friends: friends.friends,
    mail: { call: (method: 'GET' | 'POST', path: string, body?: unknown) => mockMailCall(method, path, body) },
    chat: mockChat(),
    share: mockShare(() => instances, (id) => contentOf(id)),
    horizon: {
      status: async () => ({ supported: true, minecraft: '26.3', installed: null, latest: '0.2.30' }),
      install: async () => '0.2.30',
      open: async () => undefined,
      builds: async () => [
        { id: 'nightly-2026-11-04-3fb4c31', date: '2026-11-04', commit: '3fb4c31', installed: true, available: true },
        { id: 'nightly-2026-11-03-9d979ca', date: '2026-11-03', commit: '9d979ca', installed: false, available: true }
      ],
      nativeStatus: async () => ({ mods: [], need: 'noMods' as const, base: 'nightly-2026-11-04-3fb4c31', built: null, firstEver: true, building: false }),
      nativeBuild: async () => {
        throw new Error('The preview has no Horizon launcher to build with.')
      },
      nativeLog: async () => [],
      nativeSkipOnce: async () => undefined,
      nativeCache: async () => ({ installed: false, path: null, bytes: 0, clearedBytes: 0, limitGib: 30, busy: false, totalBytes: 0, storeBytes: 0, keepCache: false }),
      nativeCacheClear: async () => ({ installed: false, path: null, bytes: 0, clearedBytes: 0, limitGib: 30, busy: false, totalBytes: 0, storeBytes: 0, keepCache: false }),
      nativeCacheLimit: async (gib: number) => ({ installed: false, path: null, bytes: 0, clearedBytes: 0, limitGib: gib, busy: false, totalBytes: 0, storeBytes: 0, keepCache: false }),
      nativeKeepCache: async (keep: boolean) => ({ installed: false, path: null, bytes: 0, clearedBytes: 0, limitGib: 30, busy: false, totalBytes: 0, storeBytes: 0, keepCache: keep })
    },
    ...mockFiles(),
    ...migrate,
    ...mockOverlay(),
    ...mockStream(),
    ...mockClips(),
    ...mockFmch(),
    ...mockClient(),
    sharedInst: mockSharedInst(
      () => instances,
      (inst) => {
        instances = [inst, ...instances]
      },
      (id) => {
        instances = instances.filter((i) => i.id !== id)
      }
    ),
    // Crash reports to an owner, locked files and the tray (mock-ownerreports.ts), over the shares above.
    ...mockOwnerReports(() => import('./api').then((m) => m.api.sharedInst.links())),
    sharePage: mockSharePage(),
    shareLinks: mockShareLinks(() => import('./api').then((m) => m.api)),
    // Custom capes (mock-capes.ts).
    capes: mockCapes(),
    on: { task: mockEngine.onTask, game: runs.onGame, friends: friends.onFriends, log: runs.onLog, login: msLogin.on, server: servers.onServer, serverLog: servers.onServerLog, serverRequests: servers.onServerRequests, joinAnswered: onJoinAnswered, joinStates: onJoinStates, gameCrash: runs.onGameCrash, gameRestart: runs.onRestart, liveMods: () => () => {}, liveModFailed: () => () => {}, modDeps: (cb) => {
        modDepsListeners.add(cb)
        return () => void modDepsListeners.delete(cb)
      }, threats: scan.onThreats, sandboxBlocked: onSandboxBlocked, sandboxSkipped: () => () => {}, gameWindow: (cb) => {
        // The game's window "appears" 4 s after its process starts, or 4 s from now for one already running.
        const at = (e: { instanceId: string; runId: string }) => window.setTimeout(() => cb(e), 4000)
        const timers = [...startedGames.values()].map(at)
        const off = runs.onGame((e) => void (e.state === 'running' && timers.push(at({ instanceId: e.instanceId, runId: e.runId }))))
        return () => {
          off()
          timers.forEach((t) => window.clearTimeout(t))
        }
      }, update: updates.onUpdate, listChanged: () => noop(), remote: () => noop(), remoteAction: () => noop(), remoteViewPush: () => noop(), remoteViewGone: () => noop(), openFile: () => noop(), openLink: () => noop(), memoryTrim: () => noop(), chatOpen: () => noop(), screenShare: () => noop(), screenAudio: () => noop() },
    remote: {
      status: async () => ({ state: settings.remoteControl ? 'online' : 'off', viewers: settings.remoteControl ? 1 : 0, account: 'Puirkle', url: 'https://console.rscraft.resincore.tech' }),
      grants: async () => grants,
      setGrants: async (list) => (grants = list),
      lookupName: async (name) => {
        await new Promise((r) => setTimeout(r, 300))
        if (name.trim().length < 3) throw new Error(`No Minecraft account is called ${name}`)
        return { uuid: '069a79f4-44e9-4726-a5be-fca90e38aaf5', name: name.trim() }
      },
      logins: async () => consoleLogins(),
      loginCreate: async (n) => {
        await new Promise((r) => setTimeout(r, 300))
        if (!/^[A-Za-z0-9._-]{3,32}$/.test(n.username.trim())) throw new Error('A username is 3 to 32 letters, numbers, dots, dashes or _.')
        if (n.password.length < 10) throw new Error('A password is 10 to 128 characters.')
        if (logins.some((l) => l.username.toLowerCase() === n.username.trim().toLowerCase())) throw new Error('You have a login with that username already.')
        const id = `1f0c3a2b9d4e8a11b2c3${String(Date.now()).slice(-12)}`
        logins.push({ id, username: n.username.trim(), created: Math.floor(Date.now() / 1000), mustChange: n.mustChange, sessions: 0, access: [{ server: n.server, role: n.role, fullControl: n.fullControl }] })
        return consoleLogins()
      },
      loginSetAccess: async (id, username, server, role, fullControl) => {
        const l = logins.find((x) => x.id === id)
        if (l) l.access = [...l.access.filter((a) => a.server !== server), ...(role ? [{ server, role, fullControl }] : [])]
        else if (role) logins.push({ id, username, created: Math.floor(Date.now() / 1000), mustChange: false, sessions: 0, access: [{ server, role, fullControl }] })
        return consoleLogins()
      },
      loginPassword: async (id, _password, mustChange) => {
        const l = logins.find((x) => x.id === id)
        if (l) Object.assign(l, { mustChange, sessions: 0, lockedUntil: null })
        return consoleLogins()
      },
      loginSignout: async (id) => {
        const l = logins.find((x) => x.id === id)
        if (l) l.sessions = 0
        return consoleLogins()
      },
      loginUnlock: async (id) => {
        const l = logins.find((x) => x.id === id)
        if (l) l.lockedUntil = null
        return consoleLogins()
      },
      loginDelete: async (id) => {
        logins = logins.filter((x) => x.id !== id)
        return consoleLogins()
      }
    },
    // Another PC: answered by this mock's servers (only the first, renamed), like a friend's PC with one server.
    remoteView: {
      devices: async () => [
        { id: 7, name: 'GAMING-PC', appVersion: '1.4.1', since: Math.floor(now / 1000) - 3600, owner: '8667ba71-b85a-4004-af54-457a9734eed7', ownerName: 'Puirkle' },
        { id: 9, name: 'Steve-Desktop', appVersion: '1.4.1', since: Math.floor(now / 1000) - 600, owner: '069a79f4-44e9-4726-a5be-fca90e38aaf5', ownerName: 'Steve', shared: true }
      ],
      open: async () => {},
      close: async () => {},
      call: async (device, method, params) => {
        const [ns, key] = method.split('.')
        const denied = () => new Error("The owner of this PC hasn't given you access to that.")
        // GAMING-PC is your own: making and importing servers works there too.
        const own = device === 7
        if (own && method === 'create.options') return { instances: instances.map((i) => ({ id: i.id, name: i.name, mcVersion: i.mcVersion, loader: i.loader })) }
        if (own && ns === 'migrate') return (migrate.migrate as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[key](...params)
        if (ns !== 'server') throw denied()
        if (key === 'remove' || (key === 'create' && !own)) throw denied()
        const f = (servers.server as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[key]
        const v = await f(...params)
        return key === 'list' ? (v as { name: string }[]).slice(0, 1).map((s) => ({ ...s, name: `${s.name} (remote)` })) : v
      }
    }
  }
}

/** Windows and screens for the preview's screen picker, each with a drawn picture. */
function mockScreenSources(): import('@shared/types').ScreenSource[] {
  const draw = (title: string, a: string, b: string, kind: 'window' | 'screen') => {
    const c = document.createElement('canvas')
    c.width = 480
    c.height = 270
    const g = c.getContext('2d')!
    const grad = g.createLinearGradient(0, 0, 480, 270)
    grad.addColorStop(0, a)
    grad.addColorStop(1, b)
    g.fillStyle = grad
    g.fillRect(0, 0, 480, 270)
    g.fillStyle = 'rgba(0,0,0,.35)'
    g.fillRect(0, 0, 480, kind === 'screen' ? 0 : 22)
    if (kind === 'screen') {
      g.fillStyle = 'rgba(0,0,0,.45)'
      g.fillRect(0, 250, 480, 20)
    }
    g.fillStyle = 'rgba(255,255,255,.14)'
    for (let i = 0; i < 5; i++) g.fillRect(24, 44 + i * 34, 140 + ((i * 53) % 200), 18)
    g.fillStyle = '#fff'
    g.font = '600 13px system-ui'
    g.fillText(title, 10, kind === 'screen' ? 265 : 15)
    return c.toDataURL('image/jpeg', 0.8)
  }
  const icon = (color: string) => {
    const c = document.createElement('canvas')
    c.width = c.height = 32
    const g = c.getContext('2d')!
    g.fillStyle = color
    g.beginPath()
    g.roundRect(2, 2, 28, 28, 7)
    g.fill()
    return c.toDataURL()
  }
  const win = (id: string, title: string, app: string, a: string, b: string, color: string) =>
    ({ id, kind: 'window' as const, title, app, icon: icon(color), thumb: draw(title, a, b, 'window'), width: 1600, height: 900 })
  return [
    { id: 'm:0', kind: 'screen', title: 'Generic PnP Monitor', app: '', icon: null, thumb: draw('', '#1e3a8a', '#0f172a', 'screen'), width: 2560, height: 1440 },
    { id: 'm:1', kind: 'screen', title: 'DELL U2419H', app: '', icon: null, thumb: draw('', '#14532d', '#052e16', 'screen'), width: 1920, height: 1080 },
    win('w:1', 'Minecraft* 1.21.4 - Singleplayer', 'javaw.exe', '#3f6212', '#713f12', '#65a30d'),
    win('w:2', 'ResinCraft Launcher', 'resincraft.exe', '#312e81', '#1e1b4b', '#7c3aed'),
    win('w:3', 'Discord', 'Discord.exe', '#3730a3', '#111827', '#5865f2'),
    win('w:4', 'Downloads - File Explorer', 'explorer.exe', '#334155', '#0f172a', '#eab308'),
    win('w:5', 'YouTube - Microsoft Edge', 'msedge.exe', '#7f1d1d', '#1f2937', '#0ea5e9')
  ]
}
