import { useSyncExternalStore } from 'react'

// Instances the player pinned: first in the Library (in their group) and in Discover's "install into" list. Kept on
// this PC only, newest pin first.
const KEY = 'resincraft.library.pinned'
let pins: string[] = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
})()
const listeners = new Set<() => void>()

export function usePinnedInstances(): string[] {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => pins
  )
}

export function toggleInstancePin(id: string) {
  pins = pins.includes(id) ? pins.filter((x) => x !== id) : [id, ...pins]
  try {
    localStorage.setItem(KEY, JSON.stringify(pins))
  } catch {
    // storage unavailable: the pin lasts until the launcher closes
  }
  listeners.forEach((fn) => fn())
}

/** The list with pinned instances first (newest pin on top), the rest in the order they came. */
export function pinnedFirst<T extends { id: string }>(list: T[], pinned: string[]): T[] {
  if (!pinned.length) return list
  const on = list.filter((i) => pinned.includes(i.id)).sort((a, b) => pinned.indexOf(a.id) - pinned.indexOf(b.id))
  return [...on, ...list.filter((i) => !pinned.includes(i.id))]
}
