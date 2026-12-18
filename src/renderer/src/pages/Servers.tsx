import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import {
  Archive,
  ArrowRightLeft,
  Ban,
  Blocks,
  ClipboardCopy,
  Clock,
  Cloud,
  Copy,
  Crown,
  Eraser,
  ExternalLink,
  FolderInput,
  FolderOpen,
  FolderTree,
  Gamepad2,
  Glasses,
  Globe,
  HardDrive,
  KeyRound,
  Home as HomeIcon,
  ImagePlus,
  Info,
  Loader2,
  ChevronDown,
  ChevronUp,
  Monitor,
  MoreHorizontal,
  Play,
  Plus,
  Puzzle,
  RotateCcw,
  RotateCw,
  Search,
  Send,
  Server,
  Settings2,
  SlidersHorizontal,
  Square,
  Tag,
  Terminal,
  Trash2,
  UserMinus,
  Users,
  Wifi,
  Wrench
} from 'lucide-react'
import type {
  AntiXray,
  ContentItem,
  PlayerListKind,
  PropEntry,
  ServerCreated,
  ServerEvent,
  ServerInfo,
  RelayNameAccount,
  RelayNameEntry,
  ServerListEntry,
  ServerTunnel,
  ServerUsage
} from '@shared/types'
import { BEDROCK_SERVERS, HYBRID_SERVERS, LIMBO_SERVERS, PLUGIN_SERVERS, PROXY_SERVERS } from '@shared/types'
import { api, isConsole } from '../api'
import { BedrockJoinSettings, BedrockPlayersCell, useBedrockJoin } from '../components/BedrockJoin'
import FileManager from '../components/FileManager'
import { WebConsoleButton, WebConsoleTip } from '../components/RemoteControl'
import { ServerWebAccess } from '../components/ConsoleLogins'
import { RemotePcBanner, RemotePcPicker, useRemotePc } from '../components/RemotePcs'
import { remoteMemoryMb } from '../remotePc'
import ServerAddons from '../components/ServerAddons'
import ServerDownloads from '../components/ServerDownloads'
import { ReinstallServerModal, type ServerReinstall } from '../components/Reinstall'
import NewServerModal, { SERVER_LABEL } from '../components/NewServerModal'
import { showHostInvite } from '../components/HostInvite'
import MigrateModal from '../components/MigrateModal'
import { DomainAddress, DomainSettings } from '../components/ServerDomain'
import { ClientPackSettings, ServerListSettings } from '../components/ServerList'
import { RestoreModal } from '../components/BackupRestore'
import { ServerOriginChips, ServerPackSettings } from '../components/ServerPacks'
import { PackUpdateBadge } from '../components/PackUpdates'
import { AskLine, MoveAccountModal, NameRows, namesCount, sameAccount, useNames } from '../components/RelayNames'
import { FmchGroup, SvGroupHead, useFmchFollow, useFmchOn, type Place } from '../components/FmchHosting'
import FmchServerPage from '../components/FmchServerPage'
import EulaModal from '../components/EulaModal'
import { useFmch } from '../fmchState'
import { StoreLink } from '../components/StoreLink'
import { ServerPriority } from '../components/RelayPlan'
import { RelayNotes, RelayOutOfData, RelaySessionBanner, RelaySettings, useRelayInfo } from '../components/ServerRelay'
import {
  Avatar,
  BlockArt,
  ConfirmModal,
  Empty,
  Modal,
  openContextMenu,
  openMenuBelow,
  RackArt,
  Segmented,
  Switch,
  useCopy,
  type ContextEntry
} from '../components/ui'
import { numberLines, useInstanceTask, useStore, type ShownLine } from '../store'
import { bytes, fixed, serverPath, timeAgo } from '../util'
import { rich, t, tx, type Key } from '../i18n'
import '../servers.css'
import { hasBedrockApp } from '../platform'
import { ServerMemoryChip } from '../components/Memory'
import { size } from '../components/Storage'
import { LimitSettings, ServerLimitNotices, ServerUsageChips, gbText, storageOver, useServerUsage } from '../components/ServerLimits'
import JoinRequests from '../components/JoinRequests'
import { usePicturePicker } from '../components/ImagePicker'
import { ServerMulticore } from '../components/Multicore'
import PlayerHead from '../components/PlayerHead'
import { CommonProperties, DEFAULTS, FRIENDLY } from '../components/ServerPropertiesForm'

const MAX_LOG = 3000
const isPluginServer = (s: ServerInfo) => PLUGIN_SERVERS.includes(s.type)
/** Plugins and mods together (two tabs). */
const isHybrid = (s: ServerInfo) => HYBRID_SERVERS.includes(s.type)
const isBedrock = (s: ServerInfo) => BEDROCK_SERVERS.includes(s.type)
const isProxy = (s: ServerInfo) => PROXY_SERVERS.includes(s.type)
/** A waiting room: no world, players' data or add-ons. */
const isLimbo = (s: ServerInfo) => LIMBO_SERVERS.includes(s.type)
const live = (s: ServerInfo) => s.state === 'starting' || s.state === 'running' || s.state === 'stopping'

/** Players online: the server's own count when it's higher than the names known (it can hide names). */
function onlineCount(s: ServerInfo): number {
  return Math.max(s.players.length, s.online ?? 0)
}

type Tab = 'console' | 'players' | 'addons' | 'mods' | 'properties' | 'files' | 'access' | 'settings'

// Servers deleted in the UI and still being moved to the Recycle Bin: hidden from the list until the engine is done.
const removing = new Set<string>()
const removingListeners = new Set<() => void>()
let removingVersion = 0
const notifyRemoving = () => (removingVersion++, removingListeners.forEach((l) => l()))
function useRemoving(): number {
  return useSyncExternalStore(
    (l) => (removingListeners.add(l), () => removingListeners.delete(l)),
    () => removingVersion
  )
}

/** Deletes a server without waiting: it leaves the list at once; if the engine refuses, it comes back with why. */
/** The delete confirmation: the folder to the Recycle Bin, and its ResinCraft address released too. */
function deleteBody(s: ServerInfo) {
  const body = t('servers.settings.deleteBody')
  return s.relayName ? `${body} ${t('servers.settings.deleteReleasesName', { name: s.relayName })}` : body
}

function removeServer(s: ServerInfo, toast: (text: string, kind?: 'success' | 'error' | 'info') => void, reload: () => Promise<void>) {
  removing.add(s.id)
  notifyRemoving()
  toast(t('servers.settings.deleted', { name: s.name }))
  void api.server
    .remove(s.id)
    .catch((e) => toast((e as Error).message, 'error'))
    .finally(async () => {
      await reload().catch(() => {})
      removing.delete(s.id)
      notifyRemoving()
    })
}

/** Servers already warned about this session for being past their storage limit. */
const warnedFull = new Set<string>()

export default function Servers({ id, fromInstance }: { id?: string; fromInstance?: string }) {
  const { go, toast } = useStore()
  const [allServers, setServers] = useState<ServerInfo[]>()
  const removingNow = useRemoving()
  const servers = useMemo(() => allServers?.filter((s) => !removing.has(s.id)), [allServers, removingNow])
  // true, or where it runs when that's picked already (New here in a group of the list, with FreeMcHosting on).
  const [creating, setCreating] = useState<boolean | Place>(!!fromInstance)
  // FreeMcHosting (Settings → fmch): its servers in this list, and a place to make one.
  const fmchOn = useFmchOn()
  useFmchFollow(fmchOn)
  const [importing, setImporting] = useState(false)
  const [created, setCreated] = useState<ServerCreated>()
  const [eulaFor, setEulaFor] = useState<ServerInfo>()

  const load = useCallback(async () => {
    try {
      setServers(await api.server.list())
    } catch (e) {
      setServers([])
      toast((e as Error).message, 'error')
    }
  }, [toast])

  // A server being made is listed at once (with its task's progress); one that failed to make goes again.
  useEffect(() => api.on.listChanged((what) => what === 'servers' && void load()), [load])

  useEffect(() => {
    void load()
    return api.on.server((e: ServerEvent) =>
      setServers((list) => list?.map((s) => (s.id === e.serverId ? { ...s, state: e.state, players: e.players, online: e.online, net: e.net } : s)))
    )
  }, [load])

  const start = useCallback(
    async (s: ServerInfo) => {
      if (!s.eulaAccepted) return setEulaFor(s)
      try {
        await api.server.start(s.id)
      } catch (e) {
        toast((e as Error).message, 'error')
      }
    },
    [toast]
  )
  const stop = useCallback(
    async (s: ServerInfo) => {
      try {
        await (s.state === 'stopping' ? api.server.kill(s.id) : api.server.stop(s.id))
      } catch (e) {
        toast((e as Error).message, 'error')
      }
    },
    [toast]
  )

  // A server past its storage limit: said once per session (nothing is deleted; its page and row say it too).
  useEffect(() => {
    for (const s of servers ?? [])
      if (storageOver(s) && !warnedFull.has(s.id)) {
        warnedFull.add(s.id)
        toast(t('servers.usage.overToast', { name: s.name, used: size(s.storageBytes!), limit: gbText(s.storageLimitMb!) }), 'error')
      } else if (!storageOver(s)) warnedFull.delete(s.id)
  }, [servers, toast])

  const server = id ? servers?.find((s) => s.id === id) : undefined

  return (
    <div className="page">
      <RemotePcBanner />
      {id?.startsWith('fmch:') && fmchOn ? (
        <FmchServerPage key={id} id={id.slice('fmch:'.length)} />
      ) : id ? (
        servers && !server ? (
          <Empty
            icon={<Server />}
            title={t('servers.notFound')}
            action={
              <button className="btn" onClick={() => go({ page: 'servers' })}>
                {t('servers.backToList')}
              </button>
            }
          />
        ) : server ? (
          <ServerDetail key={server.id} server={server} reload={load} onStart={start} onStop={stop} />
        ) : null
      ) : (
        <ServerList servers={servers} fmchOn={fmchOn} onCreate={(place) => setCreating(place ?? true)} onImport={() => setImporting(true)} onStart={start} onStop={stop} reload={load} />
      )}

      {creating && (
        <NewServerModal
          fromInstance={fromInstance}
          fmch={fmchOn}
          place={typeof creating === 'string' ? creating : undefined}
          onClose={() => setCreating(false)}
          onCreated={async (r, from) => {
            setCreating(false)
            await load()
            toast(t('servers.create.done', { name: r.server.name }))
            // Made from an instance (Host this instance): the next step is inviting friends.
            if (from) showHostInvite({ serverId: r.server.id, name: r.server.name, instanceId: from, place: 'pc', dropped: r.dropped })
            else if (r.dropped.length || r.pending.length || r.builtPack) setCreated(r)
            go({ page: 'servers', id: r.server.id })
          }}
          onInvite={showHostInvite}
        />
      )}
      {created && <CreatedSummary result={created} onClose={() => setCreated(undefined)} />}
      {importing && <MigrateModal servers onClose={() => setImporting(false)} onImported={() => void load()} />}
      {eulaFor && (
        <EulaModal
          name={eulaFor.name}
          onClose={() => setEulaFor(undefined)}
          onAgree={async () => {
            await api.server.acceptEula(eulaFor.id)
            setEulaFor(undefined)
            await load()
            await start({ ...eulaFor, eulaAccepted: true })
          }}
        />
      )}
    </div>
  )
}

