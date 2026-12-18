// FreeMcHosting on the Servers page (engine: fmch/), behind Settings' fmch switch: FMCH servers sit in the one server
// list next to this PC's (with All / This PC / FreeMcHosting filters), the Create window asks where a server runs,
// and an FMCH server opens a page like a PC server's (FmchServerPage.tsx). Players make an FMCH account on FMCH's
// dashboard and link it; then they list their FMCH servers, create one (pool, memory, disk, CPU, databases, backups
// from FMCH's options), delete ones made in ResinCraft (typing the name) and see their credits. Credits are earned on
// FMCH's dashboard. What FMCH doesn't offer yet (start/stop, the console, …) shows greyed out, keyed off the relay's
// `features` and `fmch:notAvailableYet` answers, and lights up when the relay turns it on.
// Everything goes through ResinCraft Relay (it holds FMCH's keys and tokens); in dev builds without a relay the engine
// answers from a stand-in, marked "Test data". A banned IP (fmch:bannedIp) stops everything: a clear message, no
// buttons, no polling, no retries.
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, CircleAlert, Cloud, Coins, Copy, ExternalLink, Link2, Loader2, Monitor, Play, Plus, RefreshCw, Power, RotateCw, ShieldAlert, Square, Unlink, UserPlus } from 'lucide-react'
import { FMCH_SWITCHABLE } from '@shared/types'
import type { FmchCreateOptions, FmchCreateRequest, FmchLinkStart, FmchOptionRange, FmchPowerAction, FmchServer, ServerKind } from '@shared/types'
import { api, isConsole } from '../api'
import { useStore } from '../store'
import { t, type Key } from '../i18n'
import { FMCH_DASHBOARD, fmchMessage, fmchPrice, fmtCredits, fmtMb, isFmchCode, setFmch, useFmch } from '../fmchState'
import { BlockArt, ConfirmModal, Modal, openMenuBelow, useCopy, type ContextEntry } from './ui'
import { useRemotePc } from './RemotePcs'
import { jobActive, jobLine } from './FmchAddons'
import { GROUPS, INTENTS, SERVER_LABEL, SoftwarePicker, isBest, type Intent, type Pick, type PickGroup } from './SoftwarePicker'
import EulaModal, { eulaAccepted, eulaSaysYes } from './EulaModal'

const ResinAccountModal = lazy(() => import('./ResinAccounts').then((m) => ({ default: m.ResinAccountModal })))

/** No account the relay knows (an offline account): FreeMcHosting links through a Microsoft account or a Resin
 *  Account, so a free Resin Account is offered here. It plays offline the same way, and becomes the active account. */
function FmchSignIn() {
  const f = useFmch()
  const [resin, setResin] = useState<'create' | 'signin'>()
  if (f.status?.mock) return <div className="sv-none">{t('servers.fmch.signIn')}</div>
  return (
    <div className="card pad fmch-acct">
      <span className="fmch-logo">
        <Cloud />
      </span>
      <div className="grow fmch-acct-text">
        <b>{t('servers.fmch.resinTitle')}</b>
        <p className="hint">{t('servers.fmch.resinBody')}</p>
      </div>
      <button className="btn primary" onClick={() => setResin('create')}>
        <UserPlus /> {t('servers.fmch.resinCreate')}
      </button>
      <button className="btn" onClick={() => setResin('signin')}>
        {t('servers.fmch.resinSignIn')}
      </button>
      {resin && (
        <Suspense fallback={null}>
          <ResinAccountModal
            initial={resin}
            onClose={() => {
              setResin(undefined)
              void f.load()
            }}
          />
        </Suspense>
      )}
    </div>
  )
}

export { fmchMessage, FMCH_DASHBOARD }

/** The FMCH parts of the Servers page show: the switch is on, on this PC, in the desktop launcher. */
export function useFmchOn(): boolean {
  const { settings } = useStore()
  const pc = useRemotePc()
  return settings?.fmch !== false && !pc && !isConsole
}

export const FMCH_STATE: Record<FmchServer['status'], string> = { creating: 'starting', offline: 'stopped', starting: 'starting', online: 'running', stopping: 'stopping', unknown: '' }
export const fmchBusy = (s: FmchServer) => s.status === 'creating' || s.status === 'starting' || s.status === 'stopping'
/** An FMCH server's id in the Servers page's address (`fmch:<id>`), apart from this PC's. */
export const fmchRouteId = (s: FmchServer) => `fmch:${s.id}`

/** Loads FMCH when the Servers page opens, and follows servers that are changing state and running mod jobs. */
export function useFmchFollow(on: boolean) {
  const f = useFmch()
  const { toast } = useStore()
  const { load, refreshServers, fail, banned } = f
  useEffect(() => {
    if (on) void load()
  }, [on, load])

  const anyBusy = !!f.servers?.some(fmchBusy)
  useEffect(() => {
    if (!on || !anyBusy || banned) return
    const id = window.setInterval(() => void refreshServers(), 2000)
    return () => window.clearInterval(id)
  }, [on, anyBusy, banned, refreshServers])

  // When a job ends the list is fetched again (the server restarted, its files changed).
  const runningKey = Object.values(f.jobs)
    .filter(jobActive)
    .map((j) => j.id)
    .join()
  useEffect(() => {
    if (!on || !runningKey || banned) return
    const ids = runningKey.split(',')
    const seen = new Map<string, string>()
    const id = window.setInterval(() => {
      for (const jid of ids)
        void api.fmch.job(jid).then((j) => {
          setFmch((x) => ({ jobs: { ...x.jobs, [j.serverId]: j } }))
          if (seen.get(jid) !== j.stage) {
            seen.set(jid, j.stage)
            void refreshServers()
          }
          if (j.stage === 'done') toast(t('servers.fmch.addons.doneToast'), 'success')
        }, fail)
    }, 700)
    return () => window.clearInterval(id)
  }, [on, runningKey, banned, fail, refreshServers, toast])
}

