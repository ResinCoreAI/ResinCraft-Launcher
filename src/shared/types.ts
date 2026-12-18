// Types shared by the main process, preload bridge and renderer UI.
import type { MigrateApi } from './migrate'
import type { CapesApi } from './capes'
import type { StreamApi } from './stream'
import type { ClipsApi } from './clips'
import type { OwnerReportsApi, ShareLocksApi, TrayApi } from './ownerreports'
import type { ShareLinksApi } from './sharelinks'
export type * from './stream'
export type * from './clips'
export type * from './ownerreports'
export type * from './sharelinks'

export type LoaderType = 'vanilla' | 'fabric' | 'quilt' | 'forge' | 'neoforge' | 'liteloader' | 'horizon' | 'legacyfabric' | 'ornithe'
/** `world`: a map from CurseForge's Worlds, unpacked into saves/ (see `content.installWorld`). */
/** 'plugin' is a server plugin (ResinCraft's community ones only): it goes onto a hosted server, never into an instance. */
export type ContentKind = 'mod' | 'resourcepack' | 'shader' | 'modpack' | 'world' | 'plugin'

/**
 * Where content comes from. Project ids carry the source as a prefix ("cf:238222", "ftb:100",
 * "atl:SkyFactory4", "technic:tekkit", "gh:owner/repo", "hz:coords_hud"); bare ids are Modrinth, so the rest of the API doesn't need a
 * separate source argument.
 */
/** `horizon` is Horizon's own registry, offered for Horizon instances only. */
export type ContentSource = 'modrinth' | 'curseforge' | 'ftb' | 'atlauncher' | 'technic' | 'github' | 'horizon' | 'resin'

const PREFIXES: [string, ContentSource][] = [
  ['cf:', 'curseforge'],
  ['ftb:', 'ftb'],
  ['atl:', 'atlauncher'],
  ['technic:', 'technic'],
  ['gh:', 'github'],
  ['hz:', 'horizon']
]

export function sourceOf(projectId: string): ContentSource {
  return PREFIXES.find(([p]) => projectId.startsWith(p))?.[1] ?? 'modrinth'
}

/** A file an author doesn't let other launchers download; the user has to fetch it from the website. */
export interface PendingDownload {
  title: string
  fileName: string
  url: string
  /** Folder inside the instance's game directory, e.g. "mods". */
  folder: string
}

/** RAM in use right now (`app:memory`); bytes. A process counts with everything it started. */
export interface MemoryUsage {
  /** The launcher itself (its window's helpers included, games and servers not). */
  launcher: number
  launcherProcesses: number
  games: { instanceId: string; runId: string; username: string; bytes: number; maxBytes: number }[]
  servers: { serverId: string; bytes: number; maxBytes?: number }[]
  systemTotal: number
  systemUsed: number
}

/** A world in one of the instances (worlds.recent). */
export type RecentWorld = WorldInfo & { instanceId: string }

/** A backup file's kind: PRAR (PuirkleRAR's archive, .prar) or a zip (.resincraft). */
export type BackupFormat = 'prar' | 'zip'

/** What a backup file holds. */
export interface BackupInfo {
  path: string
  kind: BackupFormat
  format: string
  version: number
  appVersion: string
  /** When it was made (ms). */
  created: number
  instances: { id: string; name: string }[]
  servers: { id: string; name: string }[]
  gameFiles: boolean
  bytes: number
  /** Ids that already exist here (they come in as copies). */
  existing: string[]
  freeBytes: number | null
  /** A `.resinpack` sent in chat: the game it's for and what's inside, for the receiver to look over. */
  send?: { mc: string; loader: string; items: SendItem[] }
}

/** What of an instance can be sent in chat (content/send.rs). Config: config folders, scripts and options files. */
export type SendCategory = 'mods' | 'resourcepacks' | 'shaders' | 'worlds' | 'config'
/** One thing in an instance that can be sent. */
export interface SendItem {
  category: SendCategory
  /** Its file or folder name in its category's folder: its id in a selection. */
  key: string
  name: string
  version?: string
  bytes: number
  /** Where it came from ("cf:<id>", "gh:owner/repo", Modrinth's bare id), and which version. */
  projectId?: string
  versionId?: string
  folder?: boolean
}
/** Each category's chosen keys (a category left out sends none of it). */
export type SendSelection = Partial<Record<SendCategory, string[]>>
export interface SendContents {
  mc: string
  loader: string
  modsFolder: string
  items: SendItem[]
  /** Ticked before the player changes anything: everything but worlds. */
  defaults: SendSelection
}
/** One thing readied for a chat: a link to its exact version (mods with a source), or a file. */
export interface SendOutgoing extends SendItem {
  link?: { projectId: string; versionId: string }
  path?: string
  /** Made for this send: remove it with backup.dropShare once it's sent. */
  temp: boolean
}
/** Something received in chat: a mod's link to its version, or a chat file downloaded to this PC. */
export type SendIncoming = { type: 'link'; projectId: string; versionId: string } | { type: 'file'; path: string; name: string }
/** Something that doesn't fit the instance it would go into. */
export interface SendMisfit {
  what: 'mc' | 'loader'
  madeFor: string[]
  instance: string
}
/** What a received thing is. */
export interface SendReceived {
  category: SendCategory
  name: string
  version?: string
  bytes: number
  projectId?: string
  gameVersions: string[]
  loaders: string[]
  misfits: SendMisfit[]
  /** Why it can't be read (it won't be added). */
  error?: string
}

export interface BackupExport {
  path: string
  /** Size of the backup file. */
  bytes: number
  instances: number
  servers: number
}

export interface BackupImport {
  instances: number
  servers: number
  renamed: number
  skins: number
  quickJoin: number
  settings: boolean
}

/** What one look in the Downloads folder found (`instances:collectPending`). */
export interface PendingCollected {
  /** File names put into the instance just now. */
  found: string[]
  remaining: PendingDownload[]
}

export interface Instance {
  id: string
  name: string
  mcVersion: string
  loader: LoaderType
  loaderVersion?: string
  color: string
  /** A modpack's icon, or a data URL for a custom icon picked from a screenshot. */
  iconUrl?: string
  /** The modpack's own icon while a custom one replaces it (instances.resetIcon brings it back). */
  packIconUrl?: string
  createdAt: number
  lastPlayed?: number
  /** Total play time in seconds. */
  playtime: number
  /** Seconds played per account name, for the overview card. Counted since the version that added it. */
  playtimeBy?: Record<string, number>
  /** The player's own memory (MB); unset is automatic or Settings' amount (see memoryAuto). */
  memoryMb?: number
  /** Without its own memory: true = automatic memory, false = Settings' amount; unset follows Settings. */
  memoryAuto?: boolean
  /** The memory the instance's modpack recommends (MB); automatic memory never gives less. */
  packMemoryMb?: number
  /** The player said not to ask about memory before starting this instance. */
  memoryWarningOff?: boolean
  javaPath?: string
  jvmArgs?: string
  /** ResinCraft's G1GC flags; unset follows Settings. */
  optimizedFlags?: boolean
  /** ZGC instead of G1GC in those flags; unset follows Settings. */
  useZgc?: boolean
  /** Live mods for this instance; unset follows Settings. */
  liveMods?: boolean
  /** Live mixin mods (beta) for this instance; unset follows Settings. */
  liveMixins?: boolean
  /** Resin Cosmetics (custom capes in game) for this instance; unset is on. */
  resinCosmetics?: boolean
  /** ResinCraft Client (Client page): Resin HUD and Resin Tweaks in this game. Unset is on. */
  resinClient?: boolean
  /** Safety Mode's sandbox for this instance; unset follows Settings. */
  sandbox?: boolean
  /** Folders this instance's sandboxed game may use besides its own ("Allow this folder"). */
  sandboxFolders?: string[]
  /** The VR mod this instance plays with; unset is automatic (a Vivecraft the player added, else Resin VR). */
  vrMod?: VrModChoice
  modpack?: { projectId?: string; versionId?: string; name: string }
  pendingDownloads?: PendingDownload[]
  /** Library group; none = Ungrouped. */
  group?: string
  /** A data URL of the 16:9 banner (banner.jpg), shown on Library cards and the instance page. */
  bannerUrl?: string
  /** OptiFine the player downloaded from optifine.net and imported (api.optifine). */
  optifine?: OptifineRef
  /** Set when the player made this instance as their own modpack (New instance → Create a modpack). */
  ownPack?: OwnPack
  /** Environment variables for the game, added to the ones in Settings (a name set here wins). */
  env?: EnvVar[]
  /** Commands run around a launch instead of the ones in Settings. */
  commands?: LaunchCommands
  /** LiteLoader version loaded next to Forge (a LiteLoader-only instance has loader 'liteloader' instead). */
  liteloader?: string
  /** Zips merged into the game jar, in order (later ones win); files in the instance's jarmods/ folder. */
  jarMods?: JarMod[]
  /** The player's own changes to the version the game starts with (instance settings → Version). */
  versionPatch?: VersionPatch
  /** Before sharing groups: whether game settings were shared (unset followed Settings). */
  syncSettings?: boolean
  /** The sharing group whose game settings it shares; '' or unset shares nothing (see SettingsSync.tsx syncGroupOf). */
  syncGroup?: string
  /** The game library (Settings → Storage) it is in; unset = the main one. Read-only: moving is storage.moveInstance. */
  library?: string
  /** Its library's disk isn't connected: shown as it was last seen, and can't be played until the disk is back. */
  diskMissing?: boolean
  /** The instance's own folder (where instance.json is), in whichever library it is. Read-only. */
  folder?: string
}

/** One environment variable for the game and its commands. */
export interface EnvVar {
  name: string
  value: string
}

/** The player's own commands around a launch (empty = none). They run through cmd on Windows, sh elsewhere. */
export interface LaunchCommands {
  /** Runs before Java starts; a non-zero exit stops the launch. */
  preLaunch: string
  /** The game runs through it; `{java}` marks where the Java command goes, else it goes last. */
  wrapper: string
  /** Runs after the game closes, with its exit code in $INST_EXIT_CODE. */
  postExit: string
}

export interface JarMod {
  /** File name in the instance's jarmods/ folder. */
  file: string
  /** Shown name (the file the player picked). */
  name: string
  disabled?: boolean
}

/** Changes applied over the loader's version at launch. Empty values change nothing. */
export interface VersionPatch {
  mainClass?: string
  /** Extra libraries, put in front of the classpath. */
  libraries?: PatchLibrary[]
  /** launchwrapper tweak classes (--tweakClass). */
  tweakers?: string[]
  jvmArgs?: string[]
  gameArgs?: string[]
}

/** Maven coordinates with the repository to get them from, or a jar from disk (`file`, set by versions.addLibrary). */
export interface PatchLibrary {
  name: string
  url?: string
  file?: string
}

/** What an instance's game starts with (versions.resolved). */
export interface ResolvedVersion {
  mainClass: string
  libraries: string[]
  tweakers: string[]
  jvmArgs: string[]
  gameArgs: string[]
  /** The loader's and the instance's jar mods, in the order they're merged. */
  jarMods: string[]
}

/** The details of a modpack the player is making; the export dialog starts from them and saves them back. */
export interface OwnPack {
  name: string
  version: string
  author: string
  summary: string
  /** Suggest the next version (1.0.0 → 1.0.1) when exporting again after `version` was exported. */
  bumpOnExport: boolean
  /** The version last exported, and when (ms); none until the first export. */
  exportedVersion?: string
  exportedAt?: number
}

/** An imported OptiFine jar: `version` is "<mc>_<edition>" ("1.20.1_HD_U_I6"). */
export interface OptifineRef {
  version: string
  file: string
}

/** What optifine.inspect found in a jar. */
export interface OptifineJar {
  version: string
  mcVersion: string
  /** "HD U I6", for display. */
  edition: string
}

export type InstanceImage = 'icon' | 'banner'

export interface NewInstance {
  name: string
  mcVersion: string
  loader: LoaderType
  loaderVersion?: string
  color?: string
  group?: string
  /** The game library to make it in ("Install to"); unset = the default one. */
  library?: string
}

/** Automatic memory for an instance: the amount and what it came from. */
export interface AutoMemory {
  mb: number
  /** The modpack's own recommendation, the least it gets. */
  packMb?: number
  /** Mods turned on in mods/. */
  mods: number
  /** A shader loader with shader packs added 1 GB. */
  shaders: boolean
  /** Known heavy mods (Distant Horizons), 1 GB each. */
  heavy: string[]
  /** More was wanted than this PC can give. */
  capped: boolean
  /** The most this PC gives a game. */
  mostMb: number
}

/** Why a start stopped to ask about memory (engine error `memory.overPc` / `packTooBig` / `lowFree`, param `check`). */
export interface MemoryCheck {
  warning: 'overPc' | 'packTooBig' | 'lowFree'
  heapMb: number
  /** The most this PC safely gives a game. */
  safeMb: number
  /** The heap with Java's own memory beside it. */
  needMb: number
  freeMb: number
  packMb?: number
  /** A smaller amount that fits (only for the player's or Settings' own amount). */
  suggestMb?: number
}

/** The memory an instance's game starts with (api.instances.memory). */
export interface InstanceMemory {
  mode: 'auto' | 'settings' | 'custom'
  mb: number
  settingsMb: number
  autoMemory: AutoMemory
}

export type InstancePatch = Partial<Pick<Instance, 'name' | 'color' | 'loaderVersion' | 'pendingDownloads' | 'ownPack'>> & {
  /** `null` takes LiteLoader off a Forge instance. */
  liteloader?: string | null
  /** `null` drops the player's version changes. */
  versionPatch?: VersionPatch | null
  /** `null` goes back to the launcher default (undefined would be dropped on the way to the engine). */
  memoryMb?: number | null
  /** `null` follows Settings again. */
  memoryAuto?: boolean | null
  /** `null` asks about memory before starts again. */
  memoryWarningOff?: boolean | null
  /** `null` goes back to automatic Java. */
  javaPath?: string | null
  /** `null` clears the extra JVM arguments. */
  jvmArgs?: string | null
  /** `null` follows Settings again. */
  optimizedFlags?: boolean | null
  /** `null` follows Settings again. */
  useZgc?: boolean | null
  /** `null` follows Settings again. */
  liveMods?: boolean | null
  /** `null` follows Settings again. */
  liveMixins?: boolean | null
  /** `null` goes back to on (the default). */
  resinCosmetics?: boolean | null
  /** `null` goes back to on (the default). */
  resinClient?: boolean | null
  /** `null` follows Settings again. */
  sandbox?: boolean | null
  sandboxFolders?: string[]
  /** `null` goes back to automatic. */
  vrMod?: VrModChoice | null
  /** `null` moves the instance back to Ungrouped. */
  group?: string | null
  /** `null` clears the instance's own environment variables. */
  env?: EnvVar[] | null
  /** `null` goes back to the commands in Settings. */
  commands?: LaunchCommands | null
  /** `null` follows Settings again. */
  syncSettings?: boolean | null
  /** '' shares nothing. */
  syncGroup?: string | null
}

export interface McVersion {
  id: string
  type: 'release' | 'snapshot' | 'old_beta' | 'old_alpha'
  releaseTime: string
}

export interface LoaderVersion {
  version: string
  stable: boolean
}

export interface AccountView {
  id: string
  /**
   * bedrock: a Microsoft account without Java Edition (named after its gamertag; can't start Java). resin: a Resin
   * Account, ResinCraft Relay's own account for players without Minecraft (online features; plays offline under its
   * name), or a Minecraft account signed in with its Resin sign-in instead of Microsoft (its Minecraft UUID, which
   * isn't a version-8 one: online features, no Resin Credit, plays offline) — see `isResinSignin`.
   */
  type: 'msa' | 'bedrock' | 'offline' | 'resin'
  username: string
  uuid: string
  skinUrl?: string
  active: boolean
  /** A Resin Account: the Minecraft accounts (plain lowercase UUIDs) the player chose to keep apart from it. */
  keptApart?: string[]
}

/** Whether the relay makes Resin Accounts (accounts.resinInfo). */
export interface ResinInfo {
  /** This build has a relay. */
  available: boolean
  /** New Resin Accounts can be made (signing in still works when it's closed). */
  enabled: boolean
  minPassword: number
  /** New accounts need an email address confirmed with a code (the relay sends email); false: none is asked. */
  email?: boolean
}

/** A Resin sign-in's outcome: the account, or (two-factor sign-in) that the authenticator's code is needed. */
export interface ResinSignIn {
  account?: AccountView | null
  twoFactor: boolean
}

/** An account's Resin sign-in as the relay has it (accounts.resinMe). */
export interface ResinMe {
  uuid: string
  name: string
  /** A Resin Account (else a Minecraft account). */
  resin: boolean
  code?: string
  /** A Minecraft account's sign-in: its name and whether it has a password yet. */
  signin?: { name: string; password: boolean } | null
  /** This session came from the Resin sign-in (not Microsoft). */
  fromSignin?: boolean
  /** The confirmed email address (the player's own, in full). */
  email?: string | null
  /** An address a code was sent to and waits for. */
  emailPending?: string | null
  twoFactor?: boolean
  /** The relay sends email (codes, Forgot password). */
  emailOn?: boolean
  /** A Resin Account whose name a Minecraft player on ResinCraft has too: that player. */
  clash?: { name: string; uuid: string } | null
}

/** A Resin Account merged into another account: everything is under `name` now; `moved` is the relay's count. */
export interface ResinMerged {
  name: string
  moved?: Record<string, number> | null
}

export interface DeviceCode {
  userCode: string
  verificationUri: string
  expiresIn: number
}

export type SkinVariant = 'classic' | 'slim'

/** A Microsoft account's Minecraft profile (Accounts → Manage). */
export interface PlayerProfile {
  id: string
  name: string
  /** Missing means Minecraft's default skin. */
  skin?: { url: string; variant: SkinVariant }
  capes: CapeInfo[]
  /** Missing when Mojang didn't say. */
  nameChange?: { allowed: boolean; changedAt?: string }
}

export interface CapeInfo {
  id: string
  alias: string
  url: string
  active: boolean
}

/** A new skin: a PNG (base64 or data: URL) or a public image link. */
export interface SkinUpload {
  variant: SkinVariant
  png?: string
  url?: string
}

export type NameStatus = 'available' | 'taken' | 'not_allowed' | 'invalid'

/** A skin in the launcher's skin library: shared by every account, kept in the data folder. */
export interface SavedSkin {
  id: string
  name: string
  variant: SkinVariant
  /** history = an account's previous skin, saved automatically before it was replaced. */
  source: 'upload' | 'player' | 'online' | 'history'
  /** The player name, or `mineskin:<id>`, it came from. */
  origin?: string
  addedAt: number
  /** data: URL of the PNG. */
  preview: string
}

/** A skin found on a player (Mojang) or in MineSkin's public gallery, not saved yet. */
export interface OnlineSkin {
  id: string
  /** Empty when the uploader didn't name it. */
  name: string
  url: string
  variant?: SkinVariant
  source: 'player' | 'mineskin'
}

export interface OnlineSkinPage {
  skins: OnlineSkin[]
  /** Cursor for the next page. */
  next?: string
}

export interface LoginEvent {
  state: 'success' | 'error'
  account?: AccountView
  error?: string
  /** `error` in a form the UI can translate. */
  errorText?: EngineText
}

/**
 * A message from the engine that the UI can show in the player's language: `key` names an `engine.*` string,
 * `text` is the English (the fallback), `params` fill its {placeholders} (a param may itself be an EngineText).
 */
export interface EngineText {
  key: string
  text: string
  params?: Record<string, unknown>
}

/** Which VR mod an instance plays with (game/vr.rs): Resin VR, or a Vivecraft the player prefers. */
export type VrModChoice = 'resinvr' | 'vivecraft'

/** The VR runtimes on this PC (game/vr.rs), for Instance → Settings → Play in VR. */
export interface VrRuntimes {
  /** SteamVR is installed. */
  steamvr: boolean
  /** The active OpenXR runtime's name, if one is set. */
  openxr?: string | null
  /** The Meta Quest Link / Oculus PC app is installed. */
  oculus: boolean
}

export interface JavaInstall {
  path: string
  version: string
  major: number
  arch?: string
  managed: boolean
}

export type CloseBehavior = 'keep' | 'minimize' | 'hide'

/** A theme the player made (Settings → Appearance → Create theme); applied by customTheme.ts. */
export interface CustomTheme {
  /** Letters, digits and `-`; the setting `theme` is `custom:<id>`. */
  id: string
  name: string
  description?: string
  /** How panels look: solid with thin borders, frosted glass, or borderless with soft shadows. */
  style: 'flat' | 'glass' | 'soft'
  bg: string
  panel: string
  text: string
  accent: string
  /** Corner radius, px. */
  radius: number
  /** Blur behind panels, px (shows with a picture or panel opacity under 100). */
  blur: number
  /** Panel opacity, 0–100: lower shows the background through panels. */
  panelOpacity: number
  /** A font id from customTheme.ts FONTS ('' = the launcher's own). */
  font: string
  /** A background picture from the web (https: or data:). */
  imageUrl?: string
  /** A background picture the player uploaded, kept by the engine (`app:themeImage`); wins over imageUrl. */
  imageFile?: boolean
  imageFit: 'cover' | 'contain' | 'tile' | 'center'
  /** Darkens the picture, 0–90 %, so text stays readable. */
  darken: number
  /** The header frosts the picture behind it; on unless set to false. */
  headerBlur?: boolean
  effect: 'none' | 'snow' | 'petals' | 'embers' | 'fireflies' | 'rain'
  /** Fine-tuned colours (e.g. { '--border': '#3a2f4f' }), over the ones made from the four above. */
  vars?: Record<string, string>
  /** The theme's own CSS (Fine-tune → CSS for this theme), applied while it's on. */
  css?: string
}

export interface Settings {
  /** 'system' (light or dark, as the OS), or a theme id from themes.ts. */
  theme: string
  /** Holiday themes turn on by themselves for the 15 days before the holiday (on unless switched off). */
  seasonalThemes?: boolean
  /** This year's holiday the player chose their own theme for ("halloween-2026"): it stays theirs. */
  seasonOff?: string
  /** Snow falling over the launcher through December (on unless switched off; Snow.tsx). */
  snowfall?: boolean
  /** The player's own CSS, applied over any theme (Settings → Appearance → Custom CSS). */
  customCss?: string
  /** Themes the player made (Settings → Appearance → Create theme). */
  customThemes?: CustomTheme[]
  /** Auto backup of hosted servers' and instances' worlds while they run (on by default). */
  autoBackup?: boolean
  /** Every this many minutes (default 30). */
  autoBackupMinutes?: number
  /** Auto backups kept per world (default 3); the oldest goes when a new one is made. */
  autoBackupKeep?: number
  /** Remote control from the web console while ResinCraft runs (Settings → Remote control; off by default). */
  remoteControl?: boolean
  /** Remote control may also use the file manager, Java settings and plugins from any link (off by default). */
  remoteFullControl?: boolean
  /** The MCP server for AI assistants on this PC (Settings → AI assistants; off by default). */
  mcp?: boolean
  /** Its port on 127.0.0.1 (0 or unset = 47615). */
  mcpPort?: number
  /** Assistants may play the game through the MCP server: Resin Agent in Java games, Horizon's agent control in Horizon (off by default). */
  mcpPlay?: boolean
  /** The player's own servers besides this PC's (`host` for any port, or `host:port`), where assistants may play too. */
  mcpPlayServers?: string[]
  /** 'system' follows the OS locale; otherwise a locale code such as 'de' or 'pt-BR'. */
  language: string
  /** Memory for instances that use Settings' amount, and for all of them while autoMemory is off. */
  memoryMb: number
  /** Each instance gets the memory its modpack and mods need, unless it picks its own (api.instances.memory). */
  autoMemory: boolean
  jvmArgs: string
  /** ResinCraft's G1GC flags for games (skipped when the JVM arguments pick a collector). */
  optimizedFlags: boolean
  /** Those flags use ZGC instead of G1GC, on Java 21 or newer. */
  useZgc: boolean
  /** Games start able to let offline players into their Open to LAN worlds (Quick join → Invite friends). */
  friendsOffline: boolean
  /** While an invite runs, friends see Join next to the game and join without typing the code (needs "Share what I play"). */
  friendsJoin: boolean
  /** Live mods (beta): Fabric games (1.21+) start with ResinCraft's agent, so simple mods change without a restart. */
  liveMods: boolean
  /** Live mixin mods (beta, with liveMods): those games run on JetBrains Runtime, and mods with mixins change live too. */
  liveMixins: boolean
  /** Safety Mode's sandbox (experimental, off by default; Windows): games can use their instance, the game's files and the network, not the rest of the PC. */
  safetySandbox: boolean
  /** Safety Mode's mod scan runs after installs and before every launch (on by default); off: only when Scan is pressed. */
  safetyAutoScan: boolean
  /** Folders every sandboxed game may use besides its own. */
  safetyFolders: string[]
  /** Sandboxed games get a stand-in for the Minecraft sign-in token (beta). */
  safetyHideToken: boolean
  /** Windows was asked once to let sandboxed games reach this PC. */
  safetyLoopbackAsked: boolean
  /** VR mode (on by default): while a VR runtime runs, every instance starts with VR (Resin VR added or turned on; a vanilla one starts with Fabric for it); without one, it is turned off. */
  vrMode: boolean
  /** Controller detection (on by default): a game started with a controller connected gets a controller mod, off again once none is connected. Off: only in controller mode. */
  autoController: boolean
  javaPath: string
  autoJava: boolean
  onLaunch: CloseBehavior
  gameWidth: number
  gameHeight: number
  /** The in-game mod store's hotkey, such as "Ctrl+Shift+M" (Windows); empty: no in-game store. */
  overlayKey: string
  msClientId: string
  curseforgeKey: string
  concurrency: number
  showSnapshots: boolean
  /** Install a new ResinCraft version by itself when the launcher starts. */
  autoUpdate: boolean
  /** Install found updates in the background without asking, once no game or hosted server runs. */
  silentUpdate?: boolean
  /** 'stable', 'beta' (pre-releases too), 'dev' (the relay's Dev build, for developers) or 'test' (the relay's Test
   *  build, for invited testers). */
  updateChannel?: 'stable' | 'beta' | 'dev' | 'test'
  /** FreeMcHosting on the Servers page: on unless turned off (Settings → About). */
  fmch?: boolean
  /** Closing the window keeps ResinCraft running in the system tray. */
  tray?: boolean
  /** Hidden for 30 s (in the tray, or while a game runs), the window closes completely to free WebView2's memory and
   *  opens again when wanted (default on). */
  freeMemoryHidden?: boolean
  /** Which site wins when a mod is on both Modrinth and CurseForge ('ask' shows the duplicate dialog). */
  preferredModSource: ModSourcePreference
  /** Folders besides Downloads where Download all looks for files. */
  watchFolders: string[]
  /** Look for newer versions of installed modpacks (and instances changed since a server synced) on their own. */
  autoCheckPacks: boolean
  /** A RAM card on Home: the launcher, running games and servers, the PC (off by default). */
  showMemoryOnHome: boolean
  /** Discord Rich Presence while a game runs (needs a build with a Discord app ID, see AppInfo.discord). */
  discordPresence: boolean
  /** Use a game controller in the launcher (on by default). */
  gamepad: boolean
  /** Rich Presence names the server joined (off by default: the address can be private). */
  discordShowServer: boolean
  /** Rich Presence shows "In the launcher" while ResinCraft is open. */
  discordInLauncher: boolean
  /** Which changed defaults the settings file has had applied (engine-managed). */
  defaultsVersion?: number
  /** Environment variables for every game (an instance's own win). */
  env: EnvVar[]
  /** Pre-launch, wrapper and post-exit commands for instances without their own. */
  commands: LaunchCommands
  /** Before sharing groups: one switch for every instance (always off now). */
  syncSettings: boolean
  /** Sharing groups for game settings; `main` always exists and is listed only once renamed. */
  syncGroups?: SyncGroup[]
  /** Instances made before this time (ms) that never chose share in `main`, as they did with the old switch. */
  syncLegacyUntil?: number
  /** With it: the server list, command history and creative hotbars are shared too. */
  syncServers: boolean
  syncCommandHistory: boolean
  syncHotbars: boolean
}

/** What the shared game settings hold (Settings → Sync game settings). */
/** A window or screen the launcher can share in a call itself (screenshare.rs), without the browser's picker. */
export interface ScreenSource {
  /** `w:<hwnd>` or `m:<index>`. */
  id: string
  kind: 'window' | 'screen'
  title: string
  /** The app's file name. */
  app: string
  /** Data URLs, where they could be had. */
  icon: string | null
  thumb: string | null
  width: number
  height: number
}

/** A sharing group for game settings (Settings → Sync game settings). */
export interface SyncGroup {
  id: string
  name: string
}

