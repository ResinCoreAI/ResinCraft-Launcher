// FreeMcHosting's state for the Servers page: one copy shared by the server list, the Create window and an FMCH
// server's page (components/FmchHosting.tsx, FmchServerPage.tsx). Loaded when the Servers page opens with Settings'
// fmch on; a banned IP (fmch:bannedIp) stops every further call.
import { useCallback, useSyncExternalStore } from 'react'
import type { FmchCreateOptions, FmchCreateRequest, FmchCredits, FmchFeatures, FmchJob, FmchServer, FmchStatus } from '@shared/types'
import { api } from './api'
import { useStore } from './store'
import { t, type Key } from './i18n'

export interface FmchState {
  status?: FmchStatus
  servers?: FmchServer[]
  credits?: FmchCredits
  banned: boolean
  /** Why loading failed (FMCH unreachable, …), shown with Try again instead of a skeleton that never ends. */
  loadError?: string
  /** Features the relay answered notAvailableYet for since the page opened (on top of status.features). */
  notYet: FmchFeatures
  /** Each server's latest mod/plugin job, followed while it runs. */
  jobs: Record<string, FmchJob>
  /** The launcher account all this is for: FMCH is linked per account, so another account starts again. */
  account?: string
}

let state: FmchState = { banned: false, notYet: {}, jobs: {} }
const listeners = new Set<() => void>()
const subscribe = (cb: () => void) => (listeners.add(cb), () => void listeners.delete(cb))

export function setFmch(p: Partial<FmchState> | ((s: FmchState) => Partial<FmchState>)): void {
  state = { ...state, ...(typeof p === 'function' ? p(state) : p) }
  listeners.forEach((l) => l())
}

/** FMCH's dashboard: where players make their FMCH account and earn credits. */
export const FMCH_DASHBOARD = 'https://dash.freemchosting.com'

/** `fmch:<code>[:detail]` from the engine, as the player's words. */
export function fmchMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  const m = /^fmch:([a-zA-Z]+)(?::(.*))?$/s.exec(msg.trim())
  if (!m) return msg
  const [, code, detail = ''] = m
  if (code === 'rateLimited') return t('servers.fmch.error.rateLimited', { seconds: detail || '30' })
  if (code === 'api') {
    // FMCH's console troubles the relay names, in the player's words.
    const fmchCode = /^([^:]*):/.exec(detail)?.[1]
    if (fmchCode === 'consoleUnreadable') return t('servers.fmch.console.unreadable')
    if (fmchCode === 'consoleLimit') return t('servers.fmch.console.limit')
    // A relay name for the server (fmch.rs set_relay_name).
    if (fmchCode && ['nameNotYours', 'nameInUse', 'noAddress', 'tooManyNames', 'nameInvalid'].includes(fmchCode)) return t(`servers.fmch.error.${fmchCode}` as Key)
    return t('servers.fmch.error.api', { message: detail.replace(/^[^:]*:\s*/, '') })
  }
  return t(`servers.fmch.error.${code}` as Key)
}

export const isBanned = (e: unknown) => e instanceof Error && e.message.startsWith('fmch:bannedIp')
export const isFmchCode = (e: unknown, code: string) => e instanceof Error && e.message.startsWith(`fmch:${code}`)
/** The feature a `fmch:notAvailableYet:<feature>` answer names ('' for one that doesn't say), or undefined. */
const notYetFeature = (e: unknown) => {
  const m = e instanceof Error ? /^fmch:notAvailableYet(?::(\w*))?/.exec(e.message) : null
  return m ? (m[1] ?? '') : undefined
}

/** What else stops working when FMCH refuses a feature: Players and Properties are built on the server's files (and
 * Players on commands too), so a link without the file scope greys them with Files. */
const BUILT_ON: Partial<Record<keyof FmchFeatures, (keyof FmchFeatures)[]>> = {
  files: ['fileDelete', 'properties', 'players'],
  command: ['players']
}

/** The notYet list after FMCH refused `feature` ('' for an answer that doesn't say which). */
export function refuse(notYet: FmchFeatures, feature: string): FmchFeatures {
  if (!feature) return notYet
  const k = feature as keyof FmchFeatures
  const off: Partial<Record<keyof FmchFeatures, boolean>> = { [k]: false }
  for (const x of BUILT_ON[k] ?? []) off[x] = false
  return { ...notYet, ...off }
}

/** Features newer than the relay's list: off until the relay says `true` (the older ones count as on when missing). */
const NEWER: (keyof FmchFeatures)[] = ['players', 'properties', 'files', 'fileDelete']

/** Whether FMCH offers this through the relay. */
export function fmchHas(s: FmchState, k: keyof FmchFeatures): boolean {
  const said = s.status?.features?.[k]
  if (NEWER.includes(k)) return said === true && s.notYet[k] !== false
  return said !== false && s.notYet[k] !== false
}

