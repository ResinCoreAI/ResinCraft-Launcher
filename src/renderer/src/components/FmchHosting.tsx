// FreeMcHosting on the Servers page (engine: fmch/): a Microsoft account gets an FMCH account made for it, any
// account can link one it registered on FMCH; then list, create, start and stop FMCH servers, watch their console and
// see the credit balance. Credits are earned on FMCH's own site, opened already signed in. Shown only with Settings'
// fmchPreview on. Everything goes through ResinCraft Relay (it holds FMCH's keys and tokens); in dev builds without a
// relay the engine answers from a stand-in, marked "Test data" here. A relay without FMCH shows it as unavailable.
// A banned IP (fmch:bannedIp) stops everything: a clear message, no buttons, no polling, no retries.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Coins, Copy, ExternalLink, Link2, Loader2, Plus, Puzzle, RefreshCw, Send, ShieldAlert, Square, Play, Terminal, Unlink, UserPlus } from 'lucide-react'
import type { FmchConsoleLine, FmchCredits, FmchJob, FmchLinkStart, FmchServer, FmchStatus } from '@shared/types'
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

const STATE: Record<FmchServer['status'], string> = { creating: 'starting', offline: '', starting: 'starting', online: 'running', stopping: 'stopping', unknown: '' }
const busy = (s: FmchServer) => s.status === 'creating' || s.status === 'starting' || s.status === 'stopping'

export default function FmchHosting() {
  const { toast } = useStore()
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

  /** Every failure goes through here: a banned IP ends all further calls. */
  const failed = useCallback(
    (e: unknown) => {
      if (isBanned(e)) setBanned(true)
      else toast(fmchMessage(e), 'error')
    },
    [toast]
  )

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

  if (!status?.enabled) return null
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
          <p className="hint">{t(status.canCreate ? 'servers.fmch.createAccountHint' : 'servers.fmch.linkHint')}</p>
          <div className="row">
            {status.canCreate && (
              <button className="btn primary" disabled={joining} onClick={() => void createAccount()}>
                {joining ? <Loader2 className="spin" /> : <UserPlus />} {t('servers.fmch.createAccount')}
              </button>
            )}
            <button className={`btn ${status.canCreate ? 'ghost' : 'primary'}`} disabled={joining} onClick={() => void startLink()}>
              <Link2 /> {t(status.canCreate ? 'servers.fmch.linkExisting' : 'servers.fmch.link')}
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
            <button className="btn sm" disabled={earning} title={t('servers.fmch.earnHint')} onClick={() => void earn()}>
              <ExternalLink /> {t('servers.fmch.earn')}
            </button>
            <button className="btn sm" onClick={() => setCreating(true)}>
              <Plus /> {t('servers.fmch.create')}
            </button>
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
  onAddons,
  job,
  onFail
}: {
  s: FmchServer
  consoleOpen: boolean
  onConsole: () => void
  onStart: () => void
  onStop: () => void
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
        <button className={`btn icon ${consoleOpen ? 'on' : ''}`} title={t('servers.fmch.console')} onClick={onConsole}>
          <Terminal />
        </button>
        {up ? (
          <button className="btn" disabled={s.status !== 'online' || sending} onClick={onStop}>
            <Square /> {t('servers.stop')}
          </button>
        ) : (
          <button className="btn primary" disabled={s.status !== 'offline' || sending} onClick={onStart}>
            {busy(s) ? <Loader2 className="spin" /> : <Play />} {t('servers.start')}
          </button>
        )}
      </div>
      {consoleOpen && <FmchConsole s={s} onFail={onFail} />}
    </>
  )
}

/** The server's console, polled while open (new lines only, from the last one seen). */
function FmchConsole({ s, onFail }: { s: FmchServer; onFail: (e: unknown) => void }) {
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

  const canType = s.status === 'online'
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
          placeholder={canType ? t('servers.console.commandHint') : t('servers.console.commandOffline')}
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

// Until FMCH's catalog is in its API, a short fixed list; the real one will come from FMCH.
const SOFTWARE = ['vanilla', 'paper', 'fabric']

function CreateModal({ onClose, onCreated, onFail }: { onClose: () => void; onCreated: (s: FmchServer) => Promise<void>; onFail: (e: unknown) => void }) {
  const [name, setName] = useState('')
  const [software, setSoftware] = useState(SOFTWARE[0])
  const [version, setVersion] = useState('1.21.1')
  const [busy, setBusy] = useState(false)
  const valid = name.trim().length > 0 && name.trim().length <= 32 && version.trim().length > 0
  const create = async () => {
    setBusy(true)
    try {
      await onCreated(await api.fmch.create({ name: name.trim(), software, minecraftVersion: version.trim() }))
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
        <input className="input" autoFocus maxLength={32} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label>{t('servers.fmch.software')}</label>
        <select className="input" value={software} onChange={(e) => setSoftware(e.target.value)}>
          {SOFTWARE.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label>{t('servers.fmch.version')}</label>
        <input className="input mono" value={version} onChange={(e) => setVersion(e.target.value)} />
      </div>
    </Modal>
  )
}
