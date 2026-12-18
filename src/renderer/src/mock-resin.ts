// Browser preview of Resin Accounts (engine player/resin.rs, relay resinacc.rs and resinauth.rs): making one (with an
// email code: any 6 digits but 000000 work), signing in (name or email; `Pebble` has two-factor sign-in: code
// 123456), Forgot password, a Minecraft account's Resin sign-in (Settings → Resin Accounts → Manage), email and
// two-factor setup, linking into another account, and the Admin page's Resin Accounts tab. `?mslogin=1` makes the
// Microsoft sign-in window "succeed" after a moment with a new Microsoft account, so "Link your Resin Account?"
// shows; `?resinnoemail=1` is a relay that doesn't send email.
import type { AccountView, LoginEvent, ResinApi, ResinMe, ResinMerged } from '@shared/types'

type Accounts = Pick<
  ResinApi['accounts'],
  | 'resinInfo'
  | 'createResinStart'
  | 'createResin'
  | 'signInResin'
  | 'resinForgot'
  | 'resinReset'
  | 'resinMe'
  | 'resinPassword'
  | 'resinRename'
  | 'resinEmail'
  | 'resinEmailConfirm'
  | 'resinEmailRemove'
  | 'resin2faSetup'
  | 'resin2faConfirm'
  | 'resin2faOff'
  | 'mergeResin'
  | 'mergeResinLogin'
  | 'keepResinApart'
>

