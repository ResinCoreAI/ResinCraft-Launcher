// The server software picker of the New server window (the `sv-one` layout): search and groups down the side, the
// types in the middle, and what's picked on the right with its version fields. This PC's servers offer every type;
// FreeMcHosting offers the ones the launcher can put on a server there (FMCH_SWITCHABLE).
import { useEffect, useState, type ReactNode } from 'react'
import {
  Blocks,
  Combine,
  Cpu,
  Fish,
  FlaskConical,
  Hammer,
  Layers,
  Leaf,
  Network,
  Pickaxe,
  Plug,
  Puzzle,
  Search,
  Server,
  Smartphone,
  Sparkles,
  Star,
  Sunrise
} from 'lucide-react'
import type { ServerKind } from '@shared/types'
import { api } from '../api'
import { t, type Key } from '../i18n'

export const SERVER_LABEL: Record<ServerKind, string> = {
  vanilla: 'Vanilla',
  paper: 'Paper',
  purpur: 'Purpur',
  folia: 'Folia',
  spigot: 'Spigot',
  leaf: 'Leaf',
  pufferfish: 'Pufferfish',
  craftbukkit: 'CraftBukkit',
  sponge: 'Sponge',
  mohist: 'Mohist',
  magma: 'Magma',
  catserver: 'CatServer',
  crucible: 'Crucible',
  spongeforge: 'SpongeForge',
  cardboard: 'Cardboard',
  velocity: 'Velocity',
  bungeecord: 'BungeeCord',
  waterfall: 'Waterfall',
  travertine: 'Travertine',
  waterdogpe: 'WaterdogPE',
  geyser: 'Geyser',
  glowstone: 'Glowstone',
  cuberite: 'Cuberite',
  pumpkin: 'Pumpkin',
  horizon: 'Horizon',
  fabric: 'Fabric',
  quilt: 'Quilt',
  forge: 'Forge',
  neoforge: 'NeoForge',
  arclight: 'Arclight',
  bedrock: 'Bedrock',
  pocketmine: 'PocketMine-MP',
  nukkit: 'Nukkit',
  powernukkitx: 'PowerNukkitX',
  nukkitpm1: 'Nukkit PetteriM1',
  canvas: 'Canvas',
  divinemc: 'DivineMC',
  leaves: 'Leaves',
  aspaper: 'ASPaper',
  pluto: 'Pluto',
  youer: 'Youer',
  legacyfabric: 'Legacy Fabric',
  velocityctd: 'Velocity-CTD',
  loohplimbo: 'LooHP Limbo',
  nanolimbo: 'NanoLimbo'
}

/** A tile in the picker: a server type, or "snapshot" (a vanilla server on a snapshot). */
export type Pick = ServerKind | 'snapshot'

/** Logos: Modrinth's loader icons where there is one, else one of ours. */
const MODRINTH_ICON: Partial<Record<Pick, string>> = {
  vanilla: 'vanilla',
  paper: 'paper',
  purpur: 'purpur',
  folia: 'folia',
  spigot: 'spigot',
  fabric: 'fabric',
  quilt: 'quilt',
  forge: 'forge',
  neoforge: 'neoforge'
}
const OWN_ICON: Partial<Record<Pick, ReactNode>> = {
  snapshot: <FlaskConical />,
  leaf: <Leaf />,
  pufferfish: <Fish />,
  craftbukkit: <Hammer />,
  sponge: <Layers />,
  mohist: <Combine />,
  magma: <Combine />,
  catserver: <Combine />,
  crucible: <Combine />,
  spongeforge: <Combine />,
  cardboard: <Combine />,
  velocity: <Network />,
  bungeecord: <Network />,
  waterfall: <Network />,
  travertine: <Network />,
  waterdogpe: <Network />,
  geyser: <Network />,
  glowstone: <Sparkles />,
  cuberite: <Cpu />,
  pumpkin: <Cpu />,
  horizon: <Sunrise />,
  arclight: <Combine />,
  bedrock: <Smartphone />,
  pocketmine: <Smartphone />,
  nukkit: <Smartphone />,
  powernukkitx: <Smartphone />,
  nukkitpm1: <Smartphone />,
  canvas: <Layers />,
  divinemc: <Sparkles />,
  leaves: <Leaf />,
  aspaper: <Layers />,
  pluto: <Plug />,
  youer: <Combine />,
  legacyfabric: <Blocks />,
  velocityctd: <Network />,
  loohplimbo: <Cpu />,
  nanolimbo: <Cpu />
}
let iconCache: Promise<Record<string, string>> | undefined

