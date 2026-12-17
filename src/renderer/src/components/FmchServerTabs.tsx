// A FreeMcHosting server's Console, Properties, Players and Mods/Plugins folder (FmchServerPage.tsx), through
// ResinCraft Relay. The console polls the relay, which holds FMCH's console socket while the polls continue (so the
// first answer or two say "connecting"). Properties and the player lists are the server's own files (server.properties,
// whitelist.json, ops.json, banned-*.json) read and written through the relay; the player lists change through console
// commands while the server runs, as on a server of your own. Laid out like this PC's servers (pages/Servers.tsx).
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AlertTriangle, Ban, Crown, FolderPlus, Info, Loader2, Play, Plus, RefreshCw, RotateCw, Search, Send, Trash2, UserMinus } from 'lucide-react'
import type { FmchConsoleLine, FmchConsoleReply, FmchServer, FmchServerStats, FmchServerStatus } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { bytes, fixed } from '../util'
import { t, type Key } from '../i18n'
import { fmchMessage, isBanned, isFmchCode, useFmch } from '../fmchState'
import { Empty, Segmented, Switch } from './ui'
import { CommonProperties, DEFAULTS, FRIENDLY, parseProperties, propertyValues, setProperties } from './ServerPropertiesForm'
import FmchFiles from './FmchFiles'
import PlayerHead from './PlayerHead'
import { useFmchPower } from './FmchHosting'
import type { CodeEditorHandle } from './CodeEditor'
import '../fmch-tools.css'

const CodeEditor = lazy(() => import('./CodeEditor'))

const up = (s: FmchServer) => s.status === 'online'

/** The server's own log, for the console's earlier lines. */
const LATEST_LOG = '/logs/latest.log'
/** The console's state: the socket's word first, then the list's, then the log's. A server the list or its log says is
 *  running takes commands, whatever an old socket word says, unless the socket says it's stopping or the list says it's
 *  off. A command sent to a server that stopped without a stop line only fails with FMCH's error. */
export function consoleState(
  said: FmchConsoleReply['state'] | 'unknown' | undefined,
  listed: FmchServerStatus,
  fromLog: ReturnType<typeof logState>
): FmchServerStatus {
  const socket = said && said !== 'unknown' ? said : undefined
  const list = listed !== 'unknown' ? listed : undefined
  const state = socket ?? list ?? fromLog ?? listed
  if (state !== 'online' && state !== 'stopping' && list !== 'offline' && (list === 'online' || fromLog === 'online')) return 'online'
  return state
}

/** How often the log is read again while FMCH's socket brings no lines. */
const LOG_EVERY_MS = 5000
/** What a server's log says it's doing: the last of its start, "Done" or stop lines decides. */
export function logState(lines: string[]): 'online' | 'offline' | 'starting' | null {
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i]
    if (/\bDone \([\d.,]+m?s\)! For help, type/.test(l)) return 'online'
    if (/\b(Stopping (the )?server|Closing Server|Server stopped|Stopping proxy|Shutting down)\b/i.test(l)) return 'offline'
    if (/\b(Starting minecraft server version|Loading libraries, please wait|Starting Minecraft server on)\b/i.test(l)) return 'starting'
  }
  return null
}
/** The last lines of a log, without colour codes or empty lines. */
function logTail(text: string, keep = 300): string[] {
  return text
    .split(/\r?\n/)
    // eslint-disable-next-line no-control-regex
    .map((l) => l.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trimEnd())
    .filter((l) => l.trim())
    .slice(-keep)
}

// ---------- Console ----------

/** Uptime as "3 h 12 min" / "12 min" / "40 s". */
function uptime(ms: number): string {
  const s = Math.floor(ms / 1000)
  if (s < 60) return t('servers.fmch.console.seconds', { value: String(s) })
  const m = Math.floor(s / 60)
  if (m < 60) return t('servers.fmch.console.minutes', { value: String(m) })
  return t('servers.fmch.console.hours', { hours: String(Math.floor(m / 60)), minutes: String(m % 60) })
}

