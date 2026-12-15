// Shared instances on this PC (src-tauri/src/sharing): which copies are shared (the library's badge), invites
// waiting, and which copies updated on their own since the player last looked (a dot until their Share tab opens).
// The chat sync (chatState.ts) hands over each share's newest revision, and copies behind it update at once.
import { useSyncExternalStore } from 'react'
import type { SharedLink } from '@shared/types'
import { api } from './api'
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
    set({ links: Object.fromEntries(list.map((l) => [l.instanceId, l])) })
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
  if (!behind) return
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