export interface SyncInfo {
  /** Shared options.txt and OptiFine settings. */
  settings: number
  /** Shared whole files: servers.dat, command_history.txt, hotbar.nbt. */
  files: string[]
  /** The instance that changed something last, and when (0: nothing shared yet). */
  from: string
  updated: number
}

export type ModSourcePreference = 'ask' | 'modrinth' | 'curseforge'

/** A newer ResinCraft that can be installed. */
export interface UpdateAvailable {
  version: string
  notes?: string
  /** Release date (RFC 3339). */
  date?: string
  /** The release page with the full notes. */
  notesUrl: string
  /** The version already installed, offered again by Reinstall (not shown as an update). */
  reinstall?: boolean
  /** A Dev or Test build from the relay: no release page (`notesUrl` is empty). */
  dev?: boolean
}

/** A Dev build's update file picked on this PC (Admin → Dev). */
export interface DevBuildFile {
  path: string
  name: string
  size: number
  /** From the bundle's name; empty when it has none. */
  version: string
  /** The .sig the build made next to it is there. */
  signature: boolean
  /** The updater platform, guessed from the name ("windows-x86_64"). */
  target: string
}

/** Games and hosted servers (their names) that installing an update would cut off. */
export interface UpdateBlockers {
  games: string[]
  servers: string[]
}

/** Where ResinCraft's own update stands (Settings → Updates and the update banner). */
export interface UpdateStatus {
  /** The running version. */
  current: string
  state: 'idle' | 'checking' | 'downloading' | 'waiting' | 'installing'
  /** When the last check finished (ms since 1970). */
  lastChecked?: number
  available?: UpdateAvailable
  /** Why the last check or install didn't work. */
  error?: EngineText
  /** While waiting to install: what is still running. */
  waitingFor?: UpdateBlockers
  /** Installed from the Microsoft Store: the Store updates it, so ResinCraft never looks. */
  store?: boolean
  /** Whether the signed-in account may use the Dev channel (a developer); missing until the relay said. */
  dev?: boolean
  /** Whether it may use the Test channel (a tester a developer invited; separate from Dev); missing until the relay said. */
  test?: boolean
}

export interface AppInfo {
  version: string
  dataDir: string
  platform: string
  totalMemMb: number
  /** True in `npm run dev` builds. */
  dev: boolean
  /** This build can sign in with Microsoft (it has a Client ID built in). */
  microsoft: boolean
  /** This build can use CurseForge (it has an API key built in). */
  curseforge: boolean
  /** This build can show Discord Rich Presence (it has a Discord app ID built in). */
  discord: boolean
}

/** What installing a content list did. */
export interface ListImport {
  /** The list's kind (a list of shaders installs shaders, whatever tab it was opened from). */
  kind?: ContentKind
  installed: string[]
  /** Already in the instance. */
  skipped: string[]
  /** Added by hand where the list came from: nothing to download them from. */
  missing: string[]
  failed: { title: string; error: unknown }[]
}

export interface TaskInfo {
  id: string
  title: string
  detail?: string
  /** 0..1, or undefined for indeterminate. */
  progress?: number
  state: 'running' | 'done' | 'error' | 'cancelled'
  error?: string
  instanceId?: string
  /** `title`, `detail` and `error` in a form the UI can translate (absent for plain text). */
  titleText?: EngineText
  detailText?: EngineText
  errorText?: EngineText
  /** The dock offers Cancel (downloads and installs; not zip work that can't stop halfway). */
  cancellable?: boolean
}

export interface GameEvent {
  instanceId: string
  /**
   * One start of the instance. An instance can run several times at once with different accounts; the first run's
   * id is the instance id, later ones `{instanceId}~2`…
   */
  runId: string
  accountId: string
  username: string
  state: 'preparing' | 'running' | 'stopped' | 'crashed'
  code?: number | null
  message?: string
}

/** A game being prepared or running (instances.runs). */
export interface RunView {
  instanceId: string
  runId: string
  accountId: string
  username: string
  state: 'preparing' | 'running'
}

export type LogLevel = 'info' | 'warn' | 'error' | 'debug'

export interface LogLine {
  text: string
  level: LogLevel
}

export interface LogEvent {
  instanceId: string
  runId: string
  lines: LogLine[]
}

export type SortMode = 'relevance' | 'downloads' | 'follows' | 'newest' | 'updated'

export interface SearchQuery {
  query: string
  kind: ContentKind
  /** Defaults to Modrinth. */
  source?: ContentSource
  gameVersion?: string
  loader?: LoaderType
  sort?: SortMode
  offset?: number
  limit?: number
  /** Categories it must have, by Modrinth id ("magic", "16x", "iris"); other sites match them as well as they can. */
  categories?: string[]
  /** Modrinth only: projects that run on the client or the server. */
  environment?: 'client' | 'server'
  /** Modrinth only: open-source projects only. */
  openSource?: boolean
}

/** What players post to ResinCraft Relay for Discover (its community.rs); admins approve each one first. */
export type CommunityKind = 'modpack' | 'mod' | 'resourcepack' | 'shader' | 'plugin'
export type CommunityState = 'draft' | 'pending' | 'approved' | 'rejected' | 'removed'
export interface CommunityVersion {
  id: string
  name: string
  changelog: string
  mc: string[]
  loaders: string[]
  fileName: string
  size: number
  sha1: string
  sha256: string
  /** Unix seconds. */
  created: number
  downloads: number
  state: 'pending' | 'approved' | 'rejected'
  /** Why an admin said no (the owner's and admins' view). */
  reason?: string
  reviewedAt?: number | null
  reviewedBy?: string | null
}
/** What a file to post says about itself (content/fileinfo.rs), to fill in the upload form. */
export interface CommunityFileInfo {
  name: string | null
  version: string | null
  /** Minecraft releases, newest first; empty when the file doesn't say. */
  mc: string[]
  loaders: string[]
  /** plugin: a server plugin, not a mod; noInfo: nothing found; anyVersion: says any version; trimmed: over 40 versions. */
  note: 'plugin' | 'noInfo' | 'anyVersion' | 'trimmed' | null
}
export interface CommunityProject {
  id: string
  slug: string
  kind: CommunityKind
  title: string
  summary: string
  /** Markdown. */
  body: string
  categories: string[]
  author: string
  authorUuid: string
  /** A full URL in My projects; a path on the relay in the admins' view. */
  icon: string | null
  downloads: number
  created: number
  updated: number
  mc: string[]
  loaders: string[]
  versions: CommunityVersion[]
  /** The owner's and admins' view only. */
  state?: CommunityState
  reason?: string
  approvedAt?: number | null
  /** Set by an admin: always review its new files (true), trust them (false), or the relay's default (null). */
  reviewUpdates?: boolean | null
  /** Whether its new files wait for review, all told. */
  reviewsUpdates?: boolean
}
export interface CommunityMine {
  projects: CommunityProject[]
  /** The biggest file this relay takes, in bytes. */
  maxFile: number
  /** Whether the relay can take files at all (its storage is set up). */
  on: boolean
}
export interface CommunityQueue {
  projects: CommunityProject[]
  updates: { project: { id: string; title: string; kind: CommunityKind; author: string; authorUuid: string | null }; version: CommunityVersion }[]
  waiting: number
  approved: number
  rejected: number
  removed: number
  /** The relay's default: new files of approved projects wait for review. */
  reviewUpdates: boolean
  on: boolean
  maxFile: number
}

export interface ProjectHit {
  id: string
  slug: string
  title: string
  description: string
  iconUrl?: string
  author: string
  downloads: number
  follows: number
  categories: string[]
  kind: ContentKind
  updated: string
  source: ContentSource
  /** Project page on the source's website. */
  url: string
  /** What Horizon's registry says of a project there. */
  horizon?: HorizonFacts
}

/** A Horizon registry project's facts for its card and page. */
export interface HorizonFacts {
  /** A native mod: code compiled into the game (with Horizon's own launcher) before the instance plays. */
  native: boolean
  /** Its author signs every version. */
  signed: boolean
  /** The Minecraft versions it has versions for. */
  games: string[]
  /** Why its versions for the game searched for were taken down, when all of them were. */
  revoked?: string
  /** A modpack's native mods (their names): asked about before it installs. */
  packNative?: string[]
}

export interface SearchResult {
  hits: ProjectHit[]
  total: number
  offset: number
}

export interface ProjectVersion {
  id: string
  name: string
  versionNumber: string
  gameVersions: string[]
  loaders: string[]
  type: 'release' | 'beta' | 'alpha'
  published: string
  downloads: number
}

/**
 * A project's page inside Discover. `body` and changelogs are HTML as the source wrote it (or rendered from its
 * Markdown): always sanitize before showing.
 */
export interface ProjectDetails extends ProjectHit {
  /** The long description; empty when the source only has the short one. */
  body: string
  gallery: GalleryImage[]
  links: ProjectLink[]
  license?: string
  /** Whether `versionInfo` can tell changelogs / dependencies for this source. */
  changelogs: boolean
  dependencies: boolean
}

export interface GalleryImage {
  url: string
  thumb?: string
  title?: string
  description?: string
}

export interface ProjectLink {
  kind: 'website' | 'source' | 'issues' | 'wiki' | 'discord' | 'donate'
  url: string
}

/** One version's changelog (HTML, unsanitized) and what it needs. */
export interface VersionInfo {
  changelog?: string
  dependencies: ProjectDependency[]
}

/** One mod in a modpack version (content.packMods). */
export interface PackMod {
  title: string
  /** Its project, when the pack says which (opens its own details page). */
  id?: string
  source?: ContentSource
  iconUrl?: string
  /** The jar's file name, when the pack lists it. */
  file?: string
}

export interface ProjectDependency {
  /** The project on the same source, when known (has its own details page). */
  id?: string
  title: string
  iconUrl?: string
  type: 'required' | 'optional' | 'embedded' | 'incompatible'
}

/** A file Update all couldn't update, and why. */
export interface UpdateFailure {
  filename: string
  title?: string
  error: string
}

/** What an instance's Update all did. */
export interface UpdateManyResult {
  updated: string[]
  failed: UpdateFailure[]
}

/** What a server's Update all did: switched now, waiting for the next restart, or not possible. */
export interface AddonUpdateManyResult {
  now: string[]
  queued: string[]
  failed: UpdateFailure[]
}

export interface ContentItem {
  filename: string
  enabled: boolean
  size: number
  kind: ContentKind
  title?: string
  projectId?: string
  versionId?: string
  versionNumber?: string
  iconUrl?: string
  update?: { versionId: string; versionNumber: string }
  /** A Horizon native mod (`<id>.hnmod` here): code compiled into the game, always on. */
  native?: boolean
  /** Turned on/off or removed while the running game has the file open: done when the game closes. */
  held?: boolean
}

/** A project picked in Discover, as the duplicate check and batch installs need it. */
export interface ModPick {
  id: string
  kind: ContentKind
  title: string
  author: string
  slug: string
  /** A specific version; the latest compatible one when missing. */
  versionId?: string
}

/** Why two listings look like the same mod: the same file, mod id inside the jar, source repository, name + author, or slug. */
export type DuplicateReason = 'hash' | 'modid' | 'link' | 'name' | 'slug'

export interface DuplicateCheck {
  /** Picks that are the same mod from different sites (pick ids). */
  groups: { ids: string[]; reason: DuplicateReason }[]
  /**
   * Picks the instance already has from another site (installed by ResinCraft or dropped in by hand), or as a jar
   * neither site knows with the same mod id inside (`projectId` is then empty).
   */
  installed: { id: string; kind: ContentKind; filename: string; projectId: string; title: string; versionNumber?: string; reason: DuplicateReason }[]
}

/** A new modpack instance, plus the extra copies removed of mods the pack had twice (listed and in its overrides…). */
/** What switching a modpack instance's version did (content.switchPack). */
export interface PackSwitch {
  versionName: string
  added: number
  updated: number
  removed: number
  /** Pack files the player had changed that stay as they are. */
  kept: string[]
  /** `.bak` copies of the player's changed files that the new version replaced. */
  backups: string[]
  /** Website-only files now waiting in Download all. */
  pending: number
  /** A server's website-only files (it has no Download all). */
  pendingFiles?: PendingDownload[]
  /** Client-only mods left off a server. */
  dropped?: string[]
}

/** A modpack instance or server with a newer pack version, or a server whose instance changed since its last sync. */
export interface PackUpdate {
  target: 'instance' | 'server'
  id: string
  name: string
  kind: 'pack' | 'sync'
  packName?: string
  currentId?: string
  current?: string
  latestId?: string
  latest?: string
}

export interface PackUpdates {
  /** When the sources were last asked (ms); 0 = never. */
  checkedAt: number
  updates: PackUpdate[]
  /** False when Settings turned the automatic check off. */
  enabled: boolean
}

/** Where a server came from: the instance it was made from, and whether that instance changed since the last sync. */
export interface ServerOrigin {
  instanceId?: string
  instanceName?: string
  /** The instance was deleted since. */
  instanceGone: boolean
  syncAvailable: boolean
}

/** What syncing a server from its instance changes (or changed). */
export interface SyncPreview {
  instanceId: string
  instanceName: string
  missing: boolean
  added: string[]
  updated: string[]
  removed: string[]
  /** Files the host changed that stay as they are. */
  kept: string[]
  /** `.bak` copies of the host's changed files the sync replaces. */
  backups: string[]
  /** Client-only mods left off the server. */
  dropped: string[]
  /** [server, instance] when they differ. */
  minecraft?: [string, string]
  loader?: [string, string]
  /** Never synced before: files only on the server stay. */
  firstSync: boolean
}

export interface InstalledPack extends Instance {
  duplicatesRemoved?: { filename: string; kept: string; title: string }[]
}

/** An installed file to move to the Recycle Bin before a batch install (another site's copy replaces it). */
export interface ContentFileRef {
  kind: ContentKind
  filename: string
}

export type BoostGroup = 'speed' | 'looks' | 'handy' | 'pvp' | 'skyblock'
export interface BoostPick {
  id: string
  title: string
  group: BoostGroup
}
/** `noBuild`: nothing for this version and loader yet; `have`: already there; `clash`: can't run next to `with`; `noLoader`: needs a mod loader. */
export interface BoostSkip extends BoostPick {
  reason: 'noBuild' | 'have' | 'clash' | 'noLoader'
  with?: string
}
export interface BoostPlan {
  add: BoostPick[]
  skip: BoostSkip[]
  /** Project ids Boost added earlier that are still installed. */
  installed: string[]
}

export interface InstallManyResult {
  installed: string[]
  /** `error` is shaped like a rejected engine call ({message, key?, params?}). */
  failed: { id: string; error: unknown }[]
  /** Picks held back until the instance's loader is updated (the `modDeps` event's `needsLoader` asks the player). */
  held?: string[]
}

/** An installed mod updated so another one runs (src-tauri/src/content/fit.rs). */
export interface AlsoUpdated {
  name: string
  from: string
  to: string
  /** The mod that needs it. */
  who: string
  /** The versions `who` accepts, as it wrote them. */
  range: string
}

/** A mod held back because it needs a newer loader than the instance has. */
export interface LoaderNeed {
  /** The mod. */
  name: string
  /** "Fabric Loader", "NeoForge"… */
  loader: string
  /** The loader versions the mod accepts, as it wrote them. */
  want: string
  /** The instance's loader version. */
  have: string
  /** `want` as `content.fitLoader` takes it back. */
  range: string[]
  /** What to install once the loader is updated. */
  pick?: ModPick
}

/** What `content.fitLoader` did: the loader version now, and the install that followed. */
export interface LoaderFixed {
  version: string
  result: InstallManyResult
}

export type PackFormat = 'mrpack' | 'curseforge' | 'resinpack'

/** A top-level file or folder in an instance that can be bundled into an exported pack. */
export interface ExportEntry {
  name: string
  isDir: boolean
  /** Pre-ticked in the export dialog (configs and scripts yes, worlds and logs no). */
  suggested: boolean
}

export interface ExportOptions {
  format: PackFormat
  name: string
  version: string
  author: string
  summary: string
  /** Names from ExportEntry to bundle as overrides. */
  include: string[]
  /** For the player's own modpack: whether the next export should suggest a bumped version. */
  bumpOnExport?: boolean
  /** Every mod, resource pack and shader inside the pack as a file, nothing looked up on Modrinth or CurseForge. */
  bundleAll?: boolean
}

export interface ExportResult {
  path: string
  /** Mods / packs referenced by download link. */
  linked: number
  /** Files copied into the pack because they aren't on the target site. */
  bundled: string[]
  /** Disabled mods left out. */
  skippedDisabled: number
  /** The pack file's size in bytes. */
  size: number
}

export type GameMode = 'survival' | 'creative' | 'adventure' | 'spectator'

/** A single-player world in an instance's saves folder. */
/** What to bring over from another instance (instances.copyFrom). */
export interface CopyPicks {
  /** World folders in the other instance's saves/. */
  worlds: string[]
  /** Mods this instance doesn't have yet (by file name, or the same project in another version). */
  mods: boolean
  /** The mods' settings (config/, defaultconfigs/): replace this instance's files of the same name. */
  configs: boolean
  shaders: boolean
  resourcePacks: boolean
  /** options.txt, OptiFine's and the shader options: replace this instance's. */
  settings: boolean
}

/** What instances.copyFrom brought over. */
export interface CopyResult {
  /** The new world folders (renamed when the name was taken). */
  worlds: string[]
  mods: number
  /** Mod settings files copied. */
  configs: number
  shaders: number
  resourcePacks: number
  /** Settings files replaced. */
  settings: number
}

export interface WorldInfo {
  /** Folder name inside saves/, which is also the world's id. */
  folder: string
  /** The name shown in game (LevelName from level.dat). */
  name: string
  gameMode?: GameMode
  hardcore: boolean
  cheats: boolean
  lastPlayed?: number
  /** Minecraft version the world was last saved with. */
  version?: string
  seed?: string
  /** icon.png as a data URL. */
  icon?: string
  size: number
  /** Set when level.dat is missing or unreadable. */
  error?: string
  errorText?: EngineText
}

/** An entry in the multiplayer server list (servers.dat). */
export interface ServerEntry {
  name: string
  ip: string
  /** Base64 PNG, without a data: prefix (as Minecraft stores it). */
  icon?: string
  /** Server resource packs: true = enabled, false = disabled, undefined = ask. */
  acceptTextures?: boolean
  /** Kept for entries the game hides (direct-connect history); not shown in the list. */
  hidden?: boolean
}

export interface ServerStatus {
  /** Message of the day with § formatting codes. */
  motd: string
  players: { online: number; max: number; sample: string[] }
  version: string
  latency: number
  /** data:image/png;base64,… */
  favicon?: string
}

/** A world open to LAN in a running game. */
export interface FriendsWorld {
  runId: string
  instanceId: string
  port: number
  /** Offline players can join it (the game started with Settings.friendsOffline on a version that allows it). */
  offline: boolean
}

export interface FriendsInvite {
  runId: string
  instanceId: string
  code: string
  expiresAt: number
  connected: number
  /** The router forwards the port, through this. */
  router?: 'pcp' | 'natpmp' | 'upnp' | null
  publicAddress?: string | null
  port: number
  relay: boolean
  /** Why there's no relay fallback. */
  relayNote?: EngineText | null
  /** Seconds until the relay's session ends unless continued. */
  relayEnding?: number | null
  expired: boolean
  /** Offline players can use the code. */
  offline: boolean
}

export interface FriendsJoined {
  /** The loopback address the game joins. */
  address: string
  route: 'direct' | 'lan' | 'relay'
  status?: ServerStatus | null
  /** The world lets offline players in. */
  offline: boolean
}

export interface FriendsState {
  worlds: FriendsWorld[]
  invite?: FriendsInvite | null
  joined?: FriendsJoined | null
  /** Why the last invite ended by itself. */
  ended?: 'worldClosed' | 'expired' | null
}

/** A mod the player needs for a friend's world (friends/modlist.rs `Need`). */
export interface FriendModNeed {
  sha1: string
  file: string
  name: string
  version?: string | null
  size: number
  /** 'host': neither site has it, only the host's PC (sent only if the player agrees). */
  source: 'modrinth' | 'curseforge' | 'host'
  /** The player's file it replaces (the wrong version). */
  replaces?: string | null
  /** The version the player has now. */
  have?: string | null
}

export interface FriendModDiff {
  same: number
  missing: FriendModNeed[]
  wrong: FriendModNeed[]
  /** The player's gameplay mods the host doesn't have: turned off in the copy that joins. */
  extra: { file: string; name: string }[]
  /** The host's client-only mods (HUD, minimap…), not needed. */
  clientSkipped: number
}

/** The friend's world's mods next to the player's (`friends:mods`, friends/joinmods.rs). */
export interface FriendMods {
  /** False: the host's launcher sent no list (an older one), so mods are matched by hand as before. */
  available: boolean
  mcVersion: string
  loader: string
  loaderVersion?: string | null
  total: number
  clientOnly: number
  /** The player's instances with the world's version and loader, fewest changes first. */
  instances: { id: string; name: string; changes: number }[]
  /** The instance `diff` is for; null: a new instance. */
  instanceId?: string | null
  diff: FriendModDiff
}

/** What preparing did (`friends:prepare`). */
export interface FriendPrepared {
  /** The instance to join with: the copy, or the new instance. */
  instanceId: string
  installed: number
  turnedOff: number
  /** Host files the mod scanner found something in: not installed. `reasons` are scan.reason.* names. */
  flagged: { name: string; reasons: string[] }[]
  /** CurseForge files their authors only allow on CurseForge's site. */
  manual: { name: string; url: string }[]
  /** Left out: host-only files the player said no to, or files a site no longer has. */
  skipped: string[]
}

/** Quick join: a group of the player's own entries. */
export interface QuickJoinGroup {
  id: string
  name: string
  collapsed: boolean
}

/** Quick join: a server the player added (name, address and the instance to play it with). */
export interface QuickJoinEntry {
  id: string
  name: string
  address: string
  edition: 'java' | 'bedrock'
  /** Absent: choose an instance each time. Never set for Bedrock. */
  instanceId?: string
  /** Absent: Ungrouped. */
  groupId?: string
  pinned: boolean
  /** Base64 PNG, without a data: prefix (the server's last icon). */
  icon?: string
  addedAt: number
}

/** A server joined through the launcher lately, newest first. */
export interface QuickJoinRecent {
  address: string
  name: string
  edition: 'java' | 'bedrock'
  instanceId?: string
  at: number
}

/** Everything in quickjoin.json; groups and entries are in the player's order. */
export interface QuickJoinData {
  groups: QuickJoinGroup[]
  entries: QuickJoinEntry[]
  recent: QuickJoinRecent[]
}

/** A server saved in the game's own list (servers.dat), once per address, with every instance that has it. */
export interface QuickJoinSaved {
  name: string
  address: string
  icon?: string
  instances: string[]
}

export interface QuickJoinRequest {
  address: string
  name?: string
  edition?: 'java' | 'bedrock'
  /** Required for Java. */
  instanceId?: string
  /** Play this once as that account (see instances.launch). */
  accountId?: string
}

export interface ScreenshotInfo {
  name: string
  size: number
  mtime: number
}

// ---------- Bedrock Edition ----------

/** The game, and Minecraft Preview (beta builds of the next update). */
export type BedrockEditionKind = 'release' | 'preview'

export interface BedrockWorld {
  id: string
  name: string
  /** Last played (ms since 1970). */
  modified: number
}

/**
 * How a version of Minecraft for Windows is packaged. `gdk` (1.21.120 onwards): Windows installs Microsoft's own
 * package as it is, which needs Gaming Services. `uwp` (up to 1.21.114): the package is unpacked and registered
 * with Windows, which needs Developer Mode.
 */
export type BedrockFormat = 'gdk' | 'uwp'

export interface BedrockEdition {
  edition: BedrockEditionKind
  installed: boolean
  /** The game version, e.g. "1.26.52.3". */
  version?: string
  /** The most recently played first. */
  worlds: BedrockWorld[]
  /** How the installed copy is packaged. */
  format?: BedrockFormat
  /** ResinCraft switched it to this version (it isn't the Store's current one). */
  switched?: boolean
}

/** The Xbox account the Xbox app is signed in with: Bedrock plays as it. */
export interface XboxUser {
  xuid: string
  gamertag: string
}

/** The Xbox app's account next to ResinCraft's accounts. */
export interface XboxSignIn {
  /** Missing when Windows doesn't say who is signed in. */
  user?: XboxUser
  /** The ResinCraft account that is that Xbox account. */
  accountId?: string
  /** ResinCraft's Microsoft accounts whose Xbox account isn't known, so they can't be matched. */
  unknown: string[]
  /**
   * ResinCraft's accounts that own Minecraft for Windows, and those that don't, as Minecraft's entitlement service
   * says (unknown ones are in neither). An account that doesn't own it plays the trial.
   */
  owners: string[]
  notOwners: string[]
}

export interface BedrockStatus {
  /** Bedrock Edition only exists as an app on Windows. */
  supported: boolean
  editions: BedrockEdition[]
  /** Gaming Services (the Xbox service Store games need) is installed. The Store usually adds it with the game. */
  gamingServices?: boolean
  /** Windows' Developer Mode is on (the `uwp` versions need it). ResinCraft only reads the setting. */
  developerMode?: boolean
}

/** A version Minecraft for Windows can be switched to. */
export interface BedrockVersion {
  /** The game version, e.g. "1.21.114.1". */
  version: string
  format: BedrockFormat
  /** The download's size in bytes, when known. */
  size?: number
}

/** Something to put right before a switch can start. */
export type BedrockSwitchBlocker = 'notInstalled' | 'sameVersion' | 'running' | 'developerMode' | 'gamingServices' | 'diskSpace'

/** What switching Minecraft for Windows to a version would do and need on this PC. */
export interface BedrockSwitchPlan {
  version: string
  format: BedrockFormat
  size?: number
  /** The installed version and its format. */
  from?: string
  fromFormat?: BedrockFormat
  /** The version is older than the installed one. */
  older: boolean
  /** Worlds that are backed up first, and their size in bytes. */
  worlds: number
  worldsBytes: number
  /** The version reads the same worlds folder as the installed one. Otherwise it starts with its own worlds. */
  sharesWorlds: boolean
  /** Free disk space the switch should have (an estimate), and what there is. */
  neededBytes: number
  freeBytes?: number
  blockers: BedrockSwitchBlocker[]
}

/** A checked copy of an edition's worlds in ResinCraft's bedrock-backups folder. */
export interface BedrockBackup {
  id: string
  edition: BedrockEditionKind
  /** When it was made (ms since 1970). */
  created: number
  /** The game version that was installed then, when known. */
  version?: string
  /** The worlds' names. */
  worlds: string[]
  bytes: number
  /** The backup's folder. */
  path: string
}

export interface BedrockSwitchResult {
  /** The version now installed. */
  version: string
  /** The backup made first (none when there were no worlds). */
  backup?: BedrockBackup
}

/** install: get it; update: install an update if there is one; repair: install it again over itself (worlds stay). */
export type BedrockInstallMode = 'install' | 'update' | 'repair'

// ---------- Server hosting ----------

export type ServerKind =
  | 'vanilla'
  | 'paper'
  | 'purpur'
  | 'folia'
  | 'spigot'
  | 'leaf'
  | 'pufferfish'
  | 'craftbukkit'
  /** SpongeVanilla: Sponge's own plugins on the vanilla server. */
  | 'sponge'
  | 'fabric'
  | 'quilt'
  | 'forge'
  | 'neoforge'
  /** Mods and Bukkit plugins together, on Forge, NeoForge or Fabric (`loader`). */
  | 'arclight'
  /** Mods and Bukkit plugins, on Forge or NeoForge (`loader`). */
  | 'mohist'
  /** Forge with Bukkit plugins (`loader` is forge). */
  | 'magma'
  | 'catserver'
  | 'crucible'
  /** Forge mods and Sponge plugins. */
  | 'spongeforge'
  /** Fabric mods and Bukkit plugins. */
  | 'cardboard'
  /** Proxies route players to other servers; `mcVersion` is the proxy's own version. */
  | 'velocity'
  | 'bungeecord'
  | 'waterfall'
  | 'travertine'
  /** A proxy for Bedrock players; Geyser lets them join a Java server. Both use a UDP port. */
  | 'waterdogpe'
  | 'geyser'
  /** Written from scratch, for Minecraft 1.12.2. Cuberite is its own program (64-bit Linux only). */
  | 'glowstone'
  | 'cuberite'
  /** Written from scratch in Rust: its own program. `mcVersion` is the Minecraft version it speaks. */
  | 'pumpkin'
  /** Horizon's Rust rewrite of Minecraft as a dedicated server. `mcVersion` is "nightly", the one channel it ships. */
  | 'horizon'
  /** Bedrock Dedicated Server: its own program and UDP port, no Java. */
  | 'bedrock'
  /** Bedrock servers written from scratch; `mcVersion` is the software's own version. */
  | 'pocketmine'
  | 'nukkit'
  | 'powernukkitx'
  | 'nukkitpm1'
  // From MCJars, each one jar.
  /** Paper forks: Bukkit plugins. */
  | 'canvas'
  | 'divinemc'
  | 'leaves'
  | 'aspaper'
  | 'pluto'
  /** NeoForge mods and Bukkit plugins together (`loader` is neoforge). */
  | 'youer'
  /** Fabric for Minecraft 1.3 to 1.13.2. */
  | 'legacyfabric'
  /** A Velocity fork; `mcVersion` is its own version (3.4.0-SNAPSHOT). */
  | 'velocityctd'
  /** Limbo servers: a waiting room with no world and no Mojang EULA. NanoLimbo has no server.properties (settings.yml). */
  | 'loohplimbo'
  | 'nanolimbo'

