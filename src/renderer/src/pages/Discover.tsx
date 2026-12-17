import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Ban,
  Blocks,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Earth,
  ExternalLink,
  Heart,
  Info,
  Link2,
  Image,
  KeyRound,
  Link,
  ListChecks,
  Loader2,
  Package,
  Puzzle,
  Repeat,
  Search,
  Server,
  SlidersHorizontal,
  Sparkles,
  SquareCheck,
  Star,
  Upload,
  X
} from 'lucide-react'
import type {
  ContentFileRef,
  ContentItem,
  ContentKind,
  ContentSource,
  Instance,
  LoaderType,
  McVersion,
  ModPick,
  ProjectHit,
  ProjectVersion,
  ServerInfo,
  SortMode
} from '@shared/types'
import { BEDROCK_SERVERS, HYBRID_SERVERS, PLUGIN_SERVERS } from '@shared/types'
import { api } from '../api'
import { pinnedFirst, usePinnedInstances } from '../instancePins'
import { AutoLoadMore } from '../components/AutoLoadMore'
import { BlockArt, celebrate, Empty, InstanceTile, Modal, openContextMenu, Segmented, Switch, useCopy, type ContextEntry } from '../components/ui'
import { SourceBadge, SourceMark } from '../components/SourceMark'
import VersionPicker from '../components/VersionPicker'
import {
  applyChoices,
  buildRows,
  byHand,
  DuplicatesDialog,
  packDupesNote,
  preferredChoice,
  type DupAnswer,
  type DupChoice,
  type DupRow
} from '../components/DuplicatesDialog'
import { useStore } from '../store'
import { compact, describe, LOADER_LABEL, timeAgo } from '../util'
import { SERVER_LABEL } from '../components/NewServerModal'
import { currentLanguage, engineError, rich, t, type Key } from '../i18n'
import { PackBuilderBanner } from '../components/OwnPack'
import { ProjectPage } from '../components/ProjectPage'
import { NativeInstallNotice } from '../components/HorizonNative'
import { Pin, Send } from 'lucide-react'
import { sendProject } from '../components/chat/SendToChat'
import { CommunityProjects, PLUGIN_PLATFORMS } from '../components/CommunityProjects'
import { playSound } from '../sounds'
import { ESTIMATE, chooseLibrary } from '../components/GameLibraries'

/** Which half of Discover was open last (this session). */

const KINDS: { value: ContentKind; labelKey: Key; searchKey: Key; icon: React.ReactNode }[] = [
  { value: 'modpack', labelKey: 'discover.kind.modpack', searchKey: 'discover.search.modpack', icon: <Package size={15} /> },
  { value: 'mod', labelKey: 'discover.kind.mod', searchKey: 'discover.search.mod', icon: <Blocks size={15} /> },
  { value: 'resourcepack', labelKey: 'discover.kind.resourcepack', searchKey: 'discover.search.resourcepack', icon: <Image size={15} /> },
  { value: 'shader', labelKey: 'discover.kind.shader', searchKey: 'discover.search.shader', icon: <Sparkles size={15} /> },
  { value: 'world', labelKey: 'discover.kind.world', searchKey: 'discover.search.world', icon: <Earth size={15} /> },
  { value: 'plugin', labelKey: 'discover.kind.plugin', searchKey: 'discover.search.plugin', icon: <Puzzle size={15} /> }
]

const SORTS: { value: SortMode; labelKey: Key }[] = [
  { value: 'relevance', labelKey: 'discover.sort.relevance' },
  { value: 'downloads', labelKey: 'discover.sort.downloads' },
  { value: 'follows', labelKey: 'discover.sort.follows' },
  { value: 'newest', labelKey: 'discover.sort.newest' },
  { value: 'updated', labelKey: 'discover.sort.updated' }
]

/** The Category filter's choices by kind (Modrinth ids; CurseForge and ResinCraft match them as well as they can). */
const CATEGORY_FILTERS: Partial<Record<ContentKind, string[]>> = {
  mod: ['adventure', 'decoration', 'economy', 'equipment', 'food', 'game-mechanics', 'library', 'magic', 'management', 'minigame', 'mobs', 'optimization', 'social', 'storage', 'technology', 'transportation', 'utility', 'worldgen'],
  modpack: ['adventure', 'challenging', 'combat', 'kitchen-sink', 'lightweight', 'magic', 'multiplayer', 'optimization', 'quests', 'technology'],
  resourcepack: ['audio', 'blocks', 'combat', 'core-shaders', 'decoration', 'entities', 'environment', 'equipment', 'fonts', 'gui', 'items', 'locale', 'modded', 'models', 'realistic', 'simplistic', 'themed', 'tweaks', 'utility', 'vanilla-like'],
  plugin: ['adventure', 'economy', 'game-mechanics', 'library', 'management', 'minigame', 'optimization', 'social', 'technology', 'transportation', 'utility', 'worldgen'],
  shader: ['atmosphere', 'bloom', 'cartoon', 'colored-lighting', 'fantasy', 'foliage', 'path-tracing', 'realistic', 'reflections', 'semi-realistic', 'shadows', 'vanilla-like', 'potato', 'low', 'medium', 'high', 'screenshot']
}
/** Resource packs' resolutions and shaders' loaders: one more filter each, also categories on Modrinth. */
const RESOLUTIONS = ['8x-', '16x', '32x', '48x', '64x', '128x', '256x', '512x+']
const SHADER_LOADERS: [string, string][] = [
  ['iris', 'Iris'],
  ['optifine', 'OptiFine'],
  ['canvas', 'Canvas']
]
/** The sites the Category filter works on (the rest have no categories to search by). */
const CATEGORY_SITES: ContentSource[] = ['modrinth', 'curseforge', 'resin']

/** Category tags we can translate, by Modrinth id. Anything else (loaders, resolutions, other sources' own tags) is shown as it comes. */
const CATEGORY_KEYS: Record<string, Key> = {
  adventure: 'discover.category.adventure',
  cursed: 'discover.category.cursed',
  decoration: 'discover.category.decoration',
  economy: 'discover.category.economy',
  equipment: 'discover.category.equipment',
  food: 'discover.category.food',
  'game-mechanics': 'discover.category.gameMechanics',
  library: 'discover.category.library',
  magic: 'discover.category.magic',
  management: 'discover.category.management',
  minigame: 'discover.category.minigame',
  mobs: 'discover.category.mobs',
  optimization: 'discover.category.optimization',
  social: 'discover.category.social',
  storage: 'discover.category.storage',
  technology: 'discover.category.technology',
  transportation: 'discover.category.transportation',
  utility: 'discover.category.utility',
  worldgen: 'discover.category.worldgen',
  challenging: 'discover.category.challenging',
  combat: 'discover.category.combat',
  'kitchen-sink': 'discover.category.kitchenSink',
  lightweight: 'discover.category.lightweight',
  multiplayer: 'discover.category.multiplayer',
  quests: 'discover.category.quests',
  audio: 'discover.category.audio',
  blocks: 'discover.category.blocks',
  'core-shaders': 'discover.category.coreShaders',
  entities: 'discover.category.entities',
  environment: 'discover.category.environment',
  fonts: 'discover.category.fonts',
  gui: 'discover.category.gui',
  items: 'discover.category.items',
  locale: 'discover.category.locale',
  modded: 'discover.category.modded',
  models: 'discover.category.models',
  realistic: 'discover.category.realistic',
  simplistic: 'discover.category.simplistic',
  themed: 'discover.category.themed',
  tweaks: 'discover.category.tweaks',
  'vanilla-like': 'discover.category.vanillaLike',
  atmosphere: 'discover.category.atmosphere',
  bloom: 'discover.category.bloom',
  'colored-lighting': 'discover.category.coloredLighting',
  foliage: 'discover.category.foliage',
  'path-tracing': 'discover.category.pathTracing',
  reflections: 'discover.category.reflections',
  shadows: 'discover.category.shadows',
  cartoon: 'discover.category.cartoon',
  fantasy: 'discover.category.fantasy',
  'semi-realistic': 'discover.category.semiRealistic',
  potato: 'discover.category.potato',
  low: 'discover.category.low',
  medium: 'discover.category.medium',
  high: 'discover.category.high',
  screenshot: 'discover.category.screenshot'
}

/** A category tag for display: Modrinth ids (and other sources' tags with the same name, like "Magic") are translated. */
function categoryLabel(c: string): string {
  const key = CATEGORY_KEYS[c.toLowerCase().replace(/\s+/g, '-')]
  return key ? t(key) : c
}

