// A FreeMcHosting server's page (Servers → an FMCH server), laid out like a PC server's: the header with its state
// and Start/Stop, then Console, Players, Mods/Plugins, Properties, Files and Settings. Tabs and buttons FMCH can't back
// yet are greyed out with why, keyed off the relay's `features` (fmchState's fmchHas), so they light up when it adds
// them. Settings shows what FMCH says about the server and the Danger zone's Delete (only servers made in ResinCraft).
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Cloud, Coins, Copy, ExternalLink, FolderTree, Loader2, MoreHorizontal, Puzzle, RefreshCw, Send, Server, Settings2, SlidersHorizontal, Terminal, Trash2, Users } from 'lucide-react'
import type { FmchConsoleLine, FmchServer } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'
import { FMCH_DASHBOARD, fmchMessage, fmtCredits, fmtMb, isBanned, setFmch, useFmch } from '../fmchState'
import { Empty, Modal, openMenuBelow, useCopy, type ContextEntry } from './ui'
import FmchAddons, { fmchAddonKind, jobActive, jobLine } from './FmchAddons'
import { FmchIcon, FmchPower, FmchStatePill, fmchPool, fmchResources, useFmchEarn } from './FmchHosting'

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
  const addons = f.status?.addons !== false && !!kind && !!s.software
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

      {shown === 'console' && <FmchConsole s={s} command={f.has('command')} onFail={f.fail} />}
      {shown === 'addons' && <AddonsTab s={s} />}
      {(shown === 'players' || shown === 'properties' || shown === 'files') && <Empty icon={<Cloud />} title={t('servers.fmch.notYet')} />}
      {shown === 'settings' && <SettingsTab s={s} />}
    </>
  )
}

/** Mods and plugins, sent by ResinCraft Relay over SFTP: what's happening, and the window to pick them. */
function AddonsTab({ s }: { s: FmchServer }) {
  const f = useFmch()
  const [open, setOpen] = useState(false)
  const kind = fmchAddonKind(s)
  const job = f.jobs[s.id]
  return (
    <div className="settings-section">
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t(kind === 'plugins' ? 'servers.fmch.addons.plugins' : 'servers.fmch.addons.mods')}</b>
            <span>{jobActive(job) ? jobLine(job!) : t('servers.place.addonsHint')}</span>
          </div>
          <div className="control">
            <button className="btn primary" disabled={s.status === 'creating'} onClick={() => setOpen(true)}>
              <Puzzle /> {t(kind === 'plugins' ? 'servers.fmch.addons.plugins' : 'servers.fmch.addons.mods')}
            </button>
          </div>
        </div>
      </div>
      {open && <FmchAddons server={s} job={job} onClose={() => setOpen(false)} onStarted={(j) => setFmch((x) => ({ jobs: { ...x.jobs, [j.serverId]: j } }))} onFail={f.fail} />}
    </div>
  )
}

function SettingsTab({ s }: { s: FmchServer }) {
  const f = useFmch()
  const { go, toast } = useStore()
  const copy = useCopy()
  const earn = useFmchEarn()
  const [deleting, setDeleting] = useState(false)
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
              {s.software ? (
                <span className="chip">
                  <Server /> {s.software} {s.minecraftVersion}
                </span>
              ) : (
                known(null)
              )}
              <button className="btn sm" onClick={() => void api.app.openExternal(FMCH_DASHBOARD)}>
                <ExternalLink /> {t('servers.place.change')}
              </button>
            </>,
            t('servers.place.softwareHint')
          )}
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

/** The server's console, polled while open (new lines only, from the last one seen). */
function FmchConsole({ s, command, onFail }: { s: FmchServer; command: boolean; onFail: (e: unknown) => void }) {
  const [lines, setLines] = useState<FmchConsoleLine[]>([])
  const [cmd, setCmd] = useState('')
  const last = useRef(0)
  const box = useRef<HTMLDivElement>(null)
  const stopped = useRef(false)

  useEffect(() => {
    stopped.current = false
    let pulling = false
    const pull = async () => {
      // One request at a time; a line already shown (an overlapping answer) is never added twice.
      if (pulling || stopped.current) return
      pulling = true
      try {
        const more = (await api.fmch.console(s.id, last.current)).filter((l) => l.seq > last.current)
        if (more.length) {
          last.current = more[more.length - 1].seq
          setLines((l) => {
            const top = l.at(-1)?.seq ?? 0
            return [...l, ...more.filter((x) => x.seq > top)].slice(-500)
          })
        }
      } catch (e) {
        stopped.current = true
        onFail(e)
      } finally {
        pulling = false
      }
    }
    void pull()
    const id = window.setInterval(() => void pull(), 1500)
    return () => {
      stopped.current = true
      window.clearInterval(id)
    }
  }, [s.id, onFail])

  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }, [lines])

  const canType = command && s.status === 'online'
  const send = async (e: FormEvent) => {
    e.preventDefault()
    if (!cmd.trim()) return
    try {
      await api.fmch.command(s.id, cmd)
      setCmd('')
    } catch (err) {
      onFail(err)
    }
  }

  return (
    <div className="fmch-console">
      <div className="console sv-console" ref={box}>
        {lines.length === 0 ? <div className="empty-log">{t('servers.fmch.consoleEmpty')}</div> : lines.map((l) => <div key={l.seq}>{l.text}</div>)}
      </div>
      <form className="sv-cmd" onSubmit={(e) => void send(e)}>
        <span className="mono faint">/</span>
        <input
          className="input mono"
          placeholder={!command ? t('servers.fmch.notYet') : canType ? t('servers.console.commandHint') : t('servers.console.commandOffline')}
          disabled={!canType}
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
        />
        <button className="btn primary" disabled={!canType || !cmd.trim()}>
          <Send /> {t('servers.console.send')}
        </button>
      </form>
    </div>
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