/** A group's heading in the server list: where its servers run, and New here. */
export function SvGroupHead({ icon, title, hint, children, onNew, newDisabled, newTitle }: { icon: ReactNode; title: ReactNode; hint: string; children?: ReactNode; onNew?: () => void; newDisabled?: boolean; newTitle?: string }) {
  return (
    <div className="sv-group-head">
      {icon}
      <b>{title}</b>
      <span className="hint">{hint}</span>
      <div className="spacer" />
      {children}
      {onNew && (
        <span title={newTitle}>
          <button className="btn sm ghost" disabled={newDisabled} onClick={onNew}>
            <Plus /> {t('servers.place.newHere')}
          </button>
        </span>
      )}
    </div>
  )
}

/** The FreeMcHosting group of the server list: its heading, the account card and the servers. */
export function FmchGroup({ onCreate }: { onCreate: () => void }) {
  const f = useFmch()
  const { go } = useStore()
  const ready = f.ready === 'ready'
  const blocked = fmchBlocked(f)
  return (
    <>
      <SvGroupHead
        icon={<Cloud />}
        title={
          <>
            {t('servers.fmch.title')}
            {f.status?.mock && <span className="fmch-badge test">{t('servers.fmch.mock')}</span>}
          </>
        }
        hint={t('servers.place.fmchHint')}
        onNew={onCreate}
        newDisabled={blocked}
        newTitle={ready && blocked ? t('servers.fmch.notYet') : undefined}
      />
      {f.status?.mock && <p className="hint fmch-mock-hint">{t('servers.fmch.mockHint')}</p>}
      <FmchAccountCard />
      {ready &&
        (!f.servers ? (
          f.loadError ? (
            <div className="callout danger fmch-load-error">
              <CircleAlert />
              <span className="grow">{f.loadError}</span>
              <button className="btn sm" onClick={() => void f.load()}>
                <RefreshCw /> {t('common.retry')}
              </button>
            </div>
          ) : (
            <div className="skeleton" style={{ height: 76 }} />
          )
        ) : f.servers.length === 0 ? (
          <div className="sv-none">{t('servers.place.fmchEmpty')}</div>
        ) : (
          <div className="sv-list">
            {f.servers.map((s) => (
              <FmchListRow key={s.id} s={s} onOpen={() => go({ page: 'servers', id: fmchRouteId(s) })} />
            ))}
          </div>
        ))}
    </>
  )
}

/** An FMCH server's picture: a block pattern from its id (FMCH has no server icons). */
export function FmchIcon({ s, size = 48 }: { s: FmchServer; size?: number }) {
  return (
    <div className="sv-icon fmch-icon" style={{ width: size, height: size }}>
      <BlockArt seed={`fmch:${s.id}`} color="#22d3ee" />
      <span className="fmch-icon-mark" aria-hidden>
        <Cloud />
      </span>
    </div>
  )
}

export function FmchStatePill({ s }: { s: FmchServer }) {
  return (
    <span className={`sv-state ${FMCH_STATE[s.status]}`}>
      <i />
      {s.status === 'unknown' && s.statusLabel ? s.statusLabel.slice(0, 32) : t(`servers.fmch.state.${s.status}` as Key)}
    </span>
  )
}

/** FMCH's pools, always offered: VIP is "premium" and Partner is "partner" in FMCH's API. FMCH refuses one the
 *  account can't use. */
const FMCH_POOLS = ['free', 'premium', 'partner']

/** "Free", "VIP", "Partner" for FMCH's pools, else the pool's own id. */
export function fmchPool(tier: string): string {
  const key = `servers.fmch.tier.${tier === 'vip' ? 'premium' : tier}` as Key
  return t(key) === key ? tier : t(key)
}