const wait = <T,>(v: T, ms = 400) => new Promise<T>((r) => setTimeout(() => r(v), ms))
const resinUuid = () => {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`
}
const plain = (u: string) => u.replace(/-/g, '').toLowerCase()
const isResin = (u: string) => plain(u)[12] === '8'
const emailOn = () => new URLSearchParams(location.search).get('resinnoemail') !== '1'
const fail = (why: string) => new Error(`ResinCraft Relay: ${why}`)

/** A sign-in the mock relay knows (Resin Accounts, and Minecraft accounts' sign-ins keyed by their UUID). */
interface Signin {
  name: string
  password: string
  minecraft?: string
  email?: string
  emailPending?: string
  twoFactor?: boolean
}
/** By UUID: one Resin Account "from another PC", and a Minecraft account's sign-in that has a password. */
const relay = new Map<string, Signin>([
  ['5b7c2d10-4e6f-8a21-9c3d-7e8f9a0b1c2d', { name: 'Pebble', password: 'pebble123', email: 'pebble@example.com', twoFactor: true }],
  ['1c2d3e4f-5a6b-4c7d-9e8f-0a1b2c3d4e5f', { name: 'Notch', password: 'notch1234', minecraft: 'Notch' }]
])
/** Minecraft players the mock relay knows (a Resin Account named like one is asked to rename or link). `SproutMC` is
 * the account `?mslogin=1` signs in. */
const MINECRAFT = new Map([
  ['sproutmc', { name: 'SproutMC', uuid: '4566e69f-c907-48ee-8d71-d7ba5aa00d20' }],
  ['notch', { name: 'Notch', uuid: '1c2d3e4f-5a6b-4c7d-9e8f-0a1b2c3d4e5f' }],
  ['dream', { name: 'Dream', uuid: 'ec70bcaf-702f-4bb8-b48d-276fa52a780c' }]
])
const find = (who: string) => [...relay.entries()].find(([, r]) => r.name.toLowerCase() === who.trim().toLowerCase() || r.email === who.trim().toLowerCase())
const nameTaken = (name: string, except?: string) => [...relay.entries()].some(([u, r]) => u !== except && r.name.toLowerCase() === name.toLowerCase())

export function mockResinAccounts(get: () => AccountView[], set: (list: AccountView[]) => void): Accounts {
  const add = (name: string, uuid: string): AccountView => {
    const a: AccountView = { id: `r-${uuid.slice(0, 8)}`, type: 'resin', username: name, uuid, active: true }
    set([a, ...get().filter((x) => x.uuid !== uuid).map((x) => ({ ...x, active: false }))])
    return a
  }
  const account = (id: string) => {
    const a = get().find((x) => x.id === id)
    if (!a) throw new Error("This account isn't signed in any more. It may have been removed.")
    return a
  }
  /** The account's sign-in; a Minecraft account signed in with Microsoft gets one now (no password). */
  const signinOf = (id: string): [string, Signin] => {
    const a = account(id)
    let r = relay.get(a.uuid)
    if (!r) {
      let name = a.username
      for (let n = 2; nameTaken(name); n++) name = `${a.username}_${n}`
      r = { name, password: '', minecraft: a.username }
      relay.set(a.uuid, r)
    }
    return [a.uuid, r]
  }
  const merged = (target: AccountView): ResinMerged => ({ name: target.username, moved: { friends: 4, conversations: 3, messages: 57, shares: 1 } })
  let pendingCreate: { name: string; email: string } | undefined
  let resetFor: string | undefined
  return {
    resinInfo: () => wait({ available: true, enabled: new URLSearchParams(location.search).get('resinclosed') !== '1', minPassword: 8, email: emailOn() }, 100),
    createResinStart: async (name, _password, email) => {
      await wait(null, 600)
      if (nameTaken(name)) throw fail('that name is taken')
      if ([...relay.values()].some((r) => r.email === email.trim().toLowerCase())) throw fail('that email address belongs to another account')
      pendingCreate = { name, email: email.trim().toLowerCase() }
    },
    createResin: async (name, password, email, code) => {
      await wait(null, 700)
      if (nameTaken(name)) throw fail('that name is taken')
      if (emailOn() && (pendingCreate?.name !== name || pendingCreate.email !== (email ?? '').trim().toLowerCase() || !/^\d{6}$/.test(code ?? '') || code === '000000')) throw fail('that code is wrong or ran out')
      const uuid = resinUuid()
      relay.set(uuid, { name, password, email: emailOn() ? email?.trim().toLowerCase() : undefined })
      return add(name, uuid)
    },
    signInResin: async (name, password, code) => {
      await wait(null, 600)
      const r = find(name)
      if (!r || !r[1].password || r[1].password !== password) throw fail('wrong name or password')
      if (r[1].twoFactor && !code) return { account: null, twoFactor: true }
      if (r[1].twoFactor && code !== '123456') throw fail('that code is wrong')
      if (r[1].minecraft && get().some((a) => a.type === 'msa' && plain(a.uuid) === plain(r[0])))
        throw new Error(`${r[1].minecraft} is signed in with Microsoft on this PC already: use that account.`)
      return { account: add(r[1].minecraft ?? r[1].name, r[0]), twoFactor: false }
    },
    resinForgot: async (who) => {
      await wait(null, 500)
      if (!emailOn()) throw fail("this relay doesn't send email")
      resetFor = find(who)?.[0]
    },
    resinReset: async (_who, code, password) => {
      await wait(null, 500)
      const r = resetFor && relay.get(resetFor)
      if (!r || code === '000000') throw fail('that code is wrong or ran out')
      r.password = password
      resetFor = undefined
    },
    resinMe: async (id) => {
      await wait(null, 300)
      const a = account(id)
      const [uuid, r] = signinOf(id)
      const me: ResinMe = {
        uuid,
        name: a.username,
        resin: isResin(uuid),
        code: 'RC-7Q4K-2M9P',
        signin: isResin(uuid) ? null : { name: r.name, password: !!r.password },
        fromSignin: a.type === 'resin',
        email: r.email ?? null,
        emailPending: r.emailPending ?? null,
        twoFactor: !!r.twoFactor,
        emailOn: emailOn(),
        clash: isResin(uuid) ? (MINECRAFT.get(a.username.toLowerCase()) ?? null) : null
      }
      return me
    },
    resinPassword: async (id, old, next) => {
      await wait(null, 500)
      const a = account(id)
      const [, r] = signinOf(id)
      const needsOld = a.type === 'resin' && !!r.password
      if (needsOld && r.password !== old) throw fail('the old password is wrong')
      r.password = next
    },
    resinRename: async (id, name) => {
      await wait(null, 400)
      const [uuid, r] = signinOf(id)
      if (nameTaken(name, uuid)) throw fail('that name is taken')
      r.name = name
      // A Resin Account shows and plays under its name.
      if (isResin(uuid)) set(get().map((x) => (x.id === id ? { ...x, username: name } : x)))
      return name
    },
    resinEmail: async (id, email) => {
      await wait(null, 500)
      if (!emailOn()) throw fail("this relay doesn't send email")
      const [uuid, r] = signinOf(id)
      if ([...relay.entries()].some(([u, x]) => u !== uuid && x.email === email.trim().toLowerCase())) throw fail('that email address belongs to another account')
      r.emailPending = email.trim().toLowerCase()
    },
    resinEmailConfirm: async (id, code) => {
      await wait(null, 400)
      const [, r] = signinOf(id)
      if (!r.emailPending || code === '000000') throw fail('that code is wrong or ran out')
      r.email = r.emailPending
      r.emailPending = undefined
    },
    resinEmailRemove: async (id) => {
      await wait(null, 300)
      signinOf(id)[1].email = undefined
    },
    resin2faSetup: async (id) => {
      await wait(null, 400)
      const [, r] = signinOf(id)
      if (!r.password) throw fail('set a password first')
      // A made-up key for the preview only.
      const key = 'MFRGGZDFMZTWQ2LKNNWG23TPOBYXE43U'
      return { secret: key, uri: `otpauth://totp/ResinCraft%20Relay:${encodeURIComponent(r.name)}%20(Resin)?secret=${key}&issuer=ResinCraft%20Relay` }
    },
    resin2faConfirm: async (id, code) => {
      await wait(null, 400)
      if (code !== '123456') throw fail('that code is wrong')
      signinOf(id)[1].twoFactor = true
      return { recoveryCodes: ['k3d9-x2mq', 'p7tw-4hna', 'zq8e-m1rc', 'b5vy-6jlk', 'u2fs-9wde', 'h4ox-3cpt', 'n8ga-7ybu', 'r6li-5qez'] }
    },
    resin2faOff: async (id, password, code) => {
      await wait(null, 400)
      const [, r] = signinOf(id)
      if (r.password !== password) throw fail('the password is wrong')
      if (code !== '123456') throw fail('that code is wrong')
      r.twoFactor = false
    },
    mergeResin: async (resinId, targetId) => {
      await wait(null, 900)
      const target = get().find((x) => x.id === targetId)
      const resin = get().find((x) => x.id === resinId)
      if (!target || !resin) throw new Error("This account isn't signed in any more. It may have been removed.")
      relay.delete(resin.uuid)
      set(get().filter((x) => x.id !== resinId).map((x) => ({ ...x, active: x.id === targetId })))
      return merged(target)
    },
    mergeResinLogin: async (name, password, targetId, code) => {
      await wait(null, 900)
      const r = find(name)
      if (!r || r[1].password !== password || r[1].minecraft) throw fail('wrong name or password')
      if (r[1].twoFactor && code !== '123456') throw new Error('This Resin Account has two-factor sign-in: type the code from its authenticator app too.')
      const target = get().find((x) => x.id === targetId)
      if (!target) throw new Error("This account isn't signed in any more. It may have been removed.")
      if (plain(target.uuid) === plain(r[0])) throw fail("an account can't be merged into itself")
      // Merging frees the name.
      relay.delete(r[0])
      set(get().filter((x) => plain(x.uuid) !== plain(r[0])))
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
interface AdminRow {
  uuid: string
  name: string
  signinName: string | null
  minecraft: boolean
  hasPassword: boolean
  email: string | null
  emailVerified: boolean
  twoFactor: boolean
  code: string
  created: number
  lastSeen: number
  mergedInto: string | null
  mergedName: string | null
  mergedAt: number | null
  banned: boolean
  clashWith?: { name: string; uuid: string } | null
}
const resinRow = { minecraft: false, hasPassword: true, email: null as string | null, emailVerified: false, twoFactor: false, mergedInto: null as string | null, mergedName: null as string | null, mergedAt: null as number | null, banned: false }
let adminRows: AdminRow[] = [
  { ...resinRow, uuid: '5b7c2d10-4e6f-8a21-9c3d-7e8f9a0b1c2d', name: 'Pebble', signinName: 'Pebble', code: 'RC-7Q4K-2M9P', created: now() - 86_400 * 12, lastSeen: now() - 3600, email: 'p****@example.com', emailVerified: true, twoFactor: true },
  { ...resinRow, uuid: '9a1b2c3d-4e5f-8061-a2b3-c4d5e6f70812', name: 'LunaNoMC', signinName: 'LunaNoMC', code: 'RC-3HXT-8WQZ', created: now() - 86_400 * 3, lastSeen: now() - 600 },
  { ...resinRow, uuid: '8667ba71-b85a-4004-af54-457a9734eed7', name: 'Puirkle', signinName: 'Puirkle', minecraft: true, hasPassword: false, code: 'RC-PK4R-1QZX', created: now() - 86_400 * 2, lastSeen: now() - 120 },
  { ...resinRow, uuid: '1c2d3e4f-5a6b-4c7d-9e8f-0a1b2c3d4e5f', name: 'Notch', signinName: 'Notch', minecraft: true, code: 'RC-N0TC-HH11', created: now() - 86_400, lastSeen: now() - 7200, email: 'n****@example.com', emailVerified: true },
  { ...resinRow, uuid: '0f1e2d3c-4b5a-8697-8877-665544332211', name: 'oldbuddy', signinName: null, code: 'RC-9PLM-4KDA', created: now() - 86_400 * 40, lastSeen: now() - 86_400 * 9, hasPassword: false, mergedInto: '8667ba71-b85a-4004-af54-457a9734eed7', mergedName: 'Puirkle', mergedAt: now() - 86_400 * 9 },
  { ...resinRow, uuid: '3e4f5a6b-7c8d-8e9f-a0b1-c2d3e4f5a6b7', name: 'Dream', signinName: 'Dream', code: 'RC-DR3M-5KQA', created: now() - 86_400 * 5, lastSeen: now() - 1800, clashWith: { name: 'Dream', uuid: 'ec70bcaf-702f-4bb8-b48d-276fa52a780c' } },
  { ...resinRow, uuid: '77aa88bb-99cc-8ddd-aeee-ff0011223344', name: 'spam_bot_7', signinName: 'spam_bot_7', code: 'RC-ZZ2B-7TTQ', created: now() - 86_400, lastSeen: now() - 86_000, banned: true }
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
    const r = row(b.uuid)
    if (r.mergedInto) throw new Error('The relay refused: this Resin Account was merged; its name is freed')
    r.hasPassword = true
    return { password: Math.random().toString(36).slice(2, 8) + '-' + Math.random().toString(36).slice(2, 8) }
  }
  if (method === 'POST' && p === '/api/resin-admin/2fa-off') {
    row(b.uuid).twoFactor = false
    return { ok: true }
  }
  if (method === 'POST' && p === '/api/resin-admin/remove-signin') {
    if (!row(b.uuid).minecraft) throw new Error("The relay refused: that's a Resin Account (delete it instead)")
    adminRows = adminRows.filter((x) => x.uuid !== b.uuid)
    return { ok: true }
  }
  if (method === 'POST' && p === '/api/resin-admin/delete') {
    if (row(b.uuid).minecraft) throw new Error("The relay refused: that's a Minecraft account's sign-in (remove the sign-in instead)")
    adminRows = adminRows.filter((x) => x.uuid !== b.uuid)
    return { ok: true }
  }
  if (method === 'POST' && p === '/api/resin-admin/merge') {
    const r = row(b.from)
    const to = String(b.to ?? '').trim()
    if (!to) throw new Error('The relay refused: no player by that name')
    // Merging frees the name: the row stays (with where it went) but signs in no more.
    adminRows = adminRows.map((x) =>
      x.uuid === r.uuid ? { ...x, signinName: null, hasPassword: false, email: null, emailVerified: false, twoFactor: false, mergedInto: to.includes('-') ? to : '8667ba71-b85a-4004-af54-457a9734eed7', mergedName: to.includes('-') ? null : to, mergedAt: now() } : x
    )
    return { ok: true, from: r.uuid, fromName: r.name, uuid: to, name: to, moved: { friends: 2, conversations: 1, messages: 14, shares: 0 } }
  }
  const params = new URLSearchParams(query ?? '')
  const q = (params.get('q') ?? '').toLowerCase()
  const kind = params.get('kind')
  const list = adminRows
    .filter((x) => !q || x.name.toLowerCase().includes(q) || (x.signinName ?? '').toLowerCase().includes(q) || x.uuid.includes(q))
    .filter((x) => (kind === 'resin' ? !x.minecraft : kind === 'minecraft' ? x.minecraft : true))
    .sort((a, z) => z.created - a.created)
  return { settings: adminSettings, accounts: list, total: list.length, emailOn: emailOn() }
}

