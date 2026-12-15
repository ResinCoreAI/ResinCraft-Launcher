// Shared instances' server pages (src-tauri/src/sharing/page.rs): the chat sync (chatState.ts) hands over each
// share's page version and its newest news post. An open server page reads itself again when its version moves; a
// post newer than the player last saw puts a dot on the shared instance (library badge, the Server tab) and a quiet
// toast (SharePageWatch), until its server page opens. What was seen is kept per share in localStorage.
import { useSyncExternalStore } from 'react'
import type { SharePagesSync } from '@shared/types'

interface PageView {
  /** From the last chat sync: share → its page version and newest post (unix seconds, 0: none). */
  pages: SharePagesSync
  /** Share → the newest post the player has seen (unix seconds). */
  seen: Record<string, number>
  /** Share → the server its page names (Play joins it), as last read. */
  servers: Record<string, string>
  /** Share → false when the player turned off "Play joins the server" for it. */
  joinOnPlay: Record<string, boolean>
}

const SEEN_KEY = 'resin.sharePage.seen'
const SERVERS_KEY = 'resin.sharePage.servers'
const JOIN_KEY = 'resin.sharePage.joinOnPlay'

function load<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
    return v && typeof v === 'object' ? v : fallback
  } catch {
    return fallback
  }
}
function keep(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {}
}

let view: PageView = { pages: {}, seen: load(SEEN_KEY, {}), servers: load(SERVERS_KEY, {}), joinOnPlay: load(JOIN_KEY, {}) }
const subs = new Set<() => void>()
const versionSubs = new Set<(share: string, v: number) => void>()
const newsSubs = new Set<(share: string, at: number) => void>()
/** Posts a toast was already shown for this session (share → its time). */
const told: Record<string, number> = {}
/** Server pages on screen now (share → how many): their news needs no toast, it's read as it comes. */
const open: Record<string, number> = {}

function set(patch: Partial<PageView>) {
  view = { ...view, ...patch }
  if (patch.seen) keep(SEEN_KEY, view.seen)
  if (patch.servers) keep(SERVERS_KEY, view.servers)
  if (patch.joinOnPlay) keep(JOIN_KEY, view.joinOnPlay)
  subs.forEach((f) => f())
}

/** From each chat sync (`sharePages`). */
export function onSharePages(pages: SharePagesSync | undefined) {
  if (!pages) return
  const before = view.pages
  const seen = { ...view.seen }
  let seenChanged = false
  for (const [share, p] of Object.entries(pages)) {
    const news = Number(p?.news) || 0
    // A share met for the first time (just joined, or the first sync after an update): what it has counts as seen,
    // so old posts don't all light up at once.
    if (seen[share] == null) {
      seen[share] = news
      seenChanged = true
    } else if (news > seen[share] && news > (told[share] ?? 0)) {
      told[share] = news
      if (!open[share]) newsSubs.forEach((f) => f(share, news))
    }
    const old = before[share]
    if (old && old.v !== p.v) versionSubs.forEach((f) => f(share, p.v))
  }
  set(seenChanged ? { pages, seen } : { pages })
}

export function useSharePages(): PageView {
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => view
  )
}

/** Whether a share has a news post the player hasn't seen. */
export const hasUnreadNews = (v: PageView, share: string | undefined) => !!share && (v.pages[share]?.news ?? 0) > (v.seen[share] ?? Infinity)

/** The server page was opened: its news is seen (up to `at`, or what the last sync said). */
export function markNewsSeen(share: string, at?: number) {
  const newest = Math.max(at ?? 0, view.pages[share]?.news ?? 0)
  if ((view.seen[share] ?? -1) < newest) set({ seen: { ...view.seen, [share]: newest } })
}

/** A server page is on screen (until the returned function runs). */
export function pageShown(share: string): () => void {
  open[share] = (open[share] ?? 0) + 1
  return () => {
    open[share] = Math.max(0, (open[share] ?? 1) - 1)
  }
}

/** A page's version moved (someone saved it or posted news). */
export function onPageVersion(cb: (share: string, v: number) => void): () => void {
  versionSubs.add(cb)
  return () => versionSubs.delete(cb)
}

/** A news post newer than the player has seen arrived (once per post). */
export function onNewNews(cb: (share: string, at: number) => void): () => void {
  newsSubs.add(cb)
  return () => newsSubs.delete(cb)
}

/** The server a share's page names, for Play (empty: none). */
export function rememberServer(share: string, address: string) {
  const a = address.trim()
  if ((view.servers[share] ?? '') === a) return
  const servers = { ...view.servers }
  if (a) servers[share] = a
  else delete servers[share]
  set({ servers })
}

export function setJoinOnPlay(share: string, on: boolean) {
  set({ joinOnPlay: { ...view.joinOnPlay, [share]: on } })
}

/** Where Play takes a share's copy: its page's server, unless the player turned that off. */
export const playServer = (v: PageView, share: string | undefined): string => (share && v.joinOnPlay[share] !== false ? (v.servers[share] ?? '') : '')