export const SOURCES: { value: ContentSource; label: string; color: string; kinds: ContentKind[] }[] = [
  { value: 'modrinth', label: 'Modrinth', color: '#39e58c', kinds: ['mod', 'modpack', 'resourcepack', 'shader'] },
  // Worlds: only CurseForge has an API for maps (Modrinth has no worlds).
  { value: 'curseforge', label: 'CurseForge', color: '#f16436', kinds: ['mod', 'modpack', 'resourcepack', 'shader', 'world'] },
  { value: 'ftb', label: 'FTB', color: '#b26bff', kinds: ['modpack'] },
  { value: 'atlauncher', label: 'ATLauncher', color: '#38bdf8', kinds: ['modpack'] },
  { value: 'technic', label: 'Technic', color: '#facc15', kinds: ['modpack'] },
  { value: 'github', label: 'GitHub', color: '#a8b3c2', kinds: ['mod'] },
  // What players post on ResinCraft Relay, approved by its admins (Discover → My projects).
  // Its plugins go onto one of this PC's servers (their Plugins tab), never into an instance.
  { value: 'resin', label: 'ResinCraft', color: '#8b46ff', kinds: ['mod', 'modpack', 'resourcepack', 'shader', 'plugin'] },
  { value: 'horizon', label: 'Horizon', color: '#ff9b52', kinds: ['mod', 'modpack', 'resourcepack', 'shader'] }
]

/** A site's colour, for its dot and its badge. */
const colorOf = (source: ContentSource) => SOURCES.find((s) => s.value === source)?.color

/**
 * What a Horizon instance can get, by site: everything from Horizon's own registry, and Modrinth's resource packs and
 * shaders (Iris and OptiFine packs work in Horizon). Fabric and Forge mods, and the modpacks made of them, don't run.
 */
const HORIZON_SITES: Partial<Record<ContentSource, ContentKind[]>> = {
  horizon: ['mod', 'modpack', 'resourcepack', 'shader'],
  modrinth: ['resourcepack', 'shader']
}

/** "All": every site that has the chosen kind at once. */
type Site = ContentSource | 'all'
const ALL_KINDS: ContentKind[] = ['mod', 'modpack', 'resourcepack', 'shader', 'world', 'plugin']

/** Whether a map's file was made for this Minecraft version; a file that names no version can't be checked. */
export const worldFits = (v: ProjectVersion, mc: string) => v.gameVersions.length === 0 || v.gameVersions.includes(mc)
const siteLabel = (s: ContentSource) => SOURCES.find((x) => x.value === s)?.label ?? s

/** Sources that only publish modpacks, which can't go into an existing instance. */
const modpackOnly = (s: Site) => s !== 'all' && !SOURCES.find((x) => x.value === s)?.kinds.includes('mod')

const PAGE = 20
const SOURCE_KEY = 'resincraft.discover.source'

function savedSource(): Site {
  try {
    const v = localStorage.getItem(SOURCE_KEY)
    // Horizon's registry is only offered for Horizon instances.
    if (v === 'all' || (v && v !== 'horizon' && SOURCES.some((s) => s.value === v))) return v as Site
  } catch {
    // storage unavailable
  }
  return 'all'
}

/** A result; in "All", the same project found on other sites rides along in `also`. */
type Hit = ProjectHit & { also?: ProjectHit[] }

/** A server that takes mods: a mod loader's, or a hybrid's Mods side (not plugin-only, Bedrock or vanilla ones). */
const takesMods = (s: ServerInfo) => !PLUGIN_SERVERS.includes(s.type) && !BEDROCK_SERVERS.includes(s.type) && !!s.loader
/** A server that takes ResinCraft's plugins: Bukkit-style ones, Java proxies, and hybrids' Plugins side (not Sponge). */
const takesPlugins = (s: ServerInfo) => (PLUGIN_SERVERS.includes(s.type) && s.type !== 'sponge') || HYBRID_SERVERS.includes(s.type)
/**
 * How a server's Mods tab installs a Discover mod: Modrinth's id, or CurseForge's as "cf:<id>" (the result's own site
 * first, then the same mod on the other); `own` says the id is the result's own, so a version picked on it fits.
 */
function serverProject(h: Hit): { id: string; own: boolean } | undefined {
  // ResinCraft's plugins keep their own id ("rc:<id>"): the server's Plugins tab installs them from the relay.
  const idOf = (x: ProjectHit) =>
    x.source === 'modrinth' ? x.id : x.source === 'curseforge' ? `cf:${x.id}` : x.source === 'resin' && x.kind === 'plugin' ? x.id : undefined
  const own = idOf(h)
  if (own) return { id: own, own: true }
  const other = (h.also ?? []).map(idOf).find(Boolean)
  return other ? { id: other, own: false } : undefined
}
const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const isLink = (q: string) => /^https?:\/\/\S+$/i.test(q.trim())

/** The best result of each site first, then the second best, and so on. */
function interleave(lists: ProjectHit[][]): ProjectHit[] {
  const out: ProjectHit[] = []
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i])
  return out
}

/** Adds results to a list, folding a project that's on several sites into its first appearance. */
function mergeHits(list: Hit[], incoming: ProjectHit[]): Hit[] {
  const out = list.map((h) => ({ ...h }))
  const at = new Map(out.map((h, i) => [squash(h.title), i]))
  for (const h of incoming) {
    if (out.some((x) => x.id === h.id)) continue
    const k = squash(h.title)
    const i = k ? at.get(k) : undefined
    if (i !== undefined && out[i].source !== h.source) {
      if (!out[i].also?.some((a) => a.source === h.source)) out[i].also = [...(out[i].also ?? []), h]
      continue
    }
    if (k) at.set(k, out.length)
    out.push(h)
  }
  return out
}

type InstallState = 'busy' | 'done'

/** What to install after duplicates are sorted out, and which installed files other sites' copies replace. */
type InstallPlan = { picks: ProjectHit[]; replace: ContentFileRef[] }

const toPick = (h: ProjectHit, versionId?: string): ModPick => ({ id: h.id, kind: h.kind, title: h.title, author: h.author, slug: h.slug, versionId })