function StatChips({ stats }: { stats: FmchServerStats }) {
  const chips: ReactNode[] = []
  if (stats.memoryBytes != null)
    chips.push(
      stats.memoryLimitBytes
        ? t('servers.fmch.console.memoryOf', { used: bytes(stats.memoryBytes), limit: bytes(stats.memoryLimitBytes) })
        : t('servers.fmch.console.memory', { used: bytes(stats.memoryBytes) })
    )
  if (stats.cpuPercent != null) chips.push(t('servers.fmch.console.cpu', { value: fixed(stats.cpuPercent, 1) }))
  if (stats.diskBytes != null) chips.push(t('servers.fmch.console.disk', { value: bytes(stats.diskBytes) }))
  if (stats.uptimeMs != null && stats.uptimeMs > 0) chips.push(t('servers.fmch.console.uptime', { value: uptime(stats.uptimeMs) }))
  if (stats.networkRxBytes != null && stats.networkTxBytes != null)
    chips.push(t('servers.fmch.console.network', { rx: bytes(stats.networkRxBytes), tx: bytes(stats.networkTxBytes) }))
  if (!chips.length) return null
  return (
    <div className="fmch-stats">
      {chips.map((c, i) => (
        <span key={i} className="chip">
          {c}
        </span>
      ))}
    </div>
  )
}

/** The server's console, polled every 1.5 s while open (new lines only, from the last one seen). A failure shows in
 * the console with Try again rather than leaving it dead. */