// ---------- List ----------

function ServerIcon({ s, size = 48 }: { s: ServerInfo; size?: number }) {
  return (
    <div className="sv-icon" style={{ width: size, height: size }}>
      {s.iconUrl ? <img loading="lazy" decoding="async" src={s.iconUrl} alt="" /> : <BlockArt seed={s.id} color={isPluginServer(s) ? '#22d3ee' : s.loader ? '#b26bff' : '#39e58c'} />}
    </div>
  )
}

/** The picture as a PNG small enough for one relay call: smaller sizes until it fits (a 64 px icon always does). */
async function shrinkPicture(dataUrl: string): Promise<string> {
  const MAX = 60_000
  if (dataUrl.length <= MAX) return dataUrl
  const img = new Image()
  img.src = dataUrl
  await img.decode()
  let out = dataUrl
  for (const size of [256, 128, 96, 64]) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const side = Math.min(img.naturalWidth, img.naturalHeight)
    canvas.getContext('2d')?.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size)
    out = canvas.toDataURL('image/png')
    if (out.length <= MAX) break
  }
  return out
}

/** Settings → the server's picture: click to choose one (cropped square), or remove it. */
function ServerIconPicker({ s, onChanged }: { s: ServerInfo; onChanged: () => Promise<void> }) {
  const { toast } = useStore()
  const [busy, setBusy] = useState(false)
  const pc = useRemotePc()
  const apply = async (dataUrl: string | null) => {
    setBusy(true)
    try {
      // A picture for another PC goes through one relay call (64 KB at most).
      await api.server.setIcon(s.id, dataUrl && (pc || isConsole) ? await shrinkPicture(dataUrl) : dataUrl)
      await onChanged()
      toast(t(dataUrl ? (live(s) ? 'servers.icon.setRestart' : 'servers.icon.set') : 'servers.icon.removed'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const { open, modal } = usePicturePicker(
    'icon',
    (url) => void apply(url),
    (m) => toast(m, 'error')
  )
  return (
    <div className="row" style={{ gap: 10 }}>
      <button
        type="button"
        className="pic-icon-btn sv-icon-pick"
        disabled={busy}
        onClick={open}
        title={t('servers.icon.choose')}
        aria-label={t('servers.icon.choose')}
      >
        <ServerIcon s={s} size={56} />
        <span className="pic-overlay" aria-hidden="true">
          {busy ? <Loader2 className="spin" /> : <ImagePlus />}
        </span>
      </button>
      {s.iconUrl && (
        <button type="button" className="link" disabled={busy} onClick={() => void apply(null)}>
          {t('art.remove')}
        </button>
      )}
      {modal}
    </div>
  )
}

function StatePill({ s }: { s: ServerInfo }) {
  return (
    <span className={`sv-state ${s.state}`}>
      <i />
      {t(`servers.state.${s.state}` as Key)}
    </span>
  )
}

function describeServer(s: ServerInfo): string {
  return `${SERVER_LABEL[s.type]} ${s.mcVersion}`
}

function StartStop({ s, onStart, onStop, size = '' }: { s: ServerInfo; onStart: (s: ServerInfo) => void; onStop: (s: ServerInfo) => void; size?: 'lg' | '' }) {
  // Being made, reinstalled or switched to another pack version: Start waits for that, and shows how far it is.
  const task = useInstanceTask(s.id)
  if (task && s.state === 'stopped')
    return (
      <button className={`play-btn primary btn ${size}`} disabled title={task.title}>
        <Loader2 className="spin" /> {task.progress != null ? `${Math.round(task.progress * 100)}%` : t('servers.working')}
      </button>
    )
  if (s.state === 'starting' || s.state === 'running')
    return (
      <button className={`btn ${size} sv-stop`} onClick={() => onStop(s)}>
        <Square /> {t('servers.stop')}
      </button>
    )
  if (s.state === 'stopping')
    return (
      <button className={`btn ${size} danger`} onClick={() => onStop(s)} title={t('servers.killHint')}>
        <Loader2 className="spin" /> {t('servers.forceStop')}
      </button>
    )
  return (
    <button className={`play-btn primary btn ${size}`} onClick={() => onStart(s)}>
      <Play /> {t('servers.start')}
    </button>
  )
}

/** Stops a server, waits until the engine reports it stopped, then starts it again. */
async function restart(s: ServerInfo, onStart: (s: ServerInfo) => void, onStop: (s: ServerInfo) => void) {
  await new Promise<void>((resolve) => {
    const done = () => {
      off()
      clearTimeout(giveUp)
      resolve()
    }
    const off = api.on.server((e) => e.serverId === s.id && (e.state === 'stopped' || e.state === 'crashed') && done())
    const giveUp = setTimeout(done, 120_000)
    onStop(s)
  })
  onStart({ ...s, state: 'stopped' })
}

function ServerList({
  servers,
  fmchOn,
  onCreate,
  onImport,
  onStart,
  onStop,
  reload
}: {
  servers?: ServerInfo[]
  /** FreeMcHosting is on: this PC's and FMCH's servers in groups, with filters. */
  fmchOn: boolean
  onCreate: (place?: Place) => void
  onImport: () => void
  onStart: (s: ServerInfo) => void
  onStop: (s: ServerInfo) => void
  reload: () => Promise<void>
}) {
  const { go, toast, info, accounts: signedIn, activeAccount, switchAccount } = useStore()
  const copy = useCopy()
  const [deleting, setDeleting] = useState<ServerInfo>()
  const [moving, setMoving] = useState<ServerInfo>()
  // Another PC's servers: its folders aren't here. On your own PCs you can make and import servers there too.
  const pc = useRemotePc()
  const canMake = !pc?.shared
  const fmch = useFmch()
  const [filter, setFilter] = useState<'all' | Place>('all')
  // Every signed-in account's servers and reserved names, each under its account (this PC only).
  const local = !pc && !isConsole
  const { names, load: loadNames } = useNames()
  const [order, setOrder] = useState(readOrder)
  const groups = useMemo(() => accountGroups(names?.available ? names : undefined, servers ?? [], activeAccount?.uuid, order), [names, servers, activeAccount?.uuid, order])
  /** Moves an account's block one place up (-1) or down (1); the order is kept on this PC. */
  const moveAccount = (account: string, by: -1 | 1) => {
    const list = groups.filter((g) => g.account).map((g) => g.account)
    const i = list.findIndex((a) => sameAccount(a, account))
    const j = i + by
    if (i < 0 || j < 0 || j >= list.length) return
    ;[list[i], list[j]] = [list[j], list[i]]
    localStorage.setItem(ORDER_KEY, JSON.stringify(list))
    setOrder(list)
  }
  const sortable = groups.filter((g) => g.account).length > 1
  const grouped = local && !!names?.available
  const nameAccounts = names?.accounts ?? []
  const changed = async () => {
    await loadNames()
    await reload()
  }

  const menuFor = (s: ServerInfo): ContextEntry[] => {
    const up = s.state === 'starting' || s.state === 'running'
    const address = s.net?.state === 'open' && s.net.address ? s.net.address : `localhost:${s.port}`
    return [
      up
        ? { label: t('servers.stop'), icon: <Square />, onSelect: () => onStop(s) }
        : s.state === 'stopping'
          ? { label: t('servers.forceStop'), icon: <Square />, danger: true, onSelect: () => onStop(s) }
          : { label: t('servers.start'), icon: <Play />, onSelect: () => onStart(s) },
      { label: t('menu.server.restart'), icon: <RotateCw />, disabled: s.state !== 'running', onSelect: () => void restart(s, onStart, onStop) },
      { label: t('menu.server.openConsole'), icon: <Terminal />, shortcut: 'Enter', onSelect: () => go({ page: 'servers', id: s.id }) },
      '-',
      { label: t('servers.connect.copy'), icon: <Copy />, onSelect: () => void copy(address) },
      grouped && { label: t('servers.move.menu'), icon: <ArrowRightLeft />, disabled: live(s) || nameAccounts.filter((a) => !sameAccount(a.account, s.relayAccount)).length === 0, onSelect: () => setMoving(s) },
      !isConsole && !pc && { label: t('common.openFolder'), icon: <FolderOpen />, onSelect: () => void api.server.openFolder(s.id) },
      info && !pc && { label: t('menu.copyPath'), icon: <ClipboardCopy />, onSelect: () => void copy(serverPath(info.dataDir, s.id)) },
      '-',
      { label: t('common.delete'), icon: <Trash2 />, danger: true, disabled: live(s), onSelect: () => setDeleting(s) }
    ]
  }

  const rows = (list: ServerInfo[]) => (
    <div className="sv-list">
      {list.map((s) => (
        <ServerRow key={s.id} s={s} menu={menuFor(s)} onStart={onStart} onStop={onStop} />
      ))}
    </div>
  )

  const pcList = !servers ? (
      <div className="results">
        <div className="skeleton" style={{ height: 76 }} />
        <div className="skeleton" style={{ height: 76 }} />
      </div>
    ) : servers.length === 0 ? (
      <Empty
        icon={<Server />}
        art={<RackArt />}
        title={t('servers.empty.title')}
        action={
          !canMake ? undefined : (
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn primary" onClick={() => onCreate()}>
                <Plus /> {t('servers.create.button')}
              </button>
              <button data-pc-only className="btn" onClick={onImport}>
                <FolderInput /> {t('migrate.serverButton')}
              </button>
            </div>
          )
        }
      >
        {t('servers.empty.body')}
      </Empty>
    ) : (
      rows(servers)
    )

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t('servers.title')}</h1>
          <p>{t(fmchOn ? 'servers.place.subtitle' : 'servers.subtitle')}</p>
        </div>
        <div className="spacer" />
        <RemotePcPicker />
        {!pc && <WebConsoleButton />}
        {isConsole && (
          <a className="btn lg" href="/activity" title={t('servers.activityHint')}>
            <Clock /> {t('servers.activity')}
          </a>
        )}
        {canMake && (
          <button data-pc-only className="btn lg" onClick={onImport}>
            <FolderInput /> {t('migrate.serverButton')}
          </button>
        )}
        {canMake && (
          <button className="btn primary lg" onClick={() => onCreate()}>
            <Plus /> {t('servers.create.button')}
          </button>
        )}
      </div>
      {!pc && <WebConsoleTip />}

      {fmchOn && (
          <div className="sv-filter">
            <Segmented<'all' | Place>
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: <>{t('servers.place.all')}<em>{(servers?.length ?? 0) + (fmch.servers?.length ?? 0)}</em></> },
                { value: 'pc', label: <>{t('servers.remote.thisPc')}<em>{servers?.length ?? 0}</em></> },
                { value: 'fmch', label: <>{t('servers.fmch.title')}<em>{fmch.servers?.length ?? 0}</em></> }
              ]}
            />
          </div>
      )}
      {grouped && servers && groups.length > 0 ? (
        <>
          {/* FreeMcHosting is the active account's: when that isn't an account with relay names, it stands on its own. */}
          {fmchOn && filter !== 'pc' && !groups.some((g) => g.active) && <FmchGroup onCreate={() => onCreate('fmch')} />}
          {groups.map((g, i) => {
            const view = signedIn.find((a) => sameAccount(a.uuid, g.account))
            return (
              <section key={g.account || 'none'} className={`sv-account${g.active ? ' active' : ''}`}>
                <div className="sv-account-head">
                  {view ? <Avatar account={view} size={28} /> : <Tag />}
                  <div className="grow" style={{ minWidth: 0 }}>
                    <b className="ellipsis">{g.account ? g.name : t('servers.account.none')}</b>
                    <span className="hint">{g.account ? (g.info ? namesCount(g.info) : '') : t('servers.account.noneHint')}</span>
                  </div>
                  {g.active && <span className="chip compact success">{t('servers.account.inUse')}</span>}
                  {!g.active && view && (
                    <button className="btn sm" onClick={() => void switchAccount(view.id)}>
                      {t('servers.account.switch')}
                    </button>
                  )}
                  {sortable && g.account && (
                    <div className="sv-account-order">
                      <button className="btn sm icon ghost" aria-label={t('servers.account.up', { name: g.name })} title={t('servers.account.up', { name: g.name })} disabled={i === 0} onClick={() => moveAccount(g.account, -1)}>
                        <ChevronUp />
                      </button>
                      <button
                        className="btn sm icon ghost"
                        aria-label={t('servers.account.down', { name: g.name })}
                        title={t('servers.account.down', { name: g.name })}
                        disabled={!groups[i + 1]?.account}
                        onClick={() => moveAccount(g.account, 1)}
                      >
                        <ChevronDown />
                      </button>
                    </div>
                  )}
                </div>
                {filter !== 'fmch' && (
                  <>
                    <SvGroupHead
                      icon={<Monitor />}
                      title={t('servers.remote.thisPc')}
                      hint={t('servers.place.pcHint')}
                      onNew={canMake && g.active ? () => onCreate('pc') : undefined}
                    />
                    {g.servers.length === 0 ? <div className="sv-none">{t('servers.account.pcEmpty')}</div> : rows(g.servers)}
                  </>
                )}
                {fmchOn && filter !== 'pc' && g.account && (g.active ? <FmchGroup onCreate={() => onCreate('fmch')} /> : (
                  <>
                    <SvGroupHead icon={<Cloud />} title={t('servers.fmch.title')} hint={t('servers.place.fmchHint')} />
                    <div className="sv-none">{t('servers.account.fmchOther', { account: g.name })}</div>
                  </>
                ))}
                {g.account && (
                  <>
                    <SvGroupHead icon={<Tag />} title={t('servers.relayNames.title')} hint={t('servers.account.namesHint')} />
                    <NameRows list={g.names} accounts={nameAccounts} reload={changed} />
                    {g.info && <AskLine a={g.info} reload={loadNames} />}
                  </>
                )}
              </section>
            )
          })}
          {names?.error && <p className="hint bad">{tx(names.error)}</p>}
        </>
      ) : local && servers && !names ? (
        <div className="results">
          <div className="skeleton" style={{ height: 76 }} />
          <div className="skeleton" style={{ height: 76 }} />
        </div>
      ) : fmchOn ? (
        <>
          {filter !== 'fmch' && (
            <>
              <SvGroupHead icon={<Monitor />} title={t('servers.remote.thisPc')} hint={t('servers.place.pcHint')} onNew={canMake ? () => onCreate('pc') : undefined} />
              {servers?.length === 0 ? <div className="sv-none">{t('servers.place.pcEmpty')}</div> : pcList}
            </>
          )}
          {filter !== 'pc' && <FmchGroup onCreate={() => onCreate('fmch')} />}
        </>
      ) : (
        pcList
      )}
      {moving && (
        <MoveAccountModal
          what={{ server: moving }}
          from={moving.relayAccount}
          accounts={nameAccounts}
          onClose={() => setMoving(undefined)}
          onMoved={changed}
        />
      )}
      {!pc && !isConsole && <ServerPriority />}
      {!pc && !isConsole && <StoreLink />}
      {deleting && (
        <ConfirmModal
          title={t('servers.settings.deleteTitle', { name: deleting.name })}
          body={deleteBody(deleting)}
          confirm={t('common.delete')}
          onClose={() => setDeleting(undefined)}
          onConfirm={() => removeServer(deleting, toast, reload)}
        />
      )}
    </>
  )
}