/** Whether Horizon's launcher is here, and the newest one (unknown when GitHub can't be reached). */
/** A Horizon nightly build an instance can be set to. */
export interface HorizonBuild {
  /** nightly-2026-11-04-3fb4c31 */
  id: string
  date: string
  commit: string
  installed: boolean
  /** Still on GitHub (Horizon deletes dated builds after a week). */
  available: boolean
}

/** A native mod installed in a Horizon instance (`horizon-native-mods/<id>/`). */
export interface NativeMod {
  id: string
  version: string
  game: string
  /** The Horizon commit it pins. */
  horizon: string
}

/** Whether an instance's native mods are built into the game it plays. */
export type NativeNeed = 'noMods' | 'upToDate' | 'firstBuild' | 'modsChanged' | 'baseChanged'

export interface NativeBuildRecord {
  fingerprint: string
  base: string
  profile: string
  version: string
  /** `id version` */
  mods: string[]
  /** Unix seconds. */
  built: number
}

export interface NativeStatus {
  mods: NativeMod[]
  need: NativeNeed
  base?: string | null
  built?: NativeBuildRecord | null
  /** No compiler downloaded yet: the first build downloads Rust and compiles the whole game. */
  firstEver: boolean
  building: boolean
}

/** Horizon's native compile cache (its `native/target/`), as its launcher reports it. */
export interface NativeCacheInfo {
  installed: boolean
  path?: string | null
  bytes: number
  clearedBytes: number
  limitGib: number
  /** A build runs: the cache can't be read now. */
  busy: boolean
  /** Everything the compiler keeps: its Rust, Cargo's home and its output. */
  totalBytes: number
  /** Finished builds kept so the same mods never compile twice. */
  storeBytes: number
  keepCache: boolean
}

export interface HorizonStatus {
  supported: boolean
  /** The Minecraft version Horizon plays now; a new Horizon instance gets it. */
  minecraft?: string | null
  installed?: string | null
  latest?: string | null
}

/** Bukkit-style plugin servers. */
export const PLUGIN_SERVERS: ServerKind[] = ['paper', 'purpur', 'folia', 'spigot', 'leaf', 'pufferfish', 'craftbukkit', 'sponge', 'canvas', 'divinemc', 'leaves', 'aspaper', 'pluto', 'velocity', 'velocityctd', 'bungeecord', 'waterfall', 'travertine']
/** Proxies: no world, players or server.properties of their own. */
export const PROXY_SERVERS: ServerKind[] = ['velocity', 'velocityctd', 'bungeecord', 'waterfall', 'travertine', 'waterdogpe', 'geyser']
/** Servers with plugins and mods (managed as two areas). */
export const HYBRID_SERVERS: ServerKind[] = ['arclight', 'mohist', 'youer', 'magma', 'catserver', 'crucible', 'spongeforge', 'cardboard']
/** Servers for Bedrock players: a UDP port, no add-ons from the launcher. */
export const BEDROCK_SERVERS: ServerKind[] = ['bedrock', 'pocketmine', 'nukkit', 'powernukkitx', 'nukkitpm1', 'waterdogpe', 'geyser']
/** Limbo servers: a waiting room with no world, players' data or add-ons. */
export const LIMBO_SERVERS: ServerKind[] = ['loohplimbo', 'nanolimbo']
/** Which of a hybrid server's folders an add-on call is about. */
export type AddonArea = 'plugins' | 'mods'

/** A build of server software to choose from (Arclight: one per mod loader it runs on; id "loader@version"). */
export interface ServerBuild {
  id: string
  label: string
  stable: boolean
}

/** Whether Bedrock players can join a Java server (Geyser + Floodgate), and the UDP port they use. */
export interface BedrockJoin {
  /** Geyser runs on this server type (plugin servers, Arclight, Fabric, Quilt, NeoForge). */
  supported: boolean
  geyser: boolean
  floodgate: boolean
  port: number
}
/**
 * 'auto': the router (UPnP), else ResinCraft Relay (with a Microsoft account), else playit.gg (once linked), else the
 * bore relay. 'resin': ResinCraft Relay (name.rscraft.resincore.tech). 'playit': playit.gg. 'relay': the bore relay.
 * 'manual': the player's own port forward.
 */
export type ServerTunnel = 'auto' | 'resin' | 'playit' | 'relay' | 'manual'
export type ServerState = 'stopped' | 'starting' | 'running' | 'stopping' | 'crashed'

/** Internet access for a running server: the port opened on the router automatically (UPnP). */
export interface ServerNet {
  state: 'off' | 'opening' | 'open' | 'failed'
  /** Public "ip:port" to share once the router opened the port. */
  address?: string
  error?: string
  /** `error` as translatable text, when it is one (shown instead of `error`). */
  errorText?: EngineText
  /** 'router': port opened with UPnP (direct). 'resin': ResinCraft Relay (stable name). 'playit': playit.gg (stable address). 'relay': a bore relay (no setup). */
  via?: 'router' | 'resin' | 'playit' | 'relay' | 'manual'
  /** While opening through playit.gg the first time: the page where the player links ResinCraft. */
  claimUrl?: string
  /** Whether the server's own domain points at this address (absent: no domain, or not checked yet). */
  domainOk?: boolean
  /** Automatic fell back to the relay because playit.gg isn't linked yet: suggest linking it. */
  playitHint?: boolean
  /** ResinCraft Relay: name, traffic and reconnecting while `via` is 'resin', or why it wasn't used. */
  resin?: ResinNet
  /** Java servers with Geyser: where Bedrock players join (UDP). */
  bedrockAddress?: string
  /** Automatic skipped ResinCraft Relay because no Microsoft account is signed in: suggest signing in. */
  resinHint?: boolean
}

/** ResinCraft Relay's part of a server's internet state. */
export interface ResinNet {
  name?: string
  /** The connection to the relay dropped; reconnecting (the address stays the same). */
  reconnecting?: boolean
  /** The account's relay traffic this month, and its monthly limit with top-ups (0: none). */
  usedBytes: number
  limitBytes: number
  /** The relay's admin gave the account unlimited use: no data cap, no session time limit. */
  unlimited?: boolean
  /** Less than the relay's threshold (1 GB by default) left this month, or used up. */
  data?: 'low' | 'out'
  /** What one top-up adds (absent: the relay has none), how many are left this month, whether one works now. */
  topupBytes?: number
  topupsLeft?: number
  canTopUp?: boolean
  /** Data the relay's admin added while the server was online. */
  adminAddedBytes?: number
  /** The host may press Continue once this many seconds are left. */
  continueSecs?: number
  /** The session is within that time (the app reminded the host). */
  soon?: boolean
  /** Why ResinCraft Relay wasn't used (another route took over). */
  error?: EngineText
  /** When the relay session ends (Unix ms, this PC's clock); absent: no time limit. */
  endsAt?: number
  /** Minutes left at the last warning, until the host continues (the Console banner shows it). */
  warning?: number
  /** How often this session was continued. */
  continues?: number
  /** The relay's admin paused it (or, with `off`, switched it off): their message, possibly empty. */
  paused?: string
  off?: boolean
  /** The session time ran out; the host can start it again. */
  ended?: boolean
  /** The relay's admin banned the account: `error` says until when and why. The launcher doesn't reconnect. */
  banned?: boolean
}

/** The ResinCraft Relay part of a server's Settings. */
export interface RelayInfo {
  /** This build includes a relay. */
  available: boolean
  /** Its base domain, e.g. "rscraft.resincore.tech". */
  domain: string
  /** The Microsoft account it would use (absent: none signed in). */
  account?: string
  /** The server's name, once chosen. */
  name?: string
  /** A name made from the server's name. */
  suggested: string
}

/** One reserved relay name, for the Servers tab's list. */
export interface RelayNameEntry {
  name: string
  address: string
  /** The account's UUID, and its name. */
  account: string
  accountName: string
  online: boolean
  /** Given by the relay's admin. */
  assigned: boolean
  /** Pointed at one of the account's FreeMcHosting servers: doesn't count toward the account's names. */
  fmch?: boolean
  /** The servers on this PC that use it. */
  servers: { id: string; name: string }[]
}

/** How many names an account has and may have (limit 0: the relay doesn't say), and its request for more. */
export interface RelayNameAccount {
  account: string
  accountName: string
  used: number
  limit: number
  /** The relay's admin takes requests for more names. */
  requestsOn: boolean
  request?: { wanted: number; state: 'pending' | 'approved' | 'rejected'; note?: string }
}

/** What a relay product gives (relay protocol 11, snake_case as the relay sends it). */
export interface PlanGrants {
  servers: number
  names: number
  traffic_gb: number
  unlimited_traffic: boolean
  no_session_limit: boolean
  whitelist_page: boolean
  /** Minutes added to every session before Continue (older relays leave it out: 0). */
  session_minutes?: number
}

/** The icons a Store card can have (the relay's PRODUCT_ICONS). */
export const PRODUCT_ICONS = ['clock', 'database', 'server', 'tag', 'infinity', 'globe', 'star', 'gift', 'shield', 'bolt'] as const
export type ProductIcon = (typeof PRODUCT_ICONS)[number]

/** A product for sale; prices in the currency's smallest unit (satang: 6900 = 69 THB). */
export interface PlanProduct {
  id: string
  name: string
  description: string
  kind: 'addon' | 'pack' | string
  grants: PlanGrants
  monthly: number
  yearly: number
  /** Everything it gives, the account has already. */
  owned: boolean
  /** The admin's short label on the card ("Popular", at most 20 characters; absent: none). */
  badge?: string
  /** The admin wants the card to stand out. */
  highlight?: boolean
  /** One of PRODUCT_ICONS (absent: the launcher's own for the product). */
  icon?: ProductIcon | string
  /** A sale running on it now (the relay's admin set it: Black Friday…): percent off, its name, when it ends. */
  sale_percent?: number
  sale_name?: string
  sale_ends?: number
}

export interface PlanSub {
  id: string
  product: string
  name: string
  yearly: boolean
  /** Stripe's status ("active", "past_due", "incomplete", "canceled"…) or "granted". */
  status: string
  active: boolean
  /** Unix seconds; 0: never. */
  period_end: number
  cancel_at_period_end: boolean
  amount: number
  /** Bought (can be cancelled or changed); false: given by the relay's admin. */
  paid: boolean
  /** Its products when it was bought as a cart (several items); empty: just `product`. */
  items?: { product: string; name: string; amount: number }[]
  /** Paid once for a month or a year: it doesn't renew by itself (Renew extends it). */
  once?: boolean
  /** How a one-time purchase was paid: "card", "promptpay", "truemoney", "wallet" (Resin Credit), "free". */
  method?: string
  /** It can be moved to another account (bought or a gift code's, and running) while the plan says `moves`. */
  movable?: boolean
  /** The relay admin's note to the player about it (shown instead of "Given by the relay admin" on a grant). */
  note?: string
  /** The relay's admin ended it and gave this much back as Resin Credit (absent: not refunded). */
  refunded?: number
  /** Cancelling it now gives this back as Resin Credit and ends it now (absent or 0: it runs to its end, no credit). */
  cancel_credit?: number
}

/** One change to a Resin Credit balance. */
export interface WalletEntry {
  id: number
  /** Unix seconds. */
  at: number
  /** "topup", "purchase", "refund", "grant" (from the admin) or "deduct" (by the admin). */
  kind: 'topup' | 'purchase' | 'refund' | 'grant' | 'deduct' | string
  /** Signed, smallest unit: what came in (+) or went out (−). */
  amount: number
  balance_after: number
  /** The top-up's payment, the purchase, the refunded purchase (empty for the admin's). */
  ref: string
  note: string
  /** The player's name, or "Admin <user>". */
  by: string
}

/** An account's Resin Credit (only while the plan says `wallet`): a Store balance in the currency's smallest unit. */
export interface WalletInfo {
  /** On and selling: off, nothing can be topped up or paid with it (the balance stays). */
  enabled: boolean
  balance: number
  currency: string
  /** The amounts a top-up can be, smallest first. */
  topups: number[]
  /** How a top-up can be paid now: "card", "promptpay", "truemoney" (empty: not now). */
  methods: string[]
  /** Newest first, up to 20. */
  history: WalletEntry[]
  /** Older entries: ask again with `before` = the last one's id. */
  more: boolean
  /** Players may type their own amount, from `custom_min` to `custom_max` (whole baht). */
  custom_topup?: boolean
  custom_min?: number
  custom_max?: number
  /** A top-up paid by card is at least this much (PromptPay and TrueMoney can be less). */
  card_min?: number
}

/** What a Resin Credit top-up asked for next: the payment form (card, PromptPay; then `relayWalletRefresh` with
 * `pay.sub`), or the wallet credited already (a TrueMoney angpao). */
export interface WalletTopup {
  pay?: PayStep
  wallet?: WalletInfo
}

/** What happens to the account's relay names and servers when an add-on ends. */
export interface PlanAccess {
  /** Names over the limit are paused after the grace (off: nothing is cut; servers over the limit can't come online). */
  cutoff: boolean
  grace_days: number
  /** In grace until (Unix seconds; 0: not in grace): then `will_pause` lose the relay and `servers` can be online. */
  grace_until: number
  will_pause: string[]
  servers: number
  /** Paused now. */
  paused: string[]
  /** The account's names in priority order. */
  names: { name: string; online: boolean; paused: boolean; assigned: boolean }[]
}

/** What a cart costs before buying it: each item's price and the promo code's discount on it. */
export interface PlanQuote {
  /** session_minutes: what the item adds to every session (absent: none). */
  lines: { product: string; name: string; price: number; discount: number; session_minutes?: number; sale?: string }[]
  subtotal: number
  discount: number
  /** Unused days of purchases the cart covers, taken off after the discount (only when the relay's admin counts
   * them as money off). */
  credit?: number
  credits?: { sub: string; name: string; days_left: number; amount: number }[]
  total: number
  currency: string
  /** Stripe's smallest charge: a total above 0 and below it goes on the next invoice. */
  min_charge: number
  promo_error?: string | null
  /** Why the cart can't be bought as it is. */
  error?: string | null
  /** Resin Credit is on (older relays leave the four wallet fields out). */
  wallet?: boolean
  wallet_balance?: number
  /** Resin Credit can pay `total` now (`relayWalletPay`). */
  wallet_covers?: boolean
  /** What to know about paying with Resin Credit (one month or year at a time; how much is missing). */
  wallet_note?: string | null
}

export interface PlanInfo {
  /** The relay sells anything; off: everything is free and nothing is shown for sale. */
  enabled: boolean
  currency: string
  publishable_key: string
  test_mode: boolean
  free: { servers: number; names: number; monthly_bytes: number; bonus_bytes: number; session_secs: number }
  products: PlanProduct[]
  mine: PlanSub[]
  /** TrueMoney angpao links are taken. */
  truemoney?: boolean
  /** PromptPay can be used for one-time payments. */
  promptpay?: boolean
  access?: PlanAccess
  /** The account is the relay's admin: it's shown what the relay has switched off (TrueMoney). */
  admin?: boolean
  /** The relay's admin lets players move purchases to another of their accounts. */
  moves?: boolean
  /** Resin Credit (the Store's wallet) is on: older relays never set it. */
  wallet?: boolean
  /** The account's Resin Credit, smallest unit (absent: 0). */
  wallet_balance?: number
  /** Selling is on but the Store is closed: nothing to buy, renew or change; limits and gift codes still work. */
  store_closed?: boolean
  totals: {
    servers: number
    names: number
    monthly_bytes: number
    unlimited_traffic: boolean
    no_session_limit: boolean
    whitelist_page: boolean
    session_secs: number
    /** One session's length in minutes (0: no limit; older relays leave it out). */
    session_minutes?: number
    /** The part of session_minutes that purchases and grants add (0 with no limit). */
    session_minutes_added?: number
  }
}

/** What the payment form needs: a PaymentIntent (or SetupIntent) to confirm with Stripe.js, or nothing to pay. */
export interface PayStep {
  sub: string
  client_secret?: string | null
  intent: 'payment' | 'setup' | 'none' | string
  publishable_key: string
  amount: number
  currency: string
  /** The first invoice before the discount, and the discount. */
  subtotal?: number
  discount?: number
  /** Unused days of what this covers, taken off. */
  credit?: number
  /** Below Stripe's smallest charge: not charged now, added to the invoice at `period_end`. */
  carried?: number
  period_end?: number
  /** A one-time payment (not a subscription). */
  once?: boolean
  /** "card", "promptpay". */
  methods?: string[]
  /** A Resin Credit top-up left unpaid is cancelled at this time (unix seconds). */
  expires_at?: number
}

export interface AccountPlan {
  account: string
  accountName: string
  plan?: PlanInfo
  /** The relay is too old for plans. */
  unsupported: boolean
  error?: EngineText
}

export interface RelayPlans {
  available: boolean
  accounts: AccountPlan[]
}

export interface RelayNames {
  available: boolean
  names: RelayNameEntry[]
  accounts: RelayNameAccount[]
  /** An account couldn't be asked, so only what this PC's servers use is shown for it. */
  error?: EngineText
}

export interface RelayNameCheck {
  name: string
  available: boolean
  /** Already reserved for this account. */
  mine: boolean
  reason?: EngineText
}

/** A DNS record the player should have for their own domain. */
export interface DnsRecord {
  kind: 'A' | 'AAAA' | 'CNAME' | 'SRV' | 'TXT'
  /** Full name, e.g. "play.example.com" or "_minecraft._tcp.play.example.com". */
  name: string
  /** A/AAAA: the IP. CNAME, SRV: the target host. TXT: its text. */
  value: string
  port?: number
  priority?: number
  weight?: number
}

export interface DnsCheck {
  at: number
  ok: boolean
  /** The public resolver that answered. */
  resolver: string
  records: { record: DnsRecord; ok: boolean; found: string[] }[]
  error?: EngineText
}

/** The server's own domain: the records for its current route, the last check and Cloudflare automation. */
export interface DomainInfo {
  domain?: string
  route: 'direct' | 'resin' | 'playit' | 'relay' | 'none'
  records: DnsRecord[]
  /** Records that work instead (ResinCraft Relay: an SRV record, for a domain without a subdomain). */
  altRecords?: DnsRecord[]
  /** Direct route: a hosts-file line players can use on their own device instead of DNS. */
  hostsLine?: string
  /** playit.gg on a guest account: the address may change. */
  playitGuest: boolean
  check?: DnsCheck
  cloudflareToken: boolean
  cloudflareStatus?: EngineText
  /** ResinCraft Relay's ownership check (relay name and domain set). */
  ownership?: DomainOwnership
}

/** Whether ResinCraft Relay accepts the domain as the player's, the way Vercel verifies domains. */
/** What a server-list listing shows (relay protocol 8). */
export interface ListingInfo {
  /** 1–48 characters. */
  title: string
  description: string
  /** Category ids plus up to 5 custom tags. */
  tags: string[]
  /** '' or na, sa, eu, asia, oceania, africa, me. */
  region: string
  /** '' or a language code ("en", "th", "pt-BR"). */
  language: string
  version: string
  edition: 'java' | 'bedrock'
  modded: boolean
  /** Bedrock players can join a Java server too (Geyser); for a hosted server, the engine fills it in. */
  crossplay?: boolean
  /** Offline profiles can join (online-mode=false); for a hosted server, the engine fills it in. */
  offline?: boolean
  /** Where Bedrock players join when it isn't the address (Geyser's port). */
  bedrock_address?: string
  /** The Java versions players can join with, when Via plugins widen them; for a hosted server, the engine fills it in. */
  version_min?: string
  version_max?: string
  /** The Bedrock versions Geyser accepts; for a hosted server, the engine fills it in. */
  bedrock_min?: string
  bedrock_max?: string
  /** The modpack players need; for a server made from a pack, the engine fills it in. */
  modpack?: ListingModpack
  website?: string
  discord?: string
  /** A short note to players (≤ 280 chars), shown on the listing and on players' Home. */
  announcement?: string
  /** "Players must use my pack": players join only with the server's client pack, at its newest version. Changed only
   * through server.setPackRequired (setListing keeps what's saved). */
  pack_required?: boolean
}

export interface ListingModpack {
  name: string
  /** 'modrinth' | 'curseforge' | 'ftb' | 'atlauncher' | 'technic' | '' (custom). */
  source: string
  project_id: string
  version?: string
}

/** The Admin page's account: one of the relay's admins, and unlocked this session. */
export interface AdminStatus {
  admin: boolean
  unlocked: boolean
  /** The Minecraft name. */
  username?: string
  /** The relay dashboard user it's signed in as. */
  dashboardUser?: string
  /** The last unlock needs the user's 2FA code. */
  needCode?: boolean
  /** This PC unlocks by itself. */
  remembered?: boolean
  /** Not an admin but one of the relay's developers: the Admin page shows only Dev (server.devCall). */
  developer?: boolean
}

/** One world backup zip (a server's or an instance's). */
export interface BackupFile {
  file: string
  /** The world in it. */
  world: string
  /** When it was made (ms). */
  at: number
  size: number
  /** Made by auto backup. */
  auto: boolean
}

/** A listing's client pack, installed by players as an instance: a .mrpack (format 1) or a pack plan (format 2) whose
 * files come from Modrinth, CurseForge or the owner's PC. */
export interface ListingPack {
  url: string
  /** 2: a pack plan (its size is only the plan's); else a .mrpack. */
  format?: number
  size: number
  sha256: string
  name: string
  version: string
  mc_version: string
  loader: string
  updated_at: number
}

/** What an instance can send along in a client pack besides its mods. */
export interface ClientPackChoices {
  resourcepacks: string[]
  shaderpacks: string[]
  /** The modpack it was made from (players install that from its site first). */
  modpack?: string
}

/** A hosted server's client pack, for its Settings tab. */
export interface ClientPackInfo {
  modded: boolean
  /** Any Java server can have one (a plugin or vanilla server's: client mods, resource packs, shaders). */
  available?: boolean
  /** Instances with the server's Minecraft version (and loader, for a modded server). */
  /** `ownPack`: one of the owner's own modpacks (New instance → Create a modpack). */
  instances: { id: string; name: string; ownPack?: boolean }[]
  defaultInstance?: string
  published?: ListingPack
}

/** A modpack among listed servers, for the Modpack filter. */
export interface ServerListModpack {
  name: string
  source: string
  project_id: string
  servers: number
  online: number
}

export type ListingState ='listed' | 'pending' | 'rejected' | 'hidden' | 'off' | 'removed' | 'unknown'

export interface ListingStatus {
  /** The owner's appeal is waiting for the admin. */
  appealed?: boolean
  /** "rc-<name>" for ResinCraft servers, "s-<id>" for submitted ones. */
  id: string
  state: ListingState
  /** The relay's words (why rejected or hidden). */
  message?: string
}

/** A hosted server's listing, for its Settings tab. */
export interface ServerListing {
  /** It has a ResinCraft Relay address (was online through the relay once). */
  available: boolean
  enabled: boolean
  info: ListingInfo
  status?: ListingStatus
  /** The relay has no server list yet. */
  unsupported: boolean
  error?: EngineText
  categories: string[]
}

/** One server in Discover → Servers. */
export interface ListedServer {
  id: string
  title: string
  description: string
  tags: string[]
  region: string
  language: string
  version: string
  edition: 'java' | 'bedrock'
  modded: boolean
  address: string
  /** Hosted through ResinCraft Relay. */
  resincraft: boolean
  online: boolean
  players: number
  max_players: number
  motd?: string | null
  /** data: URL. */
  icon?: string | null
  likes: number
  /** This launcher's player liked it. */
  liked?: boolean
  /** Takes whitelist requests from the launcher. */
  join_requests: boolean
  /** Bedrock players can join (Geyser). */
  crossplay?: boolean
  /** Offline profiles can join. */
  offline?: boolean
  bedrock_address?: string | null
  /** The Java versions players can join with, when Via plugins widen them (older relays leave them out). */
  version_min?: string | null
  version_max?: string | null
  /** The Bedrock versions Geyser accepts. */
  bedrock_min?: string | null
  bedrock_max?: string | null
  modpack?: ListingModpack | null
  /** The owner's client pack: Install & join makes an instance from it. */
  pack?: ListingPack | null
  /** Players join only with `pack`, updated to its newest version first (the launcher won't join with another instance). */
  pack_required?: boolean
  /** The list's admin pinned it: first in every sort. */
  pinned?: boolean
  /** The list's admin recommends it, or it's a paid ad (always labelled Sponsored). */
  promo?: 'recommended' | 'sponsored' | null
  website?: string | null
  discord?: string | null
  /** The owner's announcement and when it last changed (older relays leave them out). */
  announcement?: string | null
  announced_at?: number | null
  listed_at: number
  last_seen?: number | null
}

/** One service on the Status page, as checked just now (status.rs `ServiceCheck`). */
export interface ServiceCheck {
  /** "microsoft", "versions", "modrinth", "relayApi", … (the page names it and says what it is for). */
  id: string
  /** "signin" | "downloads" | "content" | "loaders" | "resincraft" */
  group: string
  /** "off": this build doesn't use it (no relay built in). */
  state: 'up' | 'slow' | 'down' | 'off'
  /** How long the slowest of its hosts took to answer, in ms. */
  ms: number | null
  /** Why it's down; with "http", `code` is the status (502, …). */
  problem: 'timeout' | 'dns' | 'connect' | 'http' | null
  code: number | null
  hosts: string[]
  failedHost: string | null
  /** When it was checked (ms since 1970). */
  checkedAt: number
}

/** A mail from ResinCraft on the Inbox page (the relay's `/api/inbox`, mail.rs). `body` is plain text with **bold**,
 * *italic*, [links](https://…), "- " lists and "# " headings; `snippet` is it on one line without the marks. */
export interface InboxMessage {
  id: string
  from: string
  subject: string
  body: string
  snippet: string
  category: '' | 'news' | 'update' | 'event' | 'account' | 'support' | 'status'
  sentAt: number
  read: boolean
  /** What claiming it gives (Resin Credit in the currency's smallest unit, or a Store item for some days; 0: for good). */
  attachments?: InboxReward[]
  claimed?: boolean
}

export type InboxReward =
  | { kind: 'credit'; amount: number }
  | { kind: 'item'; product: string; name: string; days: number }
  /** A gift code: Receive redeems it (credit, or a product for some days). */
  | { kind: 'code'; code: string; credit?: number; product?: string; name?: string; days?: number }
  /** A gift another player sent from the Store: it waits here like a gift in chat. */
  | ChatGiftInfo

/** One gift as the Inbox and the gifts page show it (relay chat.rs gift_info). */
export interface ChatGiftInfo {
  kind: 'gift'
  id: string
  gift: 'credit' | 'item'
  amount: number
  currency: string
  product?: string | null
  name?: string
  yearly?: boolean
  summary: string
  from: string
  fromName: string
  to?: string | null
  toName?: string | null
  conv: string
  /** Sent from the Store to someone not a friend: it's in their Inbox, not a chat. */
  inbox: boolean
  at: number
  state: 'waiting' | 'received' | 'returned'
  /** When it goes back to the sender, while it waits. */
  expires?: number | null
}

/** The gifts page: what came to me and what I sent, newest first. */
export interface ChatGiftsList {
  received: ChatGiftInfo[]
  sent: ChatGiftInfo[]
  waiting: number
  currency: string
}

/** Whether the account gets the relay's status notices as mail (and by email). */
export interface InboxStatusSub {
  on: boolean
  email: boolean
  since: number
}

