// ResinCraft Relay for a hosted server: the name friends type (name.rscraft.resincore.tech), checked and reserved on
// the relay from Settings → Internet access, and the lines the Connect card shows about it.
import { useEffect, useRef, useState } from 'react'
import { Ban, CircleCheck, CirclePause, CircleX, Gauge, Infinity as InfinityIcon, Loader2, PlusCircle, RefreshCw, RotateCcw, Timer, TimerOff, Users } from 'lucide-react'
import type { RelayInfo, ResinNet, ServerEvent, ServerInfo } from '@shared/types'
import { api } from '../api'
import { AskForNames } from './RelayNames'
import { useStore } from '../store'
import { bytes, fixed } from '../util'
import { t, tx } from '../i18n'
import '../server-relay.css'
import { playSound } from '../sounds'

/** The relay's rule for names: `^[a-z0-9-]{3,24}$`, not starting or ending with a dash, no "--". */
export const relayNameOk = (n: string) => /^[a-z0-9-]{3,24}$/.test(n) && !n.startsWith('-') && !n.endsWith('-') && !n.includes('--')

/** Whether this build has a relay, the account it would use and the server's name. */
export function useRelayInfo(s: ServerInfo): RelayInfo | undefined {
  const [info, setInfo] = useState<RelayInfo>()
  useEffect(() => {
    let live = true
    void api.server
      .relayInfo(s.id)
      .then((i) => live && setInfo(i))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [s.id, s.name, s.relayName, s.relayAccount, s.net?.via, s.net?.resin?.name])
  return info
}

/** Traffic as the relay counts it (GB = 10^9 bytes), smaller amounts as usual. */
export function traffic(n: number): string {
  if (n < 1e9) return bytes(n)
  const gb = n / 1e9
  return t('common.size.gb', { n: fixed(gb, gb >= 10 ? 0 : 1) })
}

/** How early the host may continue when the relay doesn't say (older relays). */
const CONTINUE_SECS = 15 * 60

/** Whether the Continue button shows: the session ends within the relay's continue window (15 min). */
export function canContinue(resin: ResinNet | undefined, now = Date.now()): boolean {
  if (!resin?.endsAt || resin.unlimited) return false
  return resin.warning !== undefined || resin.endsAt - now <= (resin.continueSecs || CONTINUE_SECS) * 1000
}

/** "Get 30 GB more" for the server's relay account; toasts the result. */
export async function topUp(id: string, toast: (text: string, kind?: 'success' | 'error' | 'info') => void): Promise<void> {
  try {
    const added = await api.server.relayTopUp(id)
    toast(t('servers.relayData.added', { size: traffic(added) }), 'success')
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}

/** Continue the relay session; toasts the result. */
export async function continueRelay(id: string, toast: (text: string, kind?: 'success' | 'error' | 'info') => void): Promise<void> {
  try {
    await api.server.relayContinue(id)
    toast(t('servers.relaySession.continued'), 'success')
  } catch (e) {
    toast((e as Error).message, 'error')
  }
}

/**
 * The live relay lines with their buttons, for the Connect card and the relay settings: this month's data
 * ("x of y GB", Get 30 GB more once little is left), and the session time (Continue from 15 minutes before the end).
 */
export function RelayLive({ s }: { s: ServerInfo }) {
  const { toast } = useStore()
  const [busy, setBusy] = useState<'' | 'data' | 'session'>('')
  const now = useNow(15_000)
  const resin = s.net?.via === 'resin' ? s.net.resin : undefined
  if (!resin) return null
  const run = async (what: 'data' | 'session', f: () => Promise<void>) => {
    setBusy(what)
    try {
      await f()
    } finally {
      setBusy('')
    }
  }
  return (
    <>
      {resin.unlimited ? (
        <span className="hint ok">
          <InfinityIcon /> {t('servers.relayData.unlimited')}
        </span>
      ) : resin.limitBytes > 0 ? (
        <span className={`hint ${resin.data === 'out' ? 'bad' : resin.data === 'low' ? 'warn' : ''}`}>
          <Gauge /> {t('servers.connect.resinUsage', { used: traffic(resin.usedBytes), limit: traffic(resin.limitBytes) })}
          {resin.data === 'out' ? <> {t('servers.relayData.outShort')}</> : resin.data === 'low' ? <> {t('servers.relayData.lowShort')}</> : null}
        </span>
      ) : null}
      {resin.canTopUp ? (
        <div className="relay-live-row">
          <button className="btn sm primary" disabled={busy !== ''} onClick={() => void run('data', () => topUp(s.id, toast))}>
            {busy === 'data' ? <Loader2 className="spin" /> : <PlusCircle />} {t('servers.relayData.getMore', { size: traffic(resin.topupBytes ?? 0) })}
          </button>
          <span className="hint">{t('servers.relayData.topupsLeft', { count: resin.topupsLeft ?? 0 })}</span>
        </div>
      ) : resin.data && resin.topupBytes ? (
        <span className="hint">{t('servers.relayData.noTopUps')}</span>
      ) : null}
      <SessionLeft endsAt={resin.unlimited ? undefined : resin.endsAt} continues={resin.continues ?? 0} />
      {canContinue(resin, now) && (
        <div className="relay-live-row">
          <button className="btn sm primary" disabled={busy !== ''} onClick={() => void run('session', () => continueRelay(s.id, toast))}>
            {busy === 'session' ? <Loader2 className="spin" /> : <RefreshCw />} {t('servers.relaySession.continue')}
          </button>
          <span className="hint">{t('servers.relaySession.continueHint')}</span>
        </div>
      )}
    </>
  )
}

/** The relay couldn't start because this month's data is used up: offer a top-up (sharing then starts again). */
export function RelayOutOfData({ s }: { s: ServerInfo }) {
  const { toast } = useStore()
  const [busy, setBusy] = useState(false)
  if (s.net?.resin?.data !== 'out' || s.net.via === 'resin') return null
  return (
    <div className="relay-live-row">
      <button
        className="btn sm primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          await topUp(s.id, toast)
          setBusy(false)
        }}
      >
        {busy ? <Loader2 className="spin" /> : <PlusCircle />} {t('servers.relayData.getMoreAny')}
      </button>
    </div>
  )
}