// Console logins (the relay's admin list of username + password logins for the web console).
let consoleLoginRows = [
  { id: '1f0c3a2b9d4e8a11b2c30123456789ab', username: 'helper', owner: '8667ba71b85a4004af54457a9734eed7', ownerName: 'Puirkle', created: now() - 86_400 * 4, lastSignin: now() - 900, lockedUntil: null as number | null, mustChange: false, sessions: 1 },
  { id: '4a5b6c7d8e9f8a0b9c1d2e3f4a5b6c7d', username: 'mod.team', owner: '1c2d3e4f5a6b4c7d9e8f0a1b2c3d4e5f', ownerName: 'Notch', created: now() - 86_400, lastSignin: null as number | null, lockedUntil: now() + 600, mustChange: true, sessions: 0 }
]

export function mockConsoleLoginsAdmin(method: string, path: string, b: Record<string, any>): unknown { // eslint-disable-line @typescript-eslint/no-explicit-any
  const [p, query] = path.split('?')
  const row = () => {
    const r = consoleLoginRows.find((x) => x.id === b.id)
    if (!r) throw new Error('The relay refused: no such console login')
    return r
  }
  if (method === 'POST' && p === '/api/console-logins-admin/unlock') return void (row().lockedUntil = null)
  if (method === 'POST' && p === '/api/console-logins-admin/signout') return void (row().sessions = 0)
  if (method === 'POST' && p === '/api/console-logins-admin/delete') return void (row(), (consoleLoginRows = consoleLoginRows.filter((x) => x.id !== b.id)))
  const q = (new URLSearchParams(query ?? '').get('q') ?? '').toLowerCase()
  const logins = consoleLoginRows.filter((x) => !q || x.username.toLowerCase().includes(q) || x.ownerName.toLowerCase().includes(q) || x.owner.includes(q))
  return { logins, total: consoleLoginRows.length }
}