/** Modrinth's icons as CSS masks (so they take the tile's colour), loaded once. */
export function useSoftwareIcons(): Record<string, string> {
  const [icons, setIcons] = useState<Record<string, string>>({})
  useEffect(() => {
    iconCache ??= api.server.softwareIcons().catch(() => ({}))
    let live = true
    void iconCache.then((raw) => {
      if (!live) return
      const masks: Record<string, string> = {}
      for (const [name, svg] of Object.entries(raw)) {
        // As an image, an SVG needs its namespaces declared; some of these leave them out.
        let full = svg.includes('xmlns=') ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
        if (full.includes('xlink:') && !full.includes('xmlns:xlink')) full = full.replace('<svg', '<svg xmlns:xlink="http://www.w3.org/1999/xlink"')
        masks[name] = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(full)}")`
      }
      setIcons(masks)
    })
    return () => {
      live = false
    }
  }, [])
  return icons
}

export function SoftwareLogo({ kind, icons }: { kind: Pick; icons: Record<string, string> }) {
  const mask = MODRINTH_ICON[kind] && icons[MODRINTH_ICON[kind]!]
  return (
    <span className="sv-logo" aria-hidden>
      {mask ? <span className="sv-logo-mask" style={{ maskImage: mask, WebkitMaskImage: mask }} /> : (OWN_ICON[kind] ?? <Server />)}
    </span>
  )
}
export const pickLabel = (k: Pick) => (k === 'snapshot' ? 'Snapshot' : SERVER_LABEL[k])

export type PickGroup = { title: Key; types: Pick[] }
export const GROUPS: PickGroup[] = [
  { title: 'servers.create.groupVanilla', types: ['vanilla', 'snapshot'] },
  {
    title: 'servers.create.groupPlugins',
    types: ['paper', 'purpur', 'folia', 'spigot', 'leaf', 'pufferfish', 'craftbukkit', 'sponge', 'canvas', 'divinemc', 'leaves', 'aspaper', 'pluto']
  },
  { title: 'servers.create.groupMods', types: ['fabric', 'quilt', 'forge', 'neoforge', 'legacyfabric'] },
  { title: 'servers.create.groupHybrid', types: ['arclight', 'mohist', 'youer', 'magma', 'catserver', 'crucible', 'spongeforge', 'cardboard'] },
  { title: 'servers.create.groupProxy', types: ['velocity', 'velocityctd', 'bungeecord', 'waterfall', 'travertine', 'waterdogpe', 'geyser'] },
  { title: 'servers.create.groupLimbo', types: ['loohplimbo', 'nanolimbo'] },
  { title: 'servers.create.groupOther', types: ['glowstone', 'cuberite', 'pumpkin', 'horizon'] },
  { title: 'servers.create.groupBedrock', types: ['bedrock', 'pocketmine', 'nukkit', 'powernukkitx', 'nukkitpm1'] }
]

/** The one most people want in each group, marked on its card and offered first. */
export const BEST: Partial<Record<Key, Pick>> = {
  'servers.create.groupVanilla': 'vanilla',
  'servers.create.groupPlugins': 'paper',
  'servers.create.groupMods': 'neoforge',
  'servers.create.groupHybrid': 'arclight',
  'servers.create.groupProxy': 'velocity',
  'servers.create.groupBedrock': 'bedrock'
}
export const isBest = (k: Pick) => Object.values(BEST).includes(k)

/** "Start here": what the server is for, each with its best pick. */
export type Intent = { id: string; title: Key; body: Key; pick: Pick; icon: ReactNode }
export const INTENTS: Intent[] = [
  { id: 'vanilla', title: 'servers.create.intent.vanilla', body: 'servers.create.intent.vanilla.body', pick: 'vanilla', icon: <Pickaxe /> },
  { id: 'plugins', title: 'servers.create.intent.plugins', body: 'servers.create.intent.plugins.body', pick: 'paper', icon: <Plug /> },
  { id: 'mods', title: 'servers.create.intent.mods', body: 'servers.create.intent.mods.body', pick: 'neoforge', icon: <Puzzle /> },
  { id: 'bedrock', title: 'servers.create.intent.bedrock', body: 'servers.create.intent.bedrock.body', pick: 'bedrock', icon: <Smartphone /> }
]

/** The picker: `groups` down the side ("Start here" first, with `intents`), the types in the middle, and the pick
 * on the right: its logo, what it is, then `children` (version fields, the name). */