/** One server on the list: click to open, right-click for its menu. */
function ServerRow({ s, menu, onStart, onStop }: { s: ServerInfo; menu: ContextEntry[]; onStart: (s: ServerInfo) => void; onStop: (s: ServerInfo) => void }) {
  const { go } = useStore()
  return (
    <div
      className={`sv-row ${s.state}`}
      onClick={() => go({ page: 'servers', id: s.id })}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && go({ page: 'servers', id: s.id })}
      onContextMenu={(e) => openContextMenu(e, menu)}
      role="button"
      tabIndex={0}
    >
      <ServerIcon s={s} />
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="name ellipsis">{s.name}</div>
        <div className="sub">
          <span className="data">{describeServer(s)}</span>
          {s.modpack && <span className="ellipsis">{s.modpack.name}</span>}
          <PackUpdateBadge target="server" id={s.id} />
          <span>{t('servers.portShort', { port: String(s.port) })}</span>
          <span>{s.lastStarted ? t('servers.lastStarted', { when: timeAgo(s.lastStarted, true) }) : t('servers.neverStarted')}</span>
          {storageOver(s) && (
            <span className="chip warn sv-over" title={t('servers.usage.overBody', { name: s.name, used: size(s.storageBytes!), limit: gbText(s.storageLimitMb!) })}>
              <HardDrive /> {t('servers.usage.overChip')}
            </span>
          )}
        </div>
      </div>
      {live(s) && (
        <span className="sv-players" title={s.players.join(', ')}>
          <Users /> {onlineCount(s)}
        </span>
      )}
      <StatePill s={s} />
      <div onClick={(e) => e.stopPropagation()}>
        <StartStop s={s} onStart={onStart} onStop={onStop} />
      </div>
    </div>
  )
}

interface AccountGroup {
  /** The account's UUID; '' for servers not tied to a signed-in account. */
  account: string
  name: string
  info?: RelayNameAccount
  active: boolean
  servers: ServerInfo[]
  names: RelayNameEntry[]
}

/** The Servers page by account: each signed-in account's servers on this PC and reserved names, the account in use
 * first, then servers not tied to one of them. */
/** The order the player put the account blocks in (account UUIDs), kept on this PC. */
const ORDER_KEY = 'resin.servers.accountOrder'
function readOrder(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(ORDER_KEY) ?? '[]') as unknown
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function accountGroups(names: { accounts: RelayNameAccount[]; names: RelayNameEntry[] } | undefined, servers: ServerInfo[], active?: string, order: string[] = []): AccountGroup[] {
  if (!names) return []
  const out: AccountGroup[] = []
  const add = (account: string, name: string) => {
    let g = out.find((x) => sameAccount(x.account, account))
    if (!g) out.push((g = { account, name, active: sameAccount(account, active), servers: [], names: [] }))
    return g
  }
  for (const a of names.accounts) add(a.account, a.accountName).info = a
  for (const n of names.names) add(n.account, n.accountName).names.push(n)
  const none: ServerInfo[] = []
  for (const s of servers) {
    const g = out.find((x) => sameAccount(x.account, s.relayAccount))
    if (g) g.servers.push(s)
    else none.push(s)
  }
  // The player's own order; accounts it doesn't have yet come after, the one in use first among them.
  const at = (g: AccountGroup) => {
    const i = order.findIndex((o) => sameAccount(o, g.account))
    return i < 0 ? order.length + (g.active ? 0 : 1) : i
  }
  out.sort((a, b) => at(a) - at(b))
  if (none.length) out.push({ account: '', name: '', active: false, servers: none, names: [] })
  return out
}