type Check = { kind: 'idle' } | { kind: 'checking' } | { kind: 'done'; ok: boolean; text: string }

/** The name field under "How friends connect" (Automatic and ResinCraft Relay). */
export function RelaySettings({ s, info, reload }: { s: ServerInfo; info?: RelayInfo; reload: () => Promise<void> }) {
  const { toast, go } = useStore()
  // The relay may have picked the name after this server info was loaded (events carry only the live state).
  const saved = s.relayName ?? info?.name ?? (s.net?.via === 'resin' ? s.net.resin?.name : undefined) ?? ''
  const [name, setName] = useState(saved)
  const [check, setCheck] = useState<Check>({ kind: 'idle' })
  const [saving, setSaving] = useState(false)
  const wanted = name.trim().toLowerCase()
  const changed = wanted !== saved
  const valid = relayNameOk(wanted)
  const domain = info?.domain ?? ''
  const address = (n: string) => `${n}.${domain}`

  useEffect(() => setName(saved), [saved])
  // Ask the relay while typing (after a short pause).
  useEffect(() => {
    if (!info?.available || !info.account || !changed || !valid) return setCheck({ kind: 'idle' })
    setCheck({ kind: 'checking' })
    let live = true
    const timer = setTimeout(async () => {
      try {
        const r = await api.server.relayCheck(s.id, wanted)
        if (!live) return
        const text = r.available ? t(r.mine ? 'servers.relay.mine' : 'servers.relay.available', { address: address(r.name) }) : tx(r.reason)
        setCheck({ kind: 'done', ok: r.available, text })
      } catch (e) {
        if (live) setCheck({ kind: 'done', ok: false, text: (e as Error).message })
      }
    }, 500)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [wanted, info?.available, info?.account, s.id, saved])

  if (!info?.available) return null
  const canSave = valid && changed && !saving && check.kind === 'done' && check.ok

  const reserve = async () => {
    setSaving(true)
    try {
      await api.server.relayName(s.id, wanted)
      await reload()
      setCheck({ kind: 'idle' })
      toast(t('servers.relay.saved', { address: address(wanted) }))
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="setting stack sv-relay">
      <div className="text">
        <b>{t('servers.relay.title')}</b>
        <span>{t('servers.relay.hint')}</span>
      </div>
      {!info.account ? (
        <>
          <span className="hint warn">{t('servers.relay.needsMicrosoft')}</span>
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => go({ page: 'accounts' })}>
            <Users /> {t('servers.relay.openAccounts')}
          </button>
        </>
      ) : (
        <>
          <div className="row wrap">
            <label className="sv-relay-field">
              <input
                className="mono"
                value={name}
                placeholder={info.suggested}
                spellCheck={false}
                maxLength={24}
                aria-label={t('servers.relay.title')}
                onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
                onKeyDown={(e) => e.key === 'Enter' && canSave && void reserve()}
              />
              <span className="mono">.{domain}</span>
            </label>
            <button className="btn sm primary" disabled={!canSave} onClick={() => void reserve()}>
              {saving && <Loader2 className="spin" />} {t('servers.relay.save')}
            </button>
          </div>
          {wanted && changed && !valid ? (
            <span className="hint bad">
              <CircleX /> {t('engine.hostRelay.nameInvalid')}
            </span>
          ) : check.kind === 'checking' ? (
            <span className="hint">
              <RefreshCw className="spin" /> {t('servers.relay.checking')}
            </span>
          ) : check.kind === 'done' ? (
            <span className={`hint ${check.ok ? 'ok' : 'bad'}`}>
              {check.ok ? <CircleCheck /> : <CircleX />} {check.text}
            </span>
          ) : saved ? (
            <span className="hint">{t('servers.relay.account', { name: info.account })}</span>
          ) : (
            <span className="hint">{t('servers.relay.auto', { address: address(info.suggested) })}</span>
          )}
          {s.net?.via === 'resin' && (
            <div className="sv-relay-live">
              <RelayLive s={s} />
            </div>
          )}
          <AskForNames account={s.relayAccount} />
          <RelayBanned s={s} />
          <RelayOutOfData s={s} />
        </>
      )}
    </div>
  )
}

/** Extra lines under the Connect card's internet address: reconnecting, traffic, why another route is used. */
export function RelayNotes({ s }: { s: ServerInfo }) {
  const net = s.net
  const resin = net?.resin
  const domain = useRelayInfo(s)?.domain
  if (!net || net.state !== 'open') return null
  if (net.via === 'resin' && resin) {
    return (
      <>
        {resin.reconnecting && (
          <span className="hint">
            <Loader2 className="spin" /> {t('servers.connect.resinReconnecting')}
          </span>
        )}
        <RelayLive s={s} />
      </>
    )
  }
  if (net.via !== 'relay') return null
  if (resin?.error)
    return (
      <>
        <span className="hint bad">{t('servers.connect.resinInstead', { error: tx(resin.error) })}</span>
        <RelayOutOfData s={s} />
      </>
    )
  if (net.resinHint && domain) return <span className="hint">{t('servers.connect.resinHint', { domain })}</span>
  return null
}

/** Re-renders every `ms` so countdowns stay current. */
function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(timer)
  }, [ms])
  return now
}