export default function Discover({
  initialKind,
  instanceId,
  build,
  initialQuery,
  project,
  overlay
}: {
  /** A project to open straight away (a resincraft://mod/ link). */
  project?: string
  /** In the in-game mod store (pages/Overlay.tsx): no heading or way back to the instance, the store has its own. */
  overlay?: boolean
  initialKind?: ContentKind
  instanceId?: string
  build?: boolean
  /** What to search for straight away (handed over by the quick search). */
  initialQuery?: string
}) {
  const { instances, go, toast, refreshInstances, info, settings, updateSettings } = useStore()
  const target = instances.find((i) => i.id === instanceId)
  // A Horizon instance gets Horizon's registry (the default) and Modrinth's resource packs and shaders.
  const horizon = target?.loader === 'horizon'
  // Plugins go onto servers, so Discover opened for an instance doesn't offer them.
  const kindsOf = (s: Site): ContentKind[] =>
    (horizon ? (s === 'all' ? [] : (HORIZON_SITES[s] ?? [])) : s === 'all' ? ALL_KINDS : (SOURCES.find((x) => x.value === s)?.kinds ?? [])).filter(
      (k) => !(target && k === 'plugin')
    )
  const [source, setSourceState] = useState<Site>(() => {
    if (horizon) return 'horizon'
    const s = savedSource()
    // FTB only has modpacks, which can't go into an existing instance.
    if ((target || (initialKind && initialKind !== 'modpack')) && modpackOnly(s)) return 'all'
    // Opened on a kind this site doesn't have (Worlds on Modrinth): every site that has it.
    if (initialKind && s !== 'all' && !SOURCES.find((x) => x.value === s)?.kinds.includes(initialKind)) return 'all'
    return s
  })
  // Discover opens on modpacks; opened for an instance (adding to it), on mods, since packs can't go into one.
  const [kind, setKind] = useState<ContentKind>(initialKind ?? (target && !modpackOnly(source) ? 'mod' : 'modpack'))
  const sourceInfo =
    source === 'all'
      ? { value: 'all' as const, label: t('discover.allSites'), color: 'var(--accent)', kinds: kindsOf('all') }
      : { ...SOURCES.find((s) => s.value === source)!, kinds: kindsOf(source) }
  // Builds without a CurseForge key can't search it at all.
  const noCurseForge = !!info && !info.curseforge
  const needsKey = source === 'curseforge' && noCurseForge

  const setSource = (s: Site) => {
    setSourceState(s)
    // Picking a site for a Horizon instance doesn't change the one ordinary instances open on.
    if (!horizon)
      try {
        localStorage.setItem(SOURCE_KEY, s)
      } catch {
        // storage unavailable
      }
    const kinds = kindsOf(s)
    if (!kinds.includes(kind)) setKind(kinds[0])
  }
  const [query, setQuery] = useState(initialQuery ?? '')
  const [debounced, setDebounced] = useState(initialQuery ?? '')
  const [sort, setSort] = useState<SortMode>('relevance')
  const [gameVersion, setGameVersion] = useState(target?.mcVersion ?? '')
  const [loader, setLoader] = useState<LoaderType | ''>(target && target.loader !== 'vanilla' ? target.loader : '')
  /** Categories a project must have (the Category list picks one; More filters picks several). */
  const [categories, setCategories] = useState<string[]>([])
  /** A resource pack's resolution or a shader's loader. */
  const [extra, setExtra] = useState('')
  /** More filters, as Modrinth and CurseForge have them. */
  const [moreOpen, setMoreOpen] = useState(false)
  const [environment, setEnvironment] = useState<'' | 'client' | 'server'>('')
  const [openSource, setOpenSource] = useState(false)
  const [snapshots, setSnapshots] = useState(false)
  const [hideInstalled, setHideInstalled] = useState(false)
  /** Discover → My projects (posting to ResinCraft). */
  const [posting, setPosting] = useState(false)
  const [versions, setVersions] = useState<McVersion[]>([])
  const [hits, setHits] = useState<Hit[]>()
  /** "All": how far each site's results go, and the sites that didn't answer. */
  const cursor = useRef<Partial<Record<ContentSource, { next: number; total: number }>>>({})
  const [failed, setFailed] = useState<ContentSource[]>([])
  /** "All": the sites still answering while the others' results already show. */
  const [waiting, setWaiting] = useState<ContentSource[]>([])
  const [linking, setLinking] = useState(false)
  const [linkInto, setLinkInto] = useState<string>()
  const [total, setTotal] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string>()
  const [installing, setInstalling] = useState<Record<string, InstallState | undefined>>({})
  const [installed, setInstalled] = useState<Map<string, ContentItem>>(new Map())
  const [selected, setSelected] = useState<Map<string, ProjectHit>>(new Map())
  const [picking, setPicking] = useState<ProjectHit[]>()
  const [choosing, setChoosing] = useState<{ hit: ProjectHit; inst?: Instance; current?: ContentItem }>()
  const [asking, setAsking] = useState<{ rows: DupRow[]; inst: Instance; total: number; answer: (a: DupAnswer | null) => void }>()
  /** Horizon native mods about to be installed: what native code is, asked first. */
  const [nativeAsk, setNativeAsk] = useState<{ names: string[]; answer: (ok: boolean) => void }>()
  const [showSelection, setShowSelection] = useState(false)
  const [checking, setChecking] = useState(false)
  /** Details pages open on top of the results; dependencies stack up, Back goes down one. */
  const [pages, setPages] = useState<ProjectHit[]>([])
  /** The version to install once an instance is picked (installing a version from a details page). */
  const [pickedVersion, setPickedVersion] = useState<{ id: string; number: string }>()
  /** A map made for another Minecraft version: asks before installing it. */
  const [worldWarn, setWorldWarn] = useState<{ hit: ProjectHit; inst: Instance; versions: string[]; answer: (go: boolean) => void }>()
  const pageRef = useRef<HTMLDivElement>(null)
  const resultsScroll = useRef(0)
  const selectBar = useRef<HTMLDivElement>(null)
  // Maps install one at a time (each becomes a world of its own), and plugins one server at a time.
  const canSelect = kind !== 'modpack' && kind !== 'world' && kind !== 'plugin'

  /** Why a Horizon registry project can't be installed here (greyed out), if it can't. */
  const blockedWhy = (h: ProjectHit): string | undefined => {
    const f = h.horizon
    if (!f) return undefined
    if (f.revoked) return t('discover.horizon.revoked', { reason: f.revoked })
    if (target && !f.games.includes(target.mcVersion)) return t('discover.horizon.otherGame', { versions: f.games.join(', ') || '?', mc: target.mcVersion })
    return undefined
  }
  const blockedLabel = (h: ProjectHit): string => (h.horizon?.revoked ? t('discover.horizon.revokedChip') : t('discover.horizon.otherGameChip'))

  useEffect(() => {
    void api.versions.list().then((v) => setVersions(v.filter((x) => x.type === 'release' || x.type === 'snapshot')))
  }, [])

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 300)
    return () => clearTimeout(t)
  }, [query])

  // The selection survives switching sites and content types: each pick installs from its own site.
  useEffect(() => {
    if (selected.size === 0) setShowSelection(false)
  }, [selected.size])
  useEffect(() => {
    if (!showSelection) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !selectBar.current?.contains(e.target as Node)) setShowSelection(false)
    }
    window.addEventListener('mousedown', close)
    window.addEventListener('keydown', close)
    return () => {
      window.removeEventListener('mousedown', close)
      window.removeEventListener('keydown', close)
    }
  }, [showSelection])

  // When browsing for a specific instance, know what it already has.
  const loadInstalled = useCallback(async () => {
    if (!target || kind === 'modpack' || kind === 'world') return setInstalled(new Map())
    const list = await api.content.list(target.id, kind).catch(() => [])
    setInstalled(new Map(list.filter((i) => i.projectId).map((i) => [i.projectId!, i])))
  }, [target?.id, kind])

  useEffect(() => {
    void loadInstalled()
  }, [loadInstalled])

  // The kind's own filters start over with each kind.
  useEffect(() => {
    setCategories([])
    setExtra('')
  }, [kind])
  const categorized = source === 'all' || CATEGORY_SITES.includes(source)
  /** Environment and open source: only Modrinth says, so "All" asks only Modrinth while one is on. */
  const modrinthFilters = source === 'all' || source === 'modrinth'
  const sideKinds = kind === 'mod' || kind === 'modpack'
  const env = (modrinthFilters && sideKinds && environment) || undefined
  const onlyOpen = modrinthFilters && openSource
  const q = useMemo(
    () => ({
      query: debounced,
      kind,
      sort,
      gameVersion: gameVersion || undefined,
      loader: ((kind === 'mod' || kind === 'modpack') && loader) || undefined,
      categories: categorized ? [...categories, extra].filter(Boolean) : undefined,
      environment: env,
      openSource: onlyOpen || undefined
    }),
    [debounced, kind, sort, gameVersion, loader, categories, extra, categorized, env, onlyOpen]
  )
  /** How many of More filters' own choices are on (shown on its button). */
  const moreCount = categories.length + (env ? 1 : 0) + (onlyOpen ? 1 : 0) + (snapshots && !target ? 1 : 0) + (hideInstalled && target ? 1 : 0)
  const filtered = categories.length > 0 || !!extra || !!env || onlyOpen || (!!target && hideInstalled) || (!target && (!!gameVersion || !!loader))
  const toggleCategory = (c: string) => setCategories((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]))
  const clearFilters = () => {
    setCategories([])
    setExtra('')
    setEnvironment('')
    setOpenSource(false)
    setHideInstalled(false)
    if (!target) {
      setGameVersion('')
      setLoader('')
    }
  }
  /** The sites "All" asks: those with this kind (not CurseForge without a key; no modpack-only ones for an instance). */
  const allSites = useMemo(
    () =>
      SOURCES.filter(
        (s) =>
          s.value !== 'horizon' &&
          s.kinds.includes(kind) &&
          !(s.value === 'curseforge' && noCurseForge) &&
          !(target && modpackOnly(s.value)) &&
          (s.value === 'modrinth' || !(env || onlyOpen))
      ).map((s) => s.value),
    [kind, noCurseForge, target, env, onlyOpen]
  )

  /** One page from every site in "All", interleaved; `fresh` starts over. */
  const searchAll = async (fresh: boolean): Promise<{ hits: ProjectHit[]; failed: ContentSource[] }> => {
    const from = allSites.filter((s) => fresh || (cursor.current[s]?.next ?? 0) < (cursor.current[s]?.total ?? 0))
    const settled = await Promise.allSettled(
      from.map((s) => api.content.search({ ...q, source: s, offset: fresh ? 0 : (cursor.current[s]?.next ?? 0), limit: PAGE }))
    )
    const lists: ProjectHit[][] = []
    const why: ContentSource[] = []
    settled.forEach((r, i) => {
      const s = from[i]
      if (r.status === 'fulfilled') {
        cursor.current[s] = { next: (fresh ? 0 : (cursor.current[s]?.next ?? 0)) + r.value.hits.length, total: r.value.total }
        lists.push(r.value.hits)
      } else {
        cursor.current[s] = { next: 0, total: 0 }
        why.push(s)
      }
    })
    return { hits: interleave(lists), failed: why }
  }

  useEffect(() => {
    let live = true
    setHits(undefined)
    setError(undefined)
    setFailed([])
    setWaiting([])
    if (needsKey || isLink(debounced)) return
    if (source === 'all') {
      // Each site shows as soon as it answers; a slow or broken one doesn't hold back the rest.
      cursor.current = {}
      const from = [...allSites]
      const lists = new Map<ContentSource, ProjectHit[]>()
      const why: ContentSource[] = []
      let left = from.length
      setWaiting(from)
      const settle = () => {
        left--
        const arrived = from.filter((s) => lists.has(s)).map((s) => lists.get(s)!)
        setWaiting(from.filter((s) => !lists.has(s) && !why.includes(s)))
        setFailed([...why])
        if (arrived.some((l) => l.length) || left === 0) setHits(mergeHits([], interleave(arrived)))
        if (left === 0 && !arrived.some((l) => l.length) && why.length) setError(t('discover.allFailed'))
      }
      for (const s of from) {
        api.content
          .search({ ...q, source: s, offset: 0, limit: PAGE })
          .then((r) => {
            if (!live) return
            cursor.current[s] = { next: r.hits.length, total: r.total }
            lists.set(s, r.hits)
            settle()
          })
          .catch(() => {
            if (!live) return
            cursor.current[s] = { next: 0, total: 0 }
            why.push(s)
            settle()
          })
      }
      if (!from.length) setHits([])
    } else {
      api.content
        .search({ ...q, source, offset: 0, limit: PAGE })
        .then((r) => {
          if (!live) return
          setHits(r.hits)
          setTotal(r.total)
        })
        .catch((e) => live && setError((e as Error).message))
    }
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, source, needsKey, allSites])

  /** The results to show: without what this instance already has, when More filters says so. */
  const shown = target && hideInstalled ? hits?.filter((h) => !installed.has(h.id)) : hits
  const hasMore = source === 'all' ? Object.values(cursor.current).some((c) => c && c.next < c.total) : !!hits && hits.length < total

  const more = async () => {
    setLoadingMore(true)
    try {
      if (source === 'all') {
        const r = await searchAll(false)
        setHits((h) => mergeHits(h ?? [], r.hits))
      } else {
        const r = await api.content.search({ ...q, source, offset: hits?.length ?? 0, limit: PAGE })
        setHits((h) => [...(h ?? []), ...r.hits])
      }
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setLoadingMore(false)
    }
  }

  /** Installs whatever a pasted link points to into the instance being browsed for (or the one picked). */
  const installLink = async () => {
    const into = target ?? instances.find((i) => i.id === (linkInto ?? instances[0]?.id))
    if (!into) return
    setLinking(true)
    try {
      await api.content.installFromLink(into.id, query.trim(), kind)
      toast(t('discover.link.installed', { instance: into.name }))
      setQuery('')
      await loadInstalled()
      void refreshInstances()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setLinking(false)
    }
  }

  /**
   * Installs one project; returns whether it worked. `from` is where the burst of blocks starts (the button or row
   * that started it).
   */
  const install = async (hit: ProjectHit, inst?: Instance, versionId?: string, from?: Element, versionNumber?: string): Promise<boolean> => {
    // A plugin goes onto one of this PC's servers: always asked which.
    if (hit.kind === 'plugin') {
      setPicking([hit])
      setPickedVersion(versionId ? { id: versionId, number: versionNumber ?? versionId } : undefined)
      return false
    }
    const into = inst ?? target
    // A Horizon modpack goes into the Horizon instance it's browsed for, like a mod.
    const intoInstance = hit.kind !== 'modpack' || hit.source === 'horizon'
    if (intoInstance && !into) {
      setPicking([hit])
      setPickedVersion(versionId ? { id: versionId, number: versionNumber ?? versionId } : undefined)
      return false
    }
    if (hit.kind === 'world') return installWorld(hit, into!, versionId, from)
    if (intoInstance) return installPicks([hit], into!, versionId, from)
    const mark = (state?: InstallState) => setInstalling((s) => ({ ...s, [hit.id]: state }))
    // Which game library (drive) it goes on, when there's more than one.
    const library = await chooseLibrary({ needBytes: ESTIMATE.modpack, name: hit.title })
    if (library === null) return false
    mark('busy')
    try {
      const created = await api.content.installModpack(hit.id, versionId, library)
      await refreshInstances()
      toast(t('discover.toast.modpackReady', { name: created.name }))
      const dupes = packDupesNote(created)
      if (dupes) toast(dupes, 'info')
      celebrate()
      go({ page: 'instance', id: created.id })
      return true
    } catch (e) {
      toast(t('discover.toast.installFailed', { title: hit.title, error: (e as Error).message }), 'error')
      mark(undefined)
      return false
    }
  }

  /**
   * Sorts out mods that would end up twice (picked from two sites, or already in the instance from the other one):
   * asks, or follows the preferred site from Settings. Null when the user cancels.
   */
  const resolveDuplicates = async (list: ProjectHit[], inst: Instance, versionId?: string): Promise<InstallPlan | null> => {
    // Best effort: offline, the check finds nothing and the install goes ahead as before.
    setChecking(true)
    const picks = list.map((h) => toPick(h, versionId))
    const check = await api.content
      .duplicates(inst.id, picks)
      .catch(() => undefined)
      .finally(() => setChecking(false))
    const rows = check ? buildRows(list, check) : []
    if (rows.length === 0) return { picks: list, replace: [] }
    const pref = settings?.preferredModSource ?? 'ask'
    // A preferred site settles one site against the other; a jar added by hand is the player's own, so ask about it.
    const ask = pref === 'ask' ? rows : rows.filter(byHand)
    const auto = rows.filter((r) => !ask.includes(r))
    let choices: Record<string, DupChoice> = Object.fromEntries(auto.map((r) => [r.key, preferredChoice(r, pref)]))
    if (ask.length) {
      const total = list.length - applyChoices(auto, choices).drop.size
      const answer = await new Promise<DupAnswer | null>((resolve) => setAsking({ rows: ask, inst, total, answer: resolve }))
      setAsking(undefined)
      if (!answer) return null
      choices = { ...choices, ...answer.choices }
      if (answer.always) void updateSettings({ preferredModSource: answer.always })
    }
    if (auto.length) toast(t('discover.dupes.auto', { count: auto.length, source: SOURCES.find((s) => s.value === pref)?.label ?? pref }), 'info')
    const { drop, replace } = applyChoices(rows, choices)
    return { picks: list.filter((h) => !drop.has(h.id)), replace }
  }

  /**
   * Installs mods, resource packs or shaders into `inst` in one task, each from its own site, after sorting out
   * duplicates. `onStart` runs once the user hasn't cancelled. Returns whether everything worked.
   */
  const installPicks = async (list: ProjectHit[], inst: Instance, versionId?: string, from?: Element, onStart?: () => void): Promise<boolean> => {
    const mark = (state: InstallState | undefined, hits: ProjectHit[]) =>
      setInstalling((s) => ({ ...s, ...Object.fromEntries(hits.map((h) => [h.id, state])) }))
    const native = list.filter((h) => h.horizon?.native || h.horizon?.packNative?.length)
    if (native.length) {
      // A modpack names its native mods: "Pack (Zoom, Minimap)".
      const names = native.map((h) => (h.horizon?.packNative?.length ? `${h.title} (${h.horizon.packNative.join(', ')})` : h.title))
      const ok = await new Promise<boolean>((resolve) => setNativeAsk({ names, answer: resolve }))
      setNativeAsk(undefined)
      if (!ok) return false
    }
    mark('busy', list)
    const plan = await resolveDuplicates(list, inst, versionId)
    if (!plan) {
      mark(undefined, list)
      return false
    }
    onStart?.()
    const skipped = list.filter((h) => !plan.picks.includes(h))
    mark(undefined, skipped)
    if (plan.picks.length === 0 && plan.replace.length === 0) return true
    try {
      const picks = plan.picks.map((h) => toPick(h, versionId))
      const r = await api.content.installMany(inst.id, picks, plan.replace)
      const failed = new Map(r.failed.map((f) => [f.id, engineError(f.error).message]))
      // Held for a newer loader: the dock asks whether to update it (ModDepsToasts), so no error here.
      const held = new Set(r.held ?? [])
      for (const h of plan.picks) {
        const error = failed.get(h.id)
        mark(error || held.has(h.id) ? undefined : 'done', [h])
        if (error) toast(t('discover.toast.installFailed', { title: h.title, error }), 'error')
      }
      const ok = r.installed.length
      if (ok) playSound('mod-added')
      if (plan.picks.length === 1) {
        if (ok) toast(t('discover.toast.installed', { title: plan.picks[0].title, instance: inst.name }))
      } else if (plan.picks.length > 1 && (ok || failed.size)) {
        toast(
          ok === plan.picks.length
            ? t('discover.toast.installedMany', { count: ok, instance: inst.name })
            : t('discover.toast.installedSome', { done: ok, count: plan.picks.length, instance: inst.name }),
          ok === plan.picks.length ? 'success' : 'info'
        )
      }
      if (ok) celebrate(from)
      if (inst.id === target?.id) await loadInstalled()
      return failed.size === 0 && held.size === 0
    } catch (e) {
      toast((e as Error).message, 'error')
      mark(undefined, plan.picks)
      return false
    }
  }

  /**
   * Downloads a map into `inst`'s saves/ as a new world: `versionId`, or the newest file made for the instance's
   * Minecraft version (else the newest file). Asks first when the file was made for another version.
   */
  const installWorld = async (hit: ProjectHit, inst: Instance, versionId?: string, from?: Element): Promise<boolean> => {
    const mark = (state?: InstallState) => setInstalling((s) => ({ ...s, [hit.id]: state }))
    mark('busy')
    try {
      const files = await api.content.versions(hit.id, inst.id)
      const file = versionId ? files.find((f) => f.id === versionId) : (files.find((f) => f.gameVersions.includes(inst.mcVersion)) ?? files[0])
      if (!file) throw new Error(t('discover.world.noFiles', { title: hit.title }))
      if (!worldFits(file, inst.mcVersion)) {
        const ok = await new Promise<boolean>((answer) => setWorldWarn({ hit, inst, versions: file.gameVersions, answer }))
        setWorldWarn(undefined)
        if (!ok) {
          mark(undefined)
          return false
        }
      }
      const world = await api.content.installWorld(inst.id, hit.id, file.id)
      mark('done')
      toast(
        t('discover.toast.worldInstalled', { name: world.name, instance: inst.name }),
        'success',
        overlay ? undefined : { label: t('discover.world.open'), run: () => go({ page: 'instance', id: inst.id, tab: 'worlds' }) }
      )
      celebrate(from)
      return true
    } catch (e) {
      toast(t('discover.toast.installFailed', { title: hit.title, error: (e as Error).message }), 'error')
      mark(undefined)
      return false
    }
  }

  /**
   * Mods (or ResinCraft's plugins) onto one of this PC's servers, through its Mods (Plugins) tab's own install (it
   * picks the build for the server).
   */
  const installOnServer = async (list: Hit[], server: ServerInfo, versionId?: string) => {
    const area = HYBRID_SERVERS.includes(server.type) ? (list.every((h) => h.kind === 'plugin') ? 'plugins' : 'mods') : undefined
    let ok = 0
    for (const h of list) {
      const p = serverProject(h)
      if (!p) continue
      setInstalling((s) => ({ ...s, [h.id]: 'busy' }))
      try {
        await api.server.addonInstall(server.id, p.id, list.length === 1 && p.own ? versionId : undefined, area)
        ok++
      } catch (e) {
        toast(t('discover.toast.installFailed', { title: h.title, error: (e as Error).message }), 'error')
      } finally {
        setInstalling((s) => ({ ...s, [h.id]: undefined }))
      }
    }
    if (ok) {
      toast(t(list.every((h) => h.kind === 'plugin') ? 'discover.pick.serverDonePlugin' : 'discover.pick.serverDone', { count: ok, server: server.name }))
      setSelected(new Map())
    }
  }
  const installMany = (list: ProjectHit[], inst: Instance) => installPicks(list, inst, undefined, undefined, () => setSelected(new Map()))

  /** The scrolling area the page sits in, so the results come back where they were. */
  const scroller = () => pageRef.current?.closest('.content') ?? null
  const openDetails = (h: ProjectHit) => {
    const box = scroller()
    if (pages.length === 0 && box) resultsScroll.current = box.scrollTop
    setPages((p) => [...p, h])
    box?.scrollTo({ top: 0 })
  }
  const closeDetails = () => {
    const back = pages.length === 1
    setPages((p) => p.slice(0, -1))
    requestAnimationFrame(() => scroller()?.scrollTo({ top: back ? resultsScroll.current : 0 }))
  }

  const copy = useCopy()
  const resultMenu = (h: ProjectHit, row: Element): ContextEntry[] => {
    const have = installed.get(h.id)
    const state = installing[h.id]
    const busy = state === 'busy'
    const why = blockedWhy(h)
    return [
      !have && state !== 'done' && !why
        ? {
            label:
              h.kind === 'modpack'
                ? t('discover.result.installPack')
                : target
                  ? t('menu.discover.installInto', { instance: target.name })
                  : t('common.install'),
            icon: <Download />,
            disabled: busy,
            onSelect: () => void install(h, undefined, undefined, row)
          }
        : null,
      have
        ? { label: t('discover.result.changeVersion'), icon: <Repeat />, onSelect: () => chooseVersion(h) }
        : why
          ? null
          : { label: t('menu.discover.installVersion'), icon: <ChevronDown />, disabled: busy, onSelect: () => chooseVersion(h) },
      canSelect && !have && !busy && !why
        ? { label: t(selected.has(h.id) ? 'menu.discover.deselect' : 'menu.discover.select'), icon: <SquareCheck />, onSelect: () => toggleSelect(h) }
        : null,
      '-',
      { label: t('discover.result.details'), icon: <Info />, onSelect: () => openDetails(h) },
      { label: t('discover.result.openOn', { source: siteLabel(h.source) }), icon: <ExternalLink />, onSelect: () => void api.app.openExternal(h.url) },
      { label: t('menu.copyLink'), icon: <Link />, onSelect: () => void copy(h.url) },
      { label: t('chat.send.menu'), icon: <Send />, onSelect: () => void sendProject(h.id, h.title).catch((e) => toast(e.message, 'error')) }
    ]
  }

  /** The selection grouped by site, in the toolbar's order. */
  const bySite = SOURCES.map((s) => [s, [...selected.values()].filter((h) => h.source === s.value)] as const).filter(([, list]) => list.length > 0)

  const toggleSelect = (h: ProjectHit) =>
    setSelected((s) => {
      const next = new Map(s)
      if (next.has(h.id)) next.delete(h.id)
      else next.set(h.id, h)
      return next
    })

  /** Opens the version picker, asking for an instance first when we don't have one. */
  const chooseVersion = (hit: ProjectHit) => {
    if (hit.kind === 'modpack') return setChoosing({ hit })
    // A plugin's versions are on its page; the server's Plugins tab changes an installed one.
    if (hit.kind === 'plugin') return openDetails(hit)
    if (!target) return setPicking([hit])
    setChoosing({ hit, inst: target, current: installed.get(hit.id) })
  }

  // A share link: that project's page, on top of the results.
  useEffect(() => {
    if (!project) return
    let live = true
    api.content.details(project).then(
      (d) => live && setPages([d]),
      (e) => live && toast(t('share.notFound', { error: (e as Error).message }), 'error')
    )
    return () => {
      live = false
    }
  }, [project])
  const top = pages[pages.length - 1]
  const topSite = top && SOURCES.find((s) => s.value === top.source)

  return (
    <div className="page" ref={pageRef}>
      {!top && !overlay && (
        <div className="page-head">
          <div>
            <h1>{t('discover.title')}</h1>
            <p>{t('discover.subtitle')}</p>
          </div>
        </div>
      )}

      {target?.ownPack && build ? (
        <PackBuilderBanner inst={{ ...target, ownPack: target.ownPack }} refresh={installed} />
      ) : (
        target &&
        !overlay && (
          <div className="context-banner">
            <InstanceTile inst={target} />
            <div className="grow">
              <b>{t('discover.target.title', { name: target.name })}</b>
              <div className="hint">{t('discover.target.compatible', { target: describe(target) })}</div>
            </div>
            <button className="btn sm" onClick={() => go({ page: 'instance', id: target.id })}>
              {t('discover.target.back')}
            </button>
            <button className="btn ghost icon sm" title={t('discover.target.clear')} onClick={() => go({ page: 'discover', kind })}>
              <X />
            </button>
          </div>
        )
      )}

      {top && (
        <ProjectPage
          key={`${pages.length}:${top.id}`}
          hit={top}
          site={{ label: topSite?.label ?? top.source, color: topSite?.color ?? 'var(--accent)' }}
          target={target}
          installed={installed.get(top.id)}
          blocked={blockedWhy(top)}
          state={installing[top.id]}
          backLabel={pages.length > 1 ? t('project.backTo', { title: pages[pages.length - 2].title }) : t('project.backToResults')}
          onBack={closeDetails}
          onOpen={openDetails}
          onInstall={(h, v, from) => void install(h, undefined, v?.id, from, v?.versionNumber)}
          onChooseVersion={chooseVersion}
          categoryLabel={categoryLabel}
        />
      )}

      {!top && (
        <>
          <div className="toolbar">
            <Segmented<Site>
              value={source}
              onChange={setSource}
              options={[
                ...(horizon ? [] : [{ value: 'all' as Site, label: <>{t('discover.allSites')}</> }]),
                ...SOURCES.filter((s) => (horizon ? !!HORIZON_SITES[s.value] : s.value !== 'horizon' && !(target && modpackOnly(s.value)))).map((s) => ({
                  value: s.value as Site,
                  label: (
                    <>
                      <SourceMark source={s.value} color={s.color} /> {s.label}
                    </>
                  )
                }))
              ]}
            />
            <span className="toolbar-divider" />
            <Segmented
              value={kind}
              onChange={(k) => setKind(k)}
              options={KINDS.filter((k) => sourceInfo.kinds.includes(k.value) && !(target && !horizon && k.value === 'modpack')).map((k) => ({
                value: k.value,
                label: (
                  <>
                    {k.icon} {t(k.labelKey)}
                  </>
                )
              }))}
            />
            {canSelect && <span className="hint">{t('discover.selectHint')}</span>}
            <span className="grow" />
            {!target && (
              <button className="btn sm ghost" onClick={() => setPosting(true)} title={t('community.mine.hint')}>
                <Upload /> {t('community.mine.open')}
              </button>
            )}
          </div>
          <div className="toolbar">
            <div className="search">
              <Search />
              <input
                className="input"
                placeholder={t(KINDS.find((k) => k.value === kind)?.searchKey ?? 'discover.search.mod')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
              />
            </div>
            <select
              className="select"
              value={gameVersion}
              onChange={(e) => setGameVersion(e.target.value)}
              disabled={!!target}
              aria-label={t('discover.filter.gameVersion')}
            >
              <option value="">{t('discover.filter.allVersions')}</option>
              {target && !versions.some((v) => v.id === target.mcVersion) && <option value={target.mcVersion}>{target.mcVersion}</option>}
              {versions
                .filter((v) => v.type === 'release' || (snapshots && !target) || v.id === gameVersion)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.id}
                  </option>
                ))}
            </select>
            {(kind === 'mod' || kind === 'modpack') && !horizon && (
              <select
                className="select"
                value={loader}
                onChange={(e) => setLoader(e.target.value as LoaderType)}
                disabled={!!target}
                aria-label={t('discover.filter.loader')}
              >
                <option value="">{t('discover.filter.anyLoader')}</option>
                <option value="fabric">Fabric</option>
                <option value="quilt">Quilt</option>
                <option value="forge">Forge</option>
                <option value="neoforge">NeoForge</option>
                <option value="legacyfabric">Legacy Fabric</option>
                <option value="ornithe">Ornithe</option>
              </select>
            )}
            {categorized && CATEGORY_FILTERS[kind] && (
              <select
                className="select"
                value={categories.length > 1 ? '*' : (categories[0] ?? '')}
                onChange={(e) => setCategories(e.target.value ? [e.target.value] : [])}
                aria-label={t('discover.filter.category')}
              >
                <option value="">{t('discover.filter.anyCategory')}</option>
                {categories.length > 1 && (
                  <option value="*" disabled>
                    {t('discover.filter.nCategories', { count: categories.length })}
                  </option>
                )}
                {CATEGORY_FILTERS[kind]!.map((c) => (
                  <option key={c} value={c}>
                    {categoryLabel(c)}
                  </option>
                ))}
              </select>
            )}
            {categorized && kind === 'resourcepack' && (
              <select className="select" value={extra} onChange={(e) => setExtra(e.target.value)} aria-label={t('discover.filter.resolution')}>
                <option value="">{t('discover.filter.anyResolution')}</option>
                {RESOLUTIONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            )}
            {categorized && kind === 'shader' && (
              <select className="select" value={extra} onChange={(e) => setExtra(e.target.value)} aria-label={t('discover.filter.shaderLoader')}>
                <option value="">{t('discover.filter.anyLoader')}</option>
                {SHADER_LOADERS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            )}
            {categorized && kind === 'plugin' && (
              <select className="select" value={extra} onChange={(e) => setExtra(e.target.value)} aria-label={t('discover.filter.platform')}>
                <option value="">{t('discover.filter.anyPlatform')}</option>
                {PLUGIN_PLATFORMS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            )}
            <select className="select" value={sort} onChange={(e) => setSort(e.target.value as SortMode)} aria-label={t('discover.sort.label')}>
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {t(s.labelKey)}
                </option>
              ))}
            </select>
            <button
              className={`btn sm ${moreOpen ? '' : 'ghost'} more-filters-btn`}
              onClick={() => setMoreOpen((o) => !o)}
              aria-expanded={moreOpen}
              aria-controls="discover-more-filters"
            >
              <SlidersHorizontal /> {t('discover.filter.more')}
              {moreCount > 0 && <span className="count">{moreCount}</span>}
            </button>
            {filtered && (
              <button className="btn ghost sm" onClick={clearFilters}>
                <X /> {t('discover.filter.clear')}
              </button>
            )}
          </div>
          {moreOpen && (
            <div className="more-filters" id="discover-more-filters">
              {categorized && CATEGORY_FILTERS[kind] && (
                <div className="more-filters-row wide">
                  <span className="more-filters-label">{t('discover.filter.categories')}</span>
                  <div className="filter-chips" role="group" aria-label={t('discover.filter.categories')}>
                    {CATEGORY_FILTERS[kind]!.map((c) => (
                      <button key={c} type="button" className={`filter-chip ${categories.includes(c) ? 'on' : ''}`} aria-pressed={categories.includes(c)} onClick={() => toggleCategory(c)}>
                        {categories.includes(c) && <Check />}
                        {categoryLabel(c)}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {modrinthFilters && sideKinds && (
                <div className="more-filters-row">
                  <span className="more-filters-label">{t('discover.filter.environment')}</span>
                  <Segmented
                    value={environment}
                    onChange={setEnvironment}
                    options={[
                      { value: '', label: t('discover.filter.envAny') },
                      { value: 'client', label: t('discover.filter.envClient') },
                      { value: 'server', label: t('discover.filter.envServer') }
                    ]}
                  />
                </div>
              )}
              {modrinthFilters && (
                <label className="more-filters-row">
                  <Switch on={openSource} onChange={setOpenSource} label={t('discover.filter.openSource')} />
                  <span>{t('discover.filter.openSource')}</span>
                </label>
              )}
              {!target && (
                <label className="more-filters-row">
                  <Switch on={snapshots} onChange={setSnapshots} label={t('discover.filter.snapshots')} />
                  <span>{t('discover.filter.snapshots')}</span>
                </label>
              )}
              {target && (
                <label className="more-filters-row">
                  <Switch on={hideInstalled} onChange={setHideInstalled} label={t('discover.filter.hideInstalled')} />
                  <span>{t('discover.filter.hideInstalled')}</span>
                </label>
              )}
              {source === 'all' && (env || onlyOpen) && <span className="hint more-filters-note">{t('discover.filter.modrinthOnly')}</span>}
            </div>
          )}

          {horizon && source === 'modrinth' && <span className="hint">{t('discover.horizon.modrinthHint')}</span>}
          {source === 'all' && waiting.length > 0 && hits && hits.length > 0 && (
            <span className="hint">{t('discover.stillLoading', { sources: waiting.map(siteLabel).join(', ') })}</span>
          )}
          {source === 'all' && failed.length > 0 && hits && hits.length > 0 && (
            <span className="hint bad">{t('discover.someFailed', { sources: failed.map(siteLabel).join(', ') })}</span>
          )}
          {isLink(query) ? (
            <div className="results">
              <div className="result">
                <div className="ico">
                  <Link2 />
                </div>
                <div className="grow" style={{ minWidth: 0 }}>
                  <h3>{t('discover.link.title')}</h3>
                  <p className="ellipsis">{query.trim()}</p>
                  <div className="stats-line">
                    <span className="faint">
                      {kind === 'modpack' ? t('discover.link.noModpacks') : kind === 'world' ? t('discover.link.noWorlds') : t('discover.link.hint')}
                    </span>
                  </div>
                </div>
                {kind !== 'modpack' && kind !== 'world' && (
                  <div className="actions">
                    {!target && (
                      <select
                        className="select"
                        value={linkInto ?? instances[0]?.id ?? ''}
                        onChange={(e) => setLinkInto(e.target.value)}
                        aria-label={t('discover.link.into')}
                      >
                        {instances.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <button className="btn primary sm" disabled={linking || (!target && !instances.length)} onClick={() => void installLink()}>
                      {linking ? <Loader2 className="spin" /> : <Download />} {t('common.install')}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : needsKey ? (
            <Empty icon={<KeyRound />} title={t('discover.noKey.title')}>
              {t('discover.noKey.body')}
            </Empty>
          ) : error ? (
            <Empty icon={<X />} title={t('discover.error.title', { source: sourceInfo.label })}>
              {error}
            </Empty>
          ) : !hits ? (
            <div className="results">
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="skeleton" />
              ))}
            </div>
          ) : !shown?.length && !hasMore ? (
            <Empty icon={<Search />} title={t('discover.empty.title')}>
              {t('discover.empty.body')}
            </Empty>
          ) : (
            <div className="results">
              {shown!.map((h) => {
                const have = installed.get(h.id)
                const isSelected = selected.has(h.id)
                const state = installing[h.id]
                const why = blockedWhy(h)
                return (
                  <div
                    key={h.id}
                    className={`result ${isSelected ? 'selected' : ''} ${why && !have ? 'unavailable' : ''}`}
                    onContextMenu={(e) => openContextMenu(e, resultMenu(h, e.currentTarget))}
                  >
                    {canSelect && (
                      <button
                        className={`check ${isSelected ? 'on' : ''}`}
                        role="checkbox"
                        aria-checked={isSelected}
                        aria-label={t('discover.result.select', { title: h.title })}
                        disabled={!!have || state === 'busy' || !!why}
                        title={have ? t('discover.result.alreadyInstalled') : (why ?? t('discover.result.selectTooltip'))}
                        onClick={() => toggleSelect(h)}
                      >
                        {isSelected && <Check strokeWidth={3} />}
                      </button>
                    )}
                    {/* The site it comes from is on its picture too, so a list can be read at a glance. */}
                    <div className="ico-wrap">
                      <div className="ico">{h.iconUrl ? <img decoding="async" src={h.iconUrl} alt="" loading="lazy" /> : <Blocks />}</div>
                      <span className="ico-source" title={siteLabel(h.source)}>
                        <SourceMark source={h.source} color={colorOf(h.source)} />
                      </span>
                    </div>
                    <div className="grow">
                      <h3>
                        <button className="result-title" onClick={() => openDetails(h)}>
                          {h.title}
                        </button>
                        <small>{t('discover.result.by', { author: h.author })}</small>
                      </h3>
                      <p>{h.description}</p>
                      <div className="stats-line">
                        {/* Where it comes from, first and on every result; then anywhere else the same thing is. */}
                        <SourceBadge source={h.source} label={siteLabel(h.source)} color={colorOf(h.source)} />
                        {h.also?.map((a) => (
                          <SourceBadge
                            key={a.source}
                            also
                            source={a.source}
                            label={siteLabel(a.source)}
                            color={colorOf(a.source)}
                            title={t('discover.alsoOn', { sources: siteLabel(a.source) })}
                          />
                        ))}
                        {h.source === 'github' ? (
                          <span title={t('discover.result.stars')}>
                            <Star /> {compact(h.follows)}
                          </span>
                        ) : (
                          <>
                            <span>
                              <Download /> {compact(h.downloads)}
                            </span>
                            {h.follows > 0 && (
                              <span>
                                <Heart /> {compact(h.follows)}
                              </span>
                            )}
                          </>
                        )}
                        <span>
                          <Calendar /> {t('discover.result.updated', { when: timeAgo(h.updated, true) })}
                        </span>
                        {h.categories.slice(0, 3).map((c) => (
                          <span key={c} className="chip">
                            {categoryLabel(c)}
                          </span>
                        ))}
                        {h.horizon?.native && (
                          <span className="chip" title={t('native.chipHint')}>
                            {t('discover.horizon.nativeChip')}
                          </span>
                        )}
                      </div>
                      {why && !have && <p className="hint">{why}</p>}
                    </div>
                    <div className="actions">
                      {have ? (
                        <>
                          <span className="chip success">
                            <Check /> {have.versionNumber ? t('discover.result.installedVersion', { version: have.versionNumber }) : t('common.installed')}
                          </span>
                          <button className="btn sm" onClick={() => chooseVersion(h)}>
                            <Repeat /> {t('discover.result.changeVersion')}
                          </button>
                        </>
                      ) : state === 'done' ? (
                        <button className="btn sm" disabled>
                          <Check /> {t('common.installed')}
                        </button>
                      ) : why ? (
                        <button className="btn sm" disabled title={why}>
                          <Ban /> {blockedLabel(h)}
                        </button>
                      ) : (
                        <>
                          <button
                            className="btn primary sm"
                            onClick={(e) => void install(h, undefined, undefined, e.currentTarget)}
                            disabled={state === 'busy'}
                            title={t('discover.result.installLatestHint')}
                          >
                            {state === 'busy' ? <Loader2 className="spin" /> : <Download />}{' '}
                            {h.kind === 'modpack' ? t('discover.result.installPack') : h.kind === 'plugin' ? t('project.installOnServer') : t('common.install')}
                          </button>
                          {h.kind !== 'plugin' && (
                            <button className="btn sm" onClick={() => chooseVersion(h)} disabled={state === 'busy'}>
                              {t('discover.result.chooseVersion')} <ChevronDown />
                            </button>
                          )}
                        </>
                      )}
                      <button className="btn ghost sm" onClick={() => openDetails(h)}>
                        <Info /> {t('discover.result.details')}
                      </button>
                    </div>
                  </div>
                )
              })}
              {hasMore && (
                <AutoLoadMore
                  onLoad={more}
                  loading={loadingMore}
                  count={hits.length}
                  label={t('discover.loadMore')}
                  style={{ alignSelf: 'center', marginTop: 8 }}
                />
              )}
            </div>
          )}

          {selected.size > 0 && (
            <div className="select-bar" ref={selectBar}>
              <ListChecks size={18} />
              <button
                className="select-count"
                aria-expanded={showSelection}
                title={bySite.map(([s, list]) => t('discover.selection.bySource', { source: s.label, count: list.length })).join('\n')}
                onClick={() => setShowSelection((v) => !v)}
              >
                <span>{rich('discover.selection.count', { b: (s) => <b>{s}</b> }, { count: selected.size })}</span>
                {bySite.length > 1 && (
                  <span className="select-sites" aria-hidden>
                    {bySite.map(([s, list]) => (
                      <span key={s.value}>
                        <SourceMark source={s.value} color={s.color} />
                        {list.length}
                      </span>
                    ))}
                  </span>
                )}
                <ChevronUp className="chev" aria-label={t('discover.selection.show')} />
              </button>
              <button className="btn ghost sm" onClick={() => setSelected(new Map())}>
                {t('discover.selection.clear')}
              </button>
              <button
                className="btn primary sm"
                disabled={[...selected.keys()].some((id) => installing[id] === 'busy')}
                onClick={() => (target ? void installMany([...selected.values()], target) : setPicking([...selected.values()]))}
              >
                {[...selected.keys()].some((id) => installing[id] === 'busy') ? <Loader2 className="spin" /> : <Download />}{' '}
                {checking
                  ? t('discover.dupes.checking')
                  : selected.size === 1
                    ? target
                      ? t('discover.selection.installOneInto', { instance: target.name })
                      : t('discover.selection.installOne')
                    : target
                      ? t('discover.selection.installAllInto', { count: selected.size, instance: target.name })
                      : t('discover.selection.installAll', { count: selected.size })}
              </button>
              {showSelection && (
                <div className="select-pop">
                  {bySite.map(([s, list]) => (
                    <div key={s.value}>
                      <h4>
                        <SourceMark source={s.value} color={s.color} /> {s.label}
                        <b>{list.length}</b>
                      </h4>
                      {list.map((h) => (
                        <div key={h.id} className="select-item">
                          <span className="thumb">{h.iconUrl ? <img loading="lazy" decoding="async" src={h.iconUrl} alt="" /> : <Blocks />}</span>
                          <span className="ellipsis">{h.title}</span>
                          <button className="btn ghost icon sm" aria-label={t('discover.selection.remove', { title: h.title })} onClick={() => toggleSelect(h)}>
                            <X />
                          </button>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {picking && (
        <PickInstance
          hits={picking}
          version={pickedVersion?.number}
          onClose={() => {
            setPicking(undefined)
            setPickedVersion(undefined)
          }}
          onInstall={(inst) => (picking.length === 1 ? void install(picking[0], inst, pickedVersion?.id) : void installMany(picking, inst))}
          onInstallServer={(server) => void installOnServer(picking, server, pickedVersion?.id)}
          onChooseVersion={(inst) => setChoosing({ hit: picking[0], inst })}
        />
      )}

      {nativeAsk && <NativeInstallNotice names={nativeAsk.names} onAnswer={nativeAsk.answer} />}

      {posting && <CommunityProjects onClose={() => setPosting(false)} categoryOptions={CATEGORY_FILTERS} categoryLabel={categoryLabel} />}
      {worldWarn && (
        <Modal
          title={t('discover.world.otherVersion.title')}
          onClose={() => worldWarn.answer(false)}
          footer={
            <>
              <button className="btn ghost" onClick={() => worldWarn.answer(false)}>
                {t('common.cancel')}
              </button>
              <button className="btn primary" onClick={() => worldWarn.answer(true)}>
                <Download /> {t('discover.world.otherVersion.install')}
              </button>
            </>
          }
        >
          <p>
            {t('discover.world.otherVersion.body', {
              title: worldWarn.hit.title,
              versions: worldWarn.versions.join(', '),
              instance: worldWarn.inst.name,
              version: worldWarn.inst.mcVersion
            })}
          </p>
        </Modal>
      )}

      {asking && <DuplicatesDialog rows={asking.rows} instance={asking.inst} total={asking.total} sites={SOURCES} onAnswer={asking.answer} />}

      {choosing && (
        <VersionPicker
          projectId={choosing.hit.id}
          title={choosing.hit.title}
          instance={choosing.inst}
          currentVersionId={choosing.current?.versionId}
          load={
            choosing.hit.kind === 'world' && choosing.inst
              ? () => {
                  const mc = choosing.inst!.mcVersion
                  return api.content
                    .versions(choosing.hit.id, choosing.inst!.id)
                    .then((list) => list.map((v) => ({ ...v, compatible: v.gameVersions.length ? v.gameVersions.includes(mc) : undefined })))
                }
              : undefined
          }
          onClose={() => setChoosing(undefined)}
          onPick={async (versionId) => {
            const { hit, inst, current } = choosing
            if (current && inst) {
              try {
                await api.content.changeVersion(inst.id, hit.kind, current.filename, versionId)
                toast(t('discover.toast.versionChanged', { title: hit.title }))
                await loadInstalled()
              } catch (e) {
                toast((e as Error).message, 'error')
                throw e
              }
            } else if (!(await install(hit, inst, versionId))) throw new Error('install failed')
          }}
        />
      )}
    </div>
  )
}

/** Shown when installing from Discover without an instance selected. */
function PickInstance({
  hits,
  onClose,
  onInstall,
  onInstallServer,
  onChooseVersion,
  version
}: {
  hits: Hit[]
  onClose: () => void
  onInstall: (inst: Instance) => void
  /** Mods only: onto one of this PC's servers instead. */
  onInstallServer: (server: ServerInfo) => void
  onChooseVersion: (inst: Instance) => void
  /** A version already chosen (from a details page): installed instead of the latest. */
  version?: string
}) {
  const { instances, setNewInstanceOpen } = useStore()
  const [selected, setSelected] = useState<Instance>()
  const [server, setServer] = useState<ServerInfo>()
  const needsLoader = hits.some((h) => h.kind === 'mod')
  // ResinCraft's plugins only go onto servers.
  const plugins = hits.every((h) => h.kind === 'plugin')
  const pins = usePinnedInstances()
  const usable = plugins
    ? []
    : pinnedFirst(
        instances.filter((i) => i.loader !== 'horizon' && (!needsLoader || i.loader !== 'vanilla')),
        pins
      )
  const single = hits.length === 1
  // Servers take mods from Modrinth and CurseForge (what their Mods tab installs from), and ResinCraft's plugins.
  const forServers = plugins || hits.every((h) => h.kind === 'mod' && !!serverProject(h))
  const [loaded, setLoaded] = useState(false)
  const [servers, setServers] = useState<ServerInfo[]>([])
  useEffect(() => {
    if (!forServers) return
    let live = true
    api.server
      .list()
      .then((list) => live && setServers(list.filter(plugins ? takesPlugins : takesMods)))
      .catch(() => {})
      .finally(() => live && setLoaded(true))
    return () => {
      live = false
    }
  }, [forServers])
  const done = (fn: (i: Instance) => void) => () => {
    fn(selected!)
    onClose()
  }
  const pickInstance = (i: Instance) => {
    setSelected(i)
    setServer(undefined)
  }
  const pickServer = (s: ServerInfo) => {
    setServer(s)
    setSelected(undefined)
  }

  return (
    <Modal
      title={single ? t('discover.pick.titleOne', { title: hits[0].title }) : t('discover.pick.titleMany', { count: hits.length })}
      subtitle={
        plugins
          ? t('discover.pick.subtitlePlugin')
          : single
          ? t(servers.length ? 'discover.pick.subtitleServer' : 'discover.pick.subtitleOne')
          : t('discover.pick.subtitleMany', {
              titles: new Intl.ListFormat(currentLanguage(), { style: 'short', type: 'unit' }).format(hits.map((h) => h.title))
            })
      }
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          {single && !version && !plugins && (
            <button className="btn" disabled={!selected} onClick={done(onChooseVersion)}>
              {t('discover.result.chooseVersion')} <ChevronDown />
            </button>
          )}
          <button
            className="btn primary"
            disabled={!selected && !server}
            onClick={() => {
              if (server) onInstallServer(server)
              else onInstall(selected!)
              onClose()
            }}
          >
            <Download />{' '}
            {version
              ? t('versionPicker.install', { version })
              : single
                ? t('discover.pick.installLatest')
                : t('discover.selection.installAll', { count: hits.length })}
          </button>
        </>
      }
    >
      {plugins && servers.length === 0 ? (
        loaded ? (
          <div className="callout">
            <Server />
            <div>{t('discover.pick.noPluginServer')}</div>
          </div>
        ) : (
          <div className="skeleton" style={{ height: 80 }} />
        )
      ) : usable.length === 0 && servers.length === 0 ? (
        <div className="callout">
          <Blocks />
          <div>
            {rich(needsLoader ? 'discover.pick.noModInstance' : 'discover.pick.noInstance', {
              link: (s) => (
                <button
                  className="link"
                  onClick={() => {
                    onClose()
                    setNewInstanceOpen(true)
                  }}
                >
                  {s}
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="version-list pick-list" style={{ maxHeight: 320 }}>
          {servers.length > 0 && usable.length > 0 && <div className="pick-head">{t('discover.pick.instances')}</div>}
          {usable.map((i) => (
            <button key={i.id} className={selected?.id === i.id ? 'on' : ''} onClick={() => pickInstance(i)}>
              <InstanceTile inst={i} className="pick-tile" />
              {i.name}
              {pins.includes(i.id) && <Pin className="pick-pin" aria-label={t('menu.instance.pinned')} />}
              <span className="date">{describe(i)}</span>
            </button>
          ))}
          {servers.length > 0 && <div className="pick-head">{t('discover.pick.servers')}</div>}
          {servers.map((s) => (
            <button key={s.id} className={server?.id === s.id ? 'on' : ''} onClick={() => pickServer(s)}>
              <span className="tile pick-tile">
                {s.iconUrl ? <img src={s.iconUrl} alt="" draggable={false} /> : <BlockArt seed={s.id} color="#b26bff" />}
              </span>
              {s.name}
              <span className="date">
                {s.mcVersion} · {plugins || !s.loader ? SERVER_LABEL[s.type] : LOADER_LABEL[s.loader]}
              </span>
            </button>
          ))}
        </div>
      )}
    </Modal>
  )
}