// ---------- Detail ----------

/** The account the server was made with: its head and name. The server uses that account's ResinCraft Relay plan.
 * Clicking it moves the server to another signed-in account. */
function ServerOwnerChip({ s, reload }: { s: ServerInfo; reload: () => Promise<void> }) {
  const { accounts } = useStore()
  const { names, load } = useNames()
  const [moving, setMoving] = useState(false)
  const pc = useRemotePc()
  const targets = names?.available ? names.accounts.filter((a) => !sameAccount(a.account, s.relayAccount)) : []
  const canMove = !pc && !isConsole && targets.length > 0 && !live(s)
  const owner = s.relayAccount ? accounts.find((a) => sameAccount(a.uuid, s.relayAccount)) : undefined
  if (!s.relayAccount && !canMove) return null
  const chip = !s.relayAccount ? (
    <>
      <ArrowRightLeft /> {t('servers.account.none')}
    </>
  ) : owner ? (
    <>
      <Avatar account={owner} size={16} /> {owner.username}
    </>
  ) : (
    t('servers.owner.gone')
  )
  const title = [owner ? t('servers.owner.hint', { name: owner.username }) : s.relayAccount ? t('servers.owner.goneHint') : '', canMove ? t('servers.move.menu') : '']
    .filter(Boolean)
    .join(' ')
  const cls = `chip sv-owner${owner ? '' : ' warn'}`
  return (
    <>
      {canMove ? (
        <button type="button" className={cls} title={title} onClick={() => setMoving(true)}>
          {chip}
        </button>
      ) : (
        <span className={cls} title={title}>
          {chip}
        </span>
      )}
      {moving && names && (
        <MoveAccountModal
          what={{ server: s }}
          from={s.relayAccount}
          accounts={names.accounts}
          onClose={() => setMoving(false)}
          onMoved={async () => {
            await load()
            await reload()
          }}
        />
      )}
    </>
  )
}

function ServerDetail({
  server: s,
  reload,
  onStart,
  onStop
}: {
  server: ServerInfo
  reload: () => Promise<void>
  onStart: (s: ServerInfo) => void
  onStop: (s: ServerInfo) => void
}) {
  const { go, toast, info } = useStore()
  const copy = useCopy()
  const pc = useRemotePc()
  const [tab, setTab] = useState<Tab>('console')
  const [deleting, setDeleting] = useState(false)
  const [reinstalling, setReinstalling] = useState<ServerReinstall>()
  // CPU and storage use, and the limits' warnings (ServerLimits.tsx).
  const usage = useServerUsage(s)
  const address = s.net?.state === 'open' && s.net.address ? s.net.address : `localhost:${s.port}`
  const more: ContextEntry[] = [
    { label: t('menu.server.restart'), icon: <RotateCw />, disabled: s.state !== 'running', onSelect: () => void restart(s, onStart, onStop) },
    s.state === 'stopping' && { label: t('servers.forceStop'), icon: <Square />, danger: true, onSelect: () => onStop(s) },
    '-',
    { label: t('servers.connect.copy'), icon: <Copy />, onSelect: () => void copy(address) },
    !isConsole && !pc && { label: t('common.openFolder'), icon: <FolderOpen />, onSelect: () => void api.server.openFolder(s.id) },
    info && !pc && { label: t('menu.copyPath'), icon: <ClipboardCopy />, onSelect: () => void copy(serverPath(info.dataDir, s.id)) },
    '-',
    {
      label: t('servers.settings.backupButton'),
      icon: <Archive />,
      disabled: s.state === 'starting' || s.state === 'stopping',
      onSelect: () =>
        void api.server.backup(s.id).then(
          (path) => toast(t('servers.settings.backedUp', { file: path.split(/[\/]/).pop() ?? path })),
          (e) => toast((e as Error).message, 'error')
        )
    },
    { label: t('servers.tab.settings'), icon: <Settings2 />, onSelect: () => setTab('settings') },
    {
      label: t('reinstall.menu'),
      icon: <Wrench />,
      disabled: live(s),
      items: [
        { label: t('reinstall.menu.server'), onSelect: () => setReinstalling('software') },
        !!s.modpack && { label: t('reinstall.menu.pack'), onSelect: () => setReinstalling('pack') }
      ]
    },
    '-',
    { label: t('common.delete'), icon: <Trash2 />, danger: true, disabled: live(s), onSelect: () => setDeleting(true) }
  ]
  const tabs: { id: Tab; icon: ReactNode; label: string; hidden?: boolean }[] = [
    { id: 'console', icon: <Terminal />, label: t('servers.tab.console') },
    // Bedrock keeps its own allow list and permissions (by Xbox id): managed in the Console and Files for now.
    { id: 'players', icon: <Users />, label: t('servers.tab.players'), hidden: isBedrock(s) || isProxy(s) || isLimbo(s) },
    {
      id: 'addons',
      icon: <Puzzle />,
      label: t(isPluginServer(s) || isHybrid(s) ? 'servers.tab.plugins' : 'servers.tab.mods'),
      hidden: s.type === 'vanilla' || isBedrock(s) || isLimbo(s) || s.type === 'glowstone' || s.type === 'cuberite' || s.type === 'pumpkin' || s.type === 'horizon'
    },
    { id: 'mods', icon: <Blocks />, label: t('servers.tab.mods'), hidden: !isHybrid(s) },
    { id: 'properties', icon: <SlidersHorizontal />, label: t('servers.tab.properties'), hidden: isProxy(s) || s.type === 'cuberite' || s.type === 'pumpkin' || s.type === 'nanolimbo' },
    { id: 'files', icon: <FolderTree />, label: t('files.tab') },
    // Usernames and passwords for the web console (ConsoleLogins.tsx): the owner's, on this PC only.
    { id: 'access', icon: <KeyRound />, label: t('consolelogins.tab'), hidden: !!pc || isConsole },
    { id: 'settings', icon: <Settings2 />, label: t('servers.tab.settings') }
  ]
  return (
    <>
      <div className="ihead">
        <ServerIcon s={s} size={64} />
        <div className="grow">
          <h1>{s.name}</h1>
          <div className="row wrap">
            <span className="chip">
              <Server /> {describeServer(s)}
              {s.loaderVersion ? ` · ${s.loaderVersion}` : ''}
            </span>
            <ServerOriginChips s={s} reload={reload} />
            <span className="chip">{t('servers.portShort', { port: String(s.port) })}</span>
            <StatePill s={s} />
            {live(s) && (
              <span className="chip">
                <Users /> {t('servers.playersOnline', { count: onlineCount(s) })}
              </span>
            )}
            <ServerMemoryChip serverId={s.id} running={live(s)} />
            <ServerUsageChips s={s} usage={usage} />
            <ServerOwnerChip s={s} reload={reload} />
          </div>
        </div>
        <button
          className="btn lg icon"
          title={t('common.moreActions')}
          aria-label={t('common.moreActions')}
          aria-haspopup="menu"
          onClick={(e) => openMenuBelow(e.currentTarget, more, e.detail === 0)}
        >
          <MoreHorizontal />
        </button>
        <button data-pc-only className="btn lg icon" title={t('common.openFolder')} onClick={() => void api.server.openFolder(s.id)}>
          <FolderOpen />
        </button>
        {s.state === 'running' && (
          <button className="btn lg" onClick={() => void restart(s, onStart, onStop)}>
            <RotateCw /> {t('menu.server.restart')}
          </button>
        )}
        <StartStop s={s} onStart={onStart} onStop={onStop} size="lg" />
      </div>
      <ServerLimitNotices s={s} usage={usage} onSettings={() => setTab('settings')} />
      {reinstalling && <ReinstallServerModal s={s} what={reinstalling} onClose={() => setReinstalling(undefined)} after={reload} />}
      {deleting && (
        <ConfirmModal
          title={t('servers.settings.deleteTitle', { name: s.name })}
          body={deleteBody(s)}
          confirm={t('common.delete')}
          onClose={() => setDeleting(false)}
          onConfirm={() => {
            removeServer(s, toast, reload)
            go({ page: 'servers' })
          }}
        />
      )}

      <span hidden data-guide-tour={tab === 'console' ? 'server' : `server:${tab}`} />
      <div className="tabs" role="tablist">
        {tabs
          .filter((x) => !x.hidden)
          .map((x) => (
            <button key={x.id} className={tab === x.id ? 'on' : ''} onClick={() => setTab(x.id)}>
              {x.icon} {x.label}
            </button>
          ))}
      </div>

      {tab === 'console' && <ConsoleTab s={s} />}
      {tab === 'players' && <PlayersTab s={s} reload={reload} />}
      {tab === 'addons' && <ServerAddons key="plugins" s={s} area={isHybrid(s) ? 'plugins' : undefined} />}
      {tab === 'mods' && <ServerAddons key="mods" s={s} area="mods" />}
      {tab === 'properties' && <PropertiesTab s={s} onStart={onStart} />}
      {tab === 'files' && <FileManager root={{ kind: 'server', id: s.id }} rootLabel={t('files.root.server')} running={live(s)} />}
      {tab === 'access' && <ServerWebAccess s={s} />}
      {tab === 'settings' && <SettingsTab s={s} usage={usage} reload={reload} onDeleted={() => go({ page: 'servers' })} />}
    </>
  )
}

// ---------- Console ----------

function useServerLog(id: string): [ShownLine[], () => void] {
  const [lines, setLines] = useState<ShownLine[]>([])
  useEffect(() => {
    let liveSub = true
    void api.server.log(id).then((l) => liveSub && setLines(numberLines(l)))
    const off = api.on.serverLog((e) => {
      if (e.serverId !== id) return
      setLines((l) => {
        const next = [...l, ...numberLines(e.lines)]
        return next.length > MAX_LOG ? next.slice(-MAX_LOG) : next
      })
    })
    return () => {
      liveSub = false
      off()
    }
  }, [id])
  return [lines, () => setLines([])]
}