/** Memory, disk and CPU, for whichever FMCH says. */
export function fmchResources(s: FmchServer): string {
  return [
    s.memoryMb != null && t('servers.fmch.resMemory', { value: fmtMb(s.memoryMb) }),
    s.diskMb != null && t('servers.fmch.resDisk', { value: fmtMb(s.diskMb) }),
    s.cpu != null && t('servers.fmch.resCpu', { value: t('servers.fmch.percent', { value: String(s.cpu) }) })
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Servers that don't read eula.txt (proxies, Bedrock). */
const NO_EULA = /velocity|bungee|waterfall|gate|bedrock|nukkit|pocketmine/i

/** What the server's eula.txt says: `needed` when it's missing or says no (Minecraft won't start then), with its
 * text to keep; null when the launcher can't tell (files not offered, FMCH unreachable): Start isn't held up then. */
export async function fmchEula(s: FmchServer, files: boolean): Promise<{ needed: boolean; text: string } | null> {
  if (!files || NO_EULA.test(s.software ?? '')) return null
  try {
    const text = (await api.fmch.readFile(s.id, '/eula.txt')).content
    return { needed: !eulaSaysYes(text), text }
  } catch (e) {
    return isFmchCode(e, 'notFound') ? { needed: true, text: '' } : null
  }
}

/** Start, stop, restart and kill for an FMCH server, and Kill's confirm window (data may be lost). Start asks for the
 * Minecraft EULA first while the server's eula.txt doesn't say yes; agreeing writes it, then starts. */
export function useFmchPower(s: FmchServer) {
  const f = useFmch()
  const [acting, setActing] = useState<FmchPowerAction>()
  const [killing, setKilling] = useState(false)
  const [eula, setEula] = useState<string>()
  const run = async (action: FmchPowerAction) => {
    setActing(action)
    try {
      await api.fmch.power(s.id, action)
      await f.refreshServers()
      f.followPower()
    } catch (e) {
      f.fail(e)
    } finally {
      setActing(undefined)
    }
  }
  const ask = async (action: FmchPowerAction) => {
    if (action === 'kill') return setKilling(true)
    if (action === 'start') {
      setActing('start')
      const e = await fmchEula(s, f.has('files'))
      setActing(undefined)
      if (e?.needed) return setEula(e.text)
    }
    await run(action)
  }
  const modal = (
    <>
      {killing && (
        <ConfirmModal
          title={t('servers.fmch.power.killTitle', { name: s.name })}
          body={t('servers.fmch.power.killBody')}
          confirm={t('servers.fmch.power.kill')}
          onConfirm={() => run('kill')}
          onClose={() => setKilling(false)}
        />
      )}
      {eula !== undefined && (
        <EulaModal
          name={s.name}
          onClose={() => setEula(undefined)}
          onAgree={async () => {
            try {
              await api.fmch.writeFile(s.id, '/eula.txt', eulaAccepted(eula))
            } catch (e) {
              f.fail(e)
              return
            }
            setEula(undefined)
            if (f.has('power')) await run('start')
          }}
        />
      )}
    </>
  )
  /** The EULA window for eula.txt's current text (the banner's Accept). */
  const agree = (text: string) => setEula(text)
  return { power: f.has('power'), acting, ask, agree, modal, busy: !!acting || jobActive(f.jobs[s.id]) }
}

/** Start or Stop for an FMCH server, with Restart and Kill on its ▾: greyed out, with why, while FMCH doesn't offer
 * them. */
export function FmchPower({ s, size = '' }: { s: FmchServer; size?: 'lg' | '' }) {
  const p = useFmchPower(s)
  const up = s.status === 'online' || s.status === 'starting'
  // FMCH's "Ready" (shown for 'unknown') doesn't say running or stopped, so every action stays open then.
  const unsure = s.status === 'unknown'
  const menu: ContextEntry[] = [
    ...(unsure ? [{ label: t('servers.stop'), icon: <Square />, onSelect: () => p.ask('stop') }] : []),
    { label: t('servers.fmch.power.restart'), icon: <RotateCw />, disabled: !(s.status === 'online' || unsure), onSelect: () => p.ask('restart') },
    { label: t('servers.fmch.power.kill'), icon: <Power />, danger: true, hint: t('servers.fmch.power.killHint'), disabled: !(up || unsure || s.status === 'stopping'), onSelect: () => p.ask('kill') }
  ]
  // A disabled button gets no hover, so the reason is on a span around it.
  return (
    <span title={p.power ? undefined : t('servers.fmch.notYet')} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="split-btn">
        {up ? (
          <button className={`btn ${size} sv-stop`} disabled={!p.power || s.status !== 'online' || p.busy} onClick={() => p.ask('stop')}>
            {p.acting === 'stop' ? <Loader2 className="spin" /> : <Square />} {t('servers.stop')}
          </button>
        ) : (
          <button className={`play-btn primary btn ${size}`} disabled={!p.power || !(s.status === 'offline' || unsure) || p.busy} onClick={() => p.ask('start')}>
            {p.power && (fmchBusy(s) || p.acting) ? <Loader2 className="spin" /> : <Play />} {t('servers.start')}
          </button>
        )}
        <button
          className={`btn play-caret ${up ? '' : 'primary'} ${size}`}
          disabled={!p.power || p.busy || s.status === 'creating'}
          title={t('servers.fmch.power.more')}
          aria-label={t('servers.fmch.power.more')}
          aria-haspopup="menu"
          onClick={(e) => openMenuBelow(e.currentTarget, menu, e.detail === 0)}
        >
          <ChevronDown />
        </button>
      </div>
      {p.modal}
    </span>
  )
}

/** Over a stopped server whose eula.txt doesn't say yes (made on FMCH's site, or stopped by Minecraft for it):
 * Accept opens the EULA window, which writes eula.txt and starts the server. */
export function FmchEulaBanner({ s }: { s: FmchServer }) {
  const f = useFmch()
  const p = useFmchPower(s)
  const files = f.has('files')
  const stopped = s.status === 'offline' || s.status === 'unknown'
  const [text, setText] = useState<string>()
  useEffect(() => {
    setText(undefined)
    if (!stopped) return
    let live = true
    void fmchEula(s, files).then((e) => live && setText(e?.needed ? e.text : undefined))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.id, s.software, stopped, files])
  if (text === undefined) return null
  return (
    <div className="callout fmch-eula">
      <ShieldAlert />
      <div className="grow">
        <b>{t('servers.fmch.eula.title')}</b>
        <div>{t('servers.fmch.eula.body')}</div>
      </div>
      <button className="btn primary sm" disabled={p.busy} onClick={() => p.agree(text)}>
        {t('servers.fmch.eula.accept')}
      </button>
      {p.modal}
    </div>
  )
}

function FmchListRow({ s, onOpen }: { s: FmchServer; onOpen: () => void }) {
  const f = useFmch()
  const copy = useCopy()
  const job = f.jobs[s.id]
  const res = fmchResources(s)
  return (
    <div
      className={`sv-row fmch-row ${FMCH_STATE[s.status]}`}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && onOpen()}
      role="button"
      tabIndex={0}
    >
      <FmchIcon s={s} />
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="name ellipsis">{s.name}</div>
        <div className="sub">
          <span className="fmch-mark">
            <Cloud /> {t('servers.fmch.poolShort', { pool: fmchPool(s.tier) })}
          </span>
          {s.software && (
            <span className="data">
              {s.software} {s.minecraftVersion}
            </span>
          )}
          {res && <span className="data">{res}</span>}
          {s.joinAddress ? (
            <button
              className="fmch-address mono"
              title={t('common.copy')}
              onClick={(e) => {
                e.stopPropagation()
                void copy(s.joinAddress!)
              }}
            >
              {s.joinAddress} <Copy />
            </button>
          ) : (
            <span>{t('servers.fmch.noAddress')}</span>
          )}
          {s.status === 'online' && <span>{t('servers.fmch.players', { online: String(s.playersOnline), max: String(s.maxPlayers) })}</span>}
          {jobActive(job) && (
            <span className="fmch-row-job">
              <Loader2 className="spin" /> {jobLine(job!)}
            </span>
          )}
        </div>
      </div>
      <FmchStatePill s={s} />
      <FmchPower s={s} />
    </div>
  )
}

/** The player's FMCH account in the list: linking, the credit balance, Earn credits, Unlink, and FMCH's problems. */
function FmchAccountCard() {
  const f = useFmch()
  const link = useFmchLink()
  const earn = useFmchEarn()
  const [unlinking, setUnlinking] = useState(false)
  const s = f.status

  if (f.ready === 'loading')
    return (
      <div className="card pad fmch-acct">
        <span className="fmch-logo">
          <Cloud />
        </span>
        <span className="hint row">
          <Loader2 className="spin" /> {t('servers.place.fmchLoading')}
        </span>
      </div>
    )
  if (f.ready === 'error')
    return (
      <div className="callout danger fmch-load-error">
        <CircleAlert />
        <span className="grow">
          <b>{t('servers.place.fmchDown')}</b> {f.loadError}
        </span>
        <button className="btn sm" onClick={() => void f.load()}>
          <RefreshCw /> {t('common.retry')}
        </button>
      </div>
    )
  if (f.ready === 'off') return null
  if (f.ready === 'banned')
    return (
      <div className="fmch-banned" role="alert">
        <ShieldAlert />
        <span>{t('servers.fmch.banned')}</span>
      </div>
    )
  if (f.ready === 'unavailable') return <div className="sv-none">{t('servers.fmch.unavailable')}</div>
  if (f.ready === 'signIn') return <FmchSignIn />
  if (f.ready === 'notLinked')
    return (
      <>
        <div className="card pad fmch-acct">
          <span className="fmch-logo">
            <Cloud />
          </span>
          <div className="grow fmch-acct-text">
            <b>{t('servers.place.fmchPitch')}</b>
            <p className="hint">{t('servers.place.fmchPitchBody')}</p>
          </div>
          {link.buttons}
        </div>
        <p className="hint fmch-acct-note">{t('servers.place.fmchPassword')}</p>
        {link.modal}
      </>
    )

  return (
    <div className="card pad fmch-acct">
      <span className="fmch-logo">
        <Cloud />
      </span>
      <div className="grow fmch-acct-text">
        <b>{t('servers.fmch.linked', { name: s!.linked!.name })}</b>
        <div className="hint">{t('servers.place.fmchAccount')}</div>
      </div>
      {f.credits && (
        <span className="fmch-credit" title={t('servers.place.credits')}>
          <Coins /> {t('servers.fmch.credits', { count: fmtCredits(f.credits.balance) })}
        </span>
      )}
      <button className="btn" onClick={earn.open}>
        <Coins /> {t('servers.fmch.earn')}
      </button>
      <button className="btn ghost icon" title={t('common.refresh')} aria-label={t('common.refresh')} onClick={() => void f.load()}>
        <RefreshCw />
      </button>
      <button className="btn ghost icon" title={t('servers.place.unlinkHint')} aria-label={t('servers.place.unlinkHint')} onClick={() => setUnlinking(true)}>
        <Unlink />
      </button>
      {earn.modal}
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
              f.fail(e)
            }
            await f.load()
          }}
        />
      )}
    </div>
  )
}