/** Friends and chat (relay chat.rs; the launcher's own copy of them: src-tauri chat.rs). UUIDs without dashes. */
export interface ChatPerson {
  uuid: string
  name: string
  /** When they became friends, or asked. */
  since: number
  /** Friends only: their conversation, whether a launcher of theirs is open now, and when it last was. */
  conv?: string
  online?: boolean
  lastSeen?: number
  status?: ChatStatus
  statusText?: string
  banner?: string
  /** Their profile picture (a file id), else their Minecraft head. */
  avatar?: string | null
}
export interface ChatFriends {
  friends: ChatPerson[]
  incoming: ChatPerson[]
  outgoing: ChatPerson[]
  blocked: ChatPerson[]
}
/** A gift in a chat: Resin Credit, or a month or a year of a Store item (paid with the sender's credit). */
export interface ChatGiftData {
  gift: string
  kind: 'credit' | 'item'
  /** What it cost the sender (smallest unit). */
  amount: number
  currency: string
  product?: string
  name?: string
  icon?: string
  yearly?: boolean
  days?: number
  /** The ResinCraft team took it back (Unix seconds). */
  reversed?: number
  /** Who it's for (a group gift with nobody named: null, the first to take it gets it). */
  to?: string | null
  /** It waits to be received (gifts from before it did are received already). */
  open?: boolean
  expires?: number
  claimedBy?: string
  claimedAt?: number
  /** Nobody received it in time (or the team took it back first): the sender got it back. */
  returned?: number
}
/** A note in a group's chat: it was made, someone joined, left, was added or removed, it was renamed, a role changed. */
export interface ChatSystemData {
  event: 'created' | 'joined' | 'left' | 'added' | 'removed' | 'renamed' | 'role' | 'nickname' | 'timeout' | 'untimeout' | 'banned' | 'pinned' | 'icon' | 'call'
  by: string
  /** A call (event call): when it started, everyone who was in it, and once it's over when, how long, and whether
   * nobody answered (a friend's call only its caller was in). */
  started?: number
  people?: string[]
  ended?: number
  duration?: number
  missed?: boolean
  /** The group's picture was taken away (event icon). */
  removed?: boolean
  /** What was pinned (event pinned). */
  message?: number
  who?: string[]
  name?: string
  role?: string
  /** A timeout: until when (Unix seconds). */
  until?: number
  reason?: string
}
export type ChatFileKind = 'image' | 'voice' | 'file' | 'avatar' | 'emoji' | 'icon' | 'sticker'
/** A sticker as a message carries it (`data.sticker`): its picture's file and its name when it was sent. */
export interface ChatStickerRef {
  file: string
  name: string
  mime: string
  w?: number | null
  h?: number | null
}
/** One of the player's own stickers (`GET /api/chat/stickers`), newest first. */
export interface ChatSticker extends ChatStickerRef {
  size: number
  /** When it was added (Unix seconds). */
  at: number
}
/** A file on the relay's Telegram drive: in a message, a profile picture, a group's emoji or a sticker. */
export interface ChatFile {
  id: string
  name: string
  size: number
  mime: string
  kind: ChatFileKind
  w?: number | null
  h?: number | null
  duration?: number | null
}
export type ChatStatus = 'online' | 'idle' | 'dnd' | 'invisible' | 'offline'
/** An account's profile card. */
export interface ChatProfile {
  uuid: string
  name: string
  since: number
  status: ChatStatus
  statusText: string
  bio: string
  banner: string
  avatar: string | null
  friend: boolean
  mutualGroups: { conv: string; name: string }[]
  /** Your own profile only: you share read receipts (and see others'). */
  readReceipts?: boolean
  /** Your own profile only: friends see what you play (the Friends page's Activity). */
  activity?: boolean
  /** Your own profile only: friends see which server you're on ("Show the server I'm on"). */
  activityServer?: boolean
  /** Your own profile only: friend requests by name (off: by friend code only), Store gifts by name (off: gift code). */
  byName?: boolean
  giftsByName?: boolean
}
/** A Store item someone shared into a chat, as the Store has it. */
export interface ChatEmbed {
  type: 'store'
  product: string
  name: string
  description: string
  icon: string
  monthly: number
  yearly: number
  currency: string
}
export interface ChatMember {
  uuid: string
  name: string
  role: 'owner' | 'admin' | 'member'
  joined: number
  online: boolean
  status?: ChatStatus
  avatar?: string | null
  /** Timed out in this group until (Unix seconds): can read, can't post. */
  timeout?: number | null
}
/** A group chat the account is in. `invite`: its invite code, for owners and admins (null until made). */
export interface ChatGroup {
  conv: string
  name: string
  owner: string
  created: number
  role: 'owner' | 'admin' | 'member'
  invite: string | null
  /** The group's picture (a chat file), like a Discord server's icon; absent: its letter tile. */
  icon?: string | null
  members: ChatMember[]
  /** The group's own emoji, written :name: in messages. */
  emoji?: { name: string; file: string }[]
  /** Who's banned from it (owners and admins only see this). */
  bans?: { uuid: string; name: string; by: string; at: number; reason: string }[]
}
export interface ChatMessage {
  id: number
  /** Goes up with every change (new, edited, deleted); syncs ask for what's past theirs. */
  seq: number
  conv: string
  sender: string
  at: number
  kind: 'text' | 'gift' | 'system'
  /** Plain text with **bold**, *italic*, ~~strike~~, `code`, ``` code blocks ```, ||spoilers|| and > quotes. */
  body: string
  /** A gift's (kind gift), a note's (system), a shared item's ({embed}), files, or a sticker (a message of its own). */
  data: ChatGiftData | ChatSystemData | { embed?: ChatEmbed; files?: ChatFile[]; sticker?: ChatStickerRef } | null
  reply: number | null
  edited: number | null
  deleted: number | null
  /** Pinned for everyone in the chat: when, and by whom. */
  pinned?: number | null
  pinnedBy?: string | null
}
/** `GET /api/chat/sync`. */
/** A friend's latest game, for the Friends page's Activity (the relay's `activity` in the chat sync). */
export interface FriendActivity {
  uuid: string
  /** The same pack keeps the same key ("mr:<id>", "cf:<id>", "vanilla:<version>", "custom:<hash>"). */
  key: string
  name: string
  /** Its picture on the web, or "". */
  icon: string
  mc: string
  loader: string
  /** Where it's from, for opening it in Discover: "modrinth" | "curseforge" | "resincraft" | "". */
  source: string
  project: string
  /** A public server's name, or "" (none, a private one, or the friend hides which). */
  server: string
  /** Unix seconds. */
  started: number
  /** null while it's being played. */
  ended: number | null
  /** The relay's word on it: a first play, a return after two weeks or more, or days in a row. */
  tag: 'new' | 'returning' | 'streak' | ''
  streak: number
  /** The instance's own name when the play is a modpack's (named after the pack), else "". Relays from 2.1.3 on. */
  instance?: string
  loaderVersion?: string
  /** How many mods are on, and a few of their names. */
  mods?: number
  modNames?: string[]
  /** Where in the game: on a server, in singleplayer (never the world's name), or "" (the menus, or not known). */
  place?: 'server' | 'singleplayer' | ''
  /** A listed server's title on the relay's server list, or "". */
  serverName?: string
  /** The world invite code friends join with, while the game runs and the player lets friends join (relay `joinCode`). */
  joinCode?: string
}

export interface ChatSync {
  me: string
  v: number
  cursor: number
  more: boolean
  messages: ChatMessage[]
  /** Unread messages per conversation. */
  unread: Record<string, number>
  /** How far each member has read each conversation (message id). */
  reads: Record<string, Record<string, number>>
  friends: ChatFriends
  enabled: boolean
  /** A mute (reads, can't send) or a chat ban ("ban": no chat at all). */
  muted: { until: number; reason: string; kind?: 'mute' | 'ban' } | null
  /** The account's friend code (XXXX-XXXX): whoever types it becomes a friend at once. */
  code: string
  groups: ChatGroup[]
  /** The account's own profile and status. */
  profile?: ChatProfile
  /** Nicknames in its chats: conv → uuid → nickname. */
  nicknames?: Record<string, Record<string, string>>
  /** The relay takes files (it has its Telegram drive), up to this size. */
  drive?: boolean
  maxUploadMb?: number
  /** Stickers each player may keep (0: no new ones), and how many this account has. */
  maxStickers?: number
  stickers?: number
  /** Chat calls going on that the account can see: conv → who's in it (voice.rs on the relay). */
  voice?: Record<string, ChatVoicePerson[]>
  /** Friends' latest games (those who share what they play), playing now first. */
  activity?: FriendActivity[]
  /** The relay has calls (a voice server). */
  voiceOn?: boolean
  /** Shared instances the account is in: share id → newest revision (a newer one than a copy has is pulled at once). */
  shares?: Record<string, number>
  /** Each share's page version and newest news (sharePageState.ts). */
  sharePages?: SharePagesSync
  /** Invites to shared instances waiting for an answer. */
  shareInvites?: number
}
/** Someone in a chat's call. */
export interface ChatVoicePerson {
  uuid: string
  /** When they joined (Unix seconds). */
  since: number
  sharing: boolean
}
/** A pass into a chat's call (`POST /api/chat/voice/join`): the voice server's address and a token for it. */
export interface ChatVoicePass {
  url: string
  token: string
  room: string
  /** Screen share quality for this account (more with a Store plan). */
  screen: { height: number; fps: number; plan: boolean }
  maxPeople: number
}
/** The launcher's own copy (`chat:load`): the newest messages of each conversation, oldest first. */
export interface ChatLocal {
  cursor: number
  friends: ChatFriends | null
  names: Record<string, string>
  convs: { conv: string; count: number; last: number; messages: ChatMessage[] }[]
}
/** `GET /api/chat/gift`: what the account can give. */
export interface ChatGiftOptions {
  currency: string
  balance: number
  /** Credit it can send now: paid-for credit, within today's limit. */
  sendable: number
  /** Credit that was given to it (gifts, codes): spendable, not sendable (unless the relay allows it). */
  given: number
  dailyLimit: number
  dailyLeft: number | null
  minGift: number
  credit: boolean
  items: { id: string; name: string; description: string; icon: string; monthly: number; yearly: number }[]
  /** Why it can't give at all yet (muted, a new account), or null. */
  refused: string | null
  givenSendable: boolean
  /** How long a gift in chat can wait to be received (hours), and the usual pick; older relays: absent. */
  waits?: number[]
  waitDefault?: number
}

/** The account's email address for mail by email: confirmed with a code the relay emails. */
export interface InboxEmail {
  /** The relay can send email at all. */
  on: boolean
  address: string | null
  verifiedAt: number | null
  /** A code is waiting for this address. */
  pending: { address: string; expiresAt: number; resendAt: number } | null
}

export interface InboxData {
  messages: InboxMessage[]
  unread: number
  total: number
  email: InboxEmail
  /** Mails with rewards still to claim, the Resin Credit balance (smallest unit) and its currency. */
  unclaimed?: number
  credit?: number
  currency?: string
  status?: InboxStatusSub
  /** Writing to the team (relay teammail.rs): on, and the team's answers not read yet. */
  team?: { on: boolean; unread: number }
}

/** One message in a conversation with the team: the player's, or the team's answer. */
export interface TeamMessage {
  id: number
  at: number
  fromTeam: boolean
  body: string
  /** A ticket's line: "closed" or "reopened", by `by`. */
  system?: 'closed' | 'reopened'
  /** Who: the admin who answered (their Minecraft name, else their dashboard name), or who closed / reopened it. */
  by?: string
}
/** What a ticket is about (relay teammail.rs TOPICS). */
export type TicketTopic = 'launcher' | 'store' | 'account' | 'report' | 'other'
/** A conversation a player started with the team (or the team with them), from the Inbox. */
export interface TeamThread {
  id: number
  subject: string
  createdAt: number
  lastAt: number
  unread: number
  messages: TeamMessage[]
  /** A ticket's topic ('' for conversations from before tickets). */
  topic?: TicketTopic | ''
  /** When it was closed (unix seconds), and by whom; null while open. */
  closed?: number | null
  closedBy?: string | null
}
export interface TeamMailData {
  on: boolean
  threads: TeamThread[]
  unread: number
  /** After writing: the conversation it went in. */
  thread?: number
  topics?: TicketTopic[]
}

/** A part's day on ResinCraft Status: [uptime %, outage minutes, average ms, slow checks, posted level?, posted titles?]. */
export type StatusSiteDay = [number | null, number, number, number, string?, string[]?]
/** One part ResinCraft Status checks (its monitor.js `COMPONENTS`). */
export interface StatusSitePart {
  id: string
  group: string
  name: string
  about: string
  state: 'operational' | 'maintenance' | 'degraded' | 'partial' | 'major' | 'unknown'
  ms: number | null
  /** Over its 90 days, in %. */
  uptime: number | null
  /** One per `StatusSite.days`; null: nothing known that day. */
  daily: (StatusSiteDay | null)[]
}
export interface StatusSiteUpdate {
  /** ms since 1970 */
  at: number
  status: string
  message: string
}
/** A posted incident or maintenance (lib-incidents.js), as the public page gets it. Times in ms. */
export interface StatusSiteIncident {
  id: number
  title: string
  impact: 'none' | 'minor' | 'major' | 'critical' | 'maintenance'
  /** investigating | identified | monitoring | resolved; maintenance: scheduled | in_progress | verifying | completed */
  status: string
  on: boolean
  upcoming: boolean
  start: number
  end: number | null
  window: { from: number; until: number } | null
  components: { name: string; level: string }[]
  /** Newest first. */
  updates: StatusSiteUpdate[]
}
/** status.json, as ResinCraft Status's own page reads it (written by its monitor.js every minute). */
export interface StatusSite {
  updated: number
  /** When the checker started (ms); how often it checks (s). */
  since?: number
  every?: number
  /** Servers online through the relay right now. */
  online?: number
  /** UTC days, oldest first (90). */
  days: string[]
  components: StatusSitePart[]
  outages: { name: string; start: number; end: number | null; note: string }[]
  incidents: StatusSiteIncident[]
  features?: { subscribe?: boolean; reportEmail?: boolean }
}
/** An incident on the posting page (admin.js `state`): as stored, with where it stands now. */
export interface StatusSiteAdminIncident {
  id: number
  title: string
  impact: StatusSiteIncident['impact']
  /** part id → level */
  components: Record<string, string>
  created: number
  window?: { from: number; until: number }
  /** Oldest first. */
  updates: StatusSiteUpdate[]
  phase: { status: string; on: boolean; upcoming: boolean; start: number; end: number | null }
}
/** The posting page's state (admin.js `state`); `notified`: how many subscribers the last change emailed. */
export interface StatusSiteAdmin {
  signedIn: boolean
  hasPassword?: boolean
  parts?: Record<string, string>
  levels?: Record<string, string>
  incidents?: StatusSiteAdminIncident[]
  mail?: { configured: boolean; from: string | null; queued: number }
  subscribers?: { count: number; waiting: number; list: { id: number; email: string; since: number }[] }
  notified?: number
}

/** A notice the ResinCraft team posts on the relay, shown on the Status page (status.rs `StatusNotice`). */
export interface StatusNotice {
  id: string
  level: 'outage' | 'degraded' | 'maintenance' | 'info'
  title: string
  body: string
  /** Unix seconds; `endsAt` 0 = until further notice. */
  startsAt: number
  endsAt: number
  updatedAt: number
}

/** The MCP server for AI assistants (mcp.rs). */
export interface McpInfo {
  state: 'off' | 'on' | 'error'
  port: number
  error?: string | null
  url: string
  token: string
}

/** A listed server's announcement, for Home. */
export interface ServerAnnouncement {
  id: string
  title: string
  address: string
  icon?: string | null
  announcement: string
  /** Unix seconds. */
  announced_at: number
}

export interface ServerListPage {
  total: number
  page: number
  servers: ListedServer[]
  /** Page 0 only: the admin's recommended and sponsored servers, whatever the filters. */
  featured?: ListedServer[]
}

export interface ServerListQuery {
  q?: string
  tags?: string[]
  edition?: 'java' | 'bedrock'
  version?: string
  region?: string
  lang?: string
  modded?: boolean
  online?: boolean
  /** Bedrock players can join. */
  crossplay?: boolean
  /** Offline profiles can join. */
  offline?: boolean
  /** "<source>:<project id>", or part of a modpack's name. */
  modpack?: string
  sort?: 'best' | 'players' | 'likes' | 'new'
  page?: number
}

export interface MyListing {
  status: ListingStatus
  address: string
  info: ListingInfo
  likes: number
  resincraft: boolean
  pack?: ListingPack
}

export type AskJoinOutcome = 'received' | 'alreadyListed' | 'alreadyRequested' | 'closed' | 'invalid' | 'banned' | 'unknown'

export interface DomainOwnership {
  /** The relay verifies domains (older relays just follow the CNAME). */
  supported: boolean
  state: 'pending' | 'verified' | 'misconfigured' | 'unknown'
  /** The TXT record that proves ownership. */
  txt?: DnsRecord
  routeOk: boolean
  /** The relay serves the whitelist page at https://<domain>/ (it has a certificate for the domain). */
  https: boolean
  /** Another account has it verified; it moves here once this TXT shows up. */
  elsewhere: boolean
  /** Unix seconds. */
  checkedAt?: number
  /** The relay's own words. */
  message?: string
  /** Couldn't ask the relay. */
  error?: EngineText
}

/** A hosted server: server.json plus live state. */
export interface ServerInfo {
  id: string
  name: string
  type: ServerKind
  mcVersion: string
  loader?: LoaderType
  /** Mod loader version, or the build of Paper, Purpur, Folia, Leaf or Arclight. */
  loaderVersion?: string
  memoryMb: number
  port: number
  javaPath?: string
  jvmArgs?: string
  createdAt: number
  lastStarted?: number
  modpack?: { projectId?: string; versionId?: string; name: string }
  iconUrl?: string
  launch: { jar?: string; argsFile?: string; exe?: string }
  /** Open the port on the router automatically while running. */
  public: boolean
  /** Start with Aikar's tuned G1GC flags. */
  optimizedFlags: boolean
  /** Start with the server pack's own Java flags instead of ResinCraft's (ResinCraft's when the pack sets none). */
  packFlags?: boolean
  /** Files the server needs whose authors only allow downloads from their website (looked for before each start). */
  pendingDownloads?: PendingDownload[]
  /** Made from a modpack with no official server pack: ResinCraft built the server from the pack's file list. */
  builtPack?: boolean
  /** Whitelist requests through the host's Discord bot or the relay's web page. */
  joinRequests?: JoinRequestsConfig
  /** How the server is shared over the internet. The relay is always the last resort. */
  tunnel: ServerTunnel
  /** A bore relay instead of bore.pub ("host" or "host:port"), and its secret. */
  relayHost?: string
  relaySecret?: string
  /** The player's own domain for this server (normalised), and Cloudflare DNS automation. */
  domain?: string
  dnsAuto: boolean
  /** The server's ResinCraft Relay name (friends join name.rscraft.resincore.tech), and the account it belongs to. */
  relayName?: string
  relayAccount?: string
  eulaAccepted: boolean
  state: ServerState
  players: string[]
  /** How many are online by the server's own count (its list can hide names, or hold only 12). */
  online?: number
  net?: ServerNet
  /** Most disk the server folder should use (MB); unset: no limit. Only warned about, nothing is deleted. */
  storageLimitMb?: number
  /** Most CPU it may use, % of the whole PC (1-100); unset: no limit. Enforced on Windows. */
  cpuLimitPercent?: number
  /** The server folder's size as last measured (bytes). */
  storageBytes?: number
}

/** What this PC has (`server:machine`). */
export interface ServerMachine {
  ramMb: number
  cores: number
  storageFree?: number | null
  storageTotal?: number | null
}

/** What a server on this PC uses (`server:usage`). */
export interface ServerUsage {
  /** CPU use, % of the whole PC, while it runs. */
  cpuPercent?: number
  /** While it runs with a CPU limit: false when the limit couldn't be put in force (or not on Windows). */
  cpuCapped?: boolean
  /** The server folder's size. */
  storageBytes: number
  storageLimitMb?: number | null
  cpuLimitPercent?: number | null
  storageOver: boolean
}

export type ServerSource =
  | { kind: 'modpack'; projectId: string; versionId?: string }
  | { kind: 'instance'; instanceId: string }
  /** A local .mrpack / CurseForge .zip; a file picker opens when there is no path. */
  | { kind: 'file'; path?: string }

export interface NewServer {
  name: string
  type?: ServerKind
  mcVersion?: string
  loaderVersion?: string
  memoryMb?: number
  /** Storage limit (MB); unset or 0: no limit. */
  storageLimitMb?: number
  /** CPU limit, % of the whole PC; unset or 0: no limit. */
  cpuLimitPercent?: number
  port?: number
  source?: ServerSource
  /** The game library (Settings → Storage, a drive) to make it in; unset or 'main': the main games folder. */
  library?: string
}

/** Paper's anti-xray: mode 1 hides ores as stone, mode 2 also shows fake ores everywhere (stronger, more CPU). */
export interface AntiXray {
  enabled: boolean
  mode: 1 | 2
}

/** What another account may do on this PC's servers (Settings → Remote control → People). */
export type RemoteRole = 'viewer' | 'operator' | 'manager'

/** Another Minecraft account the host lets in. */
export interface RemoteGrant {
  uuid: string
  name: string
  role: RemoteRole
  /** The servers it reaches; null or missing: all of them. */
  servers?: string[] | null
  /** Full control on those servers (files, Java), as far as the role goes. */
  fullControl?: boolean
}

/** What a console login may do on one server. */
export interface ConsoleLoginAccess {
  server: string
  role: RemoteRole
  fullControl?: boolean
}

/** A username and password the owner made for the web console (a server's Web access tab). */
export interface ConsoleLogin {
  id: string
  username: string
  created: number
  lastSignin?: number | null
  /** Locked after wrong passwords, until then. */
  lockedUntil?: number | null
  /** Has to pick its own password at the next sign-in. */
  mustChange: boolean
  /** Browsers signed in with it now. */
  sessions: number
  access: ConsoleLoginAccess[]
}

export interface ConsoleLogins {
  /** The owner's Minecraft name (the sign-in page asks for it). */
  owner: string
  consoleUrl?: string | null
  logins: ConsoleLogin[]
}

export interface NewConsoleLogin {
  username: string
  password: string
  mustChange: boolean
  server: string
  role: RemoteRole
  fullControl: boolean
}

/** A PC with remote control on that this account may open: one of its own, or one shared with it. */
export interface RemotePc {
  id: number
  name: string
  appVersion: string
  since: number
  /** The owner's Minecraft UUID and name. */
  owner: string
  ownerName: string
  /** Another account's PC. */
  shared?: boolean
}

/** A live update from the PC that's open (`remoteView`). */
export interface RemoteViewPush {
  device: number
  topic: string
  data: Record<string, unknown>
}

/** Settings → Remote control: the connection to the web console. */
export interface RemoteStatus {
  state: 'off' | 'connecting' | 'online' | 'noAccount' | 'unavailable' | 'relayTooOld' | 'error'
  /** Console tabs open on this launcher. */
  viewers: number
  /** The Minecraft account the console signs in with. */
  account?: string
  /** The console's address. */
  url?: string
  error?: string
}

export interface ServerCreated {
  server: ServerInfo
  /** Client-only mods that were left out. */
  dropped: string[]
  pending: PendingDownload[]
  /** The pack has no official server pack, so ResinCraft built the server from its file list. */
  builtPack: boolean
}

export type ServerPatch = Partial<
  Pick<
    ServerInfo,
    'name' | 'memoryMb' | 'port' | 'javaPath' | 'jvmArgs' | 'public' | 'optimizedFlags' | 'packFlags' | 'joinRequests' | 'tunnel' | 'relayHost' | 'relaySecret' | 'domain' | 'dnsAuto'
  >
> & {
  /** null: no limit. */
  storageLimitMb?: number | null
  cpuLimitPercent?: number | null
}

export interface JoinRequestsConfig {
  enabled: boolean
  /** From the web page at the server's ResinCraft Relay address (while it's online there). */
  web: boolean
  /** From the host's own Discord bot (/whitelist), while ResinCraft runs. */
  discord: boolean
}

/** A player waiting to be whitelisted. */
export interface JoinRequest {
  id: string
  username: string
  /** The web page, the server list (a signed-in player, told what the host decides) or the Discord bot. */
  source: 'web' | 'list' | 'discord'
  /** Their Discord name, for requests from the bot. */
  from?: string
  at: number
}

/** Someone the host blocked from asking to join. */
export interface BlockedRequester {
  /** Unblock with this. */
  key: string
  kind: 'discord' | 'name'
  name: string
  at: number
}

/** Where a whitelist request sent from the server list stands. */
export type JoinState = 'waiting' | 'accepted' | 'rejected'

/** The host of a listed server decided on the player's whitelist request. */
export interface JoinAnsweredEvent {
  id: string
  title: string
  accepted: boolean
}

export interface DiscordBotStatus {
  state: 'off' | 'connecting' | 'online' | 'error'
  /** The bot's Discord name once connected. */
  name?: string
  /** Adds the bot to a Discord server. */
  inviteUrl?: string
  message?: string
}

export interface RequestsInfo {
  requests: JoinRequest[]
  hasBotToken: boolean
  /** Discord users the host blocked from asking (Reject and block). */
  blockedOnDiscord: number
  /** Everyone the host blocked (Reject and block), newest first. */
  blocked?: BlockedRequester[]
  bot: DiscordBotStatus
  /** Whether server.properties has the whitelist on (requests only matter then). */
  whitelistOn: boolean
  /** The web page players ask on (https://<relay domain>/join/<name>), once the server has a relay name. */
  webUrl?: string
}

export interface ServerRequestsEvent {
  serverId: string
  info: RequestsInfo
}

/** What a Fix button in the "Minecraft crashed" window does. */
export type CrashFix =
  | { kind: 'installMod'; projectId: string; name: string }
  | { kind: 'disableMod'; file: string }
  | { kind: 'javaAuto' }
  | { kind: 'memory'; mb: number }
  /** Moves the instance to its loader's newest version (a mod needs a newer Fabric Loader, say). */
  | { kind: 'updateLoader'; loader: string; needs: string }
  /** Lighter game settings for a PC short of memory or graphics (api.instances.lowEnd). */
  | { kind: 'lowEnd' }
  /** Puts a mod's earlier version (from Modrinth) in place of `file`: a new version that refuses another mod's. */
  | { kind: 'replaceMod'; file: string; projectId: string; versionId: string; name: string; version: string }
  /** Uses Java `major` for this instance (one installed, else downloaded). */
  | { kind: 'java'; major: number }
  /** Takes away the instance's own Java arguments, which Java refused. */
  | { kind: 'clearJvmArgs' }
  /** Moves a broken settings file (`path`, in the game folder) aside; the game makes a fresh one. */
  | { kind: 'resetFile'; path: string }
  /** Turns shaders off (Iris, Oculus, OptiFine). */
  | { kind: 'shadersOff' }
  /** Checks the game's own files and downloads broken ones again (like Reinstall). */
  | { kind: 'reverify' }
  /** Unpacks Minecraft's native libraries (LWJGL) again, with ResinCraft's fix for their start crash. */
  | { kind: 'natives' }

/** The mod test that finds the mod behind a crash by halves (src-tauri/src/game/crashfix/bisect.rs). */
export interface BisectState {
  /** Rounds played so far, and about how many it takes in all. */
  step: number
  steps: number
  /** Mods that may still be the cause. */
  suspects: number
  /** Mods on and off in this round. */
  on: number
  off: number
  done: boolean
  /** The mod found (its name and file), when done; done without one means it isn't one mod. */
  culprit?: string
  culpritFile?: string
  /** Mods turned back on because a mod being tested needs them (the round is played again). */
  backOn?: string[]
}

export type BisectAction = 'start' | 'crashed' | 'worked' | 'stop' | 'finish' | 'state'

export interface CrashProblem {
  title: EngineText
  detail?: EngineText
  fix?: CrashFix
}

/** One file the mod scanner flagged (src-tauri/src/content/scan.rs). */
export interface Threat {
  /** Relative to the instance's game folder ("mods/x.jar"); a full path for files found on the PC. */
  file: string
  sha1: string
  /** Malware stops launches; suspicious files are shown once. */
  level: 'malware' | 'suspicious'
  /** Rule names: knownMalware, stealer, credentials, tokenGrab, persistence, remoteCode, script, pcInfection. */
  reasons: string[]
  /** The jar bundled inside the mod where it was found. */
  inside?: string
  /** What the class reader saw: the methods behind the reasons (Safety Mode's "Show what it does"). */
  evidence?: ScanEvidence[]
}

/** One method the mod scan's class reader flagged. */
export interface ScanEvidence {
  /** The rule it supports (scan.reason.*). */
  reason: string
  /** "a/b/C", or "inner.jar → a/b/C" inside a bundled jar. */
  class: string
  /** "run()V". */
  method: string
  /** Calls that matter, readable ("java/lang/ProcessBuilder.start()"). */
  calls: string[]
  /** Text it hides and builds at run time (decoded). */
  strings: string[]
  /** The method's instructions around those calls, one per line. */
  code: string[]
}

/** Settings → Safety Mode: whether the sandbox works here, and whether sandboxed games can reach this PC. */
export interface SafetyStatus {
  supported: boolean
  loopback: boolean
  loopbackDeclined: boolean
}

/** What Safety Mode's sandbox stopped in a running game (resin:sandboxBlocked). */
export interface SandboxBlocked {
  instanceId: string
  runId: string
  kind: 'file' | 'program' | 'localhost' | 'discord' | 'native'
  path?: string
  /** The folder "Allow this folder" adds. */
  folder?: string
  /** The mod whose code it was, when the stack trace said. */
  modName?: string
}

