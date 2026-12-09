// Browser preview of Resin Accounts (engine player/resin.rs, relay resinacc.rs): making one, signing in, linking it
// into another account, and the Admin page's Resin Accounts tab. `?mslogin=1` makes the Microsoft sign-in window
// "succeed" after a moment with a new Microsoft account, so the "Link your Resin Account?" question shows.
import type { AccountView, LoginEvent, ResinApi, ResinMerged } from '@shared/types'

type Accounts = Pick<ResinApi['accounts'], 'resinInfo' | 'createResin' | 'signInResin' | 'resinPassword' | 'mergeResin' | 'mergeResinLogin' | 'keepResinApart'>

const wait = <T,>(v: T, ms = 400) => new Promise<T>((r) => setTimeout(() => r(v), ms))
const resinUuid = () => {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`
}
const plain = (u: string) => u.replace(/-/g, '').toLowerCase()

/** Resin Accounts the mock relay knows: name → password (made in this preview, plus one "from another PC"). */
const relay = new Map<string, { uuid: string; password: string }>([['Pebble', { uuid: '5b7c2d10-4e6f-8a21-9c3d-7e8f9a0b1c2d', password: 'pebble123' }]])

export function mockResinAccounts(get: () => AccountView[], set: (list: AccountView[]) => void): Accounts {
  const add = (name: string, uuid: string): AccountView => {
    const a: AccountView = { id: `r-${uuid.slice(0, 8)}`, type: 'resin', username: name, uuid, active: true }
    set([a, ...get().filter((x) => x.uuid !== uuid).map((x) => ({ ...x, active: false }))])
    return a
  }
  const merged = (target: AccountView): ResinMerged => ({ name: target.username, moved: { friends: 4, conversations: 3, messages: 57, shares: 1 } })
  return {
    resinInfo: () => wait({ available: true, enabled: new URLSearchParams(location.search).get('resinclosed') !== '1', minPassword: 8 }, 100),
    createResin: async (name, password) => {
      await wait(null, 700)
      if ([...relay.keys(), 'Notch', 'Puirkle', 'Steve'].some((n) => n.toLowerCase() === name.toLowerCase())) throw new Error('ResinCraft Relay: that name is taken')
      const uuid = resinUuid()
      relay.set(name, { uuid, password })
      return add(name, uuid)
    },
    signInResin: async (name, password) => {
      await wait(null, 600)
      const r = [...relay.entries()].find(([n]) => n.toLowerCase() === name.toLowerCase())
      if (!r || r[1].password !== password) throw new Error('ResinCraft Relay: wrong name or password')
      return add(r[0], r[1].uuid)
    },
    resinPassword: async (id, old, next) => {
      await wait(null, 500)
      const a = get().find((x) => x.id === id)
      const r = a && relay.get(a.username)
      if (r && r.password !== old) throw new Error('ResinCraft Relay: the current password is wrong')
      if (r) r.password = next
    },
    mergeResin: async (resinId, targetId) => {
      await wait(null, 900)
      const target = get().find((x) => x.id === targetId)
      const resin = get().find((x) => x.id === resinId)
      if (!target || !resin) throw new Error("This account isn't signed in any more. It may have been removed.")
      relay.delete(resin.username)
      set(get().filter((x) => x.id !== resinId).map((x) => ({ ...x, active: x.id === targetId })))
      return merged(target)
    },
    mergeResinLogin: async (name, password, targetId) => {
      await wait(null, 900)
      const r = [...relay.entries()].find(([n]) => n.toLowerCase() === name.toLowerCase())
      if (!r || r[1].password !== password) throw new Error('ResinCraft Relay: wrong name or password')
      const target = get().find((x) => x.id === targetId)
      if (!target) throw new Error("This account isn't signed in any more. It may have been removed.")
      if (plain(target.uuid) === plain(r[1].uuid)) throw new Error("ResinCraft Relay: an account can't be merged into itself")
      relay.delete(r[0])
      set(get().filter((x) => plain(x.uuid) !== plain(r[1].uuid)))
      return merged(target)
    },
    keepResinApart: async (resinId, msId) => {
      const ms = get().find((x) => x.id === msId)
      set(get().map((x) => (x.id === resinId && ms ? { ...x, keptApart: [...(x.keptApart ?? []), plain(ms.uuid)] } : x)))
    }
  }
}

/** The Microsoft sign-in window, with `?mslogin=1`: a new Microsoft account arrives after a moment. */
export function mockMsLogin(get: () => AccountView[], set: (list: AccountView[]) => void) {
  const listeners = new Set<(e: LoginEvent) => void>()
  let pending: ReturnType<typeof setTimeout> | undefined
  return {
    on: (cb: (e: LoginEvent) => void) => {
      listeners.add(cb)
      return () => void listeners.delete(cb)
    },
    window: async () => {
      if (new URLSearchParams(location.search).get('mslogin') !== '1') return wait(true, 300)
      // One window at a time, like the engine: a second open (React's dev double effect) replaces the first.
      clearTimeout(pending)
      pending = setTimeout(() => {
        const a: AccountView = { id: 'a9', type: 'msa', username: 'SproutMC', uuid: '4566e69f-c907-48ee-8d71-d7ba5aa00d20', active: true }
        set([a, ...get().filter((x) => x.id !== a.id).map((x) => ({ ...x, active: false }))])
        listeners.forEach((cb) => cb({ state: 'success', account: a }))
      }, 1500)
      return wait(true, 300)
    }
  }
}

// ---------- Admin → Resin Accounts ----------

const now = () => Math.floor(Date.now() / 1000)
let adminSettings = { enabled: true, perIpPerDay: 3 }
let adminRows = [
  { uuid: '5b7c2d10-4e6f-8a21-9c3d-7e8f9a0b1c2d', name: 'Pebble', code: 'RC-7Q4K-2M9P', created: now() - 86_400 * 12, lastSeen: now() - 3600, mergedInto: null as string | null, mergedName: null as string | null, mergedAt: null as number | null, banned: false },
  { uuid: '9a1b2c3d-4e5f-8061-a2b3-c4d5e6f70812', name: 'LunaNoMC', code: 'RC-3HXT-8WQZ', created: now() - 86_400 * 3, lastSeen: now() - 600, mergedInto: null, mergedName: null, mergedAt: null, banned: false },
  { uuid: '0f1e2d3c-4b5a-8697-8877-665544332211', name: 'oldbuddy', code: 'RC-9PLM-4KDA', created: now() - 86_400 * 40, lastSeen: now() - 86_400 * 9, mergedInto: '8667ba71-b85a-4004-af54-457a9734eed7', mergedName: 'Puirkle', mergedAt: now() - 86_400 * 9, banned: false },
  { uuid: '77aa88bb-99cc-8ddd-aeee-ff0011223344', name: 'spam_bot_7', code: 'RC-ZZ2B-7TTQ', created: now() - 86_400, lastSeen: now() - 86_000, mergedInto: null, mergedName: null, mergedAt: null, banned: true }
]

export function mockResinAdmin(method: string, path: string, b: Record<string, any>): unknown { // eslint-disable-line @typescript-eslint/no-explicit-any
  const [p, query] = path.split('?')
  const row = (uuid: string) => {
    const r = adminRows.find((x) => x.uuid === uuid)
    if (!r) throw new Error('The relay refused: no such Resin Account')
    return r
  }
  if (method === 'POST' && p === '/api/resin-admin/settings') {
    if (!(b.perIpPerDay >= 1 && b.perIpPerDay <= 50)) throw new Error('The relay refused: perIpPerDay: 1 to 50')
    adminSettings = { enabled: !!b.enabled, perIpPerDay: b.perIpPerDay }
    return adminSettings
  }
  if (method === 'POST' && p === '/api/resin-admin/password') {
    row(b.uuid)
    return { password: Math.random().toString(36).slice(2, 8) + '-' + Math.random().toString(36).slice(2, 8) }
  }
  if (method === 'POST' && p === '/api/resin-admin/delete') {
    row(b.uuid)
    adminRows = adminRows.filter((x) => x.uuid !== b.uuid)
    return { ok: true }
  }
  if (method === 'POST' && p === '/api/resin-admin/merge') {
    const r = row(b.from)
    const to = String(b.to ?? '').trim()
    if (!to) throw new Error('The relay refused: no player by that name')
    adminRows = adminRows.map((x) => (x.uuid === r.uuid ? { ...x, mergedInto: to.includes('-') ? to : '8667ba71-b85a-4004-af54-457a9734eed7', mergedName: to.includes('-') ? null : to, mergedAt: now() } : x))
    return { ok: true, from: r.uuid, fromName: r.name, uuid: to, name: to, moved: { friends: 2, conversations: 1, messages: 14, shares: 0 } }
  }
  const q = (new URLSearchParams(query ?? '').get('q') ?? '').toLowerCase()
  const list = adminRows.filter((x) => !q || x.name.toLowerCase().includes(q) || x.uuid.includes(q)).sort((a, z) => z.created - a.created)
  return { settings: adminSettings, accounts: list, total: list.length }
}