/** Linking: Make an account (FMCH's dashboard, or one made for a Microsoft player once FMCH offers it) and Link. */
export function useFmchLink(): { buttons: ReactNode; modal: ReactNode } {
  const f = useFmch()
  const { toast } = useStore()
  const [linking, setLinking] = useState<FmchLinkStart>()
  const [joining, setJoining] = useState(false)
  // One link at a time: a second press while the first is starting would open a second FMCH page.
  const [starting, setStarting] = useState(false)
  const s = f.status
  const made = !!s?.canCreate && f.has('createAccount')

  const linked = async () => {
    setLinking(undefined)
    toast(t('servers.fmch.linkedToast'), 'success')
    await f.load()
  }
  const createAccount = async () => {
    setJoining(true)
    try {
      await api.fmch.createAccount()
      await linked()
    } catch (e) {
      f.fail(e)
    } finally {
      setJoining(false)
    }
  }
  const startLink = async () => {
    if (starting || linking) return
    setStarting(true)
    try {
      const l = await api.fmch.linkStart()
      if (!s?.mock) await api.app.openExternal(l.url)
      setLinking(l)
    } catch (e) {
      f.fail(e)
    } finally {
      setStarting(false)
    }
  }

  const buttons = (
    <div className="row fmch-link-buttons">
      {made ? (
        <button className="btn" disabled={joining} title={t('servers.fmch.createAccountHint')} onClick={() => void createAccount()}>
          {joining ? <Loader2 className="spin" /> : <UserPlus />} {t('servers.fmch.createAccount')}
        </button>
      ) : (
        <button className="btn" title={t('servers.fmch.needAccount')} onClick={() => void api.app.openExternal(FMCH_DASHBOARD)}>
          <ExternalLink /> {t('servers.fmch.makeAccount')}
        </button>
      )}
      <button className="btn primary" disabled={joining || starting || !!linking} onClick={() => void startLink()}>
        {starting ? <Loader2 className="spin" /> : <Link2 />} {t('servers.fmch.link')}
      </button>
    </div>
  )
  const modal = linking && <LinkModal start={linking} mock={!!s?.mock} onClose={() => setLinking(undefined)} onLinked={linked} onFail={f.fail} />
  return { buttons, modal }
}