export function SoftwarePicker({
  groups,
  intents,
  kind,
  onChoose,
  best = isBest,
  children
}: {
  groups: PickGroup[]
  intents: Intent[]
  kind: Pick
  onChoose: (k: Pick) => void
  best?: (k: Pick) => boolean
  children?: ReactNode
}) {
  const [browse, setBrowse] = useState<'start' | number>('start')
  const [find, setFind] = useState('')
  const icons = useSoftwareIcons()
  const all = groups.flatMap((g) => g.types.map((k) => ({ k, group: g.title })))
  const needle = find.trim().toLowerCase()
  const found = needle ? all.filter(({ k }) => `${pickLabel(k)} ${t(`servers.type.${k}` as Key)}`.toLowerCase().includes(needle)) : []
  const groupOf = (k: Pick) => all.find((x) => x.k === k)?.group
  return (
    <div className="sv-one" data-guide-tour="newServer">
      {/* A: search and the groups down the side. */}
      <nav className="sv-rail" aria-label={t('servers.create.mode.software')}>
        <div className="search">
          <Search />
          <input className="input" placeholder={t('servers.create.searchAll', { count: all.length })} value={find} onChange={(e) => setFind(e.target.value)} />
        </div>
        <button className={`sv-rail-item ${!needle && browse === 'start' ? 'on' : ''}`} onClick={() => (setFind(''), setBrowse('start'))}>
          <Star /> {t('servers.create.start')}
        </button>
        <span className="sv-rail-sep" />
        {groups.map((g, i) => (
          <button key={g.title} className={`sv-rail-item ${!needle && browse === i ? 'on' : ''}`} onClick={() => (setFind(''), setBrowse(i))}>
            {t(g.title)}
            <em>{g.types.length}</em>
          </button>
        ))}
      </nav>

      <div className="sv-middle">
        {needle ? (
          // C: one list across every group.
          <>
            <div className="sv-mid-head">
              <b>“{find.trim()}”</b>
              <span className="hint">{t('servers.create.found', { count: found.length })}</span>
            </div>
            {found.length ? (
              <div className="sv-kind-results">
                {found.map(({ k, group }) => (
                  <button key={k} className={`sv-result ${k === kind ? 'on' : ''}`} aria-pressed={k === kind} onClick={() => onChoose(k)}>
                    <SoftwareLogo kind={k} icons={icons} />
                    <span className="sv-type-text grow">
                      <b>{pickLabel(k)}</b>
                      <span>{t(`servers.type.${k}` as Key)}</span>
                    </span>
                    <span className={`chip ${best(k) ? 'accent' : ''}`}>{best(k) ? t('servers.create.best') : t(group)}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="hint">{t('servers.create.noMatch')}</p>
            )}
          </>
        ) : browse === 'start' ? (
          // B: what it's for, each with its best pick.
          <>
            <div className="sv-mid-head">
              <b>{t('servers.create.intentTitle')}</b>
              <span className="hint">{t('servers.create.intentHint')}</span>
            </div>
            <div className="sv-intents">
              {intents.map((i) => (
                <button key={i.id} className={`sv-intent ${i.pick === kind ? 'on' : ''}`} aria-pressed={i.pick === kind} onClick={() => onChoose(i.pick)}>
                  <span className="sv-intent-ico">{i.icon}</span>
                  <b>{t(i.title)}</b>
                  <span className="sv-intent-body">{t(i.body)}</span>
                  <span className="sv-intent-pick">
                    <SoftwareLogo kind={i.pick} icons={icons} />
                    {pickLabel(i.pick)}
                    {best(i.pick) && <span className="chip accent">{t('servers.create.best')}</span>}
                  </span>
                </button>
              ))}
            </div>
            <p className="hint">{t('servers.create.browseHint')}</p>
          </>
        ) : (
          // A: one group at a time.
          <>
            <div className="sv-mid-head">
              <b>{t(groups[browse].title)}</b>
              <span className="hint">{groups[browse].types.length}</span>
            </div>
            <div className="sv-types">
              {groups[browse].types.map((k) => (
                <button key={k} className={`sv-type ${k === kind ? 'on' : ''}`} aria-pressed={k === kind} onClick={() => onChoose(k)}>
                  <SoftwareLogo kind={k} icons={icons} />
                  <span className="sv-type-text">
                    <b>{pickLabel(k)}</b>
                    <span>{t(`servers.type.${k}` as Key)}</span>
                    {best(k) && <span className="chip accent sv-best">{t('servers.create.best')}</span>}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* What's picked: what it is, then its fields. Create is in the footer. */}
      <div className="sv-detail">
        <div className="sv-detail-head">
          <SoftwareLogo kind={kind} icons={icons} />
          <b className="grow">{pickLabel(kind)}</b>
          {best(kind) && <span className="chip accent">{t('servers.create.best')}</span>}
        </div>
        <p className="hint">{t(`servers.type.${kind}` as Key)}</p>
        {groupOf(kind) && <span className="chip sv-detail-group">{t(groupOf(kind)!)}</span>}
        {children}
      </div>
    </div>
  )
}