/** A game that started without the sandbox although it was on (resin:sandboxSkipped): VR. */
export interface SandboxSkipped {
  instanceId: string
  runId: string
  reason: 'vr'
}

/** What the mod scanner found, to show the player (resin:threats). */
export interface ThreatReport {
  /** Empty for the PC check. */
  instanceId: string
  instanceName: string
  when: 'install' | 'launch' | 'scan' | 'pc'
  threats: Threat[]
}

/** Settings → Protection's scan of every instance and this PC. */
export interface ScanAll {
  instances: number
  files: number
  reports: ThreatReport[]
  pc: Threat[]
}

/** A file in quarantine, which can be put back. */
export interface Quarantined {
  id: string
  instanceId: string
  instanceName: string
  file: string
  sha1: string
  level: 'malware' | 'suspicious'
  reasons: string[]
  at: number
}

/** What the crash fixer found after Minecraft crashed. */
/** A running game whose mods changed since it started: a restart is needed for them to count (game/rejoin.rs). */
export interface RestartState {
  instanceId: string
  runId: string
  /** False once the mods are back as they were, or the game ended. */
  modsChanged: boolean
  /** Where a restart goes back to; none: the title screen. */
  placeKind?: 'server' | 'world' | null
  /** The server's address or the world's folder. */
  place?: string | null
}

/** The game the in-game mod store is open over. */
export interface OverlayTarget {
  instanceId: string
  runId: string
  /** The game filled its screen: in exclusive fullscreen Windows minimises it while the store is open. */
  fullscreen: boolean
  /** The game started with live mods: mods added now load into it without a restart. */
  live: boolean
}

export interface LiveModsEvent {
  instanceId: string
  runId: string
  /** The mod files that changed, as they're named now. */
  files: string[]
}

/** A mod added live failed in the running game: it was taken out, and its file turned off (game/livemods.rs). */
/** A mod that another mod needs, and the mods that need it (src-tauri/src/content/autodeps.rs). */
export interface ModNeed {
  name: string
  id: string
  neededBy: string[]
}

/** Mods added on their own because other mods in the instance need them, after an install or before a launch. */
export interface ModDepsEvent {
  instanceId: string
  added: ModNeed[]
  /** Not found on Modrinth or CurseForge for the instance's Minecraft version and loader. */
  notFound: ModNeed[]
  /** Installed mods updated because a new or installed mod needs another version (any install, not only this check). */
  updated?: AlsoUpdated[]
  /** Mods held back until the loader is updated: the player is asked. */
  needsLoader?: LoaderNeed[]
}

export interface LiveModFailedEvent {
  instanceId: string
  runId: string
  /** The mod's file, as it was named before it was turned off. */
  file: string
  /** The error, on one line. */
  reason: string
}

export interface GameCrashEvent {
  instanceId: string
  runId: string
  problems: CrashProblem[]
  /** The crash report file it read, if Minecraft wrote one. */
  crashReport?: string
  /** When nothing explained the crash: what the exit code says. */
  explanation?: EngineText
  /** The instance has mods the mod test can narrow down. */
  canBisect: boolean
  /** A mod test running for this instance. */
  bisect?: BisectState
}

export interface ServerEvent {
  serverId: string
  state: ServerState
  players: string[]
  online?: number
  net?: ServerNet
  code?: number
}

export interface ServerLogEvent {
  serverId: string
  lines: LogLine[]
}

export interface PropEntry {
  key: string
  value: string
}

export type PlayerListKind = 'whitelist' | 'ops' | 'bans' | 'ipBans'

export interface ServerListEntry {
  /** Player name, or the address for IP bans. */
  name: string
  uuid?: string
  level?: number
  reason?: string
}

/**
 * 'bukkit' is dev.bukkit.org (CurseForge's Bukkit plugins); 'geysermc' only names installed Geyser/Floodgate;
 * 'resincraft' is players' plugins on ResinCraft Relay (Discover → My projects, ids "rc:<id>").
 */
export type AddonSource = 'modrinth' | 'hangar' | 'spigot' | 'bukkit' | 'builtbybit' | 'curseforge' | 'github' | 'geysermc' | 'site' | 'resincraft'

/** The player's BuiltByBit sign-in (server plugins they own). */
export interface BuiltByBitStatus {
  /** This build has BuiltByBit's OAuth sign-in set up (a player's own API token always works). */
  configured: boolean
  /** Signed in with the player's own API token. */
  token?: boolean
  signedIn: boolean
  username?: string | null
  avatar?: string | null
}

export interface ServerAddonHit {
  /** Bare id for Modrinth, "hangar:<slug>", "spigot:<id>", "cf:<id>", "gh:<owner>/<repo>". */
  id: string
  title: string
  description: string
  iconUrl?: string
  author: string
  downloads: number
  /** GitHub: stars instead of downloads. */
  stars?: number
  source: AddonSource
  url: string
  /** Premium or hosted elsewhere: open `url` instead of installing. */
  external?: boolean
  /** A paid plugin: get it on `url` with the player's own sign-in (addonFromSite). */
  paid?: boolean
}

/** What addonFromSite put on the server. */
export interface SiteDownloadResult {
  file: string
  title: string
  /** Waits for the server to stop. */
  queued: boolean
}

export interface ServerAddonResult {
  hits: ServerAddonHit[]
  total: number
}

/** An installed plugin or mod on a server. */
export interface ServerAddon extends ContentItem {
  /** Where the jar came from; missing = unknown source (no version picker or updates). */
  source?: AddonSource
  /** A change waiting for the server to stop (Java keeps its jars open while it runs). */
  pending?: 'update' | 'enable' | 'disable' | 'remove'
  /** For a queued update: the version it switches to. */
  pendingVersion?: string
  /** Release notes of the available update (after an update check). */
  updateUrl?: string
  /** A paid plugin's page: its updates are downloaded there with the player's own sign-in (addonFromSite). */
  site?: string
}

/** A version of a server plugin or mod, marked for whether it fits the server. */
export interface ServerAddonVersion extends ProjectVersion {
  compatible: boolean
  changelogUrl?: string
}

// ---------- File manager ----------

/** Whose files: an instance's game folder or a hosted server's folder. */
export interface FileRoot {
  kind: 'instance' | 'server'
  id: string
}

export interface FileEntry {
  name: string
  /** Relative to the root, `/`-separated. */
  path: string
  dir: boolean
  /** Bytes; 0 for folders. */
  size: number
  modified: number
  /** How many entries a folder holds. */
  items?: number
  /** A symlink or junction. */
  link?: boolean
}

export interface TextFile extends FileEntry {
  /** 'text' comes with `text`; binary and too-large files only have their details. */
  kind: 'text' | 'binary' | 'tooLarge'
  text?: string
  /** Starts with a UTF-8 byte order mark (pass it back when saving to keep it). */
  bom?: boolean
}

export interface WriteTextOptions {
  /** A new file: fails if the name is taken. */
  create?: boolean
  expectModified?: number
  bom?: boolean
}

/** One mod's config files, for the Mod settings panel (content/modconfig.rs). */
export interface ModConfig {
  /** The mod's main id (the first its jar names). */
  modId: string
  /** Every id the jar names. */
  ids: string[]
  title: string
  /** The jar in the mods folder. */
  jar: string
  enabled: boolean
  /** Relative to the instance's game folder, `config/…`. */
  files: string[]
}

export interface ModConfigs {
  mods: ModConfig[]
  /** Config files no installed mod matched, `config/…`. */
  other: string[]
}

/** Where instances, hosted servers and the shared game files are kept (Settings → Storage). */
export interface StorageInfo {
  folder: string
  /** The launcher's own folder (settings, accounts), which is also the default games folder. */
  defaultFolder: string
  isDefault: boolean
  /** The drive holding the folder, e.g. "D:\\". */
  drive: string
  freeBytes?: number
  totalBytes?: number
  /** The folder can't be found (an unplugged drive). */
  missing: boolean
  moving: boolean
}

/** A drive on this PC, suggested as a place for the games folder. */
export interface StorageDrive {
  root: string
  label: string
  /** `<drive>\ResinCraft`, or the current folder when it is on this drive. */
  suggestion: string
  freeBytes: number
  totalBytes: number
  removable: boolean
  current: boolean
}

/** What the engine thinks of a folder before the player confirms a change. */
export interface StorageCheck {
  folder: string
  /** The folder can't be used at all. */
  problem?: EngineText
  /** The current instances can't be moved there (starting empty may still work). */
  moveProblem?: EngineText
  /** Nothing can change right now (a game is running…). */
  blocked?: EngineText
  /** Bytes to copy; 0 on the same drive (folders are only renamed). */
  needBytes: number
  freeBytes?: number
  sameDrive: boolean
  isDefault: boolean
  /** There is something to move. */
  hasFiles: boolean
}

export interface StorageChange {
  info: StorageInfo
  /** Old copies that couldn't be removed (a file in use) are left in this folder. */
  leftovers?: string
}

/** The main library's id (the games folder above, always library #1). */
export const MAIN_LIBRARY = 'main'

/** A game library: a folder holding instances, like Steam's library folders (Settings → Storage). */
export interface GameLibrary {
  /** 'main' for the games folder; others 'lib-…'. */
  id: string
  path: string
  /** The main games folder: always there, can't be removed. */
  main: boolean
  /** New instances go here unless another library is picked. */
  isDefault: boolean
  /** The drive, e.g. "E:\\". */
  drive: string
  /** The drive's own name ("Games"), or "". */
  label: string
  freeBytes?: number
  totalBytes?: number
  removable: boolean
  /** The folder can't be found: its disk isn't connected. */
  missing: boolean
  /** Instances in it (as last seen while it is missing). */
  instances: number
}

/** What the engine thinks of a folder before it is added as a library. */
export interface GameLibraryCheck {
  folder: string
  problem?: EngineText
  freeBytes?: number
  /** Instances already in its instances folder (a disk used before): they show up once added. */
  existing: number
}

export interface InstanceMove {
  instance: Instance
  /** The old copy couldn't all be removed (a file in use); it's safe to delete by hand. */
  leftovers?: string
}

/** The API exposed to the renderer as `window.resin`. */
/** One job of the multi-core setup and what would happen to it. */
export interface MulticoreItem {
  /** own (ResinCraft's own mod) | render | chunks | logic */
  slot: string
  /** off: installed but disabled. oldLoader / oldJava: `with` says the version it needs. */
  state: 'install' | 'have' | 'off' | 'conflict' | 'oldLoader' | 'oldJava' | 'none'
  title?: string
  version?: string
  /** Only alpha or beta builds exist for this Minecraft version. */
  test: boolean
  with?: string
  projectId?: string
  versionId?: string
}

export interface RtxRemixGpu {
  name: string
  driver: string
  /** An RTX card from the 30-series on. */
  rtx: boolean
  driverOk: boolean
  /** Video memory in MB. */
  vramMb?: number | null
}

/** The RTX Pack's texture pack: sized for the PC, a size, the player's own zip, or none. */
export type RtxPackChoice = 'auto' | 'none' | '64' | '128' | '256' | 'own'

export interface RtxPackSpec {
  vramMb?: number | null
  ramMb: number
  cores: number
}

export interface RtxPackTuning {
  pack: string
  renderDistance: number
  simulationDistance: number
  memoryMb: number
}

export interface RtxPackInfo {
  key: string
  res: number
  title: string
  url: string
  size?: number | null
}

/** The RTX look (a traced-light shader, a PBR pack, tuned settings) for instances RTX Remix can't run in. */
export interface RtxLookState {
  /** A shader loader fits; else `why`: 'loader' (no mod loader) or 'version'. */
  supported: boolean
  why?: 'loader' | 'version' | null
  loader?: 'iris' | 'oculus' | 'optifine' | null
  installed: boolean
  on: boolean
  shader?: string | null
  spec: RtxPackSpec
  recommendedShader: string
  recommended: RtxPackTuning
  shaders: { key: string; title: string; minVram: number }[]
  packs: RtxPackInfo[]
}

export interface RtxLookOptions extends RtxRemixOptions {
  /** 'auto' or a shader key. */
  shader?: string
}

/** RTX Remix in an instance, for its on/off switch. */
export interface RtxRemixState {
  installed: boolean
  on: boolean
  file?: string | null
  /** NVIDIA's materials and the RTX Pack's PBR pack, turned on and off with it. */
  packs: string[]
}

export interface RtxRemixOptions {
  world?: boolean
  pack?: RtxPackChoice
  /** The zip for 'own'. */
  ownPack?: string
  /** Write the tuned distances and memory. */
  tune?: boolean
  /** The player's own game memory (MB) instead of the tuned amount. */
  memoryMb?: number
}

export interface RtxRemixCheck {
  windows: boolean
  /** NVIDIA cards; empty without an NVIDIA driver. */
  gpus: RtxRemixGpu[]
  /** Windows and a card that fits with a new enough driver. */
  ready: boolean
  mcVersion: string
  version?: string | null
  releaseUrl?: string | null
  /** The mod and the materials pack, in bytes. */
  downloadSize: number
  worldSize: number
  error?: string | null
  /** The RTX Pack: this PC, what it gets, and the texture packs on offer. */
  spec: RtxPackSpec
  recommended: RtxPackTuning
  packs: RtxPackInfo[]
}

export interface MulticorePlan {
  reason?: 'vanilla' | 'noLoader' | 'noMods' | 'plugins' | 'hybrid' | 'bedrock' | 'folia' | 'noJavaMods'
  items: MulticoreItem[]
  /** Mods Undo would take away. */
  undo: string[]
}

export interface ServerMulticorePlan extends MulticorePlan {
  /** Plugin servers: the move to Folia, with which of the server's plugins would stop loading. */
  folia?: { available: boolean; ready: string[]; blocked: string[] }
  /** Moved to Folia by ResinCraft: what it ran before. */
  moved?: { kind: ServerKind; backup?: string }
}