/** Where FMCH stands for this player, in the order the Servers page checks it. */
export type FmchReadiness = 'loading' | 'error' | 'off' | 'banned' | 'unavailable' | 'signIn' | 'notLinked' | 'ready'
export function fmchReadiness(s: FmchState): FmchReadiness {
  if (s.banned) return 'banned'
  if (!s.status) return s.loadError ? 'error' : 'loading'
  if (!s.status.enabled) return 'off'
  if (s.status.available === false) return 'unavailable'
  if (!s.status.signedIn) return 'signIn'
  if (!s.status.linked) return 'notLinked'
  return 'ready'
}

/** A credit amount as FMCH counts it: whole numbers plain, parts of a credit to three places. */
export const fmtCredits = (n: number) => (Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { minimumFractionDigits: 3, maximumFractionDigits: 3 }))

/** Memory or disk in MB, as GB once it's a whole or half GB. */
export const fmtMb = (mb: number) => (mb >= 1024 && mb % 512 === 0 ? t('servers.fmch.gb', { value: String(mb / 1024) }) : t('servers.fmch.mb', { value: String(mb) }))

/** What a server with these resources costs, when FMCH's options say (nothing is guessed when they don't). */
export function fmchPrice(o: FmchCreateOptions | null | undefined, v: Pick<FmchCreateRequest, 'memoryMb' | 'diskMb' | 'cpu' | 'databases' | 'backups'>): { day: number; days: number; now: number } | undefined {
  const p = o?.price
  if (!p) return undefined
  const day = (p.base ?? 0) + (v.memoryMb / 1024) * (p.memoryGb ?? 0) + (v.diskMb / 1024) * (p.diskGb ?? 0) + v.cpu * (p.cpuPercent ?? 0) + v.databases * (p.database ?? 0) + v.backups * (p.backup ?? 0)
  if (!Number.isFinite(day)) return undefined
  // FMCH charges a server's first days when it's made and renews it every few days (3 when it doesn't say).
  const days = p.renewDays ?? 3
  return { day, days, now: day * days }
}

let loading: Promise<void> | undefined
let loadSeq = 0

/** FMCH's state plus what changes it; failures go through `fail` (a banned IP ends all further calls). */
export function useFmch() {
  const s = useSyncExternalStore(subscribe, () => state)
  const { toast, activeAccount } = useStore()
  const account = activeAccount?.id ?? ''

  const fail = useCallback(
    (e: unknown) => {
      const feature = notYetFeature(e)
      if (feature) {
        // The tab or button goes grey, with the page's own line about grey ones: said once, not on every poll.
        const known = state.notYet[feature as keyof FmchFeatures] === false
        setFmch((x) => ({ notYet: refuse(x.notYet, feature) }))
        if (!known) toast(fmchMessage(e), 'info')
        return
      }
      if (isBanned(e)) setFmch({ banned: true })
      else toast(fmchMessage(e), 'error')
    },
    [toast]
  )

  const load = useCallback((): Promise<void> => {
    // Another account: its own link, servers and credits (a banned IP stays banned).
    if (state.account !== account) {
      loading = undefined
      setFmch({ status: undefined, servers: undefined, credits: undefined, loadError: undefined, notYet: {}, jobs: {}, account })
    }
    if (loading) return loading
    if (state.banned) return Promise.resolve()
    setFmch({ loadError: undefined })
    // An answer that comes back after the account changed is dropped.
    const mine = () => state.account === account
    const seq = ++loadSeq
    loading = (async () => {
      try {
        const st = await api.fmch.status()
        if (!mine()) return
        setFmch({ status: st })
        if (!st.enabled || !st.linked) return setFmch({ servers: undefined, credits: undefined })
        const [list, cr] = await Promise.all([api.fmch.servers(), api.fmch.credits()])
        if (mine()) setFmch({ servers: list, credits: cr })
      } catch (e) {
        if (!mine()) return
        fail(e)
        if (!isBanned(e)) setFmch({ loadError: fmchMessage(e) })
        // A link FMCH dropped is forgotten by the engine: show Link again.
        if (isFmchCode(e, 'notLinked')) setFmch((x) => ({ status: x.status ? { ...x.status, linked: null } : x.status }))
      } finally {
        if (seq === loadSeq) loading = undefined
      }
    })()
    return loading
  }, [fail, account])

  const refreshServers = useCallback(() => api.fmch.servers().then((servers) => setFmch({ servers }), fail), [fail])
  /** After start, stop, restart or kill: the list again a few times while FMCH catches up. */
  const followPower = useCallback(() => {
    for (const ms of [1500, 4000, 8000, 15000]) window.setTimeout(() => void api.fmch.servers().then((servers) => setFmch({ servers }), () => {}), ms)
  }, [])
  const refreshCredits = useCallback(() => api.fmch.credits().then((credits) => setFmch({ credits }), fail), [fail])
  const has = useCallback((k: keyof FmchFeatures) => fmchHas(s, k), [s])

  return { ...s, ready: fmchReadiness(s), has, fail, load, refreshServers, refreshCredits, followPower }
}