export function FmchConsole({ s, command }: { s: FmchServer; command: boolean }) {
  const f = useFmch()
  const [lines, setLines] = useState<FmchConsoleLine[]>([])
  const [reply, setReply] = useState<Omit<FmchConsoleReply, 'lines'>>()
  const [error, setError] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const [cmd, setCmd] = useState('')
  const [sending, setSending] = useState(false)
  const last = useRef(0)
  const box = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const seenState = useRef<string | null | undefined>(undefined)
  const { fail, refreshServers } = f
  // FMCH's console socket only sends lines from now on, so what the server wrote before (or its last run, when it's
  // stopped) comes from its own logs/latest.log, as FMCH's dashboard shows it. While the socket brings no lines, the
  // log is read again every few seconds (and soon after a command), so the console still moves. No log is no harm.
  const [earlier, setEarlier] = useState<string[]>([])
  const [logTick, setLogTick] = useState(0)
  useEffect(() => setEarlier([]), [s.id])
  useEffect(() => {
    let gone = false
    api.fmch.readFile(s.id, LATEST_LOG).then(
      (file) => {
        if (!gone) setEarlier(logTail(file.content))
      },
      () => undefined
    )
    return () => {
      gone = true
    }
  }, [s.id, attempt, logTick])
  const quiet = lines.length === 0
  useEffect(() => {
    if (!quiet) return
    const id = window.setInterval(() => setLogTick((n) => n + 1), LOG_EVERY_MS)
    return () => window.clearInterval(id)
  }, [quiet, s.id])
  // Where the live lines begin, the log's copy of them is dropped.
  const before = useMemo(() => {
    const at = lines.length ? earlier.lastIndexOf(lines[0].text) : -1
    return at >= 0 ? earlier.slice(0, at) : earlier
  }, [earlier, lines])

  useEffect(() => {
    let stopped = false
    let pulling = false
    setError(undefined)
    const pull = async () => {
      // One request at a time; a line already shown (an overlapping answer) is never added twice.
      if (pulling || stopped) return
      pulling = true
      try {
        const r = await api.fmch.console(s.id, last.current)
        if (stopped) return
        const more = r.lines.filter((l) => l.seq > last.current)
        if (more.length) {
          last.current = more[more.length - 1].seq
          setLines((l) => {
            const top = l.at(-1)?.seq ?? 0
            return [...l, ...more.filter((x) => x.seq > top)].slice(-500)
          })
        }
        setReply({ connected: r.connected, state: r.state, stats: r.stats })
        // The console saw the server change state: the list catches up.
        if (r.state && seenState.current !== undefined && r.state !== seenState.current) void refreshServers()
        seenState.current = r.state ?? null
      } catch (e) {
        if (stopped) return
        stopped = true
        window.clearInterval(id)
        // Banned or not offered: everything else reacts too (the tab goes grey); the rest show here.
        if (isBanned(e) || isFmchCode(e, 'notAvailableYet') || isFmchCode(e, 'notLinked')) fail(e)
        setError(fmchMessage(e))
      } finally {
        pulling = false
      }
    }
    void pull()
    const id = window.setInterval(() => void pull(), 1500)
    return () => {
      stopped = true
      window.clearInterval(id)
    }
  }, [s.id, attempt, fail, refreshServers])

  useEffect(() => {
    if (box.current && follow.current) box.current.scrollTop = box.current.scrollHeight
  }, [lines])

  // What the server is doing, from three places that can each be wrong: FMCH's console socket (it says a state when it
  // opens, often while the server still starts, and may never say another), the server list (FMCH's "Ready" is
  // unknown) and the server's own log (its last start, "Done" or stop line). See consoleState.
  const fromLog = useMemo(() => logState([...earlier, ...lines.map((l) => l.text)]), [earlier, lines])
  const state = consoleState(reply?.state, s.status, fromLog)
  const canType = command && state === 'online' && !error
  const send = async (e: FormEvent) => {
    e.preventDefault()
    const c = cmd.trim().replace(/^\//, '')
    if (!c || sending) return
    setSending(true)
    try {
      await api.fmch.command(s.id, c)
      setCmd('')
      // The answer shows once the log is read again (when the socket brings nothing).
      window.setTimeout(() => setLogTick((n) => n + 1), 1500)
    } catch (err) {
      fail(err)
    } finally {
      setSending(false)
    }
  }

  const connecting = !error && (!reply || !reply.connected) && lines.length === 0 && before.length === 0
  return (
    <div className="fmch-console">
      {reply?.stats && !error && <StatChips stats={reply.stats} />}
      <div className="console sv-console" ref={box} onScroll={(e) => (follow.current = e.currentTarget.scrollTop + e.currentTarget.clientHeight >= e.currentTarget.scrollHeight - 8)}>
        {error ? (
          <div className="fmch-console-state bad" role="alert">
            <AlertTriangle />
            <span>{error}</span>
            <button className="btn sm" onClick={() => setAttempt((n) => n + 1)}>
              <RefreshCw /> {t('common.retry')}
            </button>
          </div>
        ) : connecting ? (
          <div className="fmch-console-state">
            <Loader2 className="spin" />
            <span>{t('servers.fmch.console.connecting')}</span>
          </div>
        ) : lines.length === 0 && before.length === 0 ? (
          <div className="empty-log">{state === 'online' || state === 'starting' ? t('servers.fmch.consoleEmpty') : t('servers.console.idle')}</div>
        ) : (
          <>
            {before.length > 0 && (
              <div className="fmch-earlier">
                <div className="fmch-earlier-label">{t('servers.fmch.console.earlier')}</div>
                {before.map((l, i) => (
                  <div key={i}>{l}</div>
                ))}
              </div>
            )}
            {lines.map((l) => (
              <div key={l.seq}>{l.text}</div>
            ))}
          </>
        )}
      </div>
      <form className="sv-cmd" onSubmit={(e) => void send(e)}>
        <span className="mono faint">/</span>
        <input
          className="input mono"
          maxLength={512}
          placeholder={!command ? t('servers.fmch.notYet') : canType ? t('servers.console.commandHint') : t('servers.console.commandOffline')}
          disabled={!canType}
          value={cmd}
          onChange={(e) => setCmd(e.target.value.replace(/[\r\n]/g, ''))}
        />
        <button className="btn primary" disabled={!canType || !cmd.trim() || sending}>
          {sending ? <Loader2 className="spin" /> : <Send />} {t('servers.console.send')}
        </button>
      </form>
    </div>
  )
}

/** Sends a command and waits for the server's answer line that `match` finds in the console (null if none came). */
async function ask(id: string, command: string, match: RegExp, waitMs = 5000): Promise<RegExpExecArray | null> {
  // Where the console is now, so only the answer's lines are read. The relay may still be connecting.
  let after = 0
  for (let i = 0; i < 4; i++) {
    const r = await api.fmch.console(id, 0)
    after = r.lines.at(-1)?.seq ?? 0
    if (r.connected) break
    await new Promise((res) => setTimeout(res, 800))
  }
  await api.fmch.command(id, command)
  const end = Date.now() + waitMs
  while (Date.now() < end) {
    await new Promise((res) => setTimeout(res, 700))
    const r = await api.fmch.console(id, after)
    for (const l of r.lines) {
      const m = match.exec(l.text)
      if (m) return m
    }
    after = r.lines.at(-1)?.seq ?? after
  }
  return null
}

// ---------- Properties ----------

const PROPS = '/server.properties'

/** server.properties through the relay: the same form as this PC's servers plus every other key, or the file as
 * text. Saving from the form changes only the lines that changed (comments and keys it doesn't know stay). */
export function FmchProperties({ s, power }: { s: FmchServer; power: boolean }) {
  const { toast } = useStore()
  const p = useFmchPower(s)
  const { fail } = useFmch()
  const [saved, setSaved] = useState<string>()
  const [text, setText] = useState<string>()
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string>()
  const [mode, setMode] = useState<'form' | 'text'>('form')
  const [editorDirty, setEditorDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [filter, setFilter] = useState('')
  const [changedLive, setChangedLive] = useState(false)
  const editor = useRef<CodeEditorHandle>(null)

  const load = useCallback(async () => {
    setError(undefined)
    try {
      const file = await api.fmch.readFile(s.id, PROPS)
      setSaved(file.content)
      setText(file.content)
      setMissing(false)
    } catch (e) {
      if (isFmchCode(e, 'notFound')) {
        setSaved('')
        setText('')
        setMissing(true)
      } else {
        // Not offered (the link lacks the file scope) or banned: the tab goes grey instead.
        if (isBanned(e) || isFmchCode(e, 'notAvailableYet')) fail(e)
        setError(fmchMessage(e))
      }
    }
    setEditorDirty(false)
  }, [s.id, fail])
  useEffect(() => void load(), [load])

  const values = useMemo(() => propertyValues(text ?? ''), [text])
  const get = (k: string) => values[k] ?? DEFAULTS[k] ?? ''
  const set = (k: string, v: string) => setText((x) => setProperties(x ?? '', { [k]: v }))
  const dirty = mode === 'text' ? editorDirty || text !== saved : text !== saved

  const switchMode = (m: 'form' | 'text') => {
    if (m === mode) return
    // The text editor's edits carry over to the form.
    if (mode === 'text' && editor.current) setText(editor.current.text())
    setMode(m)
  }

  const save = async () => {
    const next = mode === 'text' && editor.current ? editor.current.text() : (text ?? '')
    setSaving(true)
    try {
      await api.fmch.writeFile(s.id, PROPS, next)
      setSaved(next)
      setText(next)
      setMissing(false)
      editor.current?.markSaved()
      setEditorDirty(false)
      const live = s.status === 'online' || s.status === 'starting'
      setChangedLive(live)
      toast(live ? t('servers.properties.savedRestart') : t('servers.properties.saved'), 'success')
    } catch (e) {
      toast(fmchMessage(e), 'error')
    } finally {
      setSaving(false)
    }
  }

  if (error)
    return (
      <div className="callout danger">
        <AlertTriangle />
        <span className="grow">{error}</span>
        <button className="btn sm" onClick={() => void load()}>
          <RefreshCw /> {t('common.retry')}
        </button>
      </div>
    )
  if (text == null) return <div className="skeleton" style={{ height: 200 }} />

  const others = parseProperties(text).filter((l): l is { key: string; value: string; raw: string } => l.key != null && !FRIENDLY.includes(l.key) && l.key.includes(filter.trim()))
  const restartable = power && up(s)
  return (
    <>
      <div className="sv-savebar">
        <Segmented<'form' | 'text'>
          value={mode}
          onChange={switchMode}
          options={[
            { value: 'form', label: t('servers.fmch.properties.form') },
            { value: 'text', label: t('servers.fmch.properties.text') }
          ]}
        />
        <span className="hint grow">{up(s) ? t('servers.properties.restartHint') : ''}</span>
        <button
          className="btn ghost"
          disabled={!dirty || saving}
          onClick={() => {
            setText(saved)
            setEditorDirty(false)
            if (mode === 'text') setMode('form')
          }}
        >
          {t('servers.properties.revert')}
        </button>
        <button className="btn primary" disabled={!dirty || saving} onClick={() => void save()}>
          {saving && <Loader2 className="spin" />} {t('common.save')}
        </button>
      </div>

      {changedLive && restartable && (
        <div className="callout" style={{ marginBottom: 16 }}>
          <Info />
          <span className="grow">{t('servers.fmch.properties.restartToApply')}</span>
          <button className="btn primary sm" disabled={p.busy} onClick={() => (p.ask('restart'), setChangedLive(false))}>
            {p.acting === 'restart' ? <Loader2 className="spin" /> : <RotateCw />} {t('servers.fmch.power.restart')}
          </button>
        </div>
      )}

      {missing && (
        <div className="callout" style={{ marginBottom: 16 }}>
          <Info />
          <div className="grow">
            <b>{t('servers.properties.firstStart')}</b>
            <div>{t('servers.properties.notYet')}</div>
          </div>
          {power && s.status === 'offline' && (
            <button className="btn primary sm" disabled={p.busy} onClick={() => p.ask('start')}>
              <Play /> {t('servers.properties.startNow')}
            </button>
          )}
        </div>
      )}

      {mode === 'text' ? (
        <div className="fm fm-editor">
          <div className="fm-code-wrap">
            <Suspense
              fallback={
                <div className="fm-empty">
                  <Loader2 className="spin" />
                </div>
              }
            >
              <CodeEditor ref={editor} initial={saved ?? ''} draft={text} name="server.properties" onDirty={setEditorDirty} onSave={() => void save()} />
            </Suspense>
          </div>
        </div>
      ) : (
        <>
          <CommonProperties get={get} set={set} has={(k) => values[k] != null} />
          {!missing && (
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
                    <input className="input mono" value={e.value} onChange={(ev) => set(e.key, ev.target.value)} />
                  </label>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {p.modal}
    </>
  )
}

// ---------- Players ----------

type ListKind = 'whitelist' | 'ops' | 'bans' | 'ipBans'
const LISTS: { value: ListKind; label: Key; file: string; placeholder: Key; add: (n: string) => string; remove: (n: string) => string }[] = [
  { value: 'whitelist', label: 'servers.players.whitelist', file: '/whitelist.json', placeholder: 'servers.players.addName', add: (n) => `whitelist add ${n}`, remove: (n) => `whitelist remove ${n}` },
  { value: 'ops', label: 'servers.players.ops', file: '/ops.json', placeholder: 'servers.players.addName', add: (n) => `op ${n}`, remove: (n) => `deop ${n}` },
  { value: 'bans', label: 'servers.players.bans', file: '/banned-players.json', placeholder: 'servers.players.addName', add: (n) => `ban ${n}`, remove: (n) => `pardon ${n}` },
  { value: 'ipBans', label: 'servers.players.ipBans', file: '/banned-ips.json', placeholder: 'servers.players.addIp', add: (n) => `ban-ip ${n}`, remove: (n) => `pardon-ip ${n}` }
]

interface ListEntry {
  name: string
  uuid?: string
  level?: number
  reason?: string
}

/** A player list file as entries; a missing file is an empty list. */
async function readList(id: string, file: string, ips: boolean): Promise<ListEntry[]> {
  try {
    const raw = JSON.parse((await api.fmch.readFile(id, file)).content || '[]') as unknown
    if (!Array.isArray(raw)) return []
    return raw
      .map((x: Record<string, unknown>) => ({
        name: String((ips ? x.ip : x.name) ?? ''),
        uuid: typeof x.uuid === 'string' ? x.uuid : undefined,
        level: typeof x.level === 'number' ? x.level : undefined,
        reason: typeof x.reason === 'string' ? x.reason : undefined
      }))
      .filter((e) => e.name)
  } catch (e) {
    if (isFmchCode(e, 'notFound')) return []
    throw e
  }
}

/** A player name or IP the server's commands take (one word). */
const nameOk = (v: string, ips: boolean) => (ips ? /^[0-9a-fA-F:.]{2,45}$/.test(v) : /^[A-Za-z0-9_.]{1,32}$/.test(v))

/** Who's online (the `list` command's answer), the whitelist switch, and the whitelist, operators and bans read from
 * the server's files. Changes are console commands, so they need the server running. */
export function FmchPlayers({ s, command }: { s: FmchServer; command: boolean }) {
  const { toast } = useStore()
  const f = useFmch()
  const [kind, setKind] = useState<ListKind>('whitelist')
  const [entries, setEntries] = useState<ListEntry[]>()
  const [loadError, setLoadError] = useState<string>()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [online, setOnline] = useState<{ count: number; max: number; names: string[] } | null>()
  const [listing, setListing] = useState(false)
  const [whitelistOn, setWhitelistOn] = useState<boolean>()
  const running = up(s)
  const canChange = running && command
  const list = LISTS.find((l) => l.value === kind)!

  const load = useCallback(async () => {
    try {
      setEntries(await readList(s.id, list.file, kind === 'ipBans'))
      setLoadError(undefined)
    } catch (e) {
      setEntries([])
      setLoadError(fmchMessage(e))
      if (isBanned(e) || isFmchCode(e, 'notAvailableYet')) f.fail(e)
    }
  }, [s.id, list.file, kind, f.fail])
  useEffect(() => {
    setEntries(undefined)
    void load()
  }, [load])

  const loadWhitelist = useCallback(async () => {
    try {
      const file = await api.fmch.readFile(s.id, PROPS)
      setWhitelistOn(propertyValues(file.content)['white-list']?.trim() === 'true')
    } catch {
      setWhitelistOn(undefined)
    }
  }, [s.id])
  useEffect(() => void loadWhitelist(), [loadWhitelist])

  // Who's online, from the server's own answer to `list`; null when it didn't answer in a form we can read.
  const refreshOnline = useCallback(async () => {
    if (!canChange) return setOnline(undefined)
    setListing(true)
    try {
      const m = await ask(s.id, 'list', /There are (\d+) of a max(?: of)? (\d+) players online:?\s*(.*)$/)
      setOnline(m ? { count: Number(m[1]), max: Number(m[2]), names: m[3].split(',').map((x) => x.trim()).filter(Boolean) } : null)
    } catch (e) {
      setOnline(null)
      if (isBanned(e) || isFmchCode(e, 'notAvailableYet')) f.fail(e)
    } finally {
      setListing(false)
    }
  }, [s.id, canChange, f.fail])
  useEffect(() => void refreshOnline(), [refreshOnline])

  const run = async (c: string, after: () => Promise<void> = load) => {
    setBusy(true)
    try {
      await api.fmch.command(s.id, c)
      // The server writes its list files right after a command.
      await new Promise((r) => setTimeout(r, 900))
      await after()
    } catch (e) {
      toast(fmchMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  const typed = name.trim()
  const typedOk = nameOk(typed, kind === 'ipBans')
  const offHint = !command ? t('servers.fmch.notYet') : t('servers.fmch.players.startToChange')
  return (
    <>
      <div className="settings-section">
        <div className="row">
          <h3 className="grow" style={{ margin: 0 }}>
            {online ? t('servers.players.online', { count: online.count }) : t('servers.fmch.players.onlineTitle')}
          </h3>
          {canChange && (
            <button className="btn sm ghost" disabled={listing} onClick={() => void refreshOnline()}>
              {listing ? <Loader2 className="spin" /> : <RefreshCw />} {t('common.refresh')}
            </button>
          )}
        </div>
        {!running ? (
          <div className="hint">{t('servers.players.notRunning')}</div>
        ) : online === undefined && listing ? (
          <div className="skeleton" style={{ height: 52 }} />
        ) : !online ? (
          // The server didn't answer `list` in a form we can read: what FMCH's server list says.
          <div className="hint">{t('servers.fmch.players.fromList', { online: String(s.playersOnline), max: String(s.maxPlayers) })}</div>
        ) : online.names.length === 0 ? (
          <div className="hint">{online.count ? t('servers.players.hidden', { count: online.count }) : t('servers.players.nobody')}</div>
        ) : (
          <div className="list">
            {online.names.map((p) => (
              <div key={p} className="list-row">
                <div className="ico">
                  <PlayerHead who={p} name={p} size={40} />
                </div>
                <div className="grow title">{p}</div>
                <button className="btn sm" disabled={busy} onClick={() => void run(`op ${p}`)}>
                  <Crown /> {t('servers.players.op')}
                </button>
                <button className="btn sm" disabled={busy} onClick={() => void run(`kick ${p}`, refreshOnline)}>
                  <UserMinus /> {t('servers.players.kick')}
                </button>
                <button className="btn sm danger" disabled={busy} onClick={() => void run(`ban ${p}`)}>
                  <Ban /> {t('servers.players.ban')}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="settings-section">
        <div className="card">
          <div className="setting">
            <div className="text">
              <b>{t('servers.properties.whitelist')}</b>
              <span>{canChange ? t('servers.properties.whitelistHint') : offHint}</span>
            </div>
            <span title={canChange ? undefined : offHint}>
              <Switch
                on={!!whitelistOn}
                disabled={!canChange || busy || whitelistOn === undefined}
                label={t('servers.properties.whitelist')}
                onChange={(v) => void run(`whitelist ${v ? 'on' : 'off'}`, loadWhitelist)}
              />
            </span>
          </div>
        </div>
      </div>

      <div className="settings-section">
        <div className="toolbar">
          <Segmented<ListKind> value={kind} onChange={setKind} options={LISTS.map((l) => ({ value: l.value, label: t(l.label) }))} />
          <div className="grow" />
          <button className="btn sm ghost icon" title={t('common.refresh')} aria-label={t('common.refresh')} onClick={() => void load()}>
            <RefreshCw />
          </button>
        </div>
        <span className="hint">{t(`servers.players.hint.${kind}` as Key)}</span>
        <p className="hint fmch-players-note">{t('servers.fmch.players.note')}</p>
        <form
          className="sv-add-row"
          title={canChange ? undefined : offHint}
          onSubmit={(e) => {
            e.preventDefault()
            if (!typedOk || !canChange) return
            void run(list.add(typed)).then(() => setName(''))
          }}
        >
          <input className="input" placeholder={canChange ? t(list.placeholder) : offHint} disabled={!canChange} value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn primary" disabled={busy || !canChange || !typedOk}>
            {busy ? <Loader2 className="spin" /> : <Plus />} {t('common.add')}
          </button>
        </form>
        {loadError ? (
          <div className="callout danger">
            <AlertTriangle />
            <span className="grow">{loadError}</span>
            <button className="btn sm" onClick={() => void load()}>
              <RefreshCw /> {t('common.retry')}
            </button>
          </div>
        ) : !entries ? (
          <div className="skeleton" style={{ height: 52 }} />
        ) : entries.length === 0 ? (
          <div className="hint" style={{ padding: '8px 0' }}>
            {t('servers.players.empty')}
          </div>
        ) : (
          <div className="list">
            {entries.map((en) => (
              <div key={en.name} className="list-row">
                <div className="ico">{kind !== 'ipBans' && <PlayerHead who={en.uuid ?? en.name} name={en.name} size={40} />}</div>
                <div className="grow">
                  <div className="title">{en.name}</div>
                  <div className="file mono">{en.uuid ?? en.reason ?? ''}</div>
                </div>
                {en.level != null && <span className="chip">{t('servers.players.level', { level: en.level })}</span>}
                <span title={canChange ? t('common.remove') : offHint}>
                  <button className="btn ghost icon sm danger" disabled={busy || !canChange} aria-label={t('common.remove')} onClick={() => void run(list.remove(en.name))}>
                    <Trash2 />
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  )
}

// ---------- Mods / plugins folder ----------

/** The server's mods or plugins folder through the relay: upload a .jar, download, rename (deleting stays off while
 * FMCH doesn't offer it). */
export function FmchAddonFolder({ s, kind }: { s: FmchServer; kind: 'mods' | 'plugins' }) {
  const { toast } = useStore()
  const [making, setMaking] = useState(false)
  const [made, setMade] = useState(0)
  const folder = `/${kind}`
  const make = async () => {
    setMaking(true)
    try {
      await api.fmch.mkdir(s.id, '/', kind)
      setMade((n) => n + 1)
    } catch (e) {
      toast(fmchMessage(e), 'error')
    } finally {
      setMaking(false)
    }
  }
  return (
    <div className="settings-section">
      <h3>{t(kind === 'plugins' ? 'servers.fmch.addons.pluginsFolder' : 'servers.fmch.addons.modsFolder')}</h3>
      <p className="hint fmch-folder-note">{t('servers.fmch.addons.folderHint')}</p>
      <FmchFiles
        key={made}
        s={s}
        root={folder}
        rootLabel={folder}
        jars
        missing={
          <Empty
            icon={<FolderPlus />}
            title={t('servers.fmch.addons.noFolder', { folder })}
            action={
              <button className="btn primary" disabled={making} onClick={() => void make()}>
                {making ? <Loader2 className="spin" /> : <FolderPlus />} {t('servers.fmch.addons.makeFolder')}
              </button>
            }
          />
        }
      />
    </div>
  )
}