/** "1 h 35 min" / "12 min" / "under a minute". */
function timeLeft(ms: number): string {
  const minutes = Math.max(0, Math.ceil(ms / 60_000))
  if (ms < 60_000) return t('servers.relaySession.underMinute')
  if (minutes < 60) return t('servers.relaySession.minutes', { minutes })
  return t('servers.relaySession.hoursMinutes', { hours: Math.floor(minutes / 60), minutes: minutes % 60 })
}

/** "Relay session: 1 h 35 min left · continued twice" under the relay address. */
function SessionLeft({ endsAt, continues }: { endsAt?: number; continues: number }) {
  // The tick only re-renders; read the clock now so a just-extended session isn't counted from a stale time.
  useNow(30_000)
  if (!endsAt) return null
  return (
    <span className="hint">
      <Timer /> {t('servers.relaySession.left', { time: timeLeft(endsAt - Date.now()) })}
      {continues > 0 && <> · {t('servers.relaySession.continuedTimes', { count: continues })}</>}
    </span>
  )
}

/** The ban's words (until when, or permanently, and why), from the relay's refusal. */
function banText(s: ServerInfo): string | undefined {
  const net = s.net
  if (!net?.resin?.banned) return undefined
  return tx(net.resin.error ?? net.errorText, net.error ?? t('engine.hostRelay.banned'))
}

