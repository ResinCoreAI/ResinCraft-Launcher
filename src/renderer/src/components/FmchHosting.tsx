// FreeMcHosting on the Servers page (engine: fmch/): players make an FMCH account on FMCH's dashboard and link it;
// then list their FMCH servers, create one (pool, memory, disk, CPU, databases, backups from FMCH's options), delete
// ones made in ResinCraft (typing the server's name) and see the credit balance. Credits are earned on FMCH's
// dashboard. Start/stop, the console and accounts made for Microsoft players show greyed out while FMCH doesn't offer
// them (the relay's `features`, or a `fmch:notAvailableYet` answer); they light up when the relay turns them on.
// Shown only with Settings' fmchPreview on. Everything goes through ResinCraft Relay (it holds FMCH's keys and tokens); in dev builds without a
// relay the engine answers from a stand-in, marked "Test data" here. A relay without FMCH shows it as unavailable.
// A banned IP (fmch:bannedIp) stops everything: a clear message, no buttons, no polling, no retries.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Coins, Copy, ExternalLink, Link2, Loader2, Plus, Puzzle, RefreshCw, Send, ShieldAlert, Square, Play, Terminal, Trash2, Unlink, UserPlus } from 'lucide-react'
import type { FmchConsoleLine, FmchCreateOptions, FmchCreateRequest, FmchCredits, FmchFeatures, FmchJob, FmchLinkStart, FmchOptionRange, FmchServer, FmchStatus } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t, type Key } from '../i18n'
import { ConfirmModal, Modal, useCopy } from './ui'
import FmchAddons, { fmchAddonKind, jobActive, jobLine } from './FmchAddons'

/** `fmch:<code>[:detail]` from the engine, as the player's words. */
export function fmchMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  const m = /^fmch:([a-zA-Z]+)(?::(.*))?$/s.exec(msg.trim())
  if (!m) return msg
  const [, code, detail = ''] = m
  if (code === 'rateLimited') return t('servers.fmch.error.rateLimited', { seconds: detail || '30' })
  if (code === 'api') return t('servers.fmch.error.api', { message: detail.replace(/^[^:]*:\s*/, '') })
  return t(`servers.fmch.error.${code}` as Key)
}

const isBanned = (e: unknown) => e instanceof Error && e.message.startsWith('fmch:bannedIp')
/** The feature a `fmch:notAvailableYet:<feature>` answer names ('' for one that doesn't say), or undefined. */
const notYetFeature = (e: unknown) => {
  const m = e instanceof Error ? /^fmch:notAvailableYet(?::(\w*))?/.exec(e.message) : null
  return m ? (m[1] ?? '') : undefined
}
/** FMCH's dashboard: where players make their FMCH account and earn credits. */
export const FMCH_DASHBOARD = 'https://dash.freemchosting.com'

const STATE: Record<FmchServer['status'], string> = { creating: 'starting', offline: '', starting: 'starting', online: 'running', stopping: 'stopping', unknown: '' }
const busy = (s: FmchServer) => s.status === 'creating' || s.status === 'starting' || s.status === 'stopping'