/** The Earn credits window and what opens it. Credits are earned on FMCH's own site, in the browser. */
export function useFmchEarn(): { open: () => void; modal: ReactNode } {
  const [shown, setShown] = useState(false)
  return { open: () => setShown(true), modal: shown && <EarnModal onClose={() => setShown(false)} /> }
}

function EarnModal({ onClose }: { onClose: () => void }) {
  const f = useFmch()
  const { toast } = useStore()
  // FMCH allows few reward sessions per IP: one click opens one page, then the button rests a while.
  const [resting, setResting] = useState(false)
  const [opened, setOpened] = useState(false)
  const [checking, setChecking] = useState(false)
  const start = f.credits?.balance
  const earn = async () => {
    setResting(true)
    window.setTimeout(() => setResting(false), 10_000)
    setOpened(true)
    // FMCH has no signed-in credit link for partners yet: its dashboard opens instead.
    if (!f.has('earnLink')) return void api.app.openExternal(FMCH_DASHBOARD)
    try {
      const url = await api.fmch.earn()
      if (f.status?.mock) toast(t('servers.fmch.earnMock'))
      else await api.app.openExternal(url)
    } catch (e) {
      f.fail(e)
    }
  }
  const check = async () => {
    setChecking(true)
    await f.refreshCredits()
    setChecking(false)
  }
  return (
    <Modal
      title={t('servers.fmch.earn')}
      subtitle={t('servers.place.earnSub')}
      onClose={() => {
        const now = f.credits?.balance
        if (start != null && now != null && now > start) toast(t('servers.place.earned', { count: fmtCredits(now - start), balance: fmtCredits(now) }), 'success')
        onClose()
      }}
      footer={
        <button className="btn ghost" onClick={onClose}>
          {t('common.close')}
        </button>
      }
    >
      <div className="fmch-earn-bar">
        <Coins />
        <span>{t('servers.place.balance')}</span>
        <b className="mono">{f.credits ? fmtCredits(f.credits.balance) : '—'}</b>
        <span className="grow" />
        <button className="btn sm ghost" disabled={checking} onClick={() => void check()}>
          {checking ? <Loader2 className="spin" /> : <RefreshCw />} {t('servers.place.checkBalance')}
        </button>
      </div>
      <div className="fmch-earn-page">
        <span className="fmch-earn-ico">
          <Coins />
        </span>
        <b>{t('servers.place.earnTitle')}</b>
        <p className="hint">{t(f.has('earnLink') ? 'servers.fmch.earnHint' : 'servers.fmch.earnDashboard')}</p>
        <button className="btn primary" disabled={resting} onClick={() => void earn()}>
          <ExternalLink /> {t('servers.place.earnOpen')}
        </button>
        {opened && <span className="hint">{t('servers.place.earnBack')}</span>}
      </div>
    </Modal>
  )
}

// ---------- Create a server: where it runs, and FMCH's options ----------

export type Place = 'pc' | 'fmch'

/** No server can be made on FMCH from here (while it loads, fails or isn't linked the Create window says what to do). */
const fmchBlocked = (f: ReturnType<typeof useFmch>) => f.ready === 'banned' || f.ready === 'unavailable' || f.ready === 'off' || (f.ready === 'ready' && !f.has('createServer'))

