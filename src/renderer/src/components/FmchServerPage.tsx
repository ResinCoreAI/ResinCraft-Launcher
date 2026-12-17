// A FreeMcHosting server's page (Servers → an FMCH server), laid out like a PC server's: the header with its state
// and Start/Stop (Restart and Kill on its ▾), then Console, Players, Mods/Plugins, Properties, Files and Settings
// (FmchServerTabs.tsx, FmchFiles.tsx). Tabs and buttons FMCH can't back yet are greyed out with why, keyed off the
// relay's `features` (fmchState's fmchHas), so they light up when it adds them. Settings shows what FMCH says about
// the server and the Danger zone's Delete (only servers made in ResinCraft).
import { useEffect, useState, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, CircleX, Cloud, Coins, Copy, ExternalLink, FolderTree, Loader2, MoreHorizontal, Plus, Puzzle, RefreshCw, Search, Server, Settings2, SlidersHorizontal, Terminal, Trash2, Users } from 'lucide-react'
import type { FmchAddon, FmchRelayName, FmchServer, FmchWake } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'
import { FMCH_DASHBOARD, fmchMessage, fmtCredits, fmtMb, isBanned, setFmch, useFmch } from '../fmchState'
import { Empty, Modal, openMenuBelow, useCopy, type ContextEntry } from './ui'
import { fmchAddonKind, jobActive, jobLine } from './FmchAddons'
import FmchAddonBrowser, { followFmchJob } from './FmchAddonBrowser'
import { ADDON_SOURCE_LABEL } from './AddonBrowser'
import { relayNameOk } from './ServerRelay'
import { FmchEulaBanner, FmchIcon, FmchPower, FmchSoftwareFields, FmchStatePill, fmchPool, fmchResources, fmchSoftwareLabel, fmchSwitchable, useFmchEarn } from './FmchHosting'
import FmchFiles from './FmchFiles'
import { FmchListing } from './FmchListing'
import { FmchAddonFolder, FmchConsole, FmchPlayers, FmchProperties } from './FmchServerTabs'

type Tab = 'console' | 'players' | 'addons' | 'properties' | 'files' | 'settings'