export default function FmchHosting() {
  const { toast, settings } = useStore()
  const [status, setStatus] = useState<FmchStatus>()
  const [servers, setServers] = useState<FmchServer[]>()
  const [credits, setCredits] = useState<FmchCredits>()
  const [banned, setBanned] = useState(false)
  /** Why the list couldn't load (FMCH unreachable, …), shown in its place instead of a skeleton that never ends. */
  const [loadError, setLoadError] = useState<string>()
  const [linking, setLinking] = useState<FmchLinkStart>()
  const [creating, setCreating] = useState(false)
  const [unlinking, setUnlinking] = useState(false)
  const [consoleFor, setConsoleFor] = useState<string>()
  const [joining, setJoining] = useState(false)
  const [addonsFor, setAddonsFor] = useState<string>()
  /** Each server's latest mod/plugin job, followed while it runs. */
  const [jobs, setJobs] = useState<Record<string, FmchJob>>({})
  // FMCH allows few reward sessions per IP: one click opens one page, then the button rests a while.
  const [earning, setEarning] = useState(false)
  const [deleting, setDeleting] = useState<FmchServer>()
  /** Features the relay answered notAvailableYet for since this page opened (on top of status.features). */
  const [notYet, setNotYet] = useState<FmchFeatures>({})

  /** Every failure goes through here: a banned IP ends all further calls. */
  const failed = useCallback(
    (e: unknown) => {
      const feature = notYetFeature(e)
      if (feature) setNotYet((n) => ({ ...n, [feature]: false }))
      if (isBanned(e)) setBanned(true)
      else toast(fmchMessage(e), 'error')
    },
    [toast]
  )
  /** Whether FMCH offers this through the relay (a relay that doesn't say: yes). */
  const has = (k: keyof FmchFeatures) => status?.features?.[k] !== false && notYet[k] !== false

  const load = useCallback(async () => {
    setLoadError(undefined)
    try {
      const st = await api.fmch.status()
      setStatus(st)
      if (!st.enabled || !st.linked) {
        setServers(undefined)
        setCredits(undefined)
        return
      }
      const [list, cr] = await Promise.all([api.fmch.servers(), api.fmch.credits()])
      setServers(list)
      setCredits(cr)
    } catch (e) {
      failed(e)
      if (!isBanned(e)) setLoadError(fmchMessage(e))
      // A link FMCH dropped is forgotten by the engine: show the Link button again.
      if (e instanceof Error && e.message.startsWith('fmch:notLinked')) setStatus((s) => (s ? { ...s, linked: null } : s))
    }
  }, [failed])

  useEffect(() => void load(), [load])

  // While a server is changing state, follow it; otherwise nothing polls.
  const anyBusy = !!servers?.some(busy)
  useEffect(() => {
    if (!anyBusy || banned) return
    const id = window.setInterval(() => void api.fmch.servers().then(setServers, failed), 2000)
    return () => window.clearInterval(id)
  }, [anyBusy, banned, failed])

  // Follow running jobs; when one ends the list is fetched again (the server restarted, its files changed).
  const running = Object.values(jobs).filter(jobActive)
  const runningKey = running.map((j) => j.id).join()
  useEffect(() => {
    if (!runningKey || banned) return
    const ids = runningKey.split(',')
    const seen = new Map<string, string>()
    const id = window.setInterval(() => {
      for (const jid of ids)
        void api.fmch.job(jid).then((j) => {
          setJobs((m) => ({ ...m, [j.serverId]: j }))
          // The job stops and starts the server: show that on its row as it happens.
          if (seen.get(jid) !== j.stage) {
            seen.set(jid, j.stage)
            void api.fmch.servers().then(setServers, failed)
          }
          if (j.stage === 'done') toast(t('servers.fmch.addons.doneToast'), 'success')
        }, failed)
    }, 700)
    return () => window.clearInterval(id)
  }, [runningKey, banned, failed, toast])

  // With the switch on, the section always shows: while the relay answers (it can take a while), and with the error
  // and Try again when it couldn't, rather than staying hidden.
  if (!status) {
    if (!settings?.fmchPreview) return null
    return (
      <div className="settings-section fmch">
        <h3>
          {t('servers.fmch.title')} <span className="fmch-badge">{t('servers.fmch.preview')}</span>
        </h3>
        {loadError ? (
          <>
            <p className="hint">{loadError}</p>
            <button className="btn sm" onClick={() => void load()}>
              <RefreshCw /> {t('common.retry')}
            </button>
          </>
        ) : (
          <p className="hint">
            <Loader2 className="spin" /> {t('common.loading')}
          </p>
        )}
      </div>
    )
  }
  if (!status.enabled) return null
  if (status.available === false)
    return (
      <div className="settings-section fmch">
        <h3>
          {t('servers.fmch.title')} <span className="fmch-badge">{t('servers.fmch.preview')}</span>
        </h3>
        <p className="hint">{t('servers.fmch.unavailable')}</p>
      </div>
    )

  const act = async (fn: () => Promise<void>) => {
    try {
      await fn()
      setServers(await api.fmch.servers())
    } catch (e) {
      failed(e)
    }
  }

  const createAccount = async () => {
    setJoining(true)
    try {
      await api.fmch.createAccount()
      toast(t('servers.fmch.linkedToast'), 'success')
      await load()
    } catch (e) {
      failed(e)
    } finally {
      setJoining(false)
    }
  }

  const earn = async () => {
    setEarning(true)
    window.setTimeout(() => setEarning(false), 10_000)
    // FMCH has no signed-in credit link for partners yet: its dashboard opens instead.
    if (!has('earnLink')) return void api.app.openExternal(FMCH_DASHBOARD)
    try {
      const url = await api.fmch.earn()
      if (status.mock) toast(t('servers.fmch.earnMock'))
      else await api.app.openExternal(url)
    } catch (e) {
      failed(e)
    }
  }

  const startLink = async () => {
    try {
      const l = await api.fmch.linkStart()
      if (!status.mock) await api.app.openExternal(l.url)
      setLinking(l)
    } catch (e) {
      failed(e)
    }
  }

  return (
    <div className="settings-section fmch">
      <div className="row">
        <h3 className="grow">
          {t('servers.fmch.title')} <span className="fmch-badge">{t('servers.fmch.preview')}</span>
          {status.mock && <span className="fmch-badge test">{t('servers.fmch.mock')}</span>}
        </h3>
        {!banned && status.linked && (
          <button className="btn ghost icon sm" title={t('common.refresh')} onClick={() => void load()}>
            <RefreshCw />
          </button>
        )}
      </div>
      <p className="hint">{t('servers.fmch.hint')}</p>
      {status.mock && <p className="hint">{t('servers.fmch.mockHint')}</p>}

      {banned ? (
        <div className="fmch-banned" role="alert">
          <ShieldAlert />
          <span>{t('servers.fmch.banned')}</span>
        </div>
      ) : !status.signedIn ? (
        <p className="hint">{t(status.mock ? 'servers.fmch.signIn' : 'servers.fmch.signInRelay')}</p>
      ) : !status.linked ? (
        <>
          <p className="hint">{t(status.canCreate && has('createAccount') ? 'servers.fmch.createAccountHint' : 'servers.fmch.needAccount')}</p>
          <div className="row">
            {!(status.canCreate && has('createAccount')) && (
              <button className="btn" onClick={() => void api.app.openExternal(FMCH_DASHBOARD)}>
                <ExternalLink /> {t('servers.fmch.makeAccount')}
              </button>
            )}
            {status.canCreate && has('createAccount') && (
              <button className="btn primary" disabled={joining} onClick={() => void createAccount()}>
                {joining ? <Loader2 className="spin" /> : <UserPlus />} {t('servers.fmch.createAccount')}
              </button>
            )}
            <button className={`btn ${status.canCreate && has('createAccount') ? 'ghost' : 'primary'}`} disabled={joining} onClick={() => void startLink()}>
              <Link2 /> {t(status.canCreate && has('createAccount') ? 'servers.fmch.linkExisting' : 'servers.fmch.link')}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="fmch-account">
            <span className="grow">{t('servers.fmch.linked', { name: status.linked.name })}</span>
            {credits && (
              <span className="fmch-credits data">
                <Coins /> {t('servers.fmch.credits', { count: String(credits.balance) })}
              </span>
            )}
            <button className="btn sm" disabled={earning} title={t(has('earnLink') ? 'servers.fmch.earnHint' : 'servers.fmch.earnDashboard')} onClick={() => void earn()}>
              <ExternalLink /> {t('servers.fmch.earn')}
            </button>
            {has('createServer') && (
              <button className="btn sm" onClick={() => setCreating(true)}>
                <Plus /> {t('servers.fmch.create')}
              </button>
            )}
            <button className="btn ghost sm" onClick={() => setUnlinking(true)}>
              <Unlink /> {t('servers.fmch.unlink')}
            </button>
          </div>
          {!servers ? (
            loadError ? <p className="hint">{loadError}</p> : <div className="skeleton" style={{ height: 64 }} />
          ) : servers.length === 0 ? (
            <p className="hint">{t('servers.fmch.empty')}</p>
          ) : (
            <div className="sv-list">
              {servers.map((s) => (
                <FmchRow
                  key={s.id}
                  s={s}
                  consoleOpen={consoleFor === s.id}
                  onConsole={() => setConsoleFor((c) => (c === s.id ? undefined : s.id))}
                  onStart={() => void act(() => api.fmch.start(s.id))}
                  onStop={() => void act(() => api.fmch.stop(s.id))}
                  onDelete={has('deleteServer') ? () => setDeleting(s) : undefined}
                  power={has('power')}
                  console={has('console')}
                  command={has('command')}
                  onAddons={status.addons === false ? undefined : () => setAddonsFor(s.id)}
                  job={jobs[s.id]}
                  onFail={failed}
                />
              ))}
            </div>
          )}
        </>
      )}

      {linking && (
        <LinkModal
          start={linking}
          mock={!!status.mock}
          onClose={() => setLinking(undefined)}
          onLinked={async () => {
            setLinking(undefined)
            toast(t('servers.fmch.linkedToast'), 'success')
            await load()
          }}
          onFail={failed}
        />
      )}
      {addonsFor && servers?.find((s) => s.id === addonsFor) && (
        <FmchAddons
          server={servers.find((s) => s.id === addonsFor)!}
          job={jobs[addonsFor]}
          onClose={() => setAddonsFor(undefined)}
          onStarted={(j) => setJobs((m) => ({ ...m, [j.serverId]: j }))}
          onFail={failed}
        />
      )}
      {creating && (
        <CreateModal
          onClose={() => setCreating(false)}
          onCreated={async (s) => {
            setCreating(false)
            toast(t('servers.fmch.created', { name: s.name }))
            await load()
          }}
          onFail={failed}
        />
      )}
      {deleting && (
        <DeleteModal
          s={deleting}
          onClose={() => setDeleting(undefined)}
          onDeleted={async () => {
            toast(t('servers.fmch.deleted', { name: deleting.name }), 'success')
            setDeleting(undefined)
            if (consoleFor === deleting.id) setConsoleFor(undefined)
            await load()
          }}
          onBanned={() => {
            setDeleting(undefined)
            setBanned(true)
          }}
        />
      )}
      {unlinking && (
        <ConfirmModal
          title={t('servers.fmch.unlinkTitle')}
          body={t('servers.fmch.unlinkBody')}
          confirm={t('servers.fmch.unlink')}
          onClose={() => setUnlinking(false)}
          onConfirm={async () => {
            try {
              await api.fmch.unlink()
            } catch (e) {
              failed(e)
            }
            await load()
          }}
        />
      )}
    </div>
  )
}

