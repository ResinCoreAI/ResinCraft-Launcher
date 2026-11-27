import { useSyncExternalStore } from 'react'

// Inbox rows the player pinned or closed, shared by the Inbox page and the Chat tab's list, on this PC only.
// Keys: "m:<id>" mail, "t:<id>" tickets, a chat's conv.

/** Rows kept at the top of the list, newest pin first. */
const PINS_KEY = 'resin.inbox.pinned'
/** Chats and tickets closed from the list, like a Discord DM (key → the newest message then): back once something newer comes. */
const CLOSED_KEY = 'resin.inbox.closed'

function load<T>(key: string, ok: (v: unknown) => v is T, empty: T): T {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    return ok(v) ? v : empty
  } catch {
    return empty
  }
}
function save(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    // storage unavailable: it lasts until the launcher closes
  }
}

let pins: string[] = load(PINS_KEY, (v): v is string[] => Array.isArray(v), []).filter((x) => typeof x === 'string')
let closed: Record<string, number> = load(CLOSED_KEY, (v): v is Record<string, number> => !!v && typeof v === 'object' && !Array.isArray(v), {})
const listeners = new Set<() => void>()
const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
const changed = () => listeners.forEach((fn) => fn())

export function usePinnedRows(): string[] {
  return useSyncExternalStore(subscribe, () => pins)
}

export function useClosedRows(): Record<string, number> {
  return useSyncExternalStore(subscribe, () => closed)
}

export function toggleRowPin(key: string) {
  pins = pins.includes(key) ? pins.filter((k) => k !== key) : [key, ...pins]
  save(PINS_KEY, pins)
  changed()
}

/** Closes a row until something newer than `at` comes; a pinned row is unpinned. */
export function closeRow(key: string, at: number) {
  closed = { ...closed, [key]: at }
  save(CLOSED_KEY, closed)
  if (pins.includes(key)) {
    pins = pins.filter((k) => k !== key)
    save(PINS_KEY, pins)
  }
  changed()
}

/** Puts a closed row back in the list. */
export function reopenRow(key: string) {
  if (!(key in closed)) return
  const { [key]: _gone, ...rest } = closed
  closed = rest
  save(CLOSED_KEY, closed)
  changed()
}

/** The list with pinned rows first (newest pin on top), the rest in the order they came. */
export function pinnedRowsFirst<T>(list: T[], keyOf: (x: T) => string, pinned: string[]): T[] {
  if (!pinned.length) return list
  const on = list.filter((x) => pinned.includes(keyOf(x))).sort((a, b) => pinned.indexOf(keyOf(a)) - pinned.indexOf(keyOf(b)))
  return [...on, ...list.filter((x) => !pinned.includes(keyOf(x)))]
}