/** "Where will it run?" at the top of the Create window. */
export function FmchWhere({ place, onPlace }: { place: Place | null; onPlace: (p: Place) => void }) {
  const f = useFmch()
  const blocked = fmchBlocked(f)
  const fmchText =
    f.ready === 'loading'
      ? t('servers.place.fmchLoading')
      : f.ready === 'error'
        ? t('servers.place.fmchDown')
        : f.ready === 'banned'
          ? t('servers.place.fmchBanned')
          : f.ready === 'unavailable' || f.ready === 'off'
            ? t('servers.fmch.unavailable')
            : f.ready === 'signIn'
              ? t('servers.place.fmchSignIn')
              : f.ready === 'notLinked'
                ? t('servers.place.fmchLinkFirst')
                : !f.has('createServer')
                  ? t('servers.fmch.notYet')
                  : f.credits
                    ? t('servers.place.fmchReadyCredits', { count: fmtCredits(f.credits.balance) })
                    : t('servers.place.fmchReady')
  const opt = (k: Place, icon: ReactNode, name: string, text: string, off = false) => (
    <button type="button" className={`sv-where-opt ${place === k ? 'on' : ''}`} aria-pressed={place === k} disabled={off} onClick={() => onPlace(k)}>
      {icon}
      <span className="grow">
        <b>{name}</b>
        <small>{text}</small>
      </span>
    </button>
  )
  return (
    <div className={`sv-where ${place ? '' : 'need'}`}>
      <b className="sv-where-q">{t('servers.place.question')}</b>
      <div className="sv-where-opts">
        {opt('pc', <Monitor />, t('servers.remote.thisPc'), t('servers.place.pcText'))}
        {opt('fmch', <Cloud />, t('servers.fmch.title'), fmchText, blocked)}
      </div>
    </div>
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

const unitText = (unit: 'mb' | 'percent' | undefined, v: number) => (unit === 'mb' ? fmtMb(v) : unit === 'percent' ? t('servers.fmch.percent', { value: String(v) }) : String(v))

/** What the Create window gets back from FMCH's part: the request when it can be sent, and the credits charged now. */
export interface FmchDraft {
  req?: FmchCreateRequest
  /** Credits charged when it's made, when FMCH says. */
  now?: number
  /** Software to put on once it's made (`api.fmch.changeSoftware`); undefined: FMCH's Paper stays. */
  software?: { software: string; version: string }
  /** Page 1 (software and name) is filled in: Next can go to the resources. */
  softwareOk?: boolean
  /** What's picked, for the footer: "Paper 1.21.4". */
  label?: string
}

/** The Create window's FreeMcHosting pages: 1 the software and name, 2 the resources and price (Create). */
export type FmchPage = 1 | 2


// ---------- Software an FMCH server runs (api.fmch.changeSoftware) ----------

type FmchSwitchable = (typeof FMCH_SWITCHABLE)[number]
const FMCH_SOFTWARE_LABEL = SERVER_LABEL as Record<string, string>
export const fmchSoftwareLabel = (v: string) => FMCH_SOFTWARE_LABEL[v as FmchSwitchable] ?? (v ? v[0].toUpperCase() + v.slice(1) : v)
/** The launcher can put it on an FMCH server (one jar). */
export const fmchSwitchable = (v: string | null | undefined): v is FmchSwitchable => !!v && (FMCH_SWITCHABLE as readonly string[]).includes(v)

const minorOf = (v: string) => {
  const m = /^1\.(\d+)/.exec(v)
  return m ? Number(m[1]) : null
}
/** Legacy Fabric runs Minecraft 1.3 to 1.13.2. */
export const legacyFabricFits = (v: string) => {
  const m = minorOf(v)
  return m != null && m >= 3 && m <= 13
}
/** Fabric runs 1.14 and newer. */
const fabricFits = (v: string) => {
  const m = minorOf(v)
  return m == null || m >= 14
}
/** Mojang's releases, newest first. */
export const mojangReleases = (fits: (v: string) => boolean = () => true) =>
  api.versions.list().then((l) => l.filter((v) => v.type === 'release' && fits(v.id)).map((v) => v.id))

/** A server type's Minecraft versions from the engine, newest first. Legacy Fabric: only 1.3 to 1.13.2, Mojang's old
 * releases when the list has none. */
export const serverVersions = (kind: ServerKind): Promise<string[]> =>
  api.server.versions(kind).then((l) => {
    if (kind !== 'legacyfabric') return l
    const old = l.filter(legacyFabricFits)
    return old.length ? old : mojangReleases(legacyFabricFits)
  })

/** Mojang's releases that have a Forge or NeoForge build (their lists are one cached file each, so this is quick). */
async function withBuilds(loader: 'forge' | 'neoforge', fits: (v: string) => boolean): Promise<string[]> {
  const list = await mojangReleases(fits)
  const has = (v: string) =>
    api.versions.loaders(loader, v).then(
      (l) => l.length > 0,
      () => false
    )
  if (!list.length) return list
  // The first answer fills the engine's cache; the rest then read it.
  const first = await has(list[0])
  const rest = await Promise.all(list.slice(1).map(has))
  return list.filter((_, i) => (i === 0 ? first : rest[i - 1]))
}

const softwareVersions = new Map<string, Promise<string[]>>()
/** The Minecraft versions `software` comes for, newest first: its own list, or Mojang's for Vanilla and the mod
 * loaders (which the engine has no list of its own for, as on this PC's Create window). */
export function fmchSoftwareVersions(software: string): Promise<string[]> {
  let p = softwareVersions.get(software)
  if (!p) {
    p =
      software === 'vanilla'
        ? mojangReleases()
        : software === 'fabric' || software === 'quilt'
          ? mojangReleases(fabricFits)
          : software === 'forge'
            ? withBuilds('forge', () => true)
            : software === 'neoforge'
              ? withBuilds('neoforge', (v) => {
                  const m = minorOf(v)
                  return m == null || m >= 20
                })
              : serverVersions(software as ServerKind)
    p.catch(() => softwareVersions.delete(software))
    softwareVersions.set(software, p)
  }
  return p
}

/** Software and Minecraft version selects for an FMCH server: two `.field`s. `keepPaper`: Paper can stay on
 * FreeMcHosting's default version (''), which is what a new server gets. A version the list lacks becomes the newest. */
export function FmchSoftwareFields({
  software,
  version,
  onChange,
  keepPaper = false,
  disabled = false,
  versionOnly = false
}: {
  software: string
  version: string
  onChange: (software: string, version: string) => void
  keepPaper?: boolean
  disabled?: boolean
  /** The software is picked elsewhere (the Create window's picker): the version field alone. */
  versionOnly?: boolean
}) {
  const [versions, setVersions] = useState<string[]>()
  const [failed, setFailed] = useState(false)
  const current = useRef(version)
  current.current = version
  const keep = keepPaper && software === 'paper'
  useEffect(() => {
    let live = true
    setVersions(undefined)
    setFailed(false)
    fmchSoftwareVersions(software).then(
      (list) => {
        if (!live) return
        setVersions(list)
        if (!(keep && current.current === '') && !list.includes(current.current)) onChange(software, list[0] ?? '')
      },
      () => {
        if (!live) return
        setVersions([])
        setFailed(true)
      }
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [software])
  return (
    <>
      {!versionOnly && (
        <div className="field">
          <label htmlFor="fmch-software">{t('servers.place.software')}</label>
          <select id="fmch-software" className="select" value={software} disabled={disabled} onChange={(e) => onChange(e.target.value, '')}>
            {FMCH_SWITCHABLE.map((v) => (
              <option key={v} value={v}>
                {fmchSoftwareLabel(v)}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor="fmch-mc">{t('servers.place.softwareVersion')}</label>
        <select
          id="fmch-mc"
          className="select"
          value={version}
          disabled={disabled || !versions || (!versions.length && !keep)}
          onChange={(e) => onChange(software, e.target.value)}
        >
          {keep && <option value="">{t('servers.place.fmchDefault')}</option>}
          {!keep && !versions && <option value="">{t('common.loading')}</option>}
          {!keep && versions?.length === 0 && <option value="">{t(failed ? 'servers.place.versionsFailed' : 'servers.create.noVersions')}</option>}
          {versions?.map((v, i) => (
            <option key={v} value={v}>
              {i === 0 ? t('servers.create.latestOption', { version: v }) : v}
            </option>
          ))}
        </select>
      </div>
    </>
  )
}

/** The picker's groups on FreeMcHosting: the software the launcher can put on a server there. */
const FMCH_GROUPS: PickGroup[] = GROUPS.map((g) => ({ ...g, types: g.types.filter((k) => fmchSwitchable(k)) })).filter((g) => g.types.length > 0)
/** The same picks as this PC's servers (Forge and NeoForge run there too now), without Bedrock's. */
const FMCH_INTENTS: Intent[] = INTENTS.filter((i) => i.id !== 'bedrock')
const fmchBest = (k: Pick) => isBest(k) && fmchSwitchable(k)

/** The Create window's FreeMcHosting part: linking first if needed, then FMCH's options, the balance and the price. */
/** `defaultName`/`hosting`: Host this instance, which uploads the instance's own server jar (no note that FMCH picks one). */
export function FmchCreatePanel({ onDraft, defaultName = '', hosting = false, page = 1 }: { onDraft: (d: FmchDraft) => void; defaultName?: string; hosting?: boolean; page?: FmchPage }) {
  const f = useFmch()
  const link = useFmchLink()

  if (f.ready === 'loading')
    return (
      <p className="hint row fmch-res">
        <Loader2 className="spin" /> {t('servers.place.fmchLoading')}
      </p>
    )
  if (f.ready === 'error')
    return (
      <div className="callout danger fmch-load-error">
        <CircleAlert />
        <span className="grow">
          <b>{t('servers.place.fmchDown')}</b> {f.loadError}
        </span>
        <button className="btn sm" onClick={() => void f.load()}>
          <RefreshCw /> {t('common.retry')}
        </button>
      </div>
    )
  if (f.ready === 'signIn') return <FmchSignIn />
  if (f.ready === 'notLinked')
    return (
      <div className="card pad fmch-acct">
        <span className="fmch-logo">
          <Link2 />
        </span>
        <div className="grow fmch-acct-text">
          <b>{t('servers.place.linkFirstTitle')}</b>
          <p className="hint">{t('servers.place.linkFirstBody')}</p>
        </div>
        {link.buttons}
        {link.modal}
      </div>
    )
  if (f.ready !== 'ready') return null
  return <FmchForm onDraft={onDraft} defaultName={defaultName} hosting={hosting} page={page} />
}

/** Both pages are one form, so going Back keeps what was picked. Hosting an instance has no page 1: the software
 * comes from the instance, and the name sits with the resources. */
function FmchForm({ onDraft, defaultName = '', hosting = false, page }: { onDraft: (d: FmchDraft) => void; defaultName?: string; hosting?: boolean; page: FmchPage }) {
  const f = useFmch()
  const earn = useFmchEarn()
  const [name, setName] = useState(defaultName.slice(0, 32))
  const [pool, setPool] = useState('free')
  /** FMCH's choices; null: they couldn't be read (FMCH's example values then); undefined: still loading. */
  const [options, setOptions] = useState<FmchCreateOptions | null>()
  const [values, setValues] = useState<Record<Field, number>>(FALLBACK)
  // Paper on FMCH's default version: nothing to put on. Anything else goes on once the server is made.
  const [soft, setSoft] = useState({ software: 'paper', version: '' })
  const keepPaper = hosting || (soft.software === 'paper' && !soft.version)
  const { fail } = f

  useEffect(() => {
    let stop = false
    setOptions(undefined)
    api.fmch.options(pool).then(
      (o) => {
        if (stop) return
        setOptions(o.known ? o : null)
        setValues(o.known ? (Object.fromEntries(FIELDS.map((x) => [x.key, startValue(o[x.key], x.key)])) as Record<Field, number>) : FALLBACK)
      },
      (e) => {
        if (stop) return
        setOptions(null)
        setValues(FALLBACK)
        // Not linked, banned, too many requests: said as usual; anything else only means the example values.
        if (e instanceof Error && /^fmch:(bannedIp|notLinked|rateLimited)/.test(e.message)) fail(e)
      }
    )
    return () => {
      stop = true
    }
  }, [pool, fail])

  const nameMax = options?.nameMax || 32
  const pools = [
    ...FMCH_POOLS.map((id) => ({ id, name: fmchPool(id) })),
    ...(options?.pools ?? []).filter((p) => !FMCH_POOLS.includes(p.id) && p.id !== 'vip')
  ]
  const price = fmchPrice(options, values)
  const balance = f.credits?.balance
  const low = !!price && balance != null && price.now > balance
  const nameOk = name.trim().length > 0 && name.trim().length <= nameMax
  const softwareOk = nameOk && (keepPaper || !!soft.version)
  const valid = softwareOk && options !== undefined && FIELDS.every((x) => fits(options?.[x.key], values[x.key])) && !low
  const label = soft.version ? `${fmchSoftwareLabel(soft.software)} ${soft.version}` : `${fmchSoftwareLabel(soft.software)} (${t('servers.place.fmchDefault')})`

  useEffect(() => {
    onDraft({ req: valid ? { name: name.trim(), poolType: pool, ...values } : undefined, now: price?.now, software: keepPaper ? undefined : soft, softwareOk, label })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valid, name, pool, values, price?.now, keepPaper, soft, softwareOk, label])

  const field = (x: (typeof FIELDS)[number]) => {
    const r = options?.[x.key]
    const v = values[x.key]
    const set = (n: number) => setValues((o) => ({ ...o, [x.key]: n }))
    const range = r?.min != null && r?.max != null && !r.choices?.length ? t('servers.fmch.range', { min: unitText(x.unit, r.min), max: unitText(x.unit, r.max) }) : ''
    const hint = [range, x.hint ? t(x.hint) : ''].filter(Boolean).join(' · ')
    const bad = !fits(r, v)
    const id = `fmch-${x.key}`
    return (
      <div className="field" key={x.key}>
        <label htmlFor={id}>{t(x.label)}</label>
        {r?.choices?.length ? (
          <select id={id} className="select" value={v} onChange={(e) => set(Number(e.target.value))}>
            {r.choices.map((c) => (
              <option key={c} value={c}>
                {unitText(x.unit, c)}
              </option>
            ))}
          </select>
        ) : (
          <div className={`fmch-unit ${bad ? 'bad' : ''}`}>
            <input
              id={id}
              className="input mono"
              type="number"
              inputMode="numeric"
              min={r?.min ?? 0}
              max={r?.max ?? undefined}
              step={r?.step ?? 1}
              value={Number.isFinite(v) ? v : ''}
              aria-invalid={bad}
              onChange={(e) => set(e.target.value === '' ? NaN : Number(e.target.value))}
            />
            {x.unit && <span>{x.unit === 'mb' ? 'MB' : '%'}</span>}
          </div>
        )}
        {hint && <span className={`hint ${bad ? 'fmch-bad' : ''}`}>{hint}</span>}
      </div>
    )
  }

  const nameField = (
    <div className="field">
      <label htmlFor="fmch-name">{t('servers.fmch.name')}</label>
      <input id="fmch-name" className="input" autoFocus maxLength={nameMax} value={name} onChange={(e) => setName(e.target.value)} />
    </div>
  )
  const steps = !hosting && (
    <div className="fmch-pages" aria-label={t(page === 1 ? 'servers.place.stepSoftware' : 'servers.place.stepResources')}>
      <span className={`chip ${page === 1 ? 'accent' : ''}`}>{t('servers.place.stepSoftware')}</span>
      <span className={`chip ${page === 2 ? 'accent' : ''}`}>{t('servers.place.stepResources')}</span>
    </div>
  )

  // Page 1: the same picker as on this PC, with the software FreeMcHosting can run, its version and the name.
  if (page === 1 && !hosting)
    return (
      <div className="fmch-res">
        {steps}
        <SoftwarePicker groups={FMCH_GROUPS} intents={FMCH_INTENTS} kind={soft.software as Pick} best={fmchBest} onChoose={(k) => k !== soft.software && setSoft({ software: k, version: '' })}>
          <FmchSoftwareFields versionOnly software={soft.software} version={soft.version} keepPaper onChange={(software, version) => setSoft({ software, version })} />
          <span className="hint">{t('servers.place.fmchSoftwareHint')}</span>
          {nameField}
        </SoftwarePicker>
        {earn.modal}
      </div>
    )

  // Page 2 (or Host this instance): the pool, the resources and what it costs.
  return (
    <div className="fmch-res">
      {steps}
      <div className="fmch-res-head">
        <div className="grow">
          <b>{t('servers.place.resTitle')}</b>
          <span className="hint">{t('servers.place.resHint')}</span>
        </div>
      </div>
      <div className={`fmch-res-grid ${hosting ? 'fmch-place' : 'fmch-pool'}`}>
        {hosting && nameField}
        <div className="field">
          <label htmlFor="fmch-pool">{t('servers.fmch.pool')}</label>
          <select id="fmch-pool" className="select" value={pool} disabled={pools.length < 2} onChange={(e) => setPool(e.target.value)}>
            {pools.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>
      {options === undefined ? (
        <p className="hint row">
          <Loader2 className="spin" /> {t('servers.fmch.optionsLoading')}
        </p>
      ) : (
        <>
          {options === null && <p className="hint">{t('servers.fmch.optionsFallback')}</p>}
          {options?.canCreate === false && (
            <div className="callout fmch-low">
              <CircleAlert />
              <div className="grow">{t('servers.fmch.cannotCreate')}</div>
            </div>
          )}
          <div className="fmch-res-grid">{FIELDS.slice(0, 3).map(field)}</div>
          <div className="fmch-res-grid">{FIELDS.slice(3).map(field)}</div>
        </>
      )}
      <div className="fmch-price">
        {price && (
          <>
            <div>
              <span className="hint">{t('servers.place.dayPrice')}</span>
              <b className="mono">{fmtCredits(price.day)}</b>
              <small>{t('servers.place.creditsUnit')}</small>
            </div>
            <div>
              <span className="hint">{t('servers.place.chargedNow', { days: String(price.days) })}</span>
              <b className="mono">{fmtCredits(price.now)}</b>
              <small>{t('servers.place.creditsUnit')}</small>
            </div>
          </>
        )}
        <div>
          <span className="hint">{t('servers.place.balance')}</span>
          <b className={`mono ${low ? 'fmch-bad' : ''}`}>{balance != null ? fmtCredits(balance) : '—'}</b>
          <small>{t('servers.place.creditsUnit')}</small>
        </div>
        <p className="hint">{price ? t('servers.place.renews', { days: String(price.days) }) : t('servers.place.noPrice')}</p>
      </div>
      {low && (
        <div className="callout fmch-low">
          <CircleAlert />
          <div className="grow">{t('servers.place.low', { days: String(price!.days) })}</div>
          <button className="btn" onClick={earn.open}>
            <Coins /> {t('servers.fmch.earn')}
          </button>
        </div>
      )}
      {earn.modal}
    </div>
  )
}

// ---------- Linking ----------

/** How often the relay is asked whether the player approved the link, and for how long. */
const LINK_POLL_MS = 2500
const LINK_WAIT_MS = 10 * 60_000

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
        if (!isFmchCode(e, 'pending')) {
          if (isFmchCode(e, 'linkExpired')) setExpired(true)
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      {!expired && !token && (
        <ul className="fmch-oauth-gets">
          <li>{t('servers.place.linkGets1')}</li>
          <li>{t('servers.place.linkGets2')}</li>
        </ul>
      )}
    </Modal>
  )
}