export default function FmchServerPage({ id }: { id: string }) {
  const f = useFmch()
  const { go } = useStore()
  const s = f.servers?.find((x) => x.id === id)
  const [tab, setTab] = useState<Tab>()
  const copy = useCopy()

  if (!s) {
    if (f.ready === 'loading' || (f.ready === 'ready' && !f.servers && !f.loadError))
      return (
        <div className="results">
          <div className="skeleton" style={{ height: 76 }} />
        </div>
      )
    return (
      <Empty
        icon={<Cloud />}
        title={t('servers.notFound')}
        action={
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="btn" onClick={() => go({ page: 'servers' })}>
              {t('servers.backToList')}
            </button>
            {f.loadError && (
              <button className="btn" onClick={() => void f.load()}>
                <RefreshCw /> {t('common.retry')}
              </button>
            )}
          </div>
        }
      >
        {f.loadError}
      </Empty>
    )
  }

  const kind = fmchAddonKind(s)
  // ResinCraft's own installs (the stand-in only, for now), or the server's mods/plugins folder through the relay.
  const installs = f.status?.addons === true && !!kind && !!s.software
  const addons = !!kind && !!s.software && (installs || f.has('files'))
  const tabs: { id: Tab; icon: ReactNode; label: string; on: boolean }[] = [
    { id: 'console', icon: <Terminal />, label: t('servers.tab.console'), on: f.has('console') },
    { id: 'players', icon: <Users />, label: t('servers.tab.players'), on: f.has('players') },
    { id: 'addons', icon: <Puzzle />, label: t(kind === 'plugins' ? 'servers.tab.plugins' : kind === 'mods' ? 'servers.tab.mods' : 'servers.place.tabAddons'), on: addons },
    { id: 'properties', icon: <SlidersHorizontal />, label: t('servers.tab.properties'), on: f.has('properties') },
    { id: 'files', icon: <FolderTree />, label: t('files.tab'), on: f.has('files') },
    { id: 'settings', icon: <Settings2 />, label: t('servers.tab.settings'), on: true }
  ]
  // The first tab that works (Settings while FMCH offers none of the others).
  const shown = tab && tabs.find((x) => x.id === tab)?.on ? tab : tabs.find((x) => x.on)!.id
  const job = f.jobs[s.id]
  const res = fmchResources(s)

  const more: ContextEntry[] = [
    !!s.joinAddress && { label: t('servers.connect.copy'), icon: <Copy />, onSelect: () => void copy(s.joinAddress!) },
    { label: t('servers.place.openFmch'), icon: <ExternalLink />, onSelect: () => void api.app.openExternal(FMCH_DASHBOARD) },
    { label: t('common.refresh'), icon: <RefreshCw />, onSelect: () => void f.load() },
    '-',
    { label: t('servers.tab.settings'), icon: <Settings2 />, onSelect: () => setTab('settings') }
  ]

  return (
    <>
      <div className="ihead">
        <FmchIcon s={s} size={64} />
        <div className="grow">
          <h1>{s.name}</h1>
          <div className="row wrap">
            {s.software && (
              <span className="chip">
                <Server /> {s.software} {s.minecraftVersion}
              </span>
            )}
            <span className="chip fmch-chip" title={t('servers.place.hostedOn')}>
              <Cloud /> {t('servers.fmch.title')} · {fmchPool(s.tier)}
            </span>
            {res && <span className="chip data">{res}</span>}
            <FmchStatePill s={s} />
            {s.status === 'online' && (
              <span className="chip">
                <Users /> {t('servers.fmch.players', { online: String(s.playersOnline), max: String(s.maxPlayers) })}
              </span>
            )}
            {jobActive(job) && (
              <span className="chip fmch-row-job">
                <Loader2 className="spin" /> {jobLine(job!)}
              </span>
            )}
          </div>
        </div>
        <button className="btn lg icon" title={t('common.moreActions')} aria-label={t('common.moreActions')} aria-haspopup="menu" onClick={(e) => openMenuBelow(e.currentTarget, more, e.detail === 0)}>
          <MoreHorizontal />
        </button>
        <button className="btn lg icon" title={t('servers.place.openFmch')} aria-label={t('servers.place.openFmch')} onClick={() => void api.app.openExternal(FMCH_DASHBOARD)}>
          <ExternalLink />
        </button>
        <FmchPower s={s} size="lg" />
      </div>
      <FmchEulaBanner s={s} />

      <div className="tabs" role="tablist">
        {tabs.map((x) =>
          x.on ? (
            <button key={x.id} className={shown === x.id ? 'on' : ''} onClick={() => setTab(x.id)}>
              {x.icon} {x.label}
            </button>
          ) : (
            // A disabled button gets no hover, so the reason is on a span around it.
            <span key={x.id} className="fmch-tab-off" title={t('servers.fmch.notYet')}>
              <button disabled aria-disabled>
                {x.icon} {x.label}
              </button>
            </span>
          )
        )}
      </div>
      {tabs.some((x) => !x.on) && <p className="hint fmch-not-yet">{t('servers.place.notYetTabs')}</p>}

      {shown === 'console' && <FmchConsole key={s.id} s={s} command={f.has('command')} />}
      {shown === 'players' && <FmchPlayers key={s.id} s={s} command={f.has('command')} />}
      {shown === 'addons' && (
        <>
          {installs && <AddonsTab s={s} />}
          {f.has('files') && kind && <FmchAddonFolder key={s.id} s={s} kind={kind} />}
        </>
      )}
      {shown === 'properties' && <FmchProperties key={s.id} s={s} power={f.has('power')} />}
      {shown === 'files' && <FmchFiles key={s.id} s={s} />}
      {shown === 'settings' && <SettingsTab s={s} />}
    </>
  )
}

/** Mods and plugins, sent by ResinCraft Relay over SFTP: what's happening, and the window to pick them. */
/** Mods or plugins ResinCraft put on the server, laid out like a PC server's list (ServerAddons.tsx), with the same
 * add-on browser; files go through ResinCraft Relay as install jobs. */