function FmchRow({
  s,
  consoleOpen,
  onConsole,
  onStart,
  onStop,
  onDelete,
  power,
  console: hasConsole,
  command,
  onAddons,
  job,
  onFail
}: {
  s: FmchServer
  consoleOpen: boolean
  onConsole: () => void
  onStart: () => void
  onStop: () => void
  /** Left out while FMCH doesn't let the launcher delete servers. */
  onDelete?: () => void
  /** FMCH offers start/stop, the console and console commands through the relay (greyed out until it does). */
  power: boolean
  console: boolean
  command: boolean
  /** Left out while mods and plugins can't be installed (through the relay, not yet). */
  onAddons?: () => void
  job?: FmchJob
  onFail: (e: unknown) => void
}) {
  const kind = fmchAddonKind(s)
  const sending = jobActive(job)
  const copy = useCopy()
  const up = s.status === 'online' || s.status === 'starting'
  const tierKey = `servers.fmch.tier.${s.tier}` as Key
  const tier = t(tierKey) === tierKey ? s.tier : t(tierKey)
  return (
    <>
      <div className={`sv-row ${STATE[s.status]}`}>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="name ellipsis">{s.name}</div>
          <div className="sub">
            <span className="data">
              {s.software} {s.minecraftVersion}
            </span>
            <span>{tier}</span>
            {s.memoryMb != null && s.diskMb != null && <span className="data">{t('servers.fmch.resources', { memory: String(s.memoryMb), disk: String(s.diskMb) })}</span>}
            {s.joinAddress ? (
              <button className="fmch-address mono" title={t('common.copy')} onClick={() => void copy(s.joinAddress!)}>
                {s.joinAddress} <Copy />
              </button>
            ) : (
              <span>{t('servers.fmch.noAddress')}</span>
            )}
            {s.status === 'online' && <span>{t('servers.fmch.players', { online: String(s.playersOnline), max: String(s.maxPlayers) })}</span>}
            {sending && (
              <span className="fmch-row-job">
                <Loader2 className="spin" /> {jobLine(job!)}
              </span>
            )}
          </div>
        </div>
        <span className={`sv-state ${STATE[s.status]}`}>
          <i />
          {t(`servers.fmch.state.${s.status}` as Key)}
        </span>
        {kind && onAddons && (
          <button className="btn" disabled={s.status === 'creating'} onClick={onAddons}>
            <Puzzle /> {t(kind === 'plugins' ? 'servers.fmch.addons.plugins' : 'servers.fmch.addons.mods')}
          </button>
        )}
        {/* Greyed out, with why, while FMCH doesn't offer them; a disabled button gets no hover, so the title is on a span. */}
        <span title={hasConsole ? undefined : t('servers.fmch.notYet')}>
          <button className={`btn icon ${consoleOpen ? 'on' : ''}`} title={hasConsole ? t('servers.fmch.console') : undefined} aria-label={t('servers.fmch.console')} disabled={!hasConsole} onClick={onConsole}>
            <Terminal />
          </button>
        </span>
        <span title={power ? undefined : t('servers.fmch.notYet')}>
          {up ? (
            <button className="btn" disabled={!power || s.status !== 'online' || sending} onClick={onStop}>
              <Square /> {t('servers.stop')}
            </button>
          ) : (
            <button className="btn primary" disabled={!power || s.status !== 'offline' || sending} onClick={onStart}>
              {power && busy(s) ? <Loader2 className="spin" /> : <Play />} {t('servers.start')}
            </button>
          )}
        </span>
        {onDelete && (
          <button className="btn icon ghost danger" title={t('servers.fmch.delete')} aria-label={t('servers.fmch.delete')} disabled={s.status === 'creating'} onClick={onDelete}>
            <Trash2 />
          </button>
        )}
      </div>
      {consoleOpen && hasConsole && <FmchConsole s={s} command={command} onFail={onFail} />}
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

/** How often the relay is asked whether the player approved the link, and for how long. */
const LINK_POLL_MS = 2500
const LINK_WAIT_MS = 10 * 60_000
const isCode = (e: unknown, code: string) => e instanceof Error && e.message.startsWith(`fmch:${code}`)

function LinkModal({
  start,
  mock,
  onClose,
  onLinked,
  onFail
}: {
  start: FmchLinkStart
  mock: boolean
  onClose: () => void
  onLinked: () => Promise<void>
  onFail: (e: unknown) => void
}) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [expired, setExpired] = useState(false)
  const token = start.method === 'token'
  // Through the relay: the browser goes to FMCH and back to the relay, so this asks the relay until it's done (the
  // player approved, said no, or 10 minutes went by). Closing the window stops it.
  const waits = !mock && !token
  useEffect(() => {
    if (!waits) return
    let stop = false
    const until = Date.now() + LINK_WAIT_MS
    const check = async () => {
      if (stop) return
      if (Date.now() > until) return setExpired(true)
      try {
        await api.fmch.linkFinish(start.state)
        if (!stop) await onLinked()
        return
      } catch (e) {
        if (stop) return
        if (!isCode(e, 'pending')) {
          if (isCode(e, 'linkExpired')) setExpired(true)
          else {
            onFail(e)
            onClose()
          }
          return
        }
      }
      window.setTimeout(() => void check(), LINK_POLL_MS)
    }
    const first = window.setTimeout(() => void check(), LINK_POLL_MS)
    return () => {
      stop = true
      window.clearTimeout(first)
    }
  }, [waits, start.state])
  const finish = async () => {
    setBusy(true)
    try {
      await api.fmch.linkFinish(token ? code.trim() : start.state)
      await onLinked()
    } catch (e) {
      onFail(e)
    } finally {
      setBusy(false)
    }
  }
  const text = mock ? (token ? 'servers.fmch.linkMockToken' : 'servers.fmch.linkMockAuthorize') : token ? 'servers.fmch.linkToken' : expired ? 'servers.fmch.error.linkExpired' : 'servers.fmch.linkWaiting'
  return (
    <Modal
      title={t('servers.fmch.linkTitle')}
      onClose={onClose}
      footer={
        <>
          {!mock && !expired && (
            <button className="btn ghost" onClick={() => void api.app.openExternal(start.url)}>
              <ExternalLink /> {t('servers.fmch.openPage')}
            </button>
          )}
          <button className="btn ghost" onClick={onClose}>
            {t(expired ? 'common.close' : 'common.cancel')}
          </button>
          {!waits && (
            <button className="btn primary" disabled={busy || (token && code.trim().length === 0)} onClick={() => void finish()}>
              {busy ? <Loader2 className="spin" /> : <Link2 />} {t('servers.fmch.done')}
            </button>
          )}
        </>
      }
    >
      <p className={waits && !expired ? 'row' : undefined}>
        {waits && !expired && <Loader2 className="spin" />}
        {t(text as Key)}
      </p>
      {token && (
        <div className="field">
          <label>{t('servers.fmch.code')}</label>
          <input className="input mono" autoFocus value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && code.trim() && void finish()} />
        </div>
      )}
    </Modal>
  )
}