function CopyAddress({ value, small }: { value: string; small?: boolean }) {
  const { toast } = useStore()
  return (
    <button
      className={small ? 'sv-address sm' : 'sv-address'}
      title={t('servers.connect.copy')}
      onClick={async () => {
        await navigator.clipboard.writeText(value)
        toast(t('servers.connect.copied', { address: value }), 'info')
      }}
    >
      <span className="mono">{value}</span>
      <Copy />
    </button>
  )
}

function ConnectCard({ s }: { s: ServerInfo }) {
  const { instances, toast } = useStore()
  const [lanIp, setLanIp] = useState<string | null>()
  const [bedrockJoin] = useBedrockJoin(s)
  // Plugin servers take any client; hybrids a vanilla one or one with their mod loader.
  const compatible = useMemo(
    () =>
      instances.filter(
        (i) =>
          i.mcVersion === s.mcVersion && (isPluginServer(s) || s.type === 'vanilla' ? true : i.loader === s.loader || (isHybrid(s) && i.loader === 'vanilla'))
      ),
    [instances, s]
  )
  const [instanceId, setInstanceId] = useState<string>()
  const [launching, setLaunching] = useState(false)
  useEffect(() => {
    void api.server.network().then((n) => setLanIp(n.lanIp))
  }, [])
  useEffect(() => {
    if (!instanceId || !compatible.some((i) => i.id === instanceId)) setInstanceId(compatible[0]?.id)
  }, [compatible, instanceId])

  const net = s.net
  const running = s.state === 'running'
  const openBedrock = async () => {
    setLaunching(true)
    try {
      await api.server.play(s.id)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setLaunching(false)
    }
  }
  return (
    <div className={`sv-connect ${bedrockJoin?.geyser ? 'four' : ''}`}>
      <div className="cell">
        <span className="label">
          <HomeIcon /> {t('servers.connect.thisPc')}
        </span>
        <CopyAddress value={isBedrock(s) ? `127.0.0.1:${s.port}` : `localhost:${s.port}`} />
        {isBedrock(s) ? (
          hasBedrockApp && (
            <div className="play-here">
              <button className="btn primary" disabled={launching || s.state === 'stopped' || s.state === 'crashed'} onClick={() => void openBedrock()}>
                {launching ? <Loader2 className="spin" /> : <Gamepad2 />} {t('servers.connect.openBedrock')}
              </button>
            </div>
          )
        ) : (
          <div className="play-here">
            <select className="select" value={instanceId ?? ''} onChange={(e) => setInstanceId(e.target.value)} disabled={!compatible.length}>
              {!compatible.length && <option value="">{t('servers.connect.noInstance', { version: s.mcVersion })}</option>}
              {compatible.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
            <button
              className="btn primary"
              disabled={!instanceId || launching || s.state === 'stopped' || s.state === 'crashed'}
              title={s.state === 'stopped' ? t('servers.connect.startFirst') : undefined}
              onClick={async () => {
                setLaunching(true)
                try {
                  await api.server.play(s.id, instanceId!)
                } catch (e) {
                  toast((e as Error).message, 'error')
                } finally {
                  setLaunching(false)
                }
              }}
            >
              {launching ? <Loader2 className="spin" /> : <Gamepad2 />} {t('servers.connect.play')}
            </button>
          </div>
        )}
      </div>
      <div className="cell">
        <span className="label">
          <Wifi /> {t('servers.connect.lan')}
        </span>
        {lanIp ? <CopyAddress value={`${lanIp}:${s.port}`} /> : <span className="hint">{t('servers.connect.noLan')}</span>}
        <span className="hint">{t('servers.connect.lanHint')}</span>
      </div>
      <div className="cell">
        <span className="label">
          <Globe /> {t('servers.connect.internet')}
        </span>
        {!s.public ? (
          <span className="hint">{t('servers.connect.internetOff')}</span>
        ) : net?.state === 'open' && net.address ? (
          <>
            <DomainAddress s={s} address={net.address} copy={(v, small) => <CopyAddress value={v} small={small} />} />
            <span className="hint ok">
              {net.via === 'resin'
                ? t(isBedrock(s) ? 'servers.connect.internetResinBedrock' : 'servers.connect.internetResin')
                : net.via === 'relay'
                  ? t('servers.connect.internetRelay', { host: net.address.replace(/:\d+$/, '') })
                  : net.via === 'playit'
                    ? t('servers.connect.internetPlayit')
                    : net.via === 'manual'
                      ? t('servers.connect.internetManual')
                      : t('servers.connect.internetOpen')}
            </span>
            {net.via === 'relay' && net.error && <span className="hint bad">{t('servers.connect.relayInstead', { error: net.error })}</span>}
            {net.via === 'relay' && net.playitHint && !net.resinHint && <span className="hint">{t('servers.connect.playitHint')}</span>}
            <RelayNotes s={s} />
          </>
        ) : net?.state === 'opening' && net.claimUrl ? (
          <>
            <span className="hint">{t('servers.connect.claim')}</span>
            <button className="btn sm primary" style={{ alignSelf: 'flex-start' }} onClick={() => void api.app.openExternal(net.claimUrl!)}>
              <ExternalLink /> {t('servers.connect.claimOpen')}
            </button>
          </>
        ) : net?.state === 'opening' ? (
          <span className="hint">
            <Loader2 className="spin" /> {t('servers.connect.opening')}
          </span>
        ) : net?.state === 'failed' ? (
          <>
            <span className="hint bad">{net.errorText ? tx(net.errorText) : net.error}</span>
            <RelayOutOfData s={s} />
            {/* The router tip names this PC's own (192.168…) address; it's no use to someone who chose the relay. */}
            {s.tunnel !== 'resin' && (
              <span className="hint">
                {t(isBedrock(s) ? 'servers.connect.forwardHintUdp' : 'servers.connect.forwardHint', { port: String(s.port), ip: lanIp ?? '…' })}
              </span>
            )}
            {isBedrock(s) && net.playitHint && <span className="hint">{t('servers.connect.playitHintBedrock')}</span>}
          </>
        ) : (
          <span className="hint">{running ? t('servers.connect.opening') : t('servers.connect.internetLater')}</span>
        )}
      </div>
      <BedrockPlayersCell s={s} status={bedrockJoin} lanIp={lanIp} copy={(v, small) => <CopyAddress value={v} small={small} />} />
    </div>
  )
}

function ConsoleTab({ s }: { s: ServerInfo }) {
  const { toast } = useStore()
  const [lines, clear] = useServerLog(s.id)
  const [filter, setFilter] = useState('')
  const [follow, setFollow] = useState(true)
  const [cmd, setCmd] = useState('')
  const history = useRef<string[]>([])
  const pos = useRef(-1)
  const box = useRef<HTMLDivElement>(null)
  const shown = useMemo(() => (filter ? lines.filter((l) => l.text.toLowerCase().includes(filter.toLowerCase())) : lines), [lines, filter])
  const canType = s.state === 'starting' || s.state === 'running'

  useEffect(() => {
    if (follow && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [shown, follow])

  const send = async (e: FormEvent) => {
    e.preventDefault()
    const c = cmd.trim()
    if (!c) return
    history.current = [c, ...history.current.filter((h) => h !== c)].slice(0, 50)
    pos.current = -1
    setCmd('')
    setFollow(true)
    try {
      await api.server.command(s.id, c)
    } catch (err) {
      toast((err as Error).message, 'error')
    }
  }

  return (
    <>
      <ServerDownloads s={s} />
      <ConnectCard s={s} />
      <RelaySessionBanner s={s} />
      <div className="toolbar">
        <div className="search">
          <Search />
          <input className="input" placeholder={t('servers.console.filter')} value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <span className="hint">{t('servers.console.autoScroll')}</span>
        <Switch on={follow} onChange={setFollow} label={t('servers.console.autoScroll')} />
        <button
          className="btn icon"
          title={t('servers.console.copy')}
          onClick={async () => {
            await navigator.clipboard.writeText(shown.map((l) => l.text).join('\n'))
            toast(t('servers.console.copied'), 'info')
          }}
        >
          <Copy />
        </button>
        <button className="btn icon" title={t('servers.console.clear')} onClick={clear}>
          <Eraser />
        </button>
        <button data-pc-only className="btn icon" title={t('servers.console.openLogs')} onClick={() => void api.server.openFolder(s.id, 'logs')}>
          <FolderOpen />
        </button>
      </div>
      <div className="console sv-console" ref={box} onWheel={(e) => e.deltaY < 0 && setFollow(false)}>
        {shown.length === 0 ? (
          <div className="empty-log">{canType ? t('servers.console.waiting') : t('servers.console.idle')}</div>
        ) : (
          shown.map((l) => (
            <div key={l.n} className={l.level}>
              {l.text}
            </div>
          ))
        )}
      </div>
      <form className="sv-cmd" onSubmit={send}>
        <span className="mono faint">/</span>
        <input
          className="input mono"
          placeholder={canType ? t('servers.console.commandHint') : t('servers.console.commandOffline')}
          disabled={!canType}
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' && history.current.length) {
              e.preventDefault()
              pos.current = Math.min(pos.current + 1, history.current.length - 1)
              setCmd(history.current[pos.current])
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              pos.current = Math.max(pos.current - 1, -1)
              setCmd(pos.current < 0 ? '' : history.current[pos.current])
            }
          }}
        />
        <button className="btn primary" disabled={!canType || !cmd.trim()}>
          <Send /> {t('servers.console.send')}
        </button>
      </form>
    </>
  )
}

// ---------- Players ----------

const LISTS: { value: PlayerListKind; label: Key; placeholder: Key }[] = [
  { value: 'whitelist', label: 'servers.players.whitelist', placeholder: 'servers.players.addName' },
  { value: 'ops', label: 'servers.players.ops', placeholder: 'servers.players.addName' },
  { value: 'bans', label: 'servers.players.bans', placeholder: 'servers.players.addName' },
  { value: 'ipBans', label: 'servers.players.ipBans', placeholder: 'servers.players.addIp' }
]