/** "You're banned from ResinCraft Relay until … (in 3 days). Reason: …", above the console and in the relay settings. */
export function RelayBanned({ s }: { s: ServerInfo }) {
  // The time left counts down.
  useNow(30_000)
  const text = banText(s)
  if (!text) return null
  return (
    <div className="relay-banner banned" role="alert">
      <Ban />
      <div className="grow">
        <b>{text}</b>
        <span>{t('servers.relayBan.hint')}</span>
      </div>
    </div>
  )
}

/**
 * The relay's time limit and admin switch, shown above the server console: minutes left with Continue,
 * the admin's pause or switch-off message, or the ended session with Start again.
 */
export function RelaySessionBanner({ s }: { s: ServerInfo }) {
  const { toast } = useStore()
  const [busy, setBusy] = useState(false)
  const now = useNow(1000)
  const net = s.net
  const resin = net?.resin
  if (!net || !resin) return null
  if (resin.banned) return <RelayBanned s={s} />

  const act = async (run: () => Promise<void>, done?: string) => {
    setBusy(true)
    try {
      await run()
      if (done) toast(done, 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  if (net.state === 'failed' && resin.ended) {
    return (
      <div className="relay-banner ended" role="status">
        <TimerOff />
        <div className="grow">
          <b>{t('servers.relaySession.ended')}</b>
          <span>{t('servers.relaySession.endedHint')}</span>
        </div>
        <button className="btn primary" disabled={busy} onClick={() => void act(() => api.server.relayRestart(s.id))}>
          {busy ? <Loader2 className="spin" /> : <RotateCcw />} {t('servers.relaySession.startAgain')}
        </button>
      </div>
    )
  }
  if (net.via !== 'resin') return null

  if (resin.paused !== undefined) {
    return (
      <div className="relay-banner paused" role="status">
        <CirclePause />
        <div className="grow">
          <b>{t(resin.off ? 'servers.relaySession.off' : 'servers.relaySession.paused')}</b>
          {resin.paused && <span className="admin-msg">“{resin.paused}”</span>}
          <span>{t(resin.off ? 'servers.relaySession.offHint' : 'servers.relaySession.pausedHint')}</span>
        </div>
      </div>
    )
  }

  if (resin.warning !== undefined) {
    const ms = (resin.endsAt ?? now + resin.warning * 60_000) - now
    return (
      <div className="relay-banner warn" role="alert">
        <Timer />
        <div className="grow">
          <b>{t('servers.relaySession.warning', { time: timeLeft(ms) })}</b>
          <span>{t('servers.relaySession.warningHint')}</span>
        </div>
        <button className="btn primary" disabled={busy} onClick={() => void act(() => api.server.relayContinue(s.id), t('servers.relaySession.continued'))}>
          {busy ? <Loader2 className="spin" /> : <RefreshCw />} {t('servers.relaySession.continue')}
        </button>
      </div>
    )
  }
  return null
}

/**
 * App-wide, whatever page is open: a notification when a hosted server's relay session is 15 minutes from its end
 * (with Continue), at each warning, when it ended, when the relay's admin banned the account (until when and why), and when its data runs low or out (with Get 30 GB more) or the
 * relay's admin added some. Each one once.
 */
export function RelayWatcher() {
  const { toast } = useStore()
  const seenSession = useRef(new Map<string, string>())
  const seenData = useRef(new Map<string, string>())
  const seenAdded = useRef(new Map<string, number>())
  // Sounds (sounds/): a hosted server up, stopped or crashed, and a player joining it.
  useEffect(() => {
    const last = new Map<string, ServerEvent>()
    return api.on.server((e: ServerEvent) => {
      const was = last.get(e.serverId)
      last.set(e.serverId, e)
      if (was && was.state !== e.state) {
        if (e.state === 'running') playSound('server-started')
        else if (e.state === 'crashed') playSound('server-crash')
        else if (e.state === 'stopped') playSound('server-stopped')
      } else if (was && e.state === 'running' && e.players.some((p) => !was.players.includes(p))) playSound('server-player-join')
    })
  }, [])
  useEffect(
    () =>
      api.on.server(async (e: ServerEvent) => {
        const resin = e.net?.resin
        const id = e.serverId
        const session = resin?.banned ? 'banned' : resin?.warning !== undefined ? `warn:${resin.warning}` : resin?.ended ? 'ended' : resin?.soon ? 'soon' : ''
        const data = resin?.data ?? ''
        const added = resin?.adminAddedBytes ?? 0
        const newSession = seenSession.current.get(id) !== session && session !== ''
        const newData = seenData.current.get(id) !== data && data !== ''
        const addedNow = added - (seenAdded.current.get(id) ?? 0)
        seenSession.current.set(id, session)
        seenData.current.set(id, data)
        seenAdded.current.set(id, added)
        if (!newSession && !newData && addedNow <= 0) return
        const name = await api.server
          .get(id)
          .then((s) => s.name)
          .catch(() => id)
        const cont = { label: t('servers.relaySession.continue'), run: () => void continueRelay(id, toast) }
        if (newSession && session === 'banned') toast(t('servers.relayBan.toast', { server: name, message: tx(resin?.error ?? e.net?.errorText, t('engine.hostRelay.banned')) }), 'error')
        else if (newSession && session === 'ended') toast(t('servers.relaySession.endedToast', { server: name }), 'error')
        else if (newSession && session === 'soon')
          toast(t('servers.relaySession.soonToast', { server: name, minutes: Math.max(1, Math.ceil(((resin?.endsAt ?? 0) - Date.now()) / 60_000)) }), 'info', cont)
        else if (newSession) toast(t('servers.relaySession.warningToast', { server: name, minutes: resin!.warning! }), 'info', cont)
        if (newData && resin) {
          const more = resin.canTopUp ? { label: t('servers.relayData.getMore', { size: traffic(resin.topupBytes ?? 0) }), run: () => void topUp(id, toast) } : undefined
          const text =
            data === 'out' ? t('servers.relayData.outToast', { server: name }) : t('servers.relayData.lowToast', { server: name, left: traffic(Math.max(0, resin.limitBytes - resin.usedBytes)) })
          toast(more || !resin.topupBytes ? text : `${text} ${t('servers.relayData.noTopUps')}`, data === 'out' ? 'error' : 'info', more)
        }
        if (addedNow > 0) toast(t('servers.relayData.adminAdded', { server: name, size: traffic(addedNow) }), 'success')
      }),
    [toast]
  )
  return null
}