/** FMCH's example body: what the form offers when FMCH's options can't be read. */
const FALLBACK = { memoryMb: 1024, diskMb: 2048, cpu: 100, databases: 0, backups: 0 }
type Field = keyof typeof FALLBACK
const FIELDS: { key: Field; label: Key; unit?: 'mb' | 'percent'; hint?: Key }[] = [
  { key: 'memoryMb', label: 'servers.fmch.memory', unit: 'mb' },
  { key: 'diskMb', label: 'servers.fmch.disk', unit: 'mb' },
  { key: 'cpu', label: 'servers.fmch.cpu', unit: 'percent', hint: 'servers.fmch.cpuHint' },
  { key: 'databases', label: 'servers.fmch.databases' },
  { key: 'backups', label: 'servers.fmch.backups' }
]

/** A field's starting value: FMCH's default, else its first choice, else FMCH's example (within FMCH's range). */
function startValue(r: FmchOptionRange | undefined, key: Field): number {
  let v = r?.default ?? r?.choices?.[0] ?? FALLBACK[key]
  if (r?.min != null) v = Math.max(v, r.min)
  if (r?.max != null) v = Math.min(v, r.max)
  return v
}

/** Whether a value is one FMCH allows (its choices, else its range), as the relay checks too. */
function fits(r: FmchOptionRange | undefined, v: number): boolean {
  if (!Number.isInteger(v) || v < 0) return false
  if (r?.choices?.length) return r.choices.includes(v)
  return (r?.min == null || v >= r.min) && (r?.max == null || v <= r.max)
}

