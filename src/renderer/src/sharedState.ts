// Shared instances on this PC (src-tauri/src/sharing): which copies are shared (the library's badge), invites
// waiting, and which copies updated on their own since the player last looked (a dot until their Share tab opens).
// The chat sync (chatState.ts) hands over each share's newest revision, and copies behind it update at once.
import { useSyncExternalStore } from 'react'
import type { SharedApplied, SharedLink, SharedRemovedCopy, SharedSyncChange } from '@shared/types'
import { api } from './api'
import { t } from './i18n'
import { playSound } from './sounds'

interface SharedView {
  links: Record<string, SharedLink>
  invites: number
  unseen: string[]
}

const UNSEEN_KEY = 'resin.sharedInst.unseen'
function loadUnseen(): string[] {
  try {
    return JSON.parse(localStorage.getItem(UNSEEN_KEY) ?? '[]') as string[]
  } catch {
    return []
  }
}

let view: SharedView = { links: {}, invites: 0, unseen: loadUnseen() }
let loaded = false
let started = false
const subs = new Set<() => void>()

function set(patch: Partial<SharedView>) {
  view = { ...view, ...patch }
  if (patch.unseen) {
    try {
      localStorage.setItem(UNSEEN_KEY, JSON.stringify(patch.unseen))
    } catch {}
  }
  subs.forEach((f) => f())
}

export async function refreshShared(): Promise<void> {
  try {
    const list = await api.sharedInst.links()
    loaded = true
    // A sync state that came in while the list was on its way is newer than the list's.
    const newer = (l: SharedLink) => {
      const had = view.links[l.instanceId]?.sync
      return had && (!l.sync || had.at > l.sync.at || (had.at === l.sync.at && had.last && !l.sync.last)) ? { ...l, sync: had } : l
    }
    set({ links: Object.fromEntries(list.map((l) => [l.instanceId, newer(l)])) })
  } catch {
    // No engine route yet (an old build) or no instances folder: nothing is shared.
  }
}

function start() {
  if (started) return
  started = true
  void refreshShared()
  api.sharedInst.changed(() => void refreshShared())
  // Live sync's state lands on the copy at once (the library's badge and the Share tab).
  api.sharedInst.syncChanged(({ instanceId, sync }) => {
    const l = view.links[instanceId]
    if (l) set({ links: { ...view.links, [instanceId]: { ...l, sync } } })
  })
  api.on.listChanged((what) => {
    if (what === 'instances') void refreshShared()
  })
}

export function useShared(): SharedView {
  start()
  return useSyncExternalStore(
    (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
    () => view
  )
}

export function markSeen(instanceId: string) {
  if (view.unseen.includes(instanceId)) set({ unseen: view.unseen.filter((i) => i !== instanceId) })
}

let pulling = false
const goneAsked = new Set<string>()

/** What a copy removed because its owner chose so says to its player (a toast, with the folder its own files went to). */
export function removedCopyText(n: SharedRemovedCopy): string {
  if (n.stayed) return t('sharedInst.removedCopy.stayed', { share: n.share, instance: n.instance, error: n.error ?? '?' })
  const why = n.why === 'left' ? 'left' : n.why === 'deleted' ? 'deleted' : 'kicked'
  return [
    t(`sharedInst.removedCopy.${why}`, { share: n.share, instance: n.instance }),
    n.kept ? t('sharedInst.removedCopy.kept') : '',
    n.recycled ? '' : t('sharedInst.removedCopy.notRecycled')
  ]
    .filter(Boolean)
    .join(' ')
}

/** "Puirkle changed config/sodium-options.json" (and how many more files). */
export function changeText(c: SharedSyncChange): string {
  const name = c.by || t('sharedInst.sync.someone')
  const what = c.paths[0] ?? '?'
  return c.count > 1 ? t('sharedInst.sync.changedMore', { name, what, count: c.count - 1 }) : t('sharedInst.sync.changed', { name, what })
}

/** Someone else's change that landed on a copy here: the notice's text. */
export function appliedText(e: SharedApplied): string {
  const parts = [e.change.count ? t('sharedInst.applied', { instance: e.instance, change: changeText(e.change) }) : '', e.restart ? t('sharedInst.appliedRestart', { count: e.restart }) : '']
  return parts.filter(Boolean).join(' ')
}

/** Copies deleted because their owner chose so: each shown once, also the next start if the launcher was closed. */
export function watchRemovedCopies(show: (n: SharedRemovedCopy) => void): () => void {
  const drain = () =>
    api.sharedInst
      .removedCopies()
      .then((list) => list.forEach(show))
      .catch(() => {})
  void drain()
  return api.sharedInst.copyRemoved(() => {
    void drain()
    void refreshShared()
  })
}
/** From each chat sync: the shares' newest revisions and the invites waiting. */
export async function onRelaySync(revs: Record<string, number> | undefined, invites: number | undefined) {
  start()
  if ((invites ?? 0) !== view.invites) {
    if ((invites ?? 0) > view.invites) playSound('invite')
    set({ invites: invites ?? 0 })
  }
  if (!revs || pulling) return
  if (!loaded) await refreshShared()
  const behind = Object.values(view.links).some((l) => revs[l.share] != null && (revs[l.share] > l.rev || l.pending))
  // A copy whose share this account isn't in any more (left on another PC, removed, deleted): the engine reads what its
  // owner chose for it. Once per share and start, so another account's copy doesn't ask on every sync.
  const gone = Object.values(view.links).filter((l) => !l.removed && revs[l.share] == null && !goneAsked.has(l.share))
  gone.forEach((l) => goneAsked.add(l.share))
  if (!behind && !gone.length) return
  pulling = true
  try {
    const updated = await api.sharedInst.onRelay(revs)
    if (updated.length) {
      playSound('shared-update')
      set({ unseen: [...new Set([...view.unseen, ...updated])] })
    }
  } catch {
    // Tried again with the next sync.
  } finally {
    pulling = false
    void refreshShared()
  }
}