function AddonsTab({ s }: { s: FmchServer }) {
  const f = useFmch()
  const { toast } = useStore()
  const plugins = fmchAddonKind(s) === 'plugins'
  const job = f.jobs[s.id]
  const [items, setItems] = useState<FmchAddon[]>()
  const [q, setQ] = useState('')
  const [browsing, setBrowsing] = useState(false)
  const [removing, setRemoving] = useState<string>()
  const load = () => api.fmch.addons(s.id).then(setItems, (e) => (setItems([]), f.fail(e)))
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id, job?.stage === 'done'])

  const remove = async (a: FmchAddon) => {
    setRemoving(a.projectId)
    try {
      await followFmchJob(await api.fmch.install(s.id, [], [a.projectId]))
      toast(t('servers.fmch.addons.removed', { name: a.title }))
      await load()
    } catch (e) {
      toast(fmchMessage(e), 'error')
    } finally {
      setRemoving(undefined)
    }
  }

  const needle = q.trim().toLowerCase()
  const shown = (items ?? []).filter((a) => !needle || a.title.toLowerCase().includes(needle) || a.file.toLowerCase().includes(needle))
  const add = (
    <button className="btn primary" disabled={s.status === 'creating' || !s.minecraftVersion} title={s.minecraftVersion ? undefined : t('servers.fmch.addons.noVersion')} onClick={() => setBrowsing(true)}>
      <Plus /> {t(plugins ? 'servers.addons.addPlugins' : 'servers.addons.addMods')}
    </button>
  )
  return (
    <div className="settings-section">
      {jobActive(job) && (
        <div className="callout" style={{ marginBottom: 12 }}>
          <Loader2 className="spin" /> {jobLine(job!)}
        </div>
      )}
      {!s.minecraftVersion && <div className="callout" style={{ marginBottom: 12 }}>{t('servers.fmch.addons.noVersion')}</div>}
      <div className="toolbar">
        <div className="search">
          <Search />
          <input className="input" placeholder={t(plugins ? 'servers.addons.filterPlugins' : 'servers.addons.filterMods')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className="btn icon" title={t('common.refresh')} onClick={() => void load()}>
          <RefreshCw />
        </button>
        {add}
      </div>
      {!items ? (
        <div className="results">
          <div className="skeleton" style={{ height: 62 }} />
        </div>
      ) : items.length === 0 ? (
        <Empty icon={<Puzzle />} title={t(plugins ? 'servers.addons.emptyPlugins' : 'servers.addons.emptyMods')} action={add}>
          {t('servers.fmch.addons.ownFiles')}
        </Empty>
      ) : (
        <div className="list">
          {shown.map((a) => (
            <div key={a.projectId} className="list-row sv-addon">
              <div className="ico">
                {a.iconUrl ? <img loading="lazy" decoding="async" src={a.iconUrl} alt="" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} /> : <Puzzle />}
              </div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="title ellipsis">
                  {a.title}
                  <span className={`sv-src ${a.source}`}>{ADDON_SOURCE_LABEL[a.source]}</span>
                </div>
                <div className="file ellipsis">
                  {a.file} · {a.version}
                  {a.requiredBy?.length ? ` · ${t('servers.fmch.addons.neededBy', { names: a.requiredBy.join(', ') })}` : ''}
                </div>
              </div>
              <button
                className="btn ghost icon sm danger"
                disabled={!!removing || jobActive(job)}
                title={t('servers.fmch.addons.remove')}
                aria-label={t('servers.fmch.addons.remove')}
                onClick={() => void remove(a)}
              >
                {removing === a.projectId ? <Loader2 className="spin" /> : <Trash2 />}
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="hint fmch-relay-note">
        <Server /> {t('servers.place.addonsHint')}
      </p>
      {browsing && <FmchAddonBrowser s={s} installed={new Set((items ?? []).map((a) => a.projectId))} onInstalled={() => void load()} onClose={() => setBrowsing(false)} />}
    </div>
  )
}

function SettingsTab({ s }: { s: FmchServer }) {
  const f = useFmch()
  const { go, toast } = useStore()
  const copy = useCopy()
  const earn = useFmchEarn()
  const [deleting, setDeleting] = useState(false)
  const [switching, setSwitching] = useState(false)
  const canDelete = f.has('deleteServer')
  const row = (label: string, value: ReactNode, hint?: string) => (
    <div className="setting">
      <div className="text">
        <b>{label}</b>
        {hint && <span>{hint}</span>}
      </div>
      <div className="control">{value}</div>
    </div>
  )
  const known = (v: ReactNode | null | undefined) => v ?? <span className="hint">{t('servers.place.unknown')}</span>
  return (
    <>
      <div className="settings-section">
        <h3>{t('servers.settings.general')}</h3>
        <div className="card">
          {row(t('servers.settings.name'), <span className="fmch-value">{s.name}</span>)}
          {row(
            t('servers.place.software'),
            <>
              {s.software && s.minecraftVersion ? (
                <span className="chip">
                  <Server /> {s.software} {s.minecraftVersion}
                </span>
              ) : (
                <SoftwarePick s={s} onSaved={() => void f.load()} />
              )}
              <button className="btn sm" onClick={() => setSwitching(true)}>
                <RefreshCw /> {t('servers.place.change')}
              </button>
            </>,
            s.software && s.minecraftVersion ? t('servers.place.softwareHint') : t('servers.place.softwarePickHint')
          )}
          <HostedSync s={s} />
          {row(t('servers.fmch.pool'), <span className="fmch-value">{fmchPool(s.tier)}</span>)}
          {row(t('servers.fmch.memory'), <span className="fmch-value mono">{known(s.memoryMb != null ? fmtMb(s.memoryMb) : null)}</span>)}
          {row(t('servers.fmch.disk'), <span className="fmch-value mono">{known(s.diskMb != null ? fmtMb(s.diskMb) : null)}</span>)}
          {row(t('servers.fmch.cpu'), <span className="fmch-value mono">{known(s.cpu != null ? t('servers.fmch.percent', { value: String(s.cpu) }) : null)}</span>, t('servers.fmch.cpuHint'))}
          {row(
            t('servers.place.address'),
            s.joinAddress ? (
              <button className="btn sm fmch-address-btn" title={t('common.copy')} onClick={() => void copy(s.joinAddress!)}>
                <span className="mono">{s.joinAddress}</span> <Copy />
              </button>
            ) : (
              <span className="hint">{t('servers.fmch.noAddress')}</span>
            ),
            t('servers.place.addressHint')
          )}
          <RelayNamePick s={s} />
          <FmchListing s={s} />
        </div>
      </div>

      <div className="settings-section">
        <h3>{t('servers.place.credits')}</h3>
        <div className="card">
          {row(
            t('servers.place.balance'),
            <>
              <span className="fmch-credit">
                <Coins /> {f.credits ? t('servers.fmch.credits', { count: fmtCredits(f.credits.balance) }) : '—'}
              </span>
              <button className="btn sm" onClick={earn.open}>
                <Coins /> {t('servers.fmch.earn')}
              </button>
            </>,
            t('servers.place.renewHint')
          )}
        </div>
        {earn.modal}
      </div>

      <div className="settings-section">
        <h3>{t('servers.settings.dangerZone')}</h3>
        <div className="card">
          <div className="setting">
            <div className="text">
              <b>{t('servers.place.deleteTitle')}</b>
              <span>{t('servers.fmch.deleteBody')}</span>
            </div>
            <span title={canDelete ? undefined : t('servers.fmch.notYet')}>
              <button className="btn danger" disabled={!canDelete || s.status === 'creating'} onClick={() => setDeleting(true)}>
                <Trash2 /> {t('common.delete')}
              </button>
            </span>
          </div>
        </div>
      </div>
      {switching && <SwitchSoftwareModal s={s} onClose={() => setSwitching(false)} onDone={() => void f.load()} />}
      {deleting && (
        <DeleteModal
          s={s}
          onClose={() => setDeleting(false)}
          onDeleted={async () => {
            toast(t('servers.fmch.deleted', { name: s.name }), 'success')
            setDeleting(false)
            go({ page: 'servers' })
            await f.load()
          }}
          onBanned={() => {
            setDeleting(false)
            setFmch({ banned: true })
          }}
        />
      )}
    </>
  )
}

/** FMCH doesn't say what the server runs and its files didn't tell: the player picks it (kept on this PC, remote.rs). */
const SOFTWARE = ['paper', 'purpur', 'fabric', 'forge', 'neoforge', 'quilt', 'spigot', 'vanilla']
const softwareName = (v: string) => ({ neoforge: 'NeoForge' } as Record<string, string>)[v] ?? v[0].toUpperCase() + v.slice(1)

/** A server made with Host this instance: which instance, and Sync (its files uploaded again, see fmch/host.rs). */
function HostedSync({ s }: { s: FmchServer }) {
  const { instances, toast, go } = useStore()
  const [from, setFrom] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    api.fmch.hostedFrom(s.id).then(
      (r) => live && setFrom(r.instanceId),
      () => live && setFrom(null)
    )
    return () => {
      live = false
    }
  }, [s.id])
  const inst = instances.find((i) => i.id === from)
  if (!inst) return null
  const sync = async () => {
    setBusy(true)
    try {
      await api.fmch.host(s.id, inst.id)
      toast(t('together.sync.done', { name: s.name }), 'success')
    } catch (e) {
      toast(t('together.host.failed', { name: s.name, error: fmchMessage(e) }), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="setting">
      <div className="text">
        <b>{t('together.sync.from')}</b>
        <span>{t('together.sync.hint')}</span>
      </div>
      <div className="control">
        <button className="btn sm ghost" onClick={() => go({ page: 'instance', id: inst.id })}>
          {inst.name}
        </button>
        <button className="btn sm" disabled={busy} onClick={() => void sync()}>
          {busy ? <Loader2 className="spin" /> : <RefreshCw />} {t('together.sync.button')}
        </button>
      </div>
    </div>
  )
}

function SoftwarePick({ s, onSaved }: { s: FmchServer; onSaved: () => void }) {
  const { toast } = useStore()
  const [software, setSoftware] = useState(SOFTWARE.includes(s.software.toLowerCase()) ? s.software.toLowerCase() : '')
  const [version, setVersion] = useState(s.minecraftVersion)
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      await api.fmch.setSoftware(s.id, software, version.trim())
      onSaved()
    } catch (e) {
      toast(fmchMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="fmch-pick">
      <select value={software} onChange={(e) => setSoftware(e.target.value)} aria-label={t('servers.place.software')}>
        <option value="">{t('servers.place.softwareChoose')}</option>
        {SOFTWARE.map((v) => (
          <option key={v} value={v}>
            {softwareName(v)}
          </option>
        ))}
      </select>
      <input className="mono" value={version} placeholder="1.21.4" size={8} aria-label={t('servers.place.softwareVersion')} title={t('servers.place.softwareVersion')} onChange={(e) => setVersion(e.target.value)} />
      <button className="btn sm primary" disabled={!software || !version.trim() || busy} onClick={() => void save()}>
        {busy ? <Loader2 className="spin" /> : null} {t('common.save')}
      </button>
    </span>
  )
}

/** A ResinCraft Relay name for the server: players who join it go straight to the server's FMCH address (relay fmch.rs).
 * Laid out like a PC server's relay address (ServerRelay.tsx RelaySettings): the name, `.<domain>` after it, the
 * player's free names to pick from. A name nobody has is reserved for the player when it's used. */
function RelayNamePick({ s }: { s: FmchServer }) {
  const { toast } = useStore()
  const copy = useCopy()
  const [cur, setCur] = useState<FmchRelayName>()
  const [mine, setMine] = useState<string[]>([])
  const [typed, setTyped] = useState('')
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.fmch.relayName(s.id).then(setCur, () => setCur({ name: null }))
    api.server.relayNames().then((r) => setMine(r.names.filter((n) => !n.online && !n.fmch && n.servers.length === 0).map((n) => n.name)), () => {})
  }, [s.id])
  const act = async (fn: () => Promise<FmchRelayName>, done: (r: FmchRelayName) => string) => {
    setBusy(true)
    try {
      const r = await fn()
      toast(done(r), 'success')
      setCur((c) => ({ ...r, baseDomain: r.baseDomain ?? c?.baseDomain }))
      setTyped('')
      setEditing(false)
    } catch (e) {
      toast(fmchMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const domain = cur?.baseDomain ?? ''
  const suggested = s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24)
  const name = typed.trim().toLowerCase()
  const valid = relayNameOk(name)
  const canSave = valid && !busy && s.status !== 'creating' && name !== cur?.name
  const save = () => void act(() => api.fmch.setRelayName(s.id, name), (r) => t('servers.place.relayNameSet', { address: r.address ?? name }))
  const address = cur?.name ? (cur.address ?? cur.name) : ''

  return (
    <div className="setting stack sv-relay">
      <div className="text">
        <b>{t('servers.place.relayName')}</b>
        <span>{t('servers.place.relayNameHint')}</span>
      </div>
      {!cur ? (
        <Loader2 className="spin" />
      ) : cur.name && !editing ? (
        <>
          <div className="row wrap">
            <button className="btn sm fmch-address-btn" title={t('common.copy')} onClick={() => void copy(address)}>
              <span className="mono">{address}</span> <Copy />
            </button>
            <button className="btn sm" disabled={busy} onClick={() => (setTyped(cur.name ?? ''), setEditing(true))}>
              {t('servers.place.change')}
            </button>
            <button className="btn sm ghost danger" disabled={busy} onClick={() => void act(() => api.fmch.clearRelayName(s.id), () => t('servers.place.relayNameRemoved', { address }))}>
              {busy ? <Loader2 className="spin" /> : null} {t('common.remove')}
            </button>
          </div>
          {cur.wake && <WakePick s={s} address={address} wake={cur.wake} onChange={(w) => setCur((c) => (c ? { ...c, wake: w } : c))} />}
        </>
      ) : (
        <>
          <div className="row wrap">
            <label className="sv-relay-field">
              <input
                className="mono"
                value={typed}
                placeholder={suggested || t('servers.place.relayNameNone')}
                spellCheck={false}
                maxLength={24}
                aria-label={t('servers.place.relayName')}
                onChange={(e) => setTyped(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                onKeyDown={(e) => e.key === 'Enter' && canSave && save()}
              />
              {domain && <span className="mono">.{domain}</span>}
            </label>
            <button className="btn sm primary" disabled={!canSave} onClick={save}>
              {busy && <Loader2 className="spin" />} {t('servers.place.relayNameUse')}
            </button>
            {editing && (
              <button className="btn sm ghost" disabled={busy} onClick={() => (setTyped(''), setEditing(false))}>
                {t('common.cancel')}
              </button>
            )}
          </div>
          {name && !valid ? (
            <span className="hint bad">
              <CircleX /> {t('engine.hostRelay.nameInvalid')}
            </span>
          ) : name && mine.includes(name) ? (
            <span className="hint ok">
              <CircleCheck /> {t('servers.relay.mine', { address: domain ? `${name}.${domain}` : name })}
            </span>
          ) : null}
          {mine.length > 0 && (
            <div className="row wrap fmch-relay-names">
              <span className="hint">{t('servers.place.relayNameYours')}</span>
              {mine.map((n) => (
                <button key={n} className={`chip ${n === name ? 'on' : ''}`} onClick={() => setTyped(n)}>
                  {n}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

const WAKES: FmchWake[] = ['off', 'friends', 'anyone']

/** Wake on join (relay 2.1.5): who may start the server by joining it through its ResinCraft address while it's asleep.
 * The relay knocks it awake; each start uses the owner's FMCH credits, so the hint shows the balance. Shown only once
 * the relay says the server has a name and knows the setting. */
function WakePick({ s, address, wake, onChange }: { s: FmchServer; address: string; wake: FmchWake; onChange: (w: FmchWake) => void }) {
  const { toast } = useStore()
  const { credits } = useFmch()
  const [busy, setBusy] = useState<FmchWake | null>(null)
  const pick = async (who: FmchWake) => {
    if (who === wake || busy) return
    setBusy(who)
    try {
      const r = await api.fmch.setWake(s.id, who)
      onChange(r.wake)
      toast(t(`together.wake.set.${r.wake}`, { address }), 'success')
    } catch (e) {
      toast(fmchMessage(e), 'error')
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="fmch-wake">
      <div className="text">
        <b>{t('together.wake.title')}</b>
        <span>
          {t('together.wake.hint', { address })}
          {credits && ` ${t('together.wake.credits', { credits: fmtCredits(credits.balance) })}`}
        </span>
      </div>
      <div className="segmented" role="radiogroup" aria-label={t('together.wake.title')}>
        {WAKES.map((w) => (
          <button key={w} role="radio" aria-checked={wake === w} className={wake === w ? 'on' : ''} disabled={!!busy} onClick={() => void pick(w)}>
            {busy === w && <Loader2 className="spin" />} {t(`together.wake.${w}`)}
          </button>
        ))}
      </div>
    </div>
  )
}

/** "1.20.4" before "1.21": dotted numbers compared part by part. */
function versionCmp(a: string, b: string): number {
  const x = a.split(/[.-]/).map((p) => parseInt(p, 10) || 0)
  const y = b.split(/[.-]/).map((p) => parseInt(p, 10) || 0)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

/** Other software or Minecraft version (api.fmch.changeSoftware): the launcher gets its jar on this PC and uploads it
 * in place of server.jar; a running server restarts. The call waits until it's done (it also shows as a task, so the
 * window can be closed meanwhile). */
function SwitchSoftwareModal({ s, onClose, onDone }: { s: FmchServer; onClose: () => void; onDone: () => void }) {
  const { toast } = useStore()
  // What it ran when the window opened (the list reloads while switching).
  const [cur] = useState(() => (s.software ?? '').toLowerCase())
  const [curVersion] = useState(s.minecraftVersion)
  const runs = fmchSwitchable(cur)
  const [soft, setSoft] = useState<{ software: string; version: string }>({ software: runs ? cur : 'paper', version: runs ? (curVersion ?? '') : '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const same = runs && soft.software === cur && soft.version === curVersion
  const older = !!soft.version && !!curVersion && versionCmp(soft.version, curVersion) < 0
  const label = fmchSoftwareLabel(soft.software)
  const run = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const r = await api.fmch.changeSoftware(s.id, soft.software, soft.version)
      toast(t(r.restarted ? 'servers.fmch.switchedRestarted' : 'servers.fmch.switched', { name: s.name, software: label, version: r.version }), 'success')
      onDone()
      onClose()
    } catch (e) {
      setBusy(false)
      if (isBanned(e)) {
        onClose()
        setFmch({ banned: true })
      } else setError(fmchMessage(e))
    }
  }
  return (
    <Modal
      title={t('servers.place.switchTitle', { name: s.name })}
      subtitle={cur && curVersion ? t('servers.place.switchNow', { software: fmchSoftwareLabel(cur), version: curVersion }) : undefined}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t(busy ? 'common.close' : 'common.cancel')}
          </button>
          <button className="btn primary" disabled={busy || !soft.version || same} onClick={() => void run()}>
            {busy ? <Loader2 className="spin" /> : <RefreshCw />} {t(busy ? 'servers.place.switching' : 'servers.place.switch')}
          </button>
        </>
      }
    >
      <div className="fmch-res-grid fmch-soft-grid">
        <FmchSoftwareFields software={soft.software} version={soft.version} disabled={busy} onChange={(software, version) => setSoft({ software, version })} />
      </div>
      <div className="callout">
        <Server />
        <span>{t('servers.place.switchNote')}</span>
      </div>
      {older && (
        <div className="callout danger">
          <CircleAlert />
          <span>{t('servers.place.switchOlder', { version: soft.version, current: curVersion })}</span>
        </div>
      )}
      {busy && (
        <p className="hint row">
          <Loader2 className="spin" /> {t('servers.place.switchBusy', { software: label, version: soft.version })}
        </p>
      )}
      {error && (
        <div className="callout danger" role="alert">
          {error}
        </div>
      )}
    </Modal>
  )
}

/** Deleting a server: the player types its name; FMCH deletes only servers made in ResinCraft (its refusal shows here). */
function DeleteModal({ s, onClose, onDeleted, onBanned }: { s: FmchServer; onClose: () => void; onDeleted: () => Promise<void>; onBanned: () => void }) {
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const matches = typed.trim() === s.name.trim()
  const remove = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await api.fmch.delete(s.id, typed.trim())
      await onDeleted()
    } catch (e) {
      if (isBanned(e)) onBanned()
      else setError(fmchMessage(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={t('servers.fmch.deleteTitle', { name: s.name })}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn danger solid" disabled={!matches || busy} onClick={() => void remove()}>
            {busy ? <Loader2 className="spin" /> : <Trash2 />} {t('servers.fmch.delete')}
          </button>
        </>
      }
    >
      <p>{t('servers.fmch.deleteBody')}</p>
      <div className="field">
        <label htmlFor="fmch-delete-name">{t('servers.fmch.deleteType', { name: s.name })}</label>
        <input
          id="fmch-delete-name"
          className="input"
          autoFocus
          placeholder={s.name}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && matches && !busy && void remove()}
        />
      </div>
      {error && (
        <div className="callout danger" role="alert">
          {error}
        </div>
      )}
    </Modal>
  )
}