const unitText = (unit: 'mb' | 'percent' | undefined, v: number) =>
  unit === 'mb' ? t('servers.fmch.mb', { value: String(v) }) : unit === 'percent' ? t('servers.fmch.percent', { value: String(v) }) : String(v)

function CreateModal({ onClose, onCreated, onFail }: { onClose: () => void; onCreated: (s: FmchServer) => Promise<void>; onFail: (e: unknown) => void }) {
  const [name, setName] = useState('')
  const [pool, setPool] = useState('free')
  /** FMCH's choices; null: they couldn't be read (FMCH's example values then); undefined: still loading. */
  const [options, setOptions] = useState<FmchCreateOptions | null>()
  const [values, setValues] = useState<Record<Field, number>>(FALLBACK)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let stop = false
    setOptions(undefined)
    api.fmch.options(pool).then(
      (o) => {
        if (stop) return
        setOptions(o.known ? o : null)
        setValues(o.known ? (Object.fromEntries(FIELDS.map((f) => [f.key, startValue(o[f.key], f.key)])) as Record<Field, number>) : FALLBACK)
      },
      (e) => {
        if (stop) return
        setOptions(null)
        setValues(FALLBACK)
        // Not linked, banned, too many requests: said as usual; anything else only means the example values.
        if (e instanceof Error && /^fmch:(bannedIp|notLinked|rateLimited)/.test(e.message)) onFail(e)
      }
    )
    return () => {
      stop = true
    }
  }, [pool, onFail])

  const nameMax = options?.nameMax || 32
  const pools = options?.pools?.length ? options.pools : [{ id: 'free', name: t('servers.fmch.tier.free') }]
  const valid = name.trim().length > 0 && name.trim().length <= nameMax && options !== undefined && FIELDS.every((f) => fits(options?.[f.key], values[f.key]))
  const create = async () => {
    setBusy(true)
    try {
      const req: FmchCreateRequest = { name: name.trim(), poolType: pool, ...values }
      await onCreated(await api.fmch.create(req))
    } catch (e) {
      onFail(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={t('servers.fmch.createTitle')}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!valid || busy} onClick={() => void create()}>
            {busy ? <Loader2 className="spin" /> : <Plus />} {t('servers.fmch.createButton')}
          </button>
        </>
      }
    >
      <div className="field">
        <label>{t('servers.fmch.name')}</label>
        <input className="input" autoFocus maxLength={nameMax} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label>{t('servers.fmch.pool')}</label>
        <select className="input" value={pool} disabled={pools.length < 2} onChange={(e) => setPool(e.target.value)}>
          {pools.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      {options === undefined ? (
        <p className="hint row">
          <Loader2 className="spin" /> {t('servers.fmch.optionsLoading')}
        </p>
      ) : (
        <>
          {options === null && <p className="hint">{t('servers.fmch.optionsFallback')}</p>}
          {FIELDS.map((f) => {
            const r = options?.[f.key]
            const v = values[f.key]
            const set = (n: number) => setValues((x) => ({ ...x, [f.key]: n }))
            const range = r?.min != null && r?.max != null && !r.choices?.length ? t('servers.fmch.range', { min: unitText(f.unit, r.min), max: unitText(f.unit, r.max) }) : ''
            const hint = [range, f.hint ? t(f.hint) : ''].filter(Boolean).join(' · ')
            return (
              <div className="field" key={f.key}>
                <label>{t(f.label)}</label>
                {r?.choices?.length ? (
                  <select className="input" value={v} onChange={(e) => set(Number(e.target.value))}>
                    {r.choices.map((c) => (
                      <option key={c} value={c}>
                        {unitText(f.unit, c)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="input mono"
                    type="number"
                    inputMode="numeric"
                    min={r?.min ?? 0}
                    max={r?.max ?? undefined}
                    step={r?.step ?? 1}
                    value={Number.isFinite(v) ? v : ''}
                    aria-invalid={!fits(r, v)}
                    onChange={(e) => set(e.target.value === '' ? NaN : Number(e.target.value))}
                  />
                )}
                {hint && <div className="hint">{hint}</div>}
              </div>
            )
          })}
        </>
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
          <button className="btn danger" disabled={!matches || busy} onClick={() => void remove()}>
            {busy ? <Loader2 className="spin" /> : <Trash2 />} {t('servers.fmch.delete')}
          </button>
        </>
      }
    >
      <p>{t('servers.fmch.deleteBody')}</p>
      <div className="field">
        <label>{t('servers.fmch.deleteType', { name: s.name })}</label>
        <input
          className="input"
          autoFocus
          placeholder={s.name}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && matches && !busy && void remove()}
        />
      </div>
      {error && (
        <p className="hint bad" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}