function PlayersTab({ s, reload }: { s: ServerInfo; reload: () => Promise<void> }) {
  const { toast } = useStore()
  const [kind, setKind] = useState<PlayerListKind>('whitelist')
  const [entries, setEntries] = useState<ServerListEntry[]>()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const running = s.state === 'running'

  const load = useCallback(async () => {
    try {
      setEntries(await api.server.playerList(s.id, kind))
    } catch (e) {
      setEntries([])
      toast((e as Error).message, 'error')
    }
  }, [s.id, kind, toast])
  useEffect(() => {
    setEntries(undefined)
    void load()
  }, [load])

  const act = async (f: () => Promise<void>) => {
    setBusy(true)
    try {
      await f()
      await load()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const command = (c: string) =>
    act(async () => {
      await api.server.command(s.id, c)
      await new Promise((r) => setTimeout(r, 600))
    })

  return (
    <>
      <div className="settings-section">
        <h3>{t('servers.players.online', { count: onlineCount(s) })}</h3>
        {!running ? (
          <div className="hint">{t('servers.players.notRunning')}</div>
        ) : onlineCount(s) === 0 ? (
          <div className="hint">{t('servers.players.nobody')}</div>
        ) : s.players.length === 0 ? (
          <div className="hint">{t('servers.players.hidden', { count: onlineCount(s) })}</div>
        ) : (
          <div className="list">
            {s.players.map((p) => (
              <div key={p} className="list-row">
                <div className="ico">
                  <PlayerHead who={p.startsWith('.') ? '' : p} name={p} size={40} />
                </div>
                <div className="grow title">{p}</div>
                <button className="btn sm" disabled={busy} onClick={() => void command(`op ${p}`)}>
                  <Crown /> {t('servers.players.op')}
                </button>
                <button className="btn sm" disabled={busy} onClick={() => void command(`kick ${p}`)}>
                  <UserMinus /> {t('servers.players.kick')}
                </button>
                <button className="btn sm danger" disabled={busy} onClick={() => void command(`ban ${p}`)}>
                  <Ban /> {t('servers.players.ban')}
                </button>
              </div>
            ))}
            {onlineCount(s) > s.players.length && <div className="hint">{t('servers.players.more', { count: onlineCount(s) - s.players.length })}</div>}
          </div>
        )}
      </div>

      <JoinRequests s={s} reload={reload} onAccepted={() => void load()} />

      <div className="settings-section">
        <div className="toolbar">
          <Segmented<PlayerListKind> value={kind} onChange={setKind} options={LISTS.map((l) => ({ value: l.value, label: t(l.label) }))} />
        </div>
        <span className="hint">{t(`servers.players.hint.${kind}` as Key)}</span>
        <form
          className="sv-add-row"
          onSubmit={(e) => {
            e.preventDefault()
            const n = name.trim()
            if (!n) return
            void act(async () => {
              await api.server.playerAdd(s.id, kind, n)
              setName('')
            })
          }}
        >
          <input className="input" placeholder={t(LISTS.find((l) => l.value === kind)!.placeholder)} value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn primary" disabled={busy || !name.trim()}>
            {busy ? <Loader2 className="spin" /> : <Plus />} {t('common.add')}
          </button>
        </form>
        {!entries ? (
          <div className="skeleton" style={{ height: 52 }} />
        ) : entries.length === 0 ? (
          <div className="hint" style={{ padding: '8px 0' }}>
            {t('servers.players.empty')}
          </div>
        ) : (
          <div className="list">
            {entries.map((en) => (
              <div key={en.name} className="list-row">
                <div className="ico">
                  {kind !== 'ipBans' && (
                    <PlayerHead who={en.uuid ?? (en.name.startsWith('.') ? '' : en.name)} name={en.name} size={40} />
                  )}
                </div>
                <div className="grow">
                  <div className="title">{en.name}</div>
                  <div className="file mono">{en.uuid ?? en.reason ?? ''}</div>
                </div>
                {en.level != null && <span className="chip">{t('servers.players.level', { level: en.level })}</span>}
                <button
                  className="btn ghost icon sm danger"
                  disabled={busy}
                  title={t('common.remove')}
                  onClick={() => void act(() => api.server.playerRemove(s.id, kind, en.name))}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}

// ---------- Plugins / mods ----------

// ---------- server.properties ----------

function PropertiesTab({ s, onStart }: { s: ServerInfo; onStart: (s: ServerInfo) => void }) {
  const { toast } = useStore()
  const [entries, setEntries] = useState<PropEntry[]>()
  const [values, setValues] = useState<Record<string, string>>({})
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [filter, setFilter] = useState('')

  const load = useCallback(async () => {
    const list = await api.server.properties(s.id)
    setEntries(list)
    setValues(Object.fromEntries(list.map((e) => [e.key, e.value])))
    setDirty(false)
  }, [s.id])
  useEffect(() => {
    void load().catch((e) => toast((e as Error).message, 'error'))
  }, [load, toast])
  // The server writes server.properties while starting: load it again once it runs (unless there are unsaved edits).
  useEffect(() => {
    if (s.state === 'running' && !dirty) void load().catch(() => {})
  }, [s.state])

  const get = (k: string) => values[k] ?? DEFAULTS[k] ?? ''
  const set = (k: string, v: string) => {
    setValues((x) => ({ ...x, [k]: v }))
    setDirty(true)
  }

  const save = async () => {
    setSaving(true)
    try {
      const keys = [...(entries ?? []).map((e) => e.key), ...FRIENDLY.filter((k) => values[k] != null && !(entries ?? []).some((e) => e.key === k))]
      await api.server.setProperties(
        s.id,
        keys.map((key) => ({ key, value: values[key] ?? '' }))
      )
      toast(live(s) ? t('servers.properties.savedRestart') : t('servers.properties.saved'))
      await load()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  if (!entries) return <div className="skeleton" style={{ height: 200 }} />
  const others = entries.filter((e) => !FRIENDLY.includes(e.key) && e.key.includes(filter.trim()))
  // No server.properties yet: the server has never started.
  const notYet = !entries.some((e) => e.key === 'motd')

  return (
    <>
      <div className="sv-savebar">
        <span className="hint grow">{notYet ? '' : live(s) ? t('servers.properties.restartHint') : ''}</span>
        <button className="btn ghost" disabled={!dirty || saving} onClick={() => void load()}>
          {t('servers.properties.revert')}
        </button>
        <button className="btn primary" disabled={!dirty || saving} onClick={save}>
          {saving && <Loader2 className="spin" />} {t('common.save')}
        </button>
      </div>

      {notYet && (
        <div className="callout" style={{ marginBottom: 16 }}>
          <Info />
          <div className="grow">
            <b>{t('servers.properties.firstStart')}</b>
            <div>{t('servers.properties.notYet')}</div>
          </div>
          {s.state === 'stopped' || s.state === 'crashed' ? (
            <button className="btn primary sm" onClick={() => onStart(s)}>
              <Play /> {t('servers.properties.startNow')}
            </button>
          ) : (
            <Loader2 className="spin" />
          )}
        </div>
      )}

      <CommonProperties get={get} set={set} has={(k) => values[k] != null} />

      {notYet ? (
        <div className="settings-section">
          <h3>{t('servers.properties.all')}</h3>
          <div className="card pad hint">{t('servers.properties.allAfterStart')}</div>
        </div>
      ) : (
        <div className="settings-section">
          <div className="row">
            <h3 className="grow" style={{ margin: 0 }}>
              {t('servers.properties.all')}
            </h3>
            <div className="search">
              <Search />
              <input className="input" placeholder={t('servers.properties.filter')} value={filter} onChange={(e) => setFilter(e.target.value)} />
            </div>
          </div>
          <div className="card sv-props">
            {others.map((e) => (
              <label key={e.key} className="sv-prop">
                <span className="mono">{e.key}</span>
                <input className="input mono" value={values[e.key] ?? ''} onChange={(ev) => set(e.key, ev.target.value)} />
              </label>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

// ---------- Settings ----------

const TUNNELS: ServerTunnel[] = ['auto', 'resin', 'playit', 'relay', 'manual']

function SettingsTab({ s, usage, reload, onDeleted }: { s: ServerInfo; usage?: ServerUsage; reload: () => Promise<void>; onDeleted: () => void }) {
  const { info, toast } = useStore()
  const relay = useRelayInfo(s)
  const [name, setName] = useState(s.name)
  const [port, setPort] = useState(String(s.port))
  const [memory, setMemory] = useState(s.memoryMb)
  const [jvm, setJvm] = useState(s.jvmArgs ?? '')
  const [relayHost, setRelayHost] = useState(s.relayHost ?? '')
  const [relaySecret, setRelaySecret] = useState(s.relaySecret ?? '')
  const [command, setCommand] = useState<string[]>()
  const [javas, setJavas] = useState<{ path: string; major: number; version: string; managed: boolean }[]>()
  const [deleting, setDeleting] = useState(false)
  const [regenerating, setRegenerating] = useState(false)
  // The bore relay's own settings: always shown for the other ways to connect, behind a button for ResinCraft Relay
  // (where bore is only the fallback), unless they're already set.
  const [boreOpen, setBoreOpen] = useState(false)
  const showBore = s.tunnel !== 'resin' || boreOpen || !!s.relayHost || !!s.relaySecret
  const [backingUp, setBackingUp] = useState(false)
  const [restoring, setRestoring] = useState(false)
  // The server runs on the PC that's open, so its RAM is what counts.
  const [pcMem, setPcMem] = useState<number>()
  const pc = useRemotePc()
  useEffect(() => void remoteMemoryMb().then(setPcMem), [pc?.id])
  const maxMem = Math.max(4096, s.memoryMb, Math.floor(((pcMem ?? info?.totalMemMb ?? 8192) * 0.75) / 512) * 512)
  const running = live(s)

  useEffect(() => {
    void api.java.list().then(setJavas)
  }, [])
  // The exact Java arguments the next start uses (after any setting change). Bedrock runs no Java.
  useEffect(() => {
    if (s.type === 'bedrock') return
    void api.server
      .launchArgs(s.id)
      .then(setCommand)
      .catch(() => setCommand(undefined))
  }, [s.id, s.type, s.optimizedFlags, s.packFlags, s.memoryMb, s.jvmArgs])
  // What the server pack sets for itself, for the Java flags choice.
  const [packFlags, setPackFlags] = useState<string[]>()
  useEffect(() => {
    if (s.type === 'bedrock') return
    void api.server
      .packFlags(s.id)
      .then(setPackFlags)
      .catch(() => setPackFlags([]))
  }, [s.id, s.type])
  const usingPack = !!s.packFlags && !!packFlags?.length

  const save = async (patch: Parameters<typeof api.server.update>[1]) => {
    try {
      await api.server.update(s.id, patch)
      await reload()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  return (
    <>
      <div className="settings-section">
        <h3>{t('servers.settings.general')}</h3>
        <div className="card">
          <div className="setting">
            <div className="text">
              <b>{t('servers.icon.title')}</b>
              <span>{t(isBedrock(s) ? 'servers.icon.hintBedrock' : 'servers.icon.hint')}</span>
            </div>
            <div className="control">
              <ServerIconPicker s={s} onChanged={reload} />
            </div>
          </div>
          <div className="setting">
            <div className="text">
              <b>{t('servers.settings.name')}</b>
            </div>
            <div className="control">
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => name.trim() && name !== s.name && void save({ name: name.trim() })}
              />
            </div>
          </div>
          <div className="setting">
            <div className="text">
              <b>{t('servers.settings.port')}</b>
              <span>{running ? t('servers.settings.portRunning') : t('servers.settings.portHint')}</span>
            </div>
            <div className="control">
              <input
                className="input sv-num"
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                onBlur={() => Number(port) !== s.port && void save({ port: Number(port) })}
              />
            </div>
          </div>
          {isBedrock(s) ? (
            <>
              <div className="setting stack">
                <span className="hint">{t('servers.settings.bedrockHint')}</span>
              </div>
              <LimitSettings s={s} usage={usage} remote={!!pc} save={save} />
            </>
          ) : (
            <>
              <div className="setting stack">
                <div className="row">
                  <span className="grow">
                    <b>{t('servers.settings.memory')}</b>
                  </span>
                  <span className="mem-value">{t('common.size.gb', { n: fixed(memory / 1024, 1) })}</span>
                </div>
                <input
                  type="range"
                  min={1024}
                  max={maxMem}
                  step={512}
                  value={memory}
                  onChange={(e) => setMemory(Number(e.target.value))}
                  onMouseUp={() => memory !== s.memoryMb && void save({ memoryMb: memory })}
                  onKeyUp={() => memory !== s.memoryMb && void save({ memoryMb: memory })}
                />
                <span className="hint">{t('servers.settings.memoryHint')}</span>
              </div>
              <LimitSettings s={s} usage={usage} remote={!!pc} save={save} />
              <div className="setting">
                <div className="text">
                  <b>Java</b>
                  <span>{t('servers.settings.javaHint', { version: s.mcVersion })}</span>
                </div>
                <div className="control">
                  <select className="select" value={s.javaPath ?? ''} onChange={(e) => void save({ javaPath: e.target.value || undefined })}>
                    <option value="">{t('servers.settings.javaAuto')}</option>
                    {javas?.map((j) => (
                      <option key={j.path} value={j.path}>
                        Java {j.major} · {j.version}
                        {j.managed ? ' (ResinCraft)' : ''}
                      </option>
                    ))}
                    {s.javaPath && !javas?.some((j) => j.path === s.javaPath) && <option value={s.javaPath}>{s.javaPath}</option>}
                  </select>
                </div>
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('servers.settings.flags')}</b>
                  <span>
                    {!packFlags
                      ? t('servers.settings.flagsHint')
                      : packFlags.length
                        ? t('servers.settings.flagsPack', { flags: packFlags.join(' ') })
                        : t('servers.settings.flagsNone')}
                  </span>
                </div>
                <Segmented<'resin' | 'pack'>
                  value={s.packFlags ? 'pack' : 'resin'}
                  onChange={(v) => void save({ packFlags: v === 'pack' })}
                  options={[
                    { value: 'resin', label: t('servers.settings.flagsResin') },
                    { value: 'pack', label: t('servers.settings.flagsModpack') }
                  ]}
                />
              </div>
              {!usingPack && (
                <div className="setting">
                  <div className="text">
                    <b>{t('servers.settings.optimized')}</b>
                    <span>{t('servers.settings.optimizedHint')}</span>
                  </div>
                  <Switch on={s.optimizedFlags} onChange={(v) => void save({ optimizedFlags: v })} label={t('servers.settings.optimized')} />
                </div>
              )}
              <div className="setting stack">
                <div className="text">
                  <b>{t('servers.settings.jvmArgs')}</b>
                  <span>{t('servers.settings.jvmArgsHint')}</span>
                </div>
                <textarea
                  className="input"
                  rows={2}
                  value={jvm}
                  placeholder="-XX:+UseG1GC"
                  onChange={(e) => setJvm(e.target.value)}
                  onBlur={() => jvm !== (s.jvmArgs ?? '') && void save({ jvmArgs: jvm || undefined })}
                />
              </div>
              <div className="setting stack">
                <div className="text">
                  <b>{t('servers.settings.command')}</b>
                  <span>{running ? t('servers.settings.commandRunning') : t('servers.settings.commandHint')}</span>
                </div>
                <pre className="sv-command">{command ? `java ${command.join(' ')}` : '…'}</pre>
              </div>
            </>
          )}
        </div>
      </div>

      <BedrockJoinSettings s={s} />

      <ServerPackSettings s={s} reload={reload} />

      <AntiXraySection s={s} />

      <ServerMulticore s={s} reload={reload} />

      <div className="settings-section">
        <h3>{t('servers.settings.internet')}</h3>
        <div className="card">
          <div className="setting">
            <div className="text">
              <b>{t('servers.settings.public')}</b>
              <span>{t('servers.settings.publicHint')}</span>
            </div>
            <Switch on={s.public} onChange={(v) => void save({ public: v })} label={t('servers.settings.public')} />
          </div>
          <div className="setting stack">
            <div className="text">
              <b>{t('servers.settings.tunnel')}</b>
              <span>
                {t(`servers.settings.tunnelHint.${s.tunnel}`, {
                  address: `${s.relayName ?? relay?.name ?? relay?.suggested ?? 'name'}.${relay?.domain ?? 'rscraft.resincore.tech'}`
                })}
              </span>
            </div>
            <Segmented<ServerTunnel>
              value={s.tunnel}
              onChange={(v) => v !== s.tunnel && void save({ tunnel: v })}
              // ResinCraft Relay only in builds that have one (still shown if it's the current choice). Bedrock talks UDP,
              // which the bore relay can't carry.
              options={TUNNELS.filter((v) => (v === s.tunnel ? true : v === 'resin' ? !!relay?.available : !isBedrock(s) || v !== 'relay')).map((v) => ({
                value: v,
                label: t(`servers.settings.tunnel.${v}`)
              }))}
            />
          </div>
          {(s.tunnel === 'auto' || s.tunnel === 'resin') && <RelaySettings s={s} info={relay} reload={reload} />}
          {/* Right under the ResinCraft address: a domain of your own can point at it. */}
          {!isBedrock(s) && <DomainSettings s={s} save={save} />}
          {/* With ResinCraft Relay the bore relay is only its fallback: its settings wait behind a button. */}
          {!isBedrock(s) && !showBore && (
            <div className="setting">
              <div className="text">
                <b>{t('servers.settings.boreFallback')}</b>
                <span>{t('servers.settings.boreFallbackHint')}</span>
              </div>
              <button className="btn sm" onClick={() => setBoreOpen(true)}>
                <Settings2 /> {t('servers.settings.boreFallbackButton')}
              </button>
            </div>
          )}
          {!isBedrock(s) && showBore && (
            <div className="setting">
              <div className="text">
                <b>{t('servers.settings.relayHost')}</b>
                <span>{t('servers.settings.relayHostHint')}</span>
              </div>
              <div className="control">
                <input
                  className="input"
                  value={relayHost}
                  placeholder="bore.pub"
                  spellCheck={false}
                  onChange={(e) => setRelayHost(e.target.value)}
                  onBlur={() => relayHost.trim() !== (s.relayHost ?? '') && void save({ relayHost: relayHost.trim() })}
                />
              </div>
            </div>
          )}
          {!isBedrock(s) && showBore && (relayHost.trim() || s.relaySecret) && (
            <div className="setting">
              <div className="text">
                <b>{t('servers.settings.relaySecret')}</b>
                <span>{t('servers.settings.relaySecretHint')}</span>
              </div>
              <div className="control">
                <input
                  className="input"
                  type="password"
                  value={relaySecret}
                  onChange={(e) => setRelaySecret(e.target.value)}
                  onBlur={() => relaySecret !== (s.relaySecret ?? '') && void save({ relaySecret })}
                />
              </div>
            </div>
          )}
          <div className="setting stack">
            <span className="hint">{rich('servers.settings.publicHelp', { b: (x) => <b>{x}</b> })}</span>
          </div>
        </div>
      </div>

      {(s.tunnel === 'auto' || s.tunnel === 'resin') && relay?.available && <ServerListSettings s={s} />}
      {(s.tunnel === 'auto' || s.tunnel === 'resin') && relay?.available && <ClientPackSettings s={s} />}

      <div className="settings-section">
        <h3>{t('servers.settings.backups')}</h3>
        <div className="card">
          <div className="setting">
            <div className="text">
              <b>{t('servers.settings.backupNow')}</b>
              <span>{t('servers.settings.backupHint')}</span>
            </div>
            <div className="row">
              <button data-pc-only className="btn icon" title={t('servers.settings.openBackups')} onClick={() => void api.server.openFolder(s.id, 'backups')}>
                <FolderOpen />
              </button>
              <button
                className="btn"
                disabled={backingUp || s.state === 'starting' || s.state === 'stopping'}
                onClick={async () => {
                  setBackingUp(true)
                  try {
                    const path = await api.server.backup(s.id)
                    toast(t('servers.settings.backedUp', { file: path.split(/[\\/]/).pop() ?? path }))
                  } catch (e) {
                    toast((e as Error).message, 'error')
                  } finally {
                    setBackingUp(false)
                  }
                }}
              >
                {backingUp ? <Loader2 className="spin" /> : <Archive />} {t('servers.settings.backupButton')}
              </button>
            </div>
          </div>
          <div className="setting">
            <div className="text">
              <b>{t('backups.restoreServer')}</b>
              <span>{t('backups.restoreServerHint')}</span>
            </div>
            <button className="btn" onClick={() => setRestoring(true)}>
              <RotateCcw /> {t('backups.restore')}
            </button>
          </div>
        </div>
      </div>
      {restoring && (
        <RestoreModal
          target={{ kind: 'server', id: s.id, name: s.name, running: s.state !== 'stopped' && s.state !== 'crashed' }}
          onClose={() => setRestoring(false)}
        />
      )}

      <div className="settings-section">
        <h3>{t('servers.settings.dangerZone')}</h3>
        <div className="card">
          <div className="setting">
            <div className="text">
              <b>{t('servers.regen.title')}</b>
              <span>{running ? t('servers.regen.running') : t('servers.regen.hint')}</span>
            </div>
            <button className="btn danger" disabled={running} onClick={() => setRegenerating(true)}>
              <RotateCw /> {t('servers.regen.button')}
            </button>
          </div>
          <div className="setting">
            <div className="text">
              <b>{t('servers.settings.delete')}</b>
              <span>{running ? t('servers.settings.deleteRunning') : t('servers.settings.deleteHint')}</span>
            </div>
            <button className="btn danger" disabled={running} onClick={() => setDeleting(true)}>
              <Trash2 /> {t('common.delete')}
            </button>
          </div>
        </div>
      </div>
      {regenerating && <RegenerateWorld s={s} onClose={() => setRegenerating(false)} />}
      {deleting && (
        <ConfirmModal
          title={t('servers.settings.deleteTitle', { name: s.name })}
          body={deleteBody(s)}
          confirm={t('common.delete')}
          onClose={() => setDeleting(false)}
          onConfirm={() => {
            removeServer(s, toast, reload)
            onDeleted()
          }}
        />
      )}
    </>
  )
}

// ---------- Dialogs ----------

/**
 * Settings → Regenerate world: the world goes to the Recycle Bin (after a backup, unless unticked) and a new one is made
 * on the next start, with the same seed, a random one or the player's. Typing the server's name confirms.
 */
function RegenerateWorld({ s, onClose }: { s: ServerInfo; onClose: () => void }) {
  const { toast } = useStore()
  const [seedMode, setSeedMode] = useState<'keep' | 'random' | 'custom'>('keep')
  const [seed, setSeed] = useState('')
  const [backup, setBackup] = useState(true)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    try {
      await api.server.regenerateWorld(s.id, { backup, seed: seedMode === 'keep' ? null : seedMode === 'random' ? '' : seed.trim() })
      toast(t('servers.regen.done', { name: s.name }), 'success')
      onClose()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={t('servers.regen.dialogTitle', { name: s.name })}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn danger solid" disabled={busy || typed.trim() !== s.name || (seedMode === 'custom' && !seed.trim())} onClick={() => void go()}>
            {busy ? <Loader2 className="spin" /> : <RotateCw />} {t('servers.regen.button')}
          </button>
        </>
      }
    >
      <p className="muted">{t('servers.regen.body')}</p>
      <div className="setting stack">
        <b>{t('servers.regen.seed')}</b>
        <Segmented
          value={seedMode}
          onChange={setSeedMode}
          options={[
            { value: 'keep', label: t('servers.regen.seedKeep') },
            { value: 'random', label: t('servers.regen.seedRandom') },
            { value: 'custom', label: t('servers.regen.seedCustom') }
          ]}
        />
        {seedMode === 'custom' && (
          <input className="input mono" value={seed} maxLength={64} placeholder="-4172144997902289642" onChange={(e) => setSeed(e.target.value)} />
        )}
      </div>
      <div className="setting">
        <div className="text">
          <b>{t('servers.regen.backup')}</b>
          <span>{t('servers.regen.backupHint')}</span>
        </div>
        <Switch on={backup} onChange={setBackup} label={t('servers.regen.backup')} />
      </div>
      <label className="field">
        {t('servers.regen.typeName', { name: s.name })}
        <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} />
      </label>
    </Modal>
  )
}

function CreatedSummary({ result, onClose }: { result: ServerCreated; onClose: () => void }) {
  return (
    <Modal
      title={t('servers.created.title', { name: result.server.name })}
      onClose={onClose}
      footer={
        <button className="btn primary" onClick={onClose}>
          {t('common.done')}
        </button>
      }
    >
      {result.builtPack && (
        <div className="field">
          <label>{t('servers.builtPack.title')}</label>
          <span className="hint">{t('servers.builtPack.body')}</span>
        </div>
      )}
      {result.dropped.length > 0 && (
        <div className="field">
          <label>{t('servers.created.dropped', { count: result.dropped.length })}</label>
          <span className="hint">{t('servers.created.droppedHint')}</span>
          <div className="sv-chips">
            {result.dropped.map((d) => (
              <span key={d} className="chip">
                {d}
              </span>
            ))}
          </div>
        </div>
      )}
      {result.pending.length > 0 && (
        <div className="field">
          <label>{t('servers.created.pending', { count: result.pending.length })}</label>
          <span className="hint">{t('servers.created.pendingHint')}</span>
          <div className="pending-list">
            {result.pending.map((p) => (
              <div key={p.fileName} className="row">
                <span className="grow ellipsis">
                  <b>{p.title}</b> <span className="faint mono">{p.fileName}</span>
                </span>
                <button data-pc-only className="btn sm" onClick={() => void api.server.openFolder(result.server.id, p.folder)}>
                  <FolderOpen /> {p.folder}
                </button>
                <button className="btn sm primary" onClick={() => void api.app.openExternal(p.url)}>
                  {t('servers.created.getFile')}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  )
}

/** Settings → Anti-xray: Paper's own (Paper, Purpur, Folia, Leaf); servers without it don't show the section. */
function AntiXraySection({ s }: { s: ServerInfo }) {
  const { toast } = useStore()
  const [ax, setAx] = useState<AntiXray | null>()
  useEffect(() => {
    let live = true
    void api.server.antiXray(s.id).then(
      (v) => live && setAx(v),
      () => live && setAx(null)
    )
    return () => void (live = false)
  }, [s.id])
  if (!ax) return null
  const save = async (next: AntiXray) => {
    const before = ax
    setAx(next)
    try {
      await api.server.setAntiXray(s.id, next)
      if (s.state === 'running') toast(t('servers.antiXray.restart'), 'info')
    } catch (e) {
      setAx(before)
      toast((e as Error).message, 'error')
    }
  }
  return (
    <div className="settings-section">
      <h3>{t('servers.antiXray.section')}</h3>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('servers.antiXray.title')}</b>
            <span>{t('servers.antiXray.hint')}</span>
          </div>
          <Switch on={ax.enabled} onChange={(v) => void save({ ...ax, enabled: v })} label={t('servers.antiXray.title')} />
        </div>
        {ax.enabled && (
          <div className="setting">
            <div className="text">
              <b>{t('servers.antiXray.mode')}</b>
              <span>{t(ax.mode === 1 ? 'servers.antiXray.mode1Hint' : 'servers.antiXray.mode2Hint')}</span>
            </div>
            <Segmented<'1' | '2'>
              value={ax.mode === 2 ? '2' : '1'}
              onChange={(mode) => void save({ ...ax, mode: mode === '2' ? 2 : 1 })}
              options={[
                { value: '1', label: t('servers.antiXray.mode1') },
                { value: '2', label: t('servers.antiXray.mode2') }
              ]}
            />
          </div>
        )}
        <AntiCheatSetting s={s} />
        <VrPlayersSetting s={s} />
      </div>
    </div>
  )
}

/** VR players: a switch that installs VR's server side (Resin VR or Vivecraft on a mod server, Vivecraft Spigot
 * Extension on a plugin server) or takes it away. */
function VrPlayersSetting({ s }: { s: ServerInfo }) {
  const { toast } = useStore()
  const [vr, setVr] = useState<{ supported: boolean; installed: boolean; enabled: boolean }>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    void api.server.vr(s.id).then(
      (v) => live && setVr(v),
      () => {}
    )
    return () => void (live = false)
  }, [s.id])
  if (!vr?.supported) return null
  const set = async (on: boolean) => {
    setBusy(true)
    try {
      setVr(await api.server.setVr(s.id, on))
      toast(t(on ? 'servers.vr.on' : 'servers.vr.off'), s.state === 'running' ? 'info' : 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="setting">
      <div className="text">
        <b className="row" style={{ gap: 8 }}>
          <Glasses size={16} /> {t('servers.vr')}
        </b>
        <span>{t(vr.enabled ? 'servers.vr.onHint' : 'servers.vr.hint')}</span>
      </div>
      {busy ? <Loader2 className="spin" /> : <Switch on={vr.enabled} onChange={(v) => void set(v)} label={t('servers.vr')} />}
    </div>
  )
}

/** Anti-cheat: a switch that installs Grim (configured by itself on the first start) or takes it away. */
function AntiCheatSetting({ s }: { s: ServerInfo }) {
  const { toast } = useStore()
  const [ac, setAc] = useState<{ supported: boolean; installed: boolean; enabled: boolean }>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    void api.server.antiCheat(s.id).then(
      (v) => live && setAc(v),
      () => {}
    )
    return () => void (live = false)
  }, [s.id])
  if (!ac?.supported) return null
  const set = async (on: boolean) => {
    setBusy(true)
    try {
      setAc(await api.server.setAntiCheat(s.id, on))
      toast(t(on ? 'servers.antiCheat.on' : 'servers.antiCheat.off'), s.state === 'running' ? 'info' : 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="setting">
      <div className="text">
        <b>{t('servers.antiXray.cheat')}</b>
        <span>{t(ac.enabled ? 'servers.antiCheat.onHint' : 'servers.antiCheat.hint')}</span>
      </div>
      {busy ? <Loader2 className="spin" /> : <Switch on={ac.enabled} onChange={(v) => void set(v)} label={t('servers.antiXray.cheat')} />}
    </div>
  )
}