export interface ResinApi {
  app: {
    info(): Promise<AppInfo>
    /** RAM used by the launcher, running games and servers, and the PC. */
    memory(): Promise<MemoryUsage>
    /** Nobody has used the window for a while (memory.ts): the engine has WebView2 give memory back. */
    rest(): Promise<void>
    openExternal(url: string): Promise<void>
    showItem(path: string): Promise<void>
    /** Absolute path of a file dropped onto the window (synchronous, preload-side). */
    pathForFile(file: File): string
    setTitleBar(bg: string, fg: string): Promise<void>
    /** The interface size: the window's zoom (0.5 to 2). */
    setZoom(scale: number): Promise<void>
    /** Stops a running task: its downloads stop and anything half-made is removed. False if it already ended. */
    cancelTask(id: string): Promise<boolean>
    /** A custom theme's background picture (a data URL, up to 8 MB), or null to remove it. */
    saveThemeImage(themeId: string, dataUrl: string | null): Promise<void>
    /** A custom theme's background picture as a data URL, or null. */
    themeImage(themeId: string): Promise<string | null>
    /** The player's own file for a launcher sound (an audio data URL, up to 20 MB), or null for the built-in one. */
    saveSound(name: string, dataUrl: string | null): Promise<void>
    /** The player's own file for a launcher sound as a data URL, or null. */
    sound(name: string): Promise<string | null>
    /** A texture from the player's own Minecraft (e.g. 'block/pumpkin_side') as a PNG data URL, or null. */
    gameTexture(name: string): Promise<string | null>
    /** Asks where to save a theme file (`<name>.rctheme`) and writes `contents`; the path, or null if cancelled. */
    exportTheme(name: string, contents: string): Promise<string | null>
    /** A QR code as SVG text, drawn on this PC (2FA setup). */
    qrSvg(text: string): Promise<string>
    /** Saves text to a .txt the player picks (Downloads by default); the path, or null when cancelled. */
    saveText(fileName: string, text: string): Promise<string | null>
    /** The file ResinCraft was started with (double-clicked in Windows), once; null if none. */
    pendingOpen(): Promise<string | null>
    /** The resincraft:// link ResinCraft was started with, once. */
    pendingLink(): Promise<string | null>
    /** Copies a picture the UI drew (a PNG data URL) to the clipboard. */
    copyPng(dataUrl: string): Promise<void>
    /** Saves such a picture where the player picks; resolves with the path, or null if cancelled. */
    savePng(name: string, dataUrl: string): Promise<string | null>
    /** The page the player is on, for Discord's presence while no game runs (discord.rs `page_lines`). */
    discordPage(page: string, kind?: string | null, name?: string | null): Promise<void>
    /** Sends a report to the ResinCraft team (report.rs); its number there when the site gives one. */
    sendReport(report: {
      type: string
      title: string
      message: string
      steps?: string
      expected?: string
      services?: string[]
      address?: string
      since?: string
      name?: string
      email?: string
    }): Promise<{ id?: string | null }>
    /** The status page's word for each service right now ("java" → "operational"); empty when it can't be reached. */
    serviceStatus(): Promise<Record<string, string>>
    /** The Status page: every service the launcher depends on, checked from this PC just now (status.rs). */
    checkServices(): Promise<ServiceCheck[]>
    /** The ResinCraft team's notices for the Status page (from the relay), most severe first; none when unreachable. */
    statusNotices(): Promise<StatusNotice[]>
    /** ResinCraft Status (status.<relay domain>): its page's data, as its own page reads it (statussite.rs). */
    statusSite(): Promise<StatusSite>
    /** Its "Get email updates": the service emails a link to confirm. */
    statusSubscribe(email: string): Promise<void>
    /** Admin → Status → Status page: sign in to its posting page (the password isn't kept), its API, sign out. */
    statusAdminLogin(password: string): Promise<StatusSiteAdmin>
    statusAdminCall(method: 'GET' | 'POST', path: string, body?: unknown): Promise<StatusSiteAdmin>
    statusAdminLogout(): Promise<void>
    /** An https picture as a data: URL (for pictures the UI draws on a canvas, like the overview card). */
    imageData(url: string): Promise<string>
    /** A modpack's gallery picture shrunk for a backdrop (at most 1280 wide), as a data: URL; fetched once, then cached. */
    artData(url: string): Promise<string>
    /** Settings → AI assistants: whether the MCP server runs, its URL and token. */
    mcpInfo(): Promise<McpInfo>
    /** A new MCP token (assistants set up with the old one stop working). */
    mcpResetToken(): Promise<McpInfo>
    /** The old origin's localStorage entries, once; null when there is nothing to carry over. */
    storageImport(): Promise<Record<string, string> | null>
    /** Starts ResinCraft's uninstaller ('uninstaller', ResinCraft then quits) or opens Windows' Installed apps ('settings'). */
    uninstall(): Promise<'uninstaller' | 'settings'>
    /** A .rctheme file's text. */
    readThemeFile(path: string): Promise<string>
    /** A theme file's bytes (base64; PRAR or plain JSON) as its JSON text. */
    themeFromBytes(base64: string): Promise<string>
  }
  settings: {
    get(): Promise<Settings>
    set(patch: Partial<Settings>): Promise<Settings>
    /** Every setting back to its default; the player's own themes stay. */
    reset(): Promise<Settings>
    /** What a sharing group's shared game settings hold (the first group without one). */
    syncInfo(group?: string): Promise<SyncInfo>
    /** A sharing group's shared game settings become this instance's (everything it shared before is replaced). */
    syncFrom(id: string, group?: string): Promise<SyncInfo>
    /** Removes a sharing group and its shared settings; its instances keep theirs and share nothing. */
    syncRemoveGroup(group: string): Promise<void>
  }
  /** Screen share in calls with the launcher's own picker (Windows; screenshare.rs). */
  screen: {
    /** Whether this launcher captures screens itself (Windows). WebView2's own picker is never used. */
    supported(): Promise<boolean>
    /** The windows and screens to pick from, each with a picture of it now. */
    sources(): Promise<ScreenSource[]>
    /** Starts capturing; frames come as WebView2 shared buffers, sound as on.screenAudio. */
    /** `systemSound`: the whole PC's sound (but the launcher's) for a window too, instead of its app's alone. */
    start(opts: { id: string; height: number; fps: number; audio: boolean; systemSound?: boolean }): Promise<{ width: number; height: number }>
    stop(): Promise<void>
  }
  /** Where instances and game files are kept, and moving them (Settings → Storage). */
  storage: {
    info(): Promise<StorageInfo>
    drives(): Promise<StorageDrive[]>
    check(folder: string): Promise<StorageCheck>
    /** The folder picker, titled `title`; null if cancelled. */
    pick(title?: string): Promise<string | null>
    /** Switches to `folder`. `move` (default true): bring the current instances along as a cancellable task. */
    change(folder: string, move?: boolean): Promise<StorageChange>
    /** Every game library, the main one first. */
    libraries(): Promise<GameLibrary[]>
    /** Bytes each connected library's instances use, by library id (slow on big folders, so asked separately). */
    libraryUsage(): Promise<Record<string, number>>
    checkLibrary(folder: string): Promise<GameLibraryCheck>
    addLibrary(folder: string): Promise<GameLibrary[]>
    /** Refused while it holds instances; `forget` drops a missing disk's library anyway (its files stay on the disk). */
    removeLibrary(id: string, forget?: boolean): Promise<GameLibrary[]>
    setDefaultLibrary(id: string): Promise<GameLibrary[]>
    /** Copies the instance to `library` as a cancellable task, checks it, then removes the old copy. */
    moveInstance(instanceId: string, library: string): Promise<InstanceMove>
  }
  /** Moving to another PC: everything in one backup file, and back (Settings → Move to another PC). */
  backup: {
    /** Makes a backup; `dest` null asks where. Null if the save dialog was cancelled. `format` defaults to the first of `formats()`. */
    export(dest: string | null, gameFiles: boolean, format?: BackupFormat): Promise<BackupExport | null>
    /** The kinds this build can make, the one to offer first at the front (source builds without PuirkleRAR: zip only). */
    formats(): Promise<BackupFormat[]>
    /** The open-file dialog for a backup; null if cancelled. */
    pick(): Promise<string | null>
    inspect(path: string): Promise<BackupInfo>
    /** Adds the backup to this launcher (nothing here is replaced). */
    import(path: string, useSettings: boolean): Promise<BackupImport>
    /**
     * Packs an instance into `<name>.resinpack` (PRAR) in the launcher's cache, for sending in chat. `selection`: what
     * of it goes (share.instanceContents); none: the default, everything but worlds.
     */
    shareInstance(id: string, selection?: SendSelection): Promise<{ path: string; bytes: number }>
    /** Removes a file `shareInstance` made, once it's sent. */
    dropShare(path: string): Promise<void>
    /** Adds the instance in a `.resinpack` (only that instance; no launch commands or Java settings come with it). */
    importShare(path: string): Promise<{ id: string; name: string }>
  }
  /**
   * Sending chosen things in chat (content/send.rs): mods with a source as a link to their exact version, other mods
   * as their .jar, resource packs as .resinrp, shaders as .resinshader and worlds as .rcworld (PRAR).
   */
  share: {
    /** What an instance can send, and the default choice. */
    instanceContents(instanceId: string): Promise<SendContents>
    /** Readies chosen things for sending (packing the ones that need it, a task on the instance). */
    packItems(instanceId: string, picks: { category: SendCategory; key: string }[]): Promise<SendOutgoing[]>
    /** What each received thing is; with `instanceId`, what doesn't fit it. Nothing is installed. */
    inspect(items: SendIncoming[], instanceId?: string): Promise<SendReceived[]>
    /** Adds received things to an instance. */
    accept(items: SendIncoming[], instanceId: string): Promise<{ added: string[]; failed: { name: string; why: string }[] }>
    /** Saves a received .resinrp / .resinshader / .rcworld as a plain .zip (asks where). Null if cancelled. */
    saveZip(path: string, name: string): Promise<string | null>
  }
  /** Horizon's own launcher (playhorizon.dev), kept in the data folder. */
  horizon: {
    status(): Promise<HorizonStatus>
    /** Installs or updates it (a task tied to `horizon`) and returns the version. */
    install(): Promise<string>
    /** Starts it. */
    open(): Promise<void>
    /** The dated nightly builds an instance can be set to (its loaderVersion), newest first. */
    builds(): Promise<HorizonBuild[]>
    /** An instance's native mods and whether they need building. */
    nativeStatus(instanceId: string): Promise<NativeStatus>
    /** Compiles the instance's native mods (a task); `trusted` is the player's answer to the red warning. */
    /** `anyway`: build mods made for other Horizon versions together, on the newest of them. */
    nativeBuild(instanceId: string, trusted: boolean, anyway?: boolean): Promise<NativeBuildRecord>
    /** The last lines of the newest native build's log. */
    nativeLog(lines?: number): Promise<string[]>
    /** The instance's next start plays without its native mods. */
    nativeSkipOnce(instanceId: string): Promise<void>
    nativeCache(): Promise<NativeCacheInfo>
    nativeCacheClear(): Promise<NativeCacheInfo>
    nativeCacheLimit(gib: number): Promise<NativeCacheInfo>
    /** Keep the compile files after a build (quick rebuilds), or delete them (the default). */
    nativeKeepCache(keep: boolean): Promise<NativeCacheInfo>
  }
  /** Minecraft Bedrock Edition as installed from the Microsoft Store (Windows). */
  bedrock: {
    status(): Promise<BedrockStatus>
    /** Opens the game. */
    play(edition: BedrockEditionKind): Promise<void>
    /**
     * Has the Microsoft Store's install service install, update or repair it, as a cancellable task tied to
     * `bedrock:<edition>`. Failures carry keys under `bedrock.store.*` (notOwned, gamingServices, offline…).
     */
    install(edition: BedrockEditionKind, mode: BedrockInstallMode): Promise<'done' | 'upToDate'>
    /** Opens the Microsoft Store's install window for it: the way out when installing from here fails. */
    get(edition: BedrockEditionKind): Promise<void>
    /**
     * Removes it from this PC for this Windows account (a task tied to `bedrock:<edition>`). Worlds in
     * %APPDATA%\Minecraft Bedrock stay; worlds inside the app package (older versions) are backed up first.
     */
    uninstall(edition: BedrockEditionKind): Promise<{ backup?: string; worlds: number }>
    /** Opens Gaming Services in the Microsoft Store. */
    gamingServices(): Promise<void>
    /** Opens the Xbox app, where the Windows account Bedrock signs in with is switched (its Store page if missing). */
    xboxAccount(): Promise<void>
    /**
     * Who the Xbox app is signed in as (Bedrock plays as that account; no launcher can choose it), matched to
     * ResinCraft's accounts. Read from where Windows keeps it, which Microsoft doesn't document: missing means unknown.
     */
    xboxUser(): Promise<XboxSignIn>
    /** Opens the Microsoft Store's Downloads and updates page. */
    update(): Promise<void>
    /** Opens a world's folder, or the edition's worlds folder. */
    openFolder(edition: BedrockEditionKind, worldId?: string): Promise<void>
    /** The older versions Minecraft for Windows can be switched to, the newest first. */
    versions(): Promise<BedrockVersion[]>
    /** What a switch to a version needs and what is in its way. Changes nothing. */
    switchPlan(version: string): Promise<BedrockSwitchPlan>
    /**
     * Switches Minecraft for Windows to a version, as a cancellable task tied to `bedrock:release`: backs the
     * worlds up and checks the copy (stopping if that fails), downloads Microsoft's package for the version, removes
     * the installed game and has Windows install the other one. If Windows refuses it, the Store version is put
     * back. The license is checked by Windows as for the Store's copy. Failures carry keys under `bedrock.switch.*`.
     */
    switchTo(version: string): Promise<BedrockSwitchResult>
    /**
     * Puts the Microsoft Store's current version back after a switch (a cancellable task tied to
     * `bedrock:release`): backs the worlds up first, then has the Store install its version.
     */
    backToStore(): Promise<BedrockSwitchResult>
    /** Backs up an edition's worlds now (a task tied to `bedrock:<edition>`). Null when it has no worlds. */
    backup(edition: BedrockEditionKind): Promise<BedrockBackup | null>
    /** Every world backup, the newest first. */
    backups(): Promise<BedrockBackup[]>
    /**
     * Copies a backup's worlds into the worlds folder the installed game reads (a task tied to its edition).
     * A world that is already there is kept as it is.
     */
    restore(id: string): Promise<{ restored: number; kept: number }>
    /** Opens a backup's folder. */
    openBackup(id: string): Promise<void>
    /** Opens Windows' settings page with the Developer Mode switch. */
    developerSettings(): Promise<void>
  }
  /** ResinCraft's own updates. */
  remote: {
    status(): Promise<RemoteStatus>
    /** Who else may use this PC's servers. */
    grants(): Promise<RemoteGrant[]>
    setGrants(list: RemoteGrant[]): Promise<RemoteGrant[]>
    /** A Minecraft account by its name (exact spelling and UUID). */
    lookupName(name: string): Promise<{ uuid: string; name: string }>
    /** Console logins: usernames and passwords for the web console, with a role per server. */
    logins(): Promise<ConsoleLogins>
    loginCreate(login: NewConsoleLogin): Promise<ConsoleLogins>
    /** What a login may do on one server (role null: it no longer reaches that server). */
    loginSetAccess(id: string, username: string, server: string, role: RemoteRole | null, fullControl: boolean): Promise<ConsoleLogins>
    loginPassword(id: string, password: string, mustChange: boolean): Promise<ConsoleLogins>
    loginSignout(id: string): Promise<ConsoleLogins>
    loginUnlock(id: string): Promise<ConsoleLogins>
    loginDelete(id: string): Promise<ConsoleLogins>
  }
  /** Other PCs' servers, through ResinCraft Relay. */
  remoteView: {
    devices(): Promise<RemotePc[]>
    open(device: number): Promise<void>
    /** One request with the web console's method names (`server.start`). */
    call(device: number, method: string, params: unknown[]): Promise<unknown>
    close(): Promise<void>
  }
  update: {
    status(): Promise<UpdateStatus>
    /** Asks the update server; network problems come back as `error`, not as a rejection. */
    check(): Promise<UpdateStatus>
    /** Reinstall: the newest release even when it's the one installed; then `install()` as for an update. */
    checkReinstall(): Promise<UpdateStatus>
    blockers(): Promise<UpdateBlockers>
    /** Asks the relay whether this account may use the Dev channel (`dev` in the status; at most every 10 minutes). */
    devAccess(): Promise<UpdateStatus>
    /** Downloads and installs the found update (the app restarts). `waitForStop`: install once games and servers stop. */
    /** true: once every game and server has stopped; 'close': stop servers and close games first. */
    install(mode?: boolean | 'close'): Promise<void>
    /** While an update waits: stop the hosted servers (saving their worlds) and close the games now. */
    closeRunning(): Promise<void>
    /** Stops waiting for games and servers. */
    cancel(): Promise<void>
  }
  versions: {
    list(): Promise<McVersion[]>
    loaders(loader: LoaderType, mcVersion: string): Promise<LoaderVersion[]>
    /** Resolves what an instance's game starts with (installs its loader first if needed). */
    resolved(instanceId: string): Promise<ResolvedVersion>
    /** File picker for jar mods (zip/jar); empty when cancelled. */
    browseJars(): Promise<string[]>
    /** Copies the files into the instance and adds them at the end of its jar mods. */
    addJarMods(instanceId: string, paths: string[]): Promise<Instance>
    /** Removes a jar mod (its file goes to the Recycle Bin). */
    removeJarMod(instanceId: string, file: string): Promise<Instance>
    /** Saves a new order and on/off state (same files as before). */
    setJarMods(instanceId: string, list: JarMod[]): Promise<Instance>
    /** File picker for a library jar, copied into the launcher's libraries; null when cancelled. */
    addLibrary(): Promise<PatchLibrary | null>
  }
  /** OptiFine can't be downloaded for the player (its terms forbid mirroring it): they download it, these import it. */
  optifine: {
    /** Shows a file picker for the downloaded jar; null when cancelled. */
    browse(): Promise<string | null>
    /** Checks a jar is OptiFine (for that Minecraft version, when given) and reads its version. */
    inspect(path: string, mcVersion?: string): Promise<OptifineJar>
    /** Imports the jar into an instance: mods/ on Forge, plus OptiFabric on Fabric/Quilt, a launch profile on vanilla. */
    add(instanceId: string, path: string): Promise<Instance>
    /** Removes OptiFine (and OptiFabric) from an instance; the files go to the Recycle Bin. */
    remove(instanceId: string): Promise<void>
  }
  instances: {
    list(): Promise<Instance[]>
    create(data: NewInstance): Promise<Instance>
    update(id: string, patch: InstancePatch): Promise<Instance>
    /** The memory the instance's game starts with, and how it was chosen. */
    memory(id: string): Promise<InstanceMemory>
    /** "Start anyway": the next start of the instance skips the memory check. */
    memoryOnce(id: string): Promise<void>
    /** Lighter game settings in options.txt (view distance, frame rate, fast graphics…) for a low-end PC. */
    lowEnd(id: string): Promise<void>
    /** Puts the manual downloads that arrived in the Downloads folder into the instance. */
    collectPending(id: string): Promise<PendingCollected>
    /** Opens the author's download page (https) in a ResinCraft window; true once the player's download finished there
     * (the next collectPending puts it in place; the window closes by itself), false when they closed the window first.
     * With fileName, the file turning up in Downloads, the kept copies or a watch folder also counts as finished. */
    pendingInWindow(url: string, title: string, fileName?: string): Promise<boolean>
    /** Asks for another folder for Download all to look in; the updated list, or null if cancelled. */
    addWatchFolder(): Promise<string[] | null>
    duplicate(id: string): Promise<Instance>
    /** Downloads the game files again (Minecraft, loader, libraries, assets); worlds, mods and settings stay. */
    reinstall(id: string): Promise<void>
    /** Changes the Minecraft version and mod loader (no loader version: the newest); the next start installs them. */
    setVersion(id: string, mcVersion: string, loader: LoaderType, loaderVersion: string | null): Promise<Instance>
    /**
     * Brings worlds, shader packs, resource packs and settings from instance `fromId` into `id`. Worlds come in beside
     * the ones there (renamed when taken), packs only when missing; settings replace this instance's.
     */
    copyFrom(id: string, fromId: string, picks: CopyPicks): Promise<CopyResult>
    /** Whether the settings the instance had before it was first synced are kept. */
    ownSettings(id: string): Promise<boolean>
    /** Puts those settings back (once sync is off for it; the game must be closed). */
    restoreOwnSettings(id: string): Promise<void>
    /** Takes what changed in the instance's game settings (Game options tab) into the shared ones; how many changed. */
    syncSettingsNow(id: string): Promise<number>
    /** Drops a custom icon (see screenshots.setIcon): back to the modpack's icon, or the generated block art. */
    resetIcon(id: string): Promise<Instance>
    /** Sets a picture the player chose (a cropped image as a data URL), or removes it with null. */
    setImage(id: string, kind: InstanceImage, dataUrl: string | null): Promise<Instance>
    remove(id: string): Promise<void>
    /**
     * Puts a shortcut on the desktop that starts this instance; resolves with where it is. `iconPng`: the
     * instance's picture as a PNG data URL, for the shortcut's icon (without it: its saved icon, or ResinCraft's).
     */
    shortcut(id: string, iconPng?: string): Promise<string>
    openFolder(id: string, sub?: string): Promise<void>
    /** `accountId`: play this once as that account; the active account stays as it is. */
    launch(id: string, accountId?: string): Promise<void>
    /** `runId`: stop only that run; without it, every run of the instance stops. */
    kill(id: string, runId?: string): Promise<void>
    /** Does what a Fix button in the "Minecraft crashed" window says. `undo` takes it back (crashUndo); null: nothing to undo. */
    crashFix(id: string, fix: CrashFix): Promise<{ undo: number | null }>
    /** Takes a crash fix back. */
    crashUndo(id: string, undo: number): Promise<void>
    /** The crash fixer on the instance's last run (a crash seen earlier). */
    crashCheck(id: string): Promise<GameCrashEvent>
    /** The mod test that finds the mod behind a crash. Null: no test running. */
    bisect(id: string, action: BisectAction): Promise<BisectState | null>
    running(): Promise<string[]>
    runs(): Promise<RunView[]>
    /** Closes the run's game the normal way (it saves), then starts it again on the server or in the world it was in. */
    restart(id: string, runId: string): Promise<void>
    /** Runs whose mods changed since they started (for a reloaded window). */
    restartStates(): Promise<RestartState[]>
  }
  accounts: {
    list(): Promise<AccountView[]>
    beginMicrosoft(): Promise<DeviceCode>
    /** Opens Microsoft's sign-in in a private window that asks which account to use; false: not allowed for this app, use the code. */
    beginMicrosoftWindow(): Promise<boolean>
    cancelMicrosoft(): Promise<void>
    addOffline(username: string): Promise<AccountView>
    /** Resin Accounts: whether the relay makes them, making one, and signing in to one (each becomes the active account). */
    resinInfo(): Promise<ResinInfo>
    /** Where the relay sends email: checks a new account and emails a code to `email`. */
    createResinStart(name: string, password: string, email: string): Promise<void>
    createResin(name: string, password: string, email?: string, code?: string): Promise<AccountView>
    /** Name or email address, password, and the two-factor code when the relay asked for one. */
    signInResin(name: string, password: string, code?: string): Promise<ResinSignIn>
    /** Forgot password: a code to the account's email address, then a new password with it. */
    resinForgot(who: string): Promise<void>
    resinReset(who: string, code: string, password: string): Promise<void>
    /** The account's Resin sign-in (a Resin Account, or a Minecraft account's own; the relay makes that one now if needed). */
    resinMe(id: string): Promise<ResinMe>
    /** A new password (`oldPassword` not needed for a Minecraft account signed in with Microsoft here). */
    resinPassword(id: string, oldPassword: string, newPassword: string): Promise<void>
    /** A Minecraft account's new sign-in name. */
    resinRename(id: string, name: string): Promise<string>
    resinEmail(id: string, email: string): Promise<void>
    resinEmailConfirm(id: string, code: string): Promise<void>
    resinEmailRemove(id: string): Promise<void>
    resin2faSetup(id: string): Promise<{ secret: string; uri: string }>
    resin2faConfirm(id: string, code: string): Promise<{ recoveryCodes: string[] }>
    resin2faOff(id: string, password: string, code: string): Promise<void>
    /** Links (merges) the Resin Account `resinId` into the account `targetId`; the Resin Account leaves this PC. */
    mergeResin(resinId: string, targetId: string): Promise<ResinMerged>
    /** Merges a Resin Account by its name and password (one not signed in here) into `targetId`. */
    mergeResinLogin(name: string, password: string, targetId: string, code?: string): Promise<ResinMerged>
    /** Keeps the Resin Account apart from this Minecraft account: the launcher doesn't ask to link them again. */
    keepResinApart(resinId: string, minecraftAccountId: string): Promise<void>
    setActive(id: string): Promise<void>
    remove(id: string): Promise<void>
    /** Fetches the Minecraft profile (skin, capes, name) and syncs the stored username and skin. */
    profile(id: string): Promise<PlayerProfile>
    setSkin(id: string, skin: SkinUpload): Promise<PlayerProfile>
    resetSkin(id: string): Promise<PlayerProfile>
    setCape(id: string, capeId: string): Promise<PlayerProfile>
    hideCape(id: string): Promise<PlayerProfile>
    nameAvailable(id: string, name: string): Promise<NameStatus>
    changeName(id: string, name: string): Promise<PlayerProfile>
  }
  skins: {
    /** The skin library, newest first. */
    list(): Promise<SavedSkin[]>
    /** Saves a PNG (base64 or data: URL), checked to be a 64×64 or 64×32 skin. The same image is never saved twice. */
    importPng(png: string, name: string, variant: SkinVariant): Promise<SavedSkin>
    update(id: string, name?: string, variant?: SkinVariant): Promise<SavedSkin>
    remove(id: string): Promise<void>
    /** Wears a library skin on a Microsoft account; the skin it replaces is saved to the library first. */
    apply(accountId: string, id: string): Promise<PlayerProfile>
    /** A Java player's current skin, by name (Mojang's public API). */
    lookupPlayer(name: string): Promise<OnlineSkin>
    /** Any Java player's skin texture (UUID or name), to draw their head; null for a default skin or unknown player. */
    headOf(who: string): Promise<string | null>
    /** MineSkin's public gallery; an empty query lists the newest. */
    search(query: string, after?: string): Promise<OnlineSkinPage>
    saveOnline(skin: OnlineSkin): Promise<SavedSkin>
    /** A skin from a link (Minecraft's texture server or any https address) as a data: URL, for the skin editor. */
    fetchPng(url: string): Promise<string>
  }
  java: {
    list(): Promise<JavaInstall[]>
    browse(): Promise<string | null>
  }
  vr: {
    runtimes(): Promise<VrRuntimes>
    /** Adds the VR mod's Fabric build to a vanilla instance (its VR game starts with Fabric); which mod was added. */
    install(instanceId: string): Promise<string>
    /** The instance's mods (files that are on) that need Vivecraft: automatic VR then plays with Vivecraft. */
    needsVivecraft(instanceId: string): Promise<string[]>
  }
  /** Settings → Safety Mode's sandbox (game/sandbox). */
  safety: {
    status(): Promise<SafetyStatus>
    /** One Windows admin prompt: sandboxed games may reach this PC (localhost). */
    allowLoopback(): Promise<SafetyStatus>
    /** A folder picker; the new "Folders games can use" list, null when cancelled. */
    addFolder(): Promise<string[] | null>
    /** "Allow this folder" for one instance. */
    allowFolder(instanceId: string, folder: string): Promise<Instance>
  }
  /** Whether a controller is plugged in, asked of the system (game/gamepad.rs); null where it can't be asked. */
  gamepad: {
    connected(): Promise<boolean | null>
  }
  /** Discover → My projects: posting to ResinCraft Relay for Discover's ResinCraft source. */
  community: {
    mine(): Promise<CommunityMine>
    /** Makes a draft (no `id`) or changes one: kind (new only), title, summary, body (Markdown), categories. */
    save(p: { id?: string; kind?: CommunityKind; title: string; summary: string; body: string; categories: string[] }): Promise<CommunityProject>
    /** Sends a draft (or a rejected project, fixed) for review. */
    submit(id: string): Promise<{ ok: boolean }>
    delete(id: string): Promise<{ ok: boolean }>
    deleteVersion(id: string): Promise<{ ok: boolean }>
    /** A file from this PC as a new version: Minecraft versions and loaders as comma lists. */
    upload(projectId: string, path: string, version: string, mc: string, loaders: string, changelog: string): Promise<{ version: CommunityVersion }>
    /** One of the player's instances, packed as a .resinpack, as a modpack's new version. */
    uploadInstance(projectId: string, instanceId: string, version: string, changelog: string): Promise<{ version: CommunityVersion }>
    uploadIcon(projectId: string, path: string): Promise<{ icon: string }>
    /** The open-file dialog for a kind's file; null if cancelled. */
    pickFile(kind: CommunityKind): Promise<string | null>
    /** The open-file dialog for several files at once; empty if cancelled. */
    pickFiles(kind: CommunityKind): Promise<string[]>
    /** Reads a file's version, Minecraft versions and loaders, as Modrinth does on upload. */
    inspect(path: string, kind: CommunityKind): Promise<CommunityFileInfo>
    pickIcon(): Promise<string | null>
    /** The relay's address (https://…), for the admins' icons and file links. */
    base(): Promise<string>
  }
  content: {
    search(q: SearchQuery): Promise<SearchResult>
    versions(projectId: string, instanceId?: string): Promise<ProjectVersion[]>
    /** Description, gallery and links for Discover's details page. */
    details(projectId: string): Promise<ProjectDetails>
    /** A version's changelog and dependencies. */
    versionInfo(projectId: string, versionId: string): Promise<VersionInfo>
    /** The mods a modpack version includes, read from its manifest without downloading the pack. */
    packMods(projectId: string, versionId: string): Promise<PackMod[]>
    install(instanceId: string, projectId: string, kind: ContentKind, versionId?: string): Promise<void>
    /** Installs what a link points to (a Modrinth, CurseForge or GitHub page, or a .jar) into an instance. */
    installFromLink(instanceId: string, url: string, kind: ContentKind): Promise<void>
    /** Saves the instance's mods (or resource packs, or shaders) as a list file; null if the dialog was cancelled. */
    /** The one-click multi-core setup: what it would do for this instance; doing and undoing it return the same, afterwards. */
    multicorePlan(instanceId: string): Promise<MulticorePlan>
    multicoreApply(instanceId: string): Promise<MulticorePlan>
    multicoreUndo(instanceId: string): Promise<MulticorePlan>
    /** NVIDIA RTX Remix for Minecraft: this PC's cards and the newest release. */
    rtxRemixCheck(): Promise<RtxRemixCheck>
    /** Makes an empty Fabric 1.21.1 instance set up for RTX Remix; `rtxRemixInstall` fills it. */
    rtxRemixCreate(name: string): Promise<Instance>
    /** Puts RTX Remix, its materials pack and (by default) the showcase world into a Fabric 1.21.1 instance. Also
     *  finishes a setup that stopped, or moves the instance to the newest release. */
    rtxRemixInstall(instanceId: string, options?: RtxRemixOptions): Promise<Instance>
    /** A file picker for the player's own LabPBR pack (.zip); null if cancelled. */
    rtxPackPickOwn(): Promise<string | null>
    /** Whether an instance has RTX Remix and whether it's on. */
    rtxRemixState(instanceId: string): Promise<RtxRemixState>
    /** Turns RTX Remix (the renderer and its texture packs) on or off; nothing is removed. */
    rtxRemixSet(instanceId: string, on: boolean): Promise<RtxRemixState>
    /** The RTX look for any other version: what fits this instance and whether it's in. */
    rtxLookState(instanceId: string): Promise<RtxLookState>
    /** Sets up the RTX look: shader loader (Iris/Oculus), traced-light shader, PBR pack, tuned settings. */
    rtxLookInstall(instanceId: string, options?: RtxLookOptions): Promise<RtxLookState>
    rtxLookSet(instanceId: string, on: boolean): Promise<RtxLookState>
    exportList(instanceId: string, kind: ContentKind): Promise<string | null>
    /** Installs a list file (asks for it without `path`); null if the dialog was cancelled. */
    importList(instanceId: string, kind: ContentKind, path?: string): Promise<ListImport | null>
    /** Which picks are the same mod from two sites, and which the instance already has from another site. */
    duplicates(instanceId: string, picks: ModPick[]): Promise<DuplicateCheck>
    /** Installs picks in one task, each from its own site, after moving `replace` to the Recycle Bin. */
    installMany(instanceId: string, picks: ModPick[], replace?: ContentFileRef[]): Promise<InstallManyResult>
    /** Updates the loader to its newest version inside every one of `ranges` (`LoaderNeed.range`), then installs `picks`. */
    fitLoader(instanceId: string, ranges: string[][], picks: ModPick[]): Promise<LoaderFixed>
    /** Resin Boost: our own one-click set of mods, in groups ('speed' | 'looks' | 'handy'). */
    boostGroups(): Promise<BoostGroup[]>
    boostPlan(instanceId: string, groups: BoostGroup[]): Promise<BoostPlan>
    boostInstall(instanceId: string, groups: BoostGroup[]): Promise<InstallManyResult>
    /** Takes out what Boost added; the number of mods removed. */
    boostRemove(instanceId: string): Promise<number>
    list(instanceId: string, kind: ContentKind): Promise<ContentItem[]>
    toggle(instanceId: string, kind: ContentKind, filename: string): Promise<void>
    /** The other mod files to turn on (`on`) or off with these: what they need, or what needs them. */
    related(instanceId: string, filenames: string[], on: boolean): Promise<string[]>
    /** Mod settings: the instance's mods that have config files, and the config files no mod matched. */
    modConfigs(instanceId: string): Promise<ModConfigs>
    remove(instanceId: string, kind: ContentKind, filename: string): Promise<void>
    checkUpdates(instanceId: string): Promise<ContentItem[]>
    update(instanceId: string, filename: string): Promise<void>
    /** Updates several mods at once (every one with an update when `filenames` is left out): downloads side by side, one save. */
    updateMany(instanceId: string, filenames?: string[]): Promise<UpdateManyResult>
    changeVersion(instanceId: string, kind: ContentKind, filename: string, versionId: string): Promise<void>
    /**
     * Switches a modpack instance to another version of its pack (newer or older): the pack's files change, the
     * player's worlds, settings, own mods and changes stay. A cancellable task; a failure leaves the instance as it was.
     */
    switchPack(instanceId: string, versionId: string): Promise<PackSwitch>
    /** Puts a modpack instance's own files back as its current version has them. */
    reinstallPack(instanceId: string): Promise<PackSwitch>
    /** Newer modpack versions for installed packs and servers (cached for a few hours unless `force`). */
    packUpdates(force?: boolean): Promise<PackUpdates>
    /** The mod scanner: every instance's mods and this PC (Settings → Protection). */
    scanAll(): Promise<ScanAll>
    scanInstance(instanceId: string): Promise<ThreatReport>
    /** Scans these files of an instance ("mods/x.jar"), showing every finding (a mod's Scan menu item). */
    scanFiles(instanceId: string, files: string[]): Promise<ThreatReport>
    /** Moves reported files (instanceId "" for files on the PC) to quarantine, or keeps them for good. */
    quarantine(instanceId: string, files: string[]): Promise<void>
    allowFiles(instanceId: string, files: string[]): Promise<void>
    quarantined(): Promise<Quarantined[]>
    restoreQuarantined(id: string): Promise<void>
    deleteQuarantined(id: string): Promise<void>
    openQuarantine(): Promise<void>
    /** A Windows notification about a report while the launcher isn't in front; false when none was shown. */
    threatNotify(title: string, body: string): Promise<boolean>
    /** `library`: the game library to make it in (unset: the default one). */
    installModpack(projectId: string, versionId?: string, library?: string): Promise<InstalledPack>
    /** Downloads a map (CurseForge) into the instance's saves/ as a new world (a free folder name, never over one). */
    installWorld(instanceId: string, projectId: string, versionId?: string): Promise<WorldInfo>
    /** Opens a file picker for a .mrpack or CurseForge .zip; null if cancelled. */
    importModpack(library?: string): Promise<InstalledPack | null>
    importModpackFile(path: string, library?: string): Promise<InstalledPack>
    exportPreview(instanceId: string): Promise<ExportEntry[]>
    /** Asks where to save, then writes the pack; null if cancelled. */
    exportModpack(instanceId: string, options: ExportOptions): Promise<ExportResult | null>
    /** Asks for a folder to export several instances into; null if cancelled. */
    pickExportFolder(): Promise<string | null>
    /** Writes the pack into `folder` under its usual file name (never overwriting: "name (2).mrpack"). */
    exportModpackTo(instanceId: string, options: ExportOptions, folder: string): Promise<ExportResult>
  }
  notes: {
    get(instanceId: string): Promise<string>
    set(instanceId: string, text: string): Promise<void>
  }
  worlds: {
    list(instanceId: string): Promise<WorldInfo[]>
    rename(instanceId: string, folder: string, name: string): Promise<void>
    /** Zips the world into the instance's backups folder; returns the zip path. */
    backup(instanceId: string, folder: string): Promise<string>
    /** Moves the world to the Recycle Bin. */
    remove(instanceId: string, folder: string): Promise<void>
    openFolder(instanceId: string, folder: string): Promise<void>
    /** The most recently played worlds across every instance (Quick join), newest first. */
    recent(limit?: number): Promise<RecentWorld[]>
    /** Starts the game straight into this world (Minecraft 1.20+). `accountId`: play as that account. */
    play(instanceId: string, folder: string, accountId?: string): Promise<void>
    /** Moves the world to another instance (or copies it with `keep`); returns it as it is there. */
    transfer(instanceId: string, folder: string, toInstanceId: string, keep?: boolean): Promise<WorldInfo>
    /** Starts another instance straight into this world; the world goes back to its own instance when the game closes. */
    playIn(instanceId: string, folder: string, toInstanceId: string, accountId?: string): Promise<void>
    /** Imports a world from a .zip; opens a file picker when no path is given. Null if cancelled. */
    import(instanceId: string, zipPath?: string): Promise<WorldInfo | null>
    /** The instance's world backups (manual and auto), newest first. */
    backups(instanceId: string): Promise<BackupFile[]>
    /** Puts a backup back over its world (the current one goes to the Recycle Bin), or `asCopy` as a new world. */
    restore(instanceId: string, file: string, asCopy?: boolean): Promise<WorldInfo>
    deleteBackup(instanceId: string, file: string): Promise<void>
  }
  servers: {
    list(instanceId: string): Promise<ServerEntry[]>
    /** Replaces the whole server list, in this order. */
    save(instanceId: string, servers: ServerEntry[]): Promise<void>
    ping(address: string): Promise<ServerStatus>
  }
  quickjoin: {
    get(): Promise<QuickJoinData>
    /** Replaces groups and entries (`recent` is ignored; only joins change it). Returns what was stored. */
    save(data: QuickJoinData): Promise<QuickJoinData>
    /** Servers in every instance's in-game list. */
    saved(): Promise<QuickJoinSaved[]>
    clearRecent(): Promise<QuickJoinData>
    /** Starts the instance straight into the server (Bedrock: opens Minecraft with it) and remembers the join. */
    join(req: QuickJoinRequest): Promise<void>
  }
  friends: {
    state(): Promise<FriendsState>
    /** Starts sharing a world that's open to LAN; takes a few seconds (router, public address, relay). */
    invite(runId: string): Promise<FriendsState>
    /** Ends the code, disconnects friends and removes the router mapping. */
    stopInvite(): Promise<void>
    relayContinue(): Promise<void>
    /** Settings.friendsJoin changed: friends see Join for the invite that runs, or no longer do. */
    shareJoin(): Promise<void>
    /** Checks a code and opens the tunnel. */
    open(code: string): Promise<FriendsJoined>
    /** Starts the game into the open tunnel. */
    join(req: { instanceId: string; accountId?: string }): Promise<void>
    leave(): Promise<void>
    /** The world's mods next to the player's: `instanceId` to compare with one instance, `fresh` for a new one. */
    mods(req?: { instanceId?: string | null; fresh?: boolean }): Promise<FriendMods>
    /** Gets a copy of `instanceId` (or, without one, a new instance named `name`) ready with the host's mods. */
    prepare(req: { instanceId?: string | null; name: string; hostFiles: string[] }): Promise<FriendPrepared>
  }
  /** The Inbox page: one of the relay's `/api/inbox…` requests with the active account's relay session (mail.rs). */
  mail: {
    call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown>
  }
  /** Friends and chat (src-tauri chat.rs): the relay's /api/chat… and the launcher's own copy of the chats. */
  chat: {
    call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown>
    save(account: string, payload: { messages?: ChatMessage[]; cursor?: number; friends?: ChatFriends }): Promise<{ saved: number }>
    load(account: string): Promise<ChatLocal>
    older(account: string, conv: string, before: number, limit?: number): Promise<{ messages: ChatMessage[] }>
    info(): Promise<{ bytes: number; messages: number; accounts: number; path: string; prar: boolean }>
    /** Save dialog, then the file; null when cancelled. */
    export(): Promise<{ path: string; messages: number } | null>
    /** Open dialog, then adds what's missing; null when cancelled. */
    import(): Promise<{ added: number } | null>
    /** Files to send, picked on this PC. */
    pickFiles(): Promise<{ path: string; name: string; size: number; mime: string }[]>
    /** Files dragged onto a chat: the same, for each that can be sent (folders and empty files are left out). */
    describeFiles(paths: string[]): Promise<{ path: string; name: string; size: number; mime: string }[]>
    /** Uploads a file on this PC into a chat (through the relay to its drive). */
    upload(conv: string, path: string, kind: ChatFileKind, extra?: { w?: number; h?: number; duration?: number; mime?: string }): Promise<ChatFile>
    /** Uploads bytes the page has (base64): a pasted picture, a voice message, a profile picture, an emoji. */
    uploadBytes(conv: string, name: string, mime: string, kind: ChatFileKind, base64: string, extra?: { w?: number; h?: number; duration?: number }): Promise<ChatFile>
    /** A picture or voice message to show (kept on this PC after the first time). */
    fileData(id: string): Promise<{ mime: string; data: string }>
    /** The file on this PC (downloaded the first time), e.g. to put a mod into an instance. */
    fileLocal(id: string): Promise<string>
    /** Save dialog, then the file; null when cancelled. */
    fileSave(id: string, name: string): Promise<string | null>
    /** Admin → Drive: files to upload, one upload from a ticket (the stored id), one download from a ticket. */
    drivePick(): Promise<{ path: string; name: string; size: number; mime: string }[]>
    drivePut(path: string, ticket: string, mime: string): Promise<string>
    driveGet(ticket: string, name: string): Promise<string | null>
    /** A mod or modpack's share link: the relay's page for it (https://<relay>/mod/<id>), or resincraft://mod/<id>. */
    shareLink(projectId: string): Promise<string>
    /** Flashes the taskbar button when the window isn't in front. */
    attention(): Promise<boolean>
    /** A Windows pop-up (who, what); clicking it opens `conv` (on.chatOpen). False where there are none. */
    notify(title: string, body: string, conv: string): Promise<boolean>
  }
  screenshots: {
    list(instanceId: string): Promise<ScreenshotInfo[]>
    /** A small JPEG data URL for the grid. */
    thumbnail(instanceId: string, name: string): Promise<string>
    /** The full image as a data URL. */
    image(instanceId: string, name: string): Promise<string>
    copy(instanceId: string, name: string): Promise<void>
    show(instanceId: string, name: string): Promise<void>
    remove(instanceId: string, name: string): Promise<void>
    /** Makes the screenshot's middle square the instance icon (`iconUrl` becomes a data URL, see hasCustomIcon). */
    setIcon(instanceId: string, name: string): Promise<Instance>
  }
  server: {
    list(): Promise<ServerInfo[]>
    /**
     * Sets the server's picture from a PNG data URL (null removes it). The launcher shows it, and a Java server's
     * server-icon.png (64×64, read at start) shows it to players in their server list.
     */
    setIcon(id: string, dataUrl: string | null): Promise<ServerInfo>
    /** Switches a server made from a modpack to another version of the pack (its server files). Stop it first. */
    switchPack(id: string, versionId: string): Promise<PackSwitch>
    /** Installs the server software again; the world, mods, settings and player lists stay. */
    reinstall(id: string): Promise<void>
    /** Puts a modpack server's own files back as its current version has them. */
    reinstallPack(id: string): Promise<PackSwitch>
    /** The instance a server was made from, if any, and whether it changed since the last sync. */
    origin(id: string): Promise<ServerOrigin>
    /** What syncing from that instance would change, without changing anything. */
    syncPreview(id: string): Promise<SyncPreview>
    /** Syncs the server from its instance (a cancellable task). Stop it first. */
    syncFromInstance(id: string): Promise<SyncPreview>
    get(id: string): Promise<ServerInfo>
    /** Minecraft versions a type has its own list of (Paper, Leaf, Arclight… and Bedrock's server versions). */
    versions(type: ServerKind): Promise<string[]>
    /** Server software logos (SVG markup) by loader name, from Modrinth; empty when offline. */
    softwareIcons(): Promise<Record<string, string>>
    /** Builds to choose from for a type and version (Arclight: per mod loader); empty for the others. */
    builds(type: ServerKind, mcVersion: string): Promise<ServerBuild[]>
    create(data: NewServer): Promise<ServerCreated>
    update(id: string, patch: ServerPatch): Promise<ServerInfo>
    /** Moves the server folder to the Recycle Bin. */
    remove(id: string): Promise<void>
    openFolder(id: string, sub?: string): Promise<void>
    /** Writes eula.txt; only after the player ticked "I agree". */
    acceptEula(id: string): Promise<void>
    start(id: string): Promise<void>
    /** Sends `stop`; the server is killed if it hasn't exited after 90 s. */
    stop(id: string): Promise<void>
    kill(id: string): Promise<void>
    command(id: string, command: string): Promise<void>
    log(id: string): Promise<LogLine[]>
    /** The Java arguments the next start uses (after "java"). */
    /** CPU use while it runs and the folder's size, with the server's limits. */
    usage(id: string): Promise<ServerUsage>
    /** What this PC has for a new server (RAM, CPU cores, the servers drive's free and total space). */
    machine(): Promise<ServerMachine>
    launchArgs(id: string): Promise<string[]>
    /** The Java flags the server pack sets for itself (user_jvm_args.txt, variables.txt, its start script). */
    packFlags(id: string): Promise<string[]>
    /** Paper's built-in anti-xray (null on servers that don't have it). Applies on the next start. */
    antiXray(id: string): Promise<AntiXray | null>
    setAntiXray(id: string, value: AntiXray): Promise<void>
    /** Looks for the files the server still needs by hand now; the ones found are put in place. */
    downloadsCheck(id: string): Promise<{ found: string[]; remaining: PendingDownload[] }>
    /** Takes one file off that list (the host doesn't want it); the rest. */
    downloadsForget(id: string, fileName: string): Promise<PendingDownload[]>
    /** Whitelist requests waiting, the Discord bot's state and the web page's address. */
    requests(id: string): Promise<RequestsInfo>
    /** Puts the player on the whitelist (and tells them on Discord). */
    requestAccept(id: string, requestId: string): Promise<RequestsInfo>
    requestReject(id: string, requestId: string): Promise<RequestsInfo>
    /** Rejects and blocks whoever sent it (on the web page through the relay, on Discord that user). */
    requestBlock(id: string, requestId: string): Promise<RequestsInfo>
    /** Lets every blocked Discord user ask again. */
    requestUnblockAll(id: string): Promise<RequestsInfo>
    /** Lets one blocked player ask again. */
    requestUnblock(id: string, key: string): Promise<RequestsInfo>
    /** Saves the server's Discord bot token (kept sealed, never shown again); null removes it. */
    setBotToken(id: string, token: string | null): Promise<RequestsInfo>
    properties(id: string): Promise<PropEntry[]>
    setProperties(id: string, entries: PropEntry[]): Promise<void>
    playerList(id: string, kind: PlayerListKind): Promise<ServerListEntry[]>
    playerAdd(id: string, kind: PlayerListKind, name: string): Promise<void>
    playerRemove(id: string, kind: PlayerListKind, name: string): Promise<void>
    /** Zips the world into the server's backups folder; returns the zip path. */
    backup(id: string): Promise<string>
    /** The server's backups (manual and auto), newest first. */
    backups(id: string): Promise<BackupFile[]>
    /** While it's off: the current world to the Recycle Bin, the backup's world in its place. */
    restoreBackup(id: string, file: string): Promise<void>
    deleteBackup(id: string, file: string): Promise<void>
    /** The world to the Recycle Bin (after a backup), a new one on the next start. seed: null keeps it, '' random. */
    regenerateWorld(id: string, opts: { backup: boolean; seed: string | null }): Promise<number>
    /** Settings → Anti-cheat: Grim, for plugin servers. */
    /** The one-click multi-core setup on a server (the same plan as `content.multicorePlan`, plus Folia). */
    multicorePlan(id: string): Promise<ServerMulticorePlan>
    multicoreApply(id: string): Promise<ServerMulticorePlan>
    multicoreUndo(id: string): Promise<ServerMulticorePlan>
    /** Changes a plugin server's software to Folia, after a world backup. `confirmed` is the player's answer to the warning. */
    moveToFolia(id: string, confirmed: boolean): Promise<ServerMulticorePlan>
    undoFolia(id: string): Promise<ServerMulticorePlan>
    /** Settings → VR players: Resin VR (else Vivecraft) on a mod server, Vivecraft Spigot Extension on a plugin server. */
    vr(id: string): Promise<{ supported: boolean; installed: boolean; enabled: boolean }>
    setVr(id: string, on: boolean): Promise<{ supported: boolean; installed: boolean; enabled: boolean }>
    antiCheat(id: string): Promise<{ supported: boolean; installed: boolean; enabled: boolean }>
    setAntiCheat(id: string, on: boolean): Promise<{ supported: boolean; installed: boolean; enabled: boolean }>
    /** Settings → Server list: this server in the public list (off by default). */
    listing(id: string): Promise<ServerListing>
    setListing(id: string, req: { enabled: boolean; info: ListingInfo }): Promise<ServerListing>
    /** Discover → Servers. */
    browseList(query: ServerListQuery): Promise<ServerListPage>
    listModpacks(): Promise<{ modpacks: ServerListModpack[] }>
    /** Recent owner announcements of listed servers at these addresses, newest first. */
    listAnnouncements(addresses: string[]): Promise<{ announcements: ServerAnnouncement[] }>
    /** Settings → Server list → Client pack. */
    clientPack(id: string): Promise<ClientPackInfo>
    clientPackChoices(instanceId: string): Promise<ClientPackChoices>
    /** Publishes the instance's mods (and the picked resource packs and shaders) as a pack plan. */
    publishClientPack(id: string, instanceId: string, opts?: { resourcepacks: string[]; shaderpacks: string[] }): Promise<ListingPack>
    removeClientPack(id: string): Promise<void>
    /** Discover → Servers → Install & join: the instance made from (or already made from) a listing's pack. */
    installListingPack(req: { id: string; url: string; sha256: string; format?: number }): Promise<string>
    /** Settings → Client pack → "Players must use my pack": saved with the listing (sent to the relay while listed). */
    setPackRequired(id: string, on: boolean): Promise<ServerListing>
    /** The Admin page: whether the active account is one of the relay's admins, and unlocked this session. */
    adminStatus(): Promise<AdminStatus>
    /** Password and/or the 2FA code; `remember` keeps this PC unlocked. Status `needCode`: ask for the code. */
    adminUnlock(req: { password?: string; code?: string; remember: boolean }): Promise<AdminStatus>
    /** `forget`: also forget this PC (the next unlock asks again). */
    adminLock(forget?: boolean): Promise<void>
    /** One admin request (the relay dashboard's JSON API: GET /api/listings, POST /api/listings/…). */
    adminCall(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown>
    /** Admin → Dev: picks a Dev build's update file on this PC (null if cancelled). */
    devPickBuild(): Promise<DevBuildFile | null>
    /** Admin → Dev: uploads it to the relay's Dev channel, with the .sig next to it. */
    devUpload(req: { path: string; version: string; target: string; notes?: string; developer?: boolean; lane?: 'dev' | 'test' }): Promise<unknown>
    /** Admin → Dev for the relay's developers: the same /api/devs routes with the relay session, no unlock. */
    devCall(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown>
    submitListing(req: { address: string; info: ListingInfo }): Promise<ListingStatus>
    myListings(): Promise<MyListing[]>
    removeListing(id: string): Promise<ListingStatus>
    likeListing(id: string, on: boolean): Promise<{ likes: number; liked: boolean }>
    reportListing(id: string, reason: string): Promise<void>
    /** A whitelist request to a ResinCraft server, signed with the active Microsoft account. */
    askToJoin(id: string, title?: string): Promise<AskJoinOutcome>
    /** Where this PC's whitelist requests from the list stand (listing id → state); also checks the relay soon. */
    joinStates(): Promise<Record<string, JoinState>>
    // The add-on calls take an optional last `area` for hybrid servers (Arclight): 'plugins' (default) or 'mods'.
    addonSources(id: string, area?: AddonArea): Promise<AddonSource[]>
    /** BuiltByBit: whether the player is signed in. */
    bbbStatus(): Promise<BuiltByBitStatus>
    /** Opens BuiltByBit's sign-in in a window; resolves once the player has signed in. */
    bbbSignIn(): Promise<BuiltByBitStatus>
    bbbSignOut(): Promise<BuiltByBitStatus>
    /** Signs in with the player's own Private API token (kept encrypted on this PC). */
    bbbSetToken(token: string): Promise<BuiltByBitStatus>
    addons(id: string, area?: AddonArea): Promise<ServerAddon[]>
    addonSearch(id: string, query: string, source: AddonSource, offset?: number, area?: AddonArea): Promise<ServerAddonResult>
    /** Every version of an installed project, newest first, marked compatible or not. */
    addonVersions(id: string, projectId: string, area?: AddonArea): Promise<ServerAddonVersion[]>
    /** Switches a jar to another version (keeping it enabled/disabled). True = queued until the server stops. */
    addonChangeVersion(id: string, filename: string, versionId: string, area?: AddonArea): Promise<boolean>
    /** Switches several jars at once: downloads side by side, then every swap together (queued while the server runs). */
    addonUpdateMany(id: string, list: { filename: string; versionId: string }[], area?: AddonArea): Promise<AddonUpdateManyResult>
    /** The installed list with `update` set where a newer compatible version exists. */
    addonCheckUpdates(id: string, area?: AddonArea): Promise<ServerAddon[]>
    /** Drops a change queued for when the server stops. */
    addonCancelPending(id: string, filename: string, area?: AddonArea): Promise<void>
    addonInstall(id: string, projectId: string, versionId?: string, area?: AddonArea): Promise<void>
    addonToggle(id: string, filename: string, area?: AddonArea): Promise<void>
    addonRemove(id: string, filename: string, area?: AddonArea): Promise<void>
    /** Installs what a link points to: a project page on a source (Modrinth, CurseForge, dev.bukkit.org, Hangar,
     * SpigotMC, GitHub), with its version when the link names one, or a .jar from anywhere. */
    addonFromLink(id: string, url: string, area?: AddonArea): Promise<void>
    /**
     * Paid plugins: opens `url` in a ResinCraft window where the player signs in to the site and presses Download;
     * that download is installed (or replaces `replace`). Resolves when it's in, rejects if the window is closed.
     */
    addonFromSite(
      id: string,
      url: string,
      options?: { replace?: string; projectId?: string; title?: string },
      area?: AddonArea
    ): Promise<SiteDownloadResult>
    /** Whether Bedrock players can join this Java server (Geyser + Floodgate installed). */
    bedrockJoin(id: string): Promise<BedrockJoin>
    /** Installs (true) or removes (false) Geyser and Floodgate. */
    setBedrockJoin(id: string, on: boolean): Promise<BedrockJoin>
    network(): Promise<{ lanIp: string | null }>
    /** ResinCraft Relay for this server: whether it's available, the account it uses and the name. */
    relayInfo(id: string): Promise<RelayInfo>
    /** Asks the relay whether a name is free (or already this account's). */
    relayCheck(id: string, name: string): Promise<RelayNameCheck>
    /** Reserves a name for the server (freeing its old one) and saves it. */
    relayName(id: string, name: string): Promise<ServerInfo>
    /** Every name reserved with the signed-in Microsoft accounts. */
    /** Asks the relay's admin to look at this server's hidden listing again. */
    appealListing(id: string, message: string): Promise<unknown>
    relayNames(): Promise<RelayNames>
    /** Every signed-in Microsoft account's ResinCraft Relay plan, and what the relay sells. */
    relayPlans(): Promise<RelayPlans>
    /** Starts buying a product for an account: what the payment form needs. */
    relayPlanBuy(account: string, product: string, yearly: boolean, promo?: string | null): Promise<PayStep>
    /** Buys a cart (one subscription with every item, one period for all). */
    relayPlanCart(account: string, items: string[], yearly: boolean, promo?: string | null, renew?: boolean, renewOf?: string | null): Promise<PayStep>
    /** Pays with a TrueMoney angpao link. */
    relayPlanAngpao(account: string, items: string[], yearly: boolean, link: string, promo?: string | null, renewOf?: string | null): Promise<PlanInfo>
    /** The order the account's names keep ResinCraft Relay in. */
    relayPlanPriority(account: string, names: string[]): Promise<PlanInfo>
    /** What a cart costs, with the promo code's discount on each item. */
    relayPlanQuote(account: string, items: string[], yearly: boolean, promo?: string | null, renewOf?: string | null): Promise<PlanQuote>
    /** Redeems a gift code for an account. */
    relayPlanRedeem(account: string, code: string): Promise<PlanInfo>
    /** Moves a subscription to another product or period (prorated). */
    relayPlanChange(account: string, sub: string, product: string, yearly: boolean): Promise<PayStep>
    /** Cancels a subscription at the end of its period, or (resume) keeps it. */
    relayPlanCancel(account: string, sub: string, resume: boolean): Promise<PlanInfo>
    /** A subscription's open invoice, for the payment form. */
    relayPlanPay(account: string, sub: string): Promise<PayStep>
    /** Reads a subscription again after paying. */
    relayPlanRefresh(account: string, sub: string): Promise<PlanInfo>
    /** Moves one of `account`'s purchases to `to`, another Microsoft account signed in here (only while `moves`). */
    relayPlanMove(account: string, sub: string, to: string): Promise<PlanInfo>
    /** The account's Resin Credit (only while its plan says `wallet`); `before`: older ledger entries than that id. */
    relayWallet(account: string, before?: number | null): Promise<WalletInfo>
    /** Buys Resin Credit: card or PromptPay answer with the payment form's step, a TrueMoney angpao with the wallet. */
    relayWalletTopup(account: string, amount: number, method: string, link?: string | null): Promise<WalletTopup>
    /** Reads a card or PromptPay top-up again after paying (credited once). */
    relayWalletRefresh(account: string, id: string): Promise<WalletInfo>
    /** Pays for a cart (one month or year) or a one-time purchase's renewal with Resin Credit. */
    relayWalletPay(account: string, items: string[], yearly: boolean, promo?: string | null, renewOf?: string | null): Promise<PlanInfo>
    /** Frees a reserved name. */
    relayRevoke(account: string, name: string): Promise<void>
    /** Changes a reserved name, for the servers here that use it too. */
    relayRename(account: string, name: string, newName: string): Promise<void>
    /** Moves a reserved name to another signed-in account `to`, with the servers here that use it. It's freed and reserved
     * again (no hand-over on the relay), so its Find servers listing and own domain are added again from that account.
     * Not names the admin gave, names on FreeMcHosting servers, or names online now. */
    relayMoveName(account: string, name: string, to: string): Promise<void>
    /** Moves a server on this PC to another signed-in account `to` (its relay plan), with its ResinCraft name. Stopped only. */
    moveAccount(id: string, to: string): Promise<void>
    /** Asks the relay's admin for `wanted` names in all. */
    relayRequestNames(account: string, wanted: number, reason: string): Promise<void>
    /** Another full relay session before the current one ends (same as typing `continue` in the console). */
    relayContinue(id: string): Promise<void>
    /** More relay data for this month (once little is left); resolves with the bytes added. */
    relayTopUp(id: string): Promise<number>
    /** Shares the server again after its relay session ended. */
    relayRestart(id: string): Promise<void>
    /** The server's own domain: records for its current route and the last DNS check. */
    domain(id: string): Promise<DomainInfo>
    /** Checks the domain against a public DNS resolver now. */
    checkDns(id: string): Promise<DomainInfo>
    /** Saves (or with null, removes) the Cloudflare API token for automatic DNS updates. */
    setDnsToken(id: string, token: string | null): Promise<DomainInfo>
    /** Launches an instance and joins this server (quick play on 1.20+, --server before). Bedrock servers open
     * Minecraft (Bedrock) with the server added to its list; no instance needed. */
    play(id: string, instanceId?: string): Promise<void>
  }
  /** The file manager. Every path is relative to the root, `/`-separated; "" is the root itself. */
  files: {
    list(root: FileRoot, dir: string): Promise<FileEntry[]>
    readText(root: FileRoot, path: string): Promise<TextFile>
    /** Saves atomically. `expectModified` makes it fail if the file changed on disk since it was opened. */
    writeText(root: FileRoot, path: string, text: string, options?: WriteTextOptions): Promise<FileEntry>
    mkdir(root: FileRoot, path: string): Promise<FileEntry>
    rename(root: FileRoot, path: string, newName: string): Promise<FileEntry>
    /** Moves entries into the folder `dest`; returns their new paths. Never overwrites. */
    move(root: FileRoot, paths: string[], dest: string): Promise<string[]>
    /** Copies entries into `dest` (a taken name gets " (2)"); returns the new paths. */
    copy(root: FileRoot, paths: string[], dest: string): Promise<string[]>
    /** Copies files from elsewhere on the computer (absolute paths, e.g. dropped on the window) into `dest`. */
    import(root: FileRoot, dest: string, sources: string[]): Promise<string[]>
    /** One piece (base64, at most 2 MiB) of a file sent as bytes, in order from offset 0 (the web console has no paths).
     * The `last` piece names the file (a free name in `dest`) and returns its path; the others return null. */
    upload(root: FileRoot, dest: string, name: string, offset: number, data: string, last: boolean): Promise<string | null>
    /** Moves entries to the Recycle Bin. */
    trash(root: FileRoot, paths: string[]): Promise<void>
    /** Opens a folder in Explorer / Finder, or shows a file selected in its folder. */
    reveal(root: FileRoot, path: string): Promise<void>
  }
  /** Move from another launcher: find and copy other launchers' instances and server folders. */
  migrate: MigrateApi
  /** Shared instances kept the same between friends, with roles (src-tauri/src/sharing). */
  sharedInst: SharedInstApi
  /** Files of a shared instance only some roles or players get (sharing/locks.rs). */
  shareLocks: ShareLocksApi
  /** Share links for shared instances: a share code as a link, and its chat card (sharing/links.rs). */
  shareLinks: ShareLinksApi
  /** Crash reports to a shared instance's or a pack server's owner (sharing/ownerreports.rs). */
  ownerReports: OwnerReportsApi
  /** Custom capes on ResinCraft Relay for Accounts → Manage → Cape (player/capes.rs). */
  capes: CapesApi
  /** The tray menu's recent games (tray.rs). */
  tray: TrayApi
  /** A shared instance's server page, news, the public instances list and owner tools (sharing/page.rs). */
  sharePage: SharePageApi
  /** FreeMcHosting servers (fmch/), behind Settings' fmch switch. Errors are `fmch:<code>` (see FmchErrorCode). */
  fmch: FmchApi
  /** ResinCraft Client: Resin HUD and Resin Tweaks for every game, and their settings (src-tauri/src/client). */
  client: ClientApi
  /** Streamers' Twitch and YouTube chat and alerts over the game and in OBS (src-tauri/src/stream). */
  stream: StreamApi
  /** Clips (beta): the replay buffer while a game runs and the clips folder (src-tauri/src/clips). */
  clips: ClipsApi
  /** The in-game mod store: a launcher window over the running game, opened with Settings' hotkey (overlay.rs). */
  overlay: {
    /** The game the store is open for; null when it's closed. */
    state(): Promise<OverlayTarget | null>
    /** Closes the store; the game gets its focus back. */
    close(): Promise<void>
    /** The store was opened (again) over a game. */
    opened(cb: (t: OverlayTarget) => void): () => void
  }
  on: {
    task(cb: (t: TaskInfo) => void): () => void
    game(cb: (e: GameEvent) => void): () => void
    friends(cb: (s: FriendsState) => void): () => void
    log(cb: (e: LogEvent) => void): () => void
    login(cb: (e: LoginEvent) => void): () => void
    server(cb: (e: ServerEvent) => void): () => void
    serverLog(cb: (e: ServerLogEvent) => void): () => void
    serverRequests(cb: (e: ServerRequestsEvent) => void): () => void
    /** A listed server's host accepted or rejected this player's whitelist request. */
    joinAnswered(cb: (e: JoinAnsweredEvent) => void): () => void
    joinStates(cb: (e: Record<string, JoinState>) => void): () => void
    gameCrash(cb: (e: GameCrashEvent) => void): () => void
    /** A running game's mods folder changed (or changed back), or the player moved while it was changed (rejoin.rs). */
    gameRestart(cb: (e: RestartState) => void): () => void
    /** Live mods (beta): these files changed in a running game without a restart (game/livemods.rs). */
    liveMods(cb: (e: LiveModsEvent) => void): () => void
    /** Live mods (beta): a mod added live threw in the game, so it was taken out and turned off. */
    liveModFailed(cb: (e: LiveModFailedEvent) => void): () => void
    /** Mods another mod needs were added on their own, or couldn't be found (content/autodeps.rs). */
    modDeps(cb: (e: ModDepsEvent) => void): () => void
    /** The mod scanner found something (after an install, at a launch, or fractureiser's files on this PC). */
    threats(cb: (e: ThreatReport) => void): () => void
    sandboxBlocked(cb: (e: SandboxBlocked) => void): () => void
    sandboxSkipped(cb: (e: SandboxSkipped) => void): () => void
    /** The game's own window has appeared (Windows only; game/window.rs): the launch screen folds away. */
    gameWindow(cb: (e: { instanceId: string; runId: string }) => void): () => void
    update(cb: (s: UpdateStatus) => void): () => void
    /** A list changed on disk (an install made an entry, or one went): fetch it again. */
    listChanged(cb: (what: 'instances' | 'servers' | 'client') => void): () => void
    remote(cb: (s: RemoteStatus) => void): () => void
    /** The web console changed something (started a server, made one…). */
    remoteAction(cb: (e: { method: string; serverId?: string; by?: string | null }) => void): () => void
    /** A live update from the other PC that's open. */
    remoteViewPush(cb: (e: RemoteViewPush) => void): () => void
    /** The other PC that's open went offline or stopped sharing. */
    remoteViewGone(cb: (e: { device: number }) => void): () => void
    /** Windows asked the running ResinCraft to open a file (a theme, backup or modpack double-clicked). */
    openFile(cb: (e: { path: string }) => void): () => void
    /** A resincraft:// link opened while ResinCraft runs. */
    openLink(cb: (e: { url: string }) => void): () => void
    /** The launcher went over its memory budget while in use (webview.rs): empty the caches that can be read again. */
    memoryTrim(cb: () => void): () => void
    /** A chat's Windows pop-up was clicked: open that chat. */
    chatOpen(cb: (e: { conv: string }) => void): () => void
    /** The shared window closed. */
    screenShare(cb: (e: { ended: boolean }) => void): () => void
    /** 20 ms of the shared window's or screen's sound: 48 kHz stereo float, base64. */
    screenAudio(cb: (pcm: string) => void): () => void
  }
}

// ---------- Shared instances (src-tauri/src/sharing, relay instshare.rs) ----------

/** What a role may do: content (mods, packs = resource packs and shaders, configs, version = Minecraft and loader,
 * worlds), members (invite, kick, roles = change roles and make custom ones), crash reports (reports) and the share's
 * own page (page = its server page and pictures, news = post, edit and delete news). */
export type SharedPerm = 'mods' | 'packs' | 'configs' | 'version' | 'worlds' | 'invite' | 'kick' | 'roles' | 'reports' | 'page' | 'news'
/** "owner", "editor", "viewer" or a custom role's id (`c-…`). */
export type SharedRole = string
export interface SharedCustomRole {
  id: string
  name: string
  perms: SharedPerm[]
}
/** A shared copy on this PC. */
export interface SharedLink {
  instanceId: string
  share: string
  name: string
  role: SharedRole
  /** The revision this copy has. */
  rev: number
  /** A newer revision waits for the game to close. */
  pending: boolean
  /** This account is no longer in the share. */
  removed: boolean
  /** Files the last update put aside (changed here and in the shared copy). */
  conflicts: string[]
  /** Live sync of this copy's own changes (null until first looked at). */
  sync?: SharedSync | null
  /** The owner's choice for this copy when this account is out of the share: kept as a normal instance, or removed. */
  onLeave: SharedOnLeave
  /** Out of the share, and this copy is deleted once the game closes. */
  removing: boolean
}
/** What happens to a member's copy when they leave, are removed or the share is deleted (the owner picks). */
export type SharedOnLeave = 'keep' | 'remove'
/** A copy deleted because its owner chose so: shown once (the next start too, if the launcher wasn't open). */
export interface SharedRemovedCopy {
  instance: string
  share: string
  why: 'left' | 'kicked' | 'deleted' | string
  /** Unix seconds. */
  at: number
  /** The folder its own worlds, screenshots and settings went to (null: it had none). */
  kept: string | null
  keptItems: string[]
  /** Checked to be in the Recycle Bin. */
  recycled: boolean
  /** Not deleted (a removable disk with no Recycle Bin, or an error): it stays as a normal instance. */
  stayed: boolean
  error: string | null
}
/** Live sync: this copy's own changes go to everyone on their own, no Publish button. */
export interface SharedSync {
  /** `waiting`: the game runs, they go once it closes; `viewer`: this role changes nothing, its changes stay here. */
  state: 'synced' | 'syncing' | 'waiting' | 'error' | 'viewer'
  /** Being sent, by kind (while `syncing`). */
  mods: number
  packs: number
  other: number
  error?: string
  /** Unix seconds. */
  at: number
  /** The last change that came in from someone else. */
  last?: SharedSyncChange
  /** Changes that came in while the game runs: they land when it closes. */
  restart?: number
}
/** A change that landed on this copy: who made it (their name, "" when unknown) and up to three of its files. */
export interface SharedSyncChange {
  by: string
  paths: string[]
  count: number
  /** Unix seconds. */
  at: number
}
/** A change landed on a copy (configs at once also while the game runs; `restart`: what waits for it to close). */
export interface SharedApplied {
  instanceId: string
  instance: string
  change: SharedSyncChange
  restart: number
}
export interface SharedMember {
  uuid: string
  name: string
  role: SharedRole
  roleName: string
  joined: number
  online: boolean
}
export interface SharedPendingInvite {
  uuid: string
  name: string
  role: SharedRole
  roleName: string
  by: string
  at: number
}
/** One published change: who, when, and how many files. */
export interface SharedRevision {
  rev: number
  by: string
  byName: string
  at: number
  note: string
  added: number
  removed: number
  changed: number
  /** The Minecraft version or loader changed. */
  base: boolean
}
export interface SharedEvent {
  at: number
  by: string
  byName: string
  kind: 'created' | 'invited' | 'joined' | 'declined' | 'kicked' | 'left' | 'role' | 'roles' | 'transferred' | 'renamed' | 'code' | 'settings'
  target: string
  targetName: string
  detail: string
}
export interface SharedDetails {
  id: string
  name: string
  owner: string
  ownerName: string
  rev: number
  role: SharedRole
  roleName: string
  perms: SharedPerm[]
  roles: SharedCustomRole[]
  members: SharedMember[]
  invites: SharedPendingInvite[]
  revisions: SharedRevision[]
  events: SharedEvent[]
  /** The share code (`S-ABCD-EF23`), for those who may invite; anyone who has it joins as `codeRole`. */
  code?: string | null
  codeRole?: SharedRole | null
  codeRoleName?: string | null
  /** The owner's choice for members' copies when they're out (relays from before: missing, which means keep). */
  onLeave?: SharedOnLeave
}
export type SharedCategory = 'mods' | 'resourcepacks' | 'shaders' | 'configs' | 'worlds'
export interface SharedFileChange {
  path: string
  kind: 'added' | 'removed' | 'changed'
  category: SharedCategory
  title: string
  from?: string
  to?: string
}
export interface SharedDiff {
  files: SharedFileChange[]
  /** "1.21.1 fabric 0.16.5" → "1.21.4 fabric 0.16.10". */
  base?: { from: string; to: string }
}
export interface SharedWorld {
  name: string
  /** In the shared copy. */
  shared: boolean
  /** Picked here to share with the next publish. */
  picked: boolean
  /** Shared, and played here since: picking it again sends this copy's progress. */
  changed: boolean
}
export interface SharedInfo {
  link: SharedLink
  /** Null when the relay couldn't be asked (see `error`). */
  share: SharedDetails | null
  error: string | null
  /** This copy's own changes against the shared copy. */
  local: SharedDiff
  /** The paths of `local` that live sync doesn't send (the role may not make them): they stay on this PC. */
  kept: string[]
  /** The shared copy has a newer revision. */
  behind: boolean
  remoteRev: number
  running: boolean
  worlds: SharedWorld[]
  /** The shared copy's game ("1.21.1 fabric 0.16.5"). */
  base: string
  files: number
}
export interface SharedPulled {
  rev: number
  changes: SharedDiff
  conflicts: string[]
  localOnly: string[]
  deferred: boolean
}
export interface SharedListEntry {
  id: string
  name: string
  owner: string
  ownerName: string
  rev: number
  mc: string
  loader: string
  role: SharedRole
  roleName: string
  perms: SharedPerm[]
  members: number
  /** Unix seconds (older relays leave them out). */
  created?: number
  updated?: number
  /** The owner's choice for members' copies when they're out (older relays leave it out: keep). */
  onLeave?: SharedOnLeave
}
export interface SharedInvite {
  id: string
  name: string
  role: SharedRole
  roleName: string
  by: string
  byName: string
  at: number
  mc: string
  loader: string
  rev: number
}
export interface SharedList {
  me: string
  shares: SharedListEntry[]
  invites: SharedInvite[]
  links: SharedLink[]
}
export interface SharedInstApi {
  /** The shares this account is in and its invites (from the relay), with the copies on this PC. */
  list(): Promise<SharedList>
  /** The shared copies on this PC (for the library). */
  links(): Promise<SharedLink[]>
  /** The Share tab: the share, this copy's own changes, and its worlds. */
  info(instanceId: string): Promise<SharedInfo>
  /** Turns an instance into a shared one owned by this account, and publishes all of it. */
  create(instanceId: string, name?: string): Promise<SharedLink>
  /** Accepts (a new instance with the shared copy) or declines an invite. */
  respond(shareId: string, accept: boolean): Promise<Instance | null>
  /** Publishes the picked local changes (paths from `info().local`), and the game version when `withVersion`. */
  publish(instanceId: string, paths: string[], withVersion: boolean, note: string): Promise<{ rev: number; changes: SharedDiff }>
  /** Brings the copy up to the newest shared state. */
  pull(instanceId: string): Promise<SharedPulled>
  /** Puts the shared files back over this copy's own changes (all, or these paths); this copy's go aside. */
  reset(instanceId: string, paths?: string[] | null): Promise<SharedPulled>
  /** What a revision changed. */
  revision(instanceId: string, rev: number): Promise<SharedDiff>
  /** Picks a world to share with the next publish (or takes back the pick). */
  pickWorld(instanceId: string, world: string, on: boolean): Promise<void>
  /** `who`: a friend's UUID or name, or anyone's friend code. */
  invite(instanceId: string, who: string, role: SharedRole): Promise<unknown>
  /** Turns the share code on (a new one with `reset`; `role` for who joins with it) or off. */
  shareCode(instanceId: string, on: boolean, role?: SharedRole, reset?: boolean): Promise<{ code: string | null; role?: SharedRole; roleName?: string }>
  /** Joins a share by its share code: the new copy (or the one this PC already has). */
  joinCode(code: string): Promise<Instance>
  uninvite(instanceId: string, uuid: string): Promise<unknown>
  kick(instanceId: string, uuid: string): Promise<unknown>
  setRole(instanceId: string, uuid: string, role: SharedRole): Promise<unknown>
  saveRoles(instanceId: string, roles: SharedCustomRole[]): Promise<unknown>
  transfer(instanceId: string, uuid: string): Promise<unknown>
  rename(instanceId: string, name: string): Promise<unknown>
  /** Leaves the share; the copy stays as an ordinary instance. */
  leave(instanceId: string): Promise<void>
  /** The owner deletes the share for everyone; the copies stay as ordinary instances. */
  delete(instanceId: string): Promise<void>
  /** Forgets the share here (after being removed from it). */
  unlink(instanceId: string): Promise<void>
  /** The Share manager: the copy of a share this PC has, or a new one downloaded (an owner's comes back owned). */
  download(shareId: string): Promise<Instance>
  /** Ties an instance that isn't shared to a share this account is in, in place of making a second share. */
  relink(instanceId: string, shareId: string): Promise<SharedLink>
  /** The Share manager: the owner deletes a share for everyone, by its id (copies stay as ordinary instances). */
  deleteShare(shareId: string): Promise<void>
  /** The Share manager: leaves a share by its id. */
  leaveShare(shareId: string): Promise<void>
  openConflicts(instanceId: string): Promise<void>
  /** Live sync: look at this copy now (after an error, say) instead of on the next round. */
  syncNow(instanceId: string): Promise<void>
  /** Live sync's state of a copy changed. */
  syncChanged(cb: (e: { instanceId: string; sync: SharedSync }) => void): () => void
  /** The owner: what happens to members' copies when they leave, are removed or the share is deleted. */
  setOnLeave(instanceId: string, value: SharedOnLeave): Promise<unknown>
  /** Copies deleted since last asked (each is returned once). */
  removedCopies(): Promise<SharedRemovedCopy[]>
  /** A copy was deleted just now. */
  copyRemoved(cb: (n: SharedRemovedCopy) => void): () => void
  /** Someone else's change landed on a copy here. */
  changesApplied(cb: (e: SharedApplied) => void): () => void
  /** Opens the folder a removed copy's own files went to. */
  openKept(path: string): Promise<void>
  /** The chat sync's `shares`: copies behind it update now. Returns the instances that updated. */
  onRelay(revs: Record<string, number>): Promise<string[]>
  /** A shared copy changed (updated, published, its share changed). */
  changed(cb: (e: { instanceId: string }) => void): () => void
}

// ---------- A shared instance's server page, news and public listing (src-tauri/src/sharing/page.rs) ----------

export type SharePageButtonKind = 'discord' | 'website' | 'tiktok' | 'youtube' | 'store' | 'other'
export interface SharePageButton {
  label: string
  /** http or https only (the relay refuses anything else, and the page opens nothing else). */
  url: string
  kind: SharePageButtonKind
}
export interface SharePageGalleryItem {
  /** The relay's image id. */
  img: string
  caption: string
  /** Its address (from the engine). */
  url?: string | null
}
/** A server page as the owner keeps it. */
export interface SharePageFields {
  title: string
  short: string
  /** Markdown. */
  long: string
  banner: string | null
  icon: string | null
  gallery: SharePageGalleryItem[]
  buttons: SharePageButton[]
  /** "", "host" or "host:port": Play joins it. */
  server: string
}
export interface SharePageData extends SharePageFields {
  /** `long` as the relay's sanitized HTML (shown through SafeHtml). */
  longHtml: string
  /** Unix seconds. */
  updated: number
  bannerUrl?: string | null
  iconUrl?: string | null
}
export interface ShareNewsPost {
  id: string
  title: string
  /** Markdown. */
  body: string
  /** `body` as the relay's sanitized HTML. */
  bodyHtml: string
  image: string | null
  imageUrl?: string | null
  /** Unix seconds. */
  at: number
  edited: number | null
  by: string
  byName: string
}
/** The categories a public instance can be in (the relay's keys). */
export const SHARE_CATEGORIES = ['survival', 'creative', 'modded', 'pvp', 'rpg', 'skyblock', 'minigames', 'tech', 'magic', 'adventure', 'building', 'other'] as const
export type ShareCategory = (typeof SHARE_CATEGORIES)[number]
export type ShareReportReason = 'spam' | 'abuse' | 'scam' | 'nsfw' | 'other'
/** A share's public listing (only its owner changes it). */
export interface SharePublicSettings {
  listed: boolean
  joinable: boolean
  joinRole: SharedRole
  joinRoleName?: string
  category: ShareCategory
  tags: string[]
  blurb: string
  /** An admin hid it from the list (with a note). Members only. */
  hidden?: boolean
  hiddenNote?: string
}
export interface SharePageAnswer {
  id: string
  name: string
  mc: string
  loader: string
  members: number
  ownerName: string
  rev: number
  /** False for someone looking at a public share they aren't in. */
  member: boolean
  role: SharedRole | null
  roleName: string | null
  can: { page: boolean; news: boolean; public: boolean }
  page: SharePageData
  /** Newest first. */
  news: ShareNewsPost[]
  public: SharePublicSettings
  /** Bumps with every page or news change (the chat sync's `sharePages[id].v`). */
  ver: number
  img: string
  /** The absolute address the share's image ids go after. */
  imgBase: string
}
export interface SharePublicItem {
  id: string
  name: string
  title: string
  short: string
  blurb: string
  category: ShareCategory
  tags: string[]
  mc: string
  loader: string
  members: number
  icon: string | null
  banner: string | null
  iconUrl?: string | null
  bannerUrl?: string | null
  img: string
  server: string
  joinable: boolean
  member: boolean
  ownerName: string
  updated: number
}
export interface SharePublicList {
  items: SharePublicItem[]
  total: number
  categories: string[]
}
export type SharePublicSort = 'members' | 'new' | 'updated'
export interface ShareImageUpload {
  img: string
  mime: string
  width: number
  height: number
  size: number
  url: string | null
}
export interface SharePackImport {
  rev: number
  added: number
  removed: number
  changed: number
  refs: number
  blobs: number
  skipped: { path: string; why: string }[]
  pack: { name: string; version: string }
  mc: string
  loader: string
  loaderVersion: string
}
/** The chat sync's `sharePages`: each share's page version and its newest news post (unix seconds, 0: none). */
export type SharePagesSync = Record<string, { v: number; news: number }>
export interface SharePageApi {
  /** A share's server page and news (members; anyone signed in for a public share). */
  get(shareId: string): Promise<SharePageAnswer>
  save(shareId: string, page: SharePageFields): Promise<{ ok: boolean; ver: number; page: SharePageData }>
  /** Picks a picture and uploads it for the page (null: the picker was closed). */
  pickImage(shareId: string, kind: 'banner' | 'icon' | 'gallery' | 'news'): Promise<ShareImageUpload | null>
  newsPost(shareId: string, title: string, body: string, image: string | null): Promise<{ ok: boolean; post: ShareNewsPost; ver: number }>
  newsEdit(shareId: string, postId: string, title: string, body: string, image: string | null): Promise<{ ok: boolean; post: ShareNewsPost; ver: number }>
  newsDelete(shareId: string, postId: string): Promise<{ ok: boolean; ver: number }>
  publicSet(shareId: string, settings: Omit<SharePublicSettings, 'hidden' | 'hiddenNote' | 'joinRoleName'>): Promise<{ ok: boolean; public: SharePublicSettings }>
  publicList(query: string, category: ShareCategory | '', sort: SharePublicSort, offset: number): Promise<SharePublicList>
  /** Joins a public share: the new copy (or the one this PC has). */
  publicJoin(shareId: string): Promise<Instance>
  report(shareId: string, reason: ShareReportReason, text: string): Promise<{ ok: boolean }>
  /** Picks a .mrpack and sends it to the share (null: the picker was closed). */
  importPack(instanceId: string, mode: 'replace' | 'merge', note: string): Promise<SharePackImport | null>
  /** Opens a one-time sign-in link to the relay's web dashboard in the browser. */
  webLink(shareId: string): Promise<void>
  /** Opens an http(s) link from a server page in the browser. */
  openLink(url: string): Promise<void>
}

// ---------- FreeMcHosting (fmch/) ----------

/** Codes in an `fmch:<code>[:detail]` error. `bannedIp` is never retried. */
export type FmchErrorCode =
  | 'disabled'
  | 'signIn'
  | 'needsAccount'
  | 'notLinked'
  | 'bannedIp'
  | 'notFound'
  | 'notEnoughCredits'
  | 'rateLimited'
  | 'unreachable'
  | 'unavailable'
  | 'pending'
  | 'linkExpired'
  | 'linkCancelled'
  | 'notAvailableYet'
  | 'notOurs'
  | 'nameMismatch'
  | 'tooLarge'
  | 'api'

export interface FmchAccount {
  id: string
  name: string
}

export interface FmchStatus {
  /** The fmch setting. Nothing else is filled while it's off. */
  enabled: boolean
  /** Calls go to the stand-in (dev builds without ResinCraft Relay), not FMCH through the relay. */
  mock?: boolean
  /** FMCH is on ResinCraft Relay (false: the relay doesn't have it yet, or this build has no relay). */
  available?: boolean
  /** Mods and plugins can be installed (the stand-in only, until the relay does it). */
  addons?: boolean
  /** An account is in use (the link belongs to it). */
  signedIn?: boolean
  /** It's a Microsoft account, so FMCH can make an account for it (createAccount); others link their own. */
  canCreate?: boolean
  linked?: FmchAccount | null
  /** Which of FMCH's features work through the relay; missing ones count as on (a relay from before the list), except
   * the newer ones (files, fileDelete, properties, players), which count as off. */
  features?: FmchFeatures
}

/** FMCH's features through the relay. Off: FMCH doesn't offer it to ResinCraft yet (the relay answers
 * `fmch:notAvailableYet:<feature>`). */
export interface FmchFeatures {
  createServer?: boolean
  deleteServer?: boolean
  console?: boolean
  command?: boolean
  power?: boolean
  earnLink?: boolean
  createAccount?: boolean
  /** Newer ones, for an FMCH server's tabs: off unless the relay says `true` (an older relay doesn't list them). */
  players?: boolean
  properties?: boolean
  files?: boolean
  /** Deleting files: FMCH doesn't offer it yet (the relay answers `fmch:notAvailableYet:fileDelete`). */
  fileDelete?: boolean
}

/** One create field: FMCH's choices, or its range (each missing when FMCH didn't say). */
export interface FmchOptionRange {
  min?: number | null
  max?: number | null
  default?: number | null
  step?: number | null
  choices: number[]
}

/** The create form, as the relay reads FMCH's `GET /servers/options`. `known` false: FMCH's answer couldn't be read. */
export interface FmchCreateOptions {
  known: boolean
  pool: string
  pools: { id: string; name: string }[]
  nameMax: number
  memoryMb: FmchOptionRange
  diskMb: FmchOptionRange
  cpu: FmchOptionRange
  databases: FmchOptionRange
  backups: FmchOptionRange
  /** False when FMCH says no server can be made on the account now (its room is used up, or creating is off). */
  canCreate?: boolean
  /** What a server costs, when FMCH says (it doesn't yet, and the engine passes nothing on until the relay sends it). */
  price?: FmchPrice | null
}

/** Credits a day for each part of a server (missing: free), and how many days FMCH charges at a time (3 if missing). */
export interface FmchPrice {
  base?: number
  /** Per 1024 MB of memory, per 1024 MB of disk, per 1 % of CPU, per database, per backup. */
  memoryGb?: number
  diskGb?: number
  cpuPercent?: number
  database?: number
  backup?: number
  /** Charged when the server is made and at each renewal. */
  renewDays?: number
}

export interface FmchCreateRequest {
  name: string
  poolType: string
  memoryMb: number
  diskMb: number
  cpu: number
  databases: number
  backups: number
}

/** FMCH decides: an authorize page the player approves, or a token copied from FMCH's site. */
export interface FmchLinkStart {
  method: 'authorize' | 'token'
  url: string
  /** Passed to linkFinish for 'authorize'; empty for 'token'. */
  state: string
}

export type FmchServerStatus = 'creating' | 'offline' | 'starting' | 'online' | 'stopping' | 'unknown'

export interface FmchServer {
  id: string
  name: string
  status: FmchServerStatus
  /** FMCH's own words when its status isn't one the relay maps (it says "Ready"); shown instead of "Unknown". */
  statusLabel?: string | null
  /** From FMCH per server (free and donation tiers use different IPs). */
  address?: string | null
  port?: number | null
  /** What to type in Multiplayer; null until FMCH gives an address. */
  joinAddress?: string | null
  minecraftVersion: string
  software: string
  tier: string
  playersOnline: number
  maxPlayers: number
  memoryMb?: number | null
  diskMb?: number | null
  cpu?: number | null
}

export interface FmchConsoleLine {
  /** Only ever increases (unique across the relay, so it can be large). */
  seq: number
  text: string
}

/** One console poll. `connected` false: the relay is still opening FMCH's console socket (the first answer or two). */
export interface FmchConsoleReply {
  lines: FmchConsoleLine[]
  connected: boolean
  state?: 'online' | 'offline' | 'starting' | 'stopping' | null
  stats?: FmchServerStats | null
}

/** The server's usage from FMCH's console socket; each part only when FMCH sent it. */
export interface FmchServerStats {
  memoryBytes?: number | null
  memoryLimitBytes?: number | null
  cpuPercent?: number | null
  diskBytes?: number | null
  uptimeMs?: number | null
  networkRxBytes?: number | null
  networkTxBytes?: number | null
}

export type FmchPowerAction = 'start' | 'stop' | 'restart' | 'kill'

/** A file or folder on an FMCH server; `path` is absolute (`/mods/x.jar`), `modified` in unix seconds. */
export interface FmchFileEntry {
  name: string
  path: string
  dir: boolean
  size?: number | null
  modified?: number | null
  mime?: string | null
}

export interface FmchFileList {
  directory: string
  page: number
  perPage: number
  entries: FmchFileEntry[]
  total?: number | null
  hasMore: boolean
}

export interface FmchFileText {
  path: string
  content: string
  size: number
}

export interface FmchUploaded {
  name: string
  bytes: number
  sha256: string
}

export interface FmchCredits {
  balance: number
}

export interface FmchApi {
  status(): Promise<FmchStatus>
  /** Makes an FMCH account for the Microsoft account in use and links it. */
  createAccount(): Promise<FmchAccount>
  linkStart(): Promise<FmchLinkStart>
  /** With the authorize `state`, or the token the player pasted. Through the relay it checks once: `fmch:pending` until
   * the player approved the link in the browser. */
  linkFinish(stateOrToken: string): Promise<FmchAccount>
  unlink(): Promise<void>
  servers(): Promise<FmchServer[]>
  /** What the create form offers for a pool ('free' when left out). */
  options(pool?: string): Promise<FmchCreateOptions>
  create(req: FmchCreateRequest): Promise<FmchServer>
  /** `confirmName`: the name the player typed, which must be the server's. FMCH deletes only servers made in ResinCraft
   * (`fmch:notOurs`). */
  delete(id: string, confirmName: string): Promise<void>
  /** Kill stops at once without saving (data may be lost). */
  power(id: string, action: FmchPowerAction): Promise<void>
  start(id: string): Promise<void>
  stop(id: string): Promise<void>
  /** Lines after `after` (0 = recent ones), whether the console is connected yet, and the server's state and usage. */
  console(id: string, after?: number): Promise<FmchConsoleReply>
  /** One line, up to 512 characters. */
  command(id: string, command: string): Promise<void>

  // Files on the server, through the relay. Paths are absolute ('/', '/mods', '/server.properties').
  /** One page of a folder (page 1 first), sorted by name; up to 500 a page. */
  files(id: string, directory?: string, page?: number, perPage?: number): Promise<FmchFileList>
  /** A text file up to 2 MiB (`fmch:tooLarge` past it). */
  readFile(id: string, path: string): Promise<FmchFileText>
  writeFile(id: string, path: string, content: string): Promise<void>
  mkdir(id: string, root: string, name: string): Promise<void>
  /** `from` and `to` relative to `root`. */
  rename(id: string, root: string, from: string, to: string): Promise<void>
  /** Names in `root`. FMCH doesn't offer this yet (`fmch:notAvailableYet:fileDelete`). */
  deleteFiles(id: string, root: string, files: string[]): Promise<void>
  /** Opens a file dialog (`title`; `jars` offers only .jar files) and streams the picked file (up to 100 MiB) into
   * `directory`. Null when cancelled. */
  upload(id: string, directory: string, title: string, jars?: boolean): Promise<FmchUploaded | null>
  /** Opens a save dialog (`title`) and streams the file there (up to 256 MiB). Where it went, or null when cancelled. */
  download(id: string, path: string, title: string): Promise<string | null>
  credits(): Promise<FmchCredits>
  /** A one-time link to FMCH's credit page that signs the player in there; credits are earned on FMCH's site. */
  earn(): Promise<string>
  /** What the server runs, when FMCH doesn't say and its files don't tell; empty `software` forgets the pick. */
  setSoftware(serverId: string, software: string, version?: string): Promise<void>
  /** The ResinCraft Relay name pointed at this server: players who join it go straight to the server. */
  relayName(serverId: string): Promise<FmchRelayName>
  /** Points one of the player's reserved relay names at this server. */
  setRelayName(serverId: string, name: string): Promise<FmchRelayName>
  clearRelayName(serverId: string): Promise<FmchRelayName>
  /** Who may wake the server by joining it through its relay name (relay 2.1.5): `{wake}` as the relay saved it. */
  setWake(serverId: string, who: FmchWake): Promise<{ wake: FmchWake }>
  /** The server's listing in Find servers, ResinCraft's server list (relay 2.1.9; older relays refuse): the same
   * listing FreeMcHosting's own "List in Find servers" writes. */
  listing(serverId: string): Promise<FmchListing>
  /** Lists the server in Find servers, or updates its listing. The relay takes the address from FMCH (or the server's
   * relay name), never from the launcher. */
  setListing(serverId: string, listing: FmchListingInput): Promise<FmchListing>
  clearListing(serverId: string): Promise<FmchListing>
  /** Builds an instance's server files (vanilla or Fabric) and uploads them to a new FMCH server. Waits until done. */
  host(serverId: string, instanceId: string): Promise<FmchHosted>
  /** Switches the server's software the way FMCH's dashboard does (FMCH puts Paper on every new server): the jar is
   * built on this PC and uploaded over server.jar; the world, mods and plugins stay. A running server is restarted.
   * Only software that starts from one jar (`FMCH_SWITCHABLE`). Waits until done. */
  changeSoftware(serverId: string, software: string, version: string): Promise<FmchSwitched>
  /** The instance a server was hosted from, so its page offers Sync (`host` again). */
  hostedFrom(serverId: string): Promise<{ instanceId: string | null }>

  // Mods and plugins. ResinCraft Relay sends the files over SFTP (the player's internet isn't used) and deletes its
  // copy once they're sent. Only what ResinCraft installed is listed or touched; the player's own files are left alone.
  /** What ResinCraft installed on this server. */
  addons(serverId: string): Promise<FmchAddon[]>
  /** Mods (Fabric, Forge, NeoForge) or plugins (Paper) that fit the server's software and version. */
  addonSearch(serverId: string, query: string): Promise<FmchAddonHit[]>
  /** The files that would change: versions picked, dependencies added, client-only mods left out. */
  plan(serverId: string, add: string[], remove: string[]): Promise<FmchPlan>
  /** Hands the plan to ResinCraft Relay; follow it with job(). */
  install(serverId: string, add: string[], remove: string[]): Promise<FmchJob>
  job(jobId: string): Promise<FmchJob>
}

export interface FmchRelayName {
  name: string | null
  /** `<name>.<base domain>`, when a name is set. */
  address?: string | null
  baseDomain?: string | null
  /** Who may start the server by joining it through the name while it's asleep (relay 2.1.5 and newer; null before). */
  wake?: FmchWake | null
}

/** A FreeMcHosting server's listing in Find servers (relay fmch.rs `…/listing`, listings.rs `fmch_listing_json`).
 * `off`: not listed; `removed`: the relay's admin removed it (it can be listed again). */
export interface FmchListing {
  id: string
  state: 'listed' | 'pending' | 'rejected' | 'hidden' | 'off' | 'removed' | 'unknown'
  /** Why it's pending, hidden or not approved. */
  message?: string | null
  /** Its public entry, while it's listed. */
  url?: string | null
  /** Where players join: FMCH's address, or the relay name pointed at it (`relayName`). */
  address?: string
  relayName?: string | null
  title?: string
  description?: string
  tags?: string[]
  language?: string
  region?: string
  minecraftVersion?: string
  website?: string | null
  discord?: string | null
  online?: boolean
  players?: number
  likes?: number
}

/** What the player writes for a listing (the relay checks it like any listing: title 1–48, description up to 1000,
 * at most 5 tags of their own besides the categories). */
export interface FmchListingInput {
  title: string
  description?: string
  tags?: string[]
  language?: string
  website?: string
  discord?: string
}

/** Wake on join: nobody, the owner's friends and the server's whitelist, or anyone. Each start uses the owner's credits. */
export type FmchWake = 'off' | 'friends' | 'anyone'

/**
 * ResinCraft Client's settings for every game (src-tauri/src/client): values by the dotted paths Resin HUD's and
 * Resin Tweaks' config files use (`elements.fps.x`, `zoom.level`). A path that isn't set uses the mod's default.
 */
export interface ClientProfile {
  enabled: boolean
  hud: Record<string, ClientValue>
  tweaks: Record<string, ClientValue>
}
export type ClientValue = boolean | number | string
export interface ClientApi {
  get(): Promise<ClientProfile>
  /** `null` takes a value out (back to the mod's default). Games running now get the change within a second. */
  set(patch: { enabled?: boolean; hud?: Record<string, ClientValue | null>; tweaks?: Record<string, ClientValue | null> }): Promise<ClientProfile>
}

/** What Host this instance uploaded to FreeMcHosting (src-tauri/src/fmch/host.rs). */
/** The software `fmch.changeSoftware` can put on an FMCH server: every Java Edition server the launcher installs, each
 * made to start from server.jar (Forge and NeoForge through NeoForged's ServerStarterJar). Paper first (FMCH's own).
 * Not Bedrock Edition servers or proxies, and not servers that aren't Java programs (src-tauri/src/fmch/host.rs). */
export const FMCH_SWITCHABLE = [
  'paper', 'purpur', 'fabric', 'vanilla', 'folia', 'leaf', 'pufferfish', 'canvas', 'divinemc', 'leaves', 'aspaper', 'pluto', 'youer', 'legacyfabric',
  'spigot', 'craftbukkit', 'sponge', 'forge', 'neoforge', 'quilt', 'arclight', 'mohist', 'magma', 'catserver', 'crucible', 'spongeforge', 'cardboard',
  'velocity', 'velocityctd', 'bungeecord', 'waterfall', 'travertine', 'glowstone', 'loohplimbo', 'nanolimbo'
] as const

export interface FmchSwitched {
  software: string
  version: string
  build?: string | null
  /** It was running, and was started again. */
  restarted: boolean
}

export interface FmchHosted {
  files: number
  bytes: number
  /** Client-only mods left out, by name. */
  dropped: string[]
  software: string
  version: string
}

export interface FmchAddon {
  projectId: string
  title: string
  version: string
  source: AddonSource
  file: string
  iconUrl?: string
  /** Installed because another one needs it. */
  requiredBy?: string[]
}

export interface FmchAddonHit {
  projectId: string
  title: string
  description: string
  author: string
  downloads: number
  source: AddonSource
  iconUrl?: string
  url: string
}

export interface FmchPlanFile {
  projectId: string
  title: string
  version: string
  file: string
  size: number
  source: AddonSource
  /** Added because one the player chose needs it. */
  requiredBy?: string[]
}

export interface FmchPlan {
  add: FmchPlanFile[]
  remove: FmchPlanFile[]
  /** Chosen but left out, with why (e.g. a mod only for players' games). */
  skipped: { title: string; reason: 'clientOnly' | 'noVersion' }[]
  /** Bytes ResinCraft Relay sends. */
  bytes: number
  /** The server stops while files change and starts again after. */
  restart: boolean
}

export type FmchJobStage = 'queued' | 'stopping' | 'sending' | 'removing' | 'starting' | 'done' | 'failed'

export interface FmchJob {
  id: string
  serverId: string
  stage: FmchJobStage
  /** Files sent so far / to send. */
  done: number
  total: number
  /** Files to remove (ResinCraft's own, no longer wanted). */
  removing: number
  /** The server stops for the change and starts again after. */
  restart: boolean
  bytes: number
  totalBytes: number
  /** The file being sent. */
  current?: string | null
  /** An error code (servers.fmch.error.<code>) when stage is failed. */
  error?: string | null
}
