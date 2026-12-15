// Preview stand-in for shared instances (src-tauri/src/sharing and the relay's instshare.rs). "Tech & Automation" is
// SteveMines's share with you as an editor and a couple of changes of your own; Alex_Builds has invited you to
// another one (Library page). 25 seconds after the Share tab first opens, Steve publishes an update, which the
// preview takes in at once like a launcher that's online would.
import { mockPublicSharesAdmin, setMockShareAdopter } from './mock-sharepage'
import type { Instance, SharedCustomRole, SharedDetails, SharedDiff, SharedInfo, SharedInstApi, SharedLink, SharedPerm, SharedApplied, SharedRemovedCopy, SharedSync, SharedWorld } from '@shared/types'

const ME = '8667ba71b85a4004af54457a9734eed7'
const STEVE = '1f2e3d4c5b6a49788796a5b4c3d2e1f0'
const ALEX = '2a3b4c5d6e7f40818293a4b5c6d7e8f9'
const NAMES: Record<string, string> = { [ME]: 'Puirkle', [STEVE]: 'SteveMines', [ALEX]: 'Alex_Builds' }
/** Friend codes in the preview: Alex's, typed as ALEX-CODE would be ABCD-EF23. */
const FRIEND_CODES: Record<string, string> = { ABCDEF23: ALEX }
const cleanCode = (typed: string) => typed.replace(/^[sS]-/, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
const PERMS: SharedPerm[] = ['mods', 'packs', 'configs', 'version', 'worlds', 'invite', 'kick', 'roles', 'reports', 'page', 'news']
const EDITOR: SharedPerm[] = ['mods', 'packs', 'configs', 'version', 'worlds', 'page', 'news']

const wait = <T>(v: T, ms = 200) => new Promise<T>((r) => setTimeout(() => r(v), ms))
const now = () => Math.floor(Date.now() / 1000)
const fail = (msg: string) => Promise.reject(new Error(`ResinCraft Relay: ${msg}`))

function permsOf(role: string, custom: SharedCustomRole[]): SharedPerm[] | null {
  if (role === 'owner') return PERMS
  if (role === 'editor') return EDITOR
  if (role === 'moderator') return ['invite', 'kick']
  if (role === 'viewer') return []
  return custom.find((r) => r.id === role)?.perms ?? null
}
function within(actor: string, role: string, custom: SharedCustomRole[]) {
  if (role === 'owner') return false
  if (actor === 'owner') return permsOf(role, custom) != null
  const a = permsOf(actor, custom)
  const b = permsOf(role, custom)
  return !!a && !!b && b.every((p) => a.includes(p))
}
const roleName = (role: string, custom: SharedCustomRole[]) => custom.find((r) => r.id === role)?.name ?? role

interface Copy {
  /** onLeave and removing come from the share (`linkOf`). */
  link: Omit<SharedLink, 'onLeave' | 'removing' | 'sync'>
  local: SharedDiff
  worlds: SharedWorld[]
  base: string
  files: number
}

export function mockSharedInst(getInstances: () => Instance[], addInstance: (i: Instance) => void, removeInstance: (id: string) => void = () => {}): SharedInstApi {
  const listeners = new Set<(e: { instanceId: string }) => void>()
  const changed = (instanceId: string) => listeners.forEach((f) => f({ instanceId }))
  const t0 = now()
  const custom: SharedCustomRole[] = [{ id: 'c-modhelper', name: 'Mod helper', perms: ['mods', 'packs'] }]
  const shares: Record<string, SharedDetails> = {
    tech: {
      id: 'tech',
      name: 'Tech & Automation',
      owner: STEVE,
      ownerName: 'SteveMines',
      rev: 6,
      // SteveMines removes members' copies when they leave (the Share tab's Leave says so).
      onLeave: 'remove',
      role: 'editor',
      roleName: 'editor',
      perms: EDITOR,
      roles: custom,
      members: [
        { uuid: STEVE, name: 'SteveMines', role: 'owner', roleName: 'owner', joined: t0 - 86400 * 12, online: true },
        { uuid: ME, name: 'Puirkle', role: 'editor', roleName: 'editor', joined: t0 - 86400 * 11, online: true },
        { uuid: ALEX, name: 'Alex_Builds', role: 'c-modhelper', roleName: 'Mod helper', joined: t0 - 86400 * 3, online: false }
      ],
      invites: [],
      revisions: [
        { rev: 6, by: ALEX, byName: 'Alex_Builds', at: t0 - 3600 * 5, note: 'Create 0.5.1j', added: 0, removed: 0, changed: 1, base: false },
        { rev: 5, by: STEVE, byName: 'SteveMines', at: t0 - 86400, note: 'Faster startup', added: 2, removed: 1, changed: 0, base: false },
        { rev: 4, by: ME, byName: 'Puirkle', at: t0 - 86400 * 4, note: '', added: 0, removed: 0, changed: 3, base: false },
        { rev: 3, by: STEVE, byName: 'SteveMines', at: t0 - 86400 * 9, note: 'Quilt 0.27.1', added: 0, removed: 0, changed: 0, base: true },
        { rev: 2, by: STEVE, byName: 'SteveMines', at: t0 - 86400 * 12, note: '', added: 84, removed: 0, changed: 0, base: false },
        { rev: 1, by: STEVE, byName: 'SteveMines', at: t0 - 86400 * 12, note: 'created', added: 0, removed: 0, changed: 0, base: true }
      ],
      events: [
        { at: t0 - 86400 * 3, by: STEVE, byName: 'SteveMines', kind: 'role', target: ALEX, targetName: 'Alex_Builds', detail: 'Mod helper' },
        { at: t0 - 86400 * 3 - 600, by: ALEX, byName: 'Alex_Builds', kind: 'joined', target: '', targetName: '', detail: '' },
        { at: t0 - 86400 * 3 - 900, by: STEVE, byName: 'SteveMines', kind: 'invited', target: ALEX, targetName: 'Alex_Builds', detail: 'viewer' },
        { at: t0 - 86400 * 11, by: ME, byName: 'Puirkle', kind: 'joined', target: '', targetName: '', detail: '' }
      ]
    }
  }
  // Mine, with no copy on this PC (deleted here): the Share manager downloads it again, still owned, or deletes it.
  shares['3f9c2a17d04b6e81'] = {
    id: '3f9c2a17d04b6e81',
    name: 'Cozy Farming',
    owner: ME,
    ownerName: 'Puirkle',
    rev: 4,
    role: 'owner',
    roleName: 'owner',
    perms: PERMS,
    roles: [],
    members: [
      { uuid: ME, name: 'Puirkle', role: 'owner', roleName: 'owner', joined: t0 - 86400 * 20, online: true },
      { uuid: ALEX, name: 'Alex_Builds', role: 'viewer', roleName: 'viewer', joined: t0 - 86400 * 18, online: false }
    ],
    invites: [],
    revisions: [
      { rev: 4, by: ME, byName: 'Puirkle', at: t0 - 86400 * 2, note: 'Farmer’s Delight 1.2.6', added: 0, removed: 0, changed: 1, base: false },
      { rev: 1, by: ME, byName: 'Puirkle', at: t0 - 86400 * 20, note: 'created', added: 0, removed: 0, changed: 0, base: true }
    ],
    events: []
  }
  const diffs: Record<string, Record<number, SharedDiff>> = {
    tech: {
      6: { files: [{ path: 'mods/create-1.20.1-0.5.1.j.jar', kind: 'changed', category: 'mods', title: 'Create', from: '0.5.1.f', to: '0.5.1.j' }] },
      5: {
        files: [
          { path: 'mods/modernfix-quilt-5.19.jar', kind: 'added', category: 'mods', title: 'ModernFix', to: '5.19.4' },
          { path: 'mods/ferritecore-6.0.1.jar', kind: 'added', category: 'mods', title: 'FerriteCore', to: '6.0.1' },
          { path: 'mods/lazydfu-0.1.3.jar', kind: 'removed', category: 'mods', title: 'LazyDFU', from: '0.1.3' }
        ]
      },
      4: {
        files: [
          { path: 'config/create-client.toml', kind: 'changed', category: 'configs', title: 'create-client.toml', from: '3a9f01c2', to: '77b0e1d4' },
          { path: 'config/jei/jei-client.ini', kind: 'changed', category: 'configs', title: 'jei-client.ini', from: '0c11aa9e', to: 'f00d0b1e' },
          { path: 'resourcepacks/Create Dark UI.zip', kind: 'changed', category: 'resourcepacks', title: 'Create Dark UI', from: '1.2', to: '1.3' }
        ]
      },
      3: { files: [], base: { from: '1.20.1 quilt 0.26.4', to: '1.20.1 quilt 0.27.1' } }
    }
  }
  const copies: Record<string, Copy> = {
    create: {
      link: { instanceId: 'create', share: 'tech', name: 'Tech & Automation', role: 'editor', rev: 6, pending: false, removed: false, conflicts: [] },
      local: {
        files: [
          { path: 'config/sodium-options.json', kind: 'changed', category: 'configs', title: 'sodium-options.json', from: '19be0c2a', to: 'a41f3b9d' },
          { path: 'mods/jei-1.20.1-15.20.0.106.jar', kind: 'changed', category: 'mods', title: 'Just Enough Items', from: '15.20.0.104', to: '15.20.0.106' },
          { path: 'shaderpacks/ComplementaryReimagined_r5.3.zip', kind: 'added', category: 'shaders', title: 'Complementary Reimagined', to: 'r5.3' },
          // A big modpack's configs, so the preview shows a group that starts folded.
          ...Array.from({ length: 64 }, (_, i) => ({ path: `config/pack/option-${i}.toml`, kind: 'added' as const, category: 'configs' as const, title: `option-${i}.toml`, to: (0x1f00a3c + i * 7919).toString(16) }))
        ]
      },
      worlds: [
        { name: 'Factory Island', shared: true, picked: false, changed: true },
        { name: 'Test World', shared: false, picked: false, changed: false }
      ],
      base: '1.20.1 quilt 0.27.1',
      files: 96
    }
  }
  const invites = [{ id: 'sky', name: 'Skyblock Co-op', role: 'editor', roleName: 'editor', by: ALEX, byName: 'Alex_Builds', at: t0 - 1800, mc: '1.20.1', loader: 'fabric', rev: 3 }]
  let updateTimer: ReturnType<typeof setTimeout> | null = null

  const copyOf = (id: string) => copies[id] ?? Promise.reject(new Error("This instance isn't shared."))
  const shareOf = (id: string): SharedDetails => {
    const c = copies[id]
    if (!c) throw new Error("This instance isn't shared.")
    return shares[c.link.share]
  }
  const myRole = (s: SharedDetails) => s.members.find((m) => m.uuid === ME)?.role ?? 'viewer'
  const can = (s: SharedDetails, p: SharedPerm) => !!permsOf(myRole(s), s.roles)?.includes(p)
  const log = (s: SharedDetails, kind: SharedDetails['events'][number]['kind'], target = '', detail = '') => {
    s.events.unshift({ at: now(), by: ME, byName: NAMES[ME], kind, target, targetName: NAMES[target] ?? '', detail })
  }

  /** Steve publishes the next revision a while after the Share tab opens; the copy takes it in at once. */
  let steveDone = false
  const scheduleUpdate = () => {
    if (updateTimer || steveDone) return
    updateTimer = setTimeout(() => {
      steveDone = true
      const s = shares.tech
      if (!s) return // left meanwhile
      const rev = ++s.rev
      s.revisions.unshift({ rev, by: STEVE, byName: 'SteveMines', at: now(), note: 'Added Sophisticated Backpacks', added: 2, removed: 0, changed: 1, base: false })
      diffs.tech[rev] = {
        files: [
          { path: 'mods/sophisticatedbackpacks-1.20.1-3.20.5.jar', kind: 'added', category: 'mods', title: 'Sophisticated Backpacks', to: '3.20.5' },
          { path: 'mods/sophisticatedcore-1.20.1-0.6.22.jar', kind: 'added', category: 'mods', title: 'Sophisticated Core', to: '0.6.22' },
          { path: 'config/create-common.toml', kind: 'changed', category: 'configs', title: 'create-common.toml', from: '5e2d91aa', to: '0b7c44e1' }
        ]
      }
      const c = copies.create
      if (c) {
        c.link.rev = rev
        c.files += 2
      }
      // Landed quietly: the panel says who changed what, and a notice too.
      const change = { by: 'SteveMines', paths: ['config/create-common.toml', 'mods/sophisticatedbackpacks-1.20.1-3.20.5.jar', 'mods/sophisticatedcore-1.20.1-0.6.22.jar'], count: 3, at: now() }
      setSync('create', { ...(syncs.create ?? { state: 'synced', mods: 0, packs: 0, other: 0 }), last: change })
      changed('create')
      const name = getInstances().find((i) => i.id === 'create')?.name ?? 'Create'
      appliedListeners.forEach((f) => f({ instanceId: 'create', instance: name, change, restart: 0 }))
    }, 25_000)
  }

  const info = (id: string): SharedInfo => {
    const c = copies[id]
    const s = shares[c.link.share] ?? null
    if (s) {
      s.role = myRole(s)
      s.roleName = roleName(s.role, s.roles)
      s.perms = permsOf(s.role, s.roles) ?? []
      c.link.role = s.role
    }
    const kept = c.local.files.filter((f) => !s || !can(s, PERM_OF[f.category])).map((f) => f.path)
    return { link: linkOf(c), share: s ? structuredClone(s) : null, error: null, local: structuredClone(c.local), kept, behind: !!s && s.rev > c.link.rev, remoteRev: s?.rev ?? c.link.rev, running: false, worlds: structuredClone(c.worlds), base: c.base, files: c.files }
  }

  // Live sync: a copy's own changes its role may make go to everyone a moment after the Share tab opens.
  const PERM_OF: Record<string, SharedPerm> = { mods: 'mods', resourcepacks: 'packs', shaders: 'packs', configs: 'configs', worlds: 'worlds' }
  const syncs: Record<string, SharedSync> = {}
  const syncListeners = new Set<(e: { instanceId: string; sync: SharedSync }) => void>()
  const setSync = (id: string, sync: Omit<SharedSync, 'at'>) => {
    // Like the engine's set_sync: the last change that came in, and what waits for the game, stay.
    syncs[id] = { last: syncs[id]?.last, restart: syncs[id]?.restart, ...sync, at: now() }
    syncListeners.forEach((f) => f({ instanceId: id, sync: syncs[id] }))
  }
  const liveSync = (id: string) => {
    const c = copies[id]
    const s = c && shares[c.link.share]
    if (!c || !s) return
    if (!(['mods', 'packs', 'configs', 'worlds'] as SharedPerm[]).some((p) => can(s, p))) return setSync(id, { state: 'viewer', mods: 0, packs: 0, other: 0 })
    const go = c.local.files.filter((f) => can(s, PERM_OF[f.category]))
    if (!go.length) return setSync(id, { state: 'synced', mods: 0, packs: 0, other: 0 })
    const n = (cats: string[]) => go.filter((f) => cats.includes(f.category)).length
    setSync(id, { state: 'syncing', mods: n(['mods']), packs: n(['resourcepacks', 'shaders']), other: n(['configs', 'worlds']) })
    setTimeout(() => {
      void self.publish(id, go.map((f) => f.path), can(s, 'version'), '').then(() => setSync(id, { state: 'synced', mods: 0, packs: 0, other: 0 }))
    }, 3000)
  }

  /** A copy and what's left of it: the engine's link plus the share's choice for members' copies. */
  const linkOf = (c: Copy): SharedLink => ({ ...c.link, sync: syncs[c.link.instanceId] ?? null, onLeave: shares[c.link.share]?.onLeave ?? 'keep', removing: false })
  // Copies deleted because their owner chose so (the engine moves the player's own files aside, then recycles it).
  const removed: SharedRemovedCopy[] = []
  const removedListeners = new Set<(n: SharedRemovedCopy) => void>()
  const appliedListeners = new Set<(e: SharedApplied) => void>()
  const removeCopy = (id: string, why: string) => {
    const c = copies[id]
    const inst = getInstances().find((i) => i.id === id)
    delete copies[id]
    removeInstance(id)
    const n: SharedRemovedCopy = {
      instance: inst?.name ?? c?.link.name ?? id,
      share: c?.link.name ?? '',
      why,
      at: now(),
      kept: `C:/Users/Steve/AppData/Roaming/ResinCraft Launcher/kept/${inst?.name ?? id} ${new Date().toISOString().slice(0, 10)}`,
      keptItems: ['saves/My Base', 'screenshots', 'options.txt', 'servers.dat'],
      recycled: true,
      stayed: false,
      error: null
    }
    removed.push(n)
    setTimeout(() => removedListeners.forEach((f) => f(n)), 300)
  }

  const self: SharedInstApi = {
    list: () => wait({ me: ME, shares: Object.values(shares).map((s) => ({ id: s.id, name: s.name, owner: s.owner, ownerName: s.ownerName, rev: s.rev, mc: '1.20.1', loader: s.id === 'tech' ? 'quilt' : 'fabric', role: myRole(s), roleName: roleName(myRole(s), s.roles), perms: permsOf(myRole(s), s.roles) ?? [], members: s.members.length, created: s.revisions.at(-1)?.at, updated: s.revisions[0]?.at, onLeave: s.onLeave ?? 'keep' })), invites: structuredClone(invites), links: Object.values(copies).map(linkOf) }),
    links: () => wait(Object.values(copies).map(linkOf), 50),
    async info(id) {
      await copyOf(id)
      if (id === 'create') scheduleUpdate()
      if (!syncs[id]) setTimeout(() => liveSync(id), 800)
      return wait(info(id), 300)
    },
    async create(id, name) {
      const inst = getInstances().find((i) => i.id === id)
      if (!inst) return fail('there is no such instance')
      const sid = `s-${id}`
      const label = name?.trim() || inst.name
      shares[sid] = {
        id: sid,
        name: label,
        owner: ME,
        ownerName: NAMES[ME],
        rev: 2,
        role: 'owner',
        roleName: 'owner',
        perms: PERMS,
        roles: [],
        members: [{ uuid: ME, name: NAMES[ME], role: 'owner', roleName: 'owner', joined: now(), online: true }],
        invites: [],
        revisions: [
          { rev: 2, by: ME, byName: NAMES[ME], at: now(), note: '', added: 41, removed: 0, changed: 0, base: false },
          { rev: 1, by: ME, byName: NAMES[ME], at: now(), note: 'created', added: 0, removed: 0, changed: 0, base: true }
        ],
        events: []
      }
      diffs[sid] = { 2: { files: [{ path: 'mods/sodium.jar', kind: 'added', category: 'mods', title: 'Sodium', to: '0.6.5' }] } }
      copies[id] = { link: { instanceId: id, share: sid, name: label, role: 'owner', rev: 2, pending: false, removed: false, conflicts: [] }, local: { files: [] }, worlds: [{ name: 'New World', shared: false, picked: false, changed: false }], base: `${inst.mcVersion} ${inst.loader} ${inst.loaderVersion ?? ''}`.trim(), files: 41 }
      changed(id)
      return wait(linkOf(copies[id]), 1200)
    },
    async respond(shareId, accept) {
      const i = invites.findIndex((x) => x.id === shareId)
      if (i < 0) return fail('that invite is gone')
      const inv = invites.splice(i, 1)[0]
      if (!accept) return wait(null)
      const inst: Instance = { id: `sky-${Date.now().toString(36)}`, name: inv.name, mcVersion: inv.mc, loader: 'fabric', loaderVersion: '0.16.10', color: '#a78bfa', createdAt: Date.now(), playtime: 0 } as Instance
      addInstance(inst)
      shares[inv.id] = {
        id: inv.id,
        name: inv.name,
        owner: ALEX,
        ownerName: 'Alex_Builds',
        rev: inv.rev,
        role: inv.role,
        roleName: inv.roleName,
        perms: [],
        roles: [],
        members: [
          { uuid: ALEX, name: 'Alex_Builds', role: 'owner', roleName: 'owner', joined: now() - 86400 * 2, online: true },
          { uuid: ME, name: NAMES[ME], role: inv.role, roleName: inv.roleName, joined: now(), online: true }
        ],
        invites: [],
        revisions: [
          { rev: 3, by: ALEX, byName: 'Alex_Builds', at: now() - 7200, note: 'Island generator', added: 3, removed: 0, changed: 2, base: false },
          { rev: 2, by: ALEX, byName: 'Alex_Builds', at: now() - 86400 * 2, note: '', added: 27, removed: 0, changed: 0, base: false },
          { rev: 1, by: ALEX, byName: 'Alex_Builds', at: now() - 86400 * 2, note: 'created', added: 0, removed: 0, changed: 0, base: true }
        ],
        events: [{ at: now(), by: ME, byName: NAMES[ME], kind: 'joined', target: '', targetName: '', detail: '' }]
      }
      copies[inst.id] = { link: { instanceId: inst.id, share: inv.id, name: inv.name, role: inv.role, rev: inv.rev, pending: false, removed: false, conflicts: [] }, local: { files: [] }, worlds: [{ name: 'Skyblock', shared: true, picked: false, changed: false }], base: '1.20.1 fabric 0.16.10', files: 30 }
      return wait(inst, 1500)
    },
    async publish(id, paths, withVersion, note) {
      const c = await copyOf(id)
      const s = shareOf(id)
      if (s.rev > c.link.rev) return fail('the shared instance changed since you last updated; update first')
      const picked = c.local.files.filter((f) => paths.includes(f.path))
      const PERM: Record<string, SharedPerm> = { mods: 'mods', resourcepacks: 'packs', shaders: 'packs', configs: 'configs', worlds: 'worlds' }
      const denied = picked.find((f) => !can(s, PERM[f.category]))
      if (denied) return fail(`your role can't change ${PERM[denied.category]}`)
      const sent: SharedDiff = { files: picked, base: withVersion ? c.local.base : undefined }
      s.rev += 1
      s.revisions.unshift({ rev: s.rev, by: ME, byName: NAMES[ME], at: now(), note: note.trim(), added: picked.filter((f) => f.kind === 'added').length, removed: picked.filter((f) => f.kind === 'removed').length, changed: picked.filter((f) => f.kind === 'changed').length, base: !!sent.base })
      ;(diffs[s.id] ??= {})[s.rev] = sent
      c.local = { files: c.local.files.filter((f) => !paths.includes(f.path)), base: withVersion ? undefined : c.local.base }
      c.link.rev = s.rev
      c.link.conflicts = []
      c.files += sent.files.filter((f) => f.kind === 'added').length - sent.files.filter((f) => f.kind === 'removed').length
      for (const w of c.worlds) if (w.picked) Object.assign(w, { shared: true, picked: false, changed: false })
      changed(id)
      return wait({ rev: s.rev, changes: sent }, 900)
    },
    async pull(id) {
      const c = await copyOf(id)
      const s = shareOf(id)
      const changes = diffs[s.id]?.[s.rev] ?? { files: [] }
      c.link.rev = s.rev
      c.link.pending = false
      changed(id)
      return wait({ rev: s.rev, changes, conflicts: [], localOnly: c.local.files.map((f) => f.path), deferred: false }, 800)
    },
    async reset(id, paths) {
      const c = await copyOf(id)
      c.local = { files: paths ? c.local.files.filter((f) => !paths.includes(f.path)) : [], base: paths ? c.local.base : undefined }
      changed(id)
      return wait({ rev: c.link.rev, changes: { files: [] }, conflicts: [], localOnly: [], deferred: false }, 600)
    },
    async revision(id, rev) {
      const s = shareOf(id)
      return wait(diffs[s.id]?.[rev] ?? { files: [] }, 300)
    },
    async syncNow(id) {
      liveSync(id)
      return wait(undefined)
    },
    syncChanged(cb) {
      syncListeners.add(cb)
      return () => syncListeners.delete(cb)
    },
    async pickWorld(id, world, on) {
      const c = await copyOf(id)
      const w = c.worlds.find((x) => x.name === world)
      if (w) {
        w.picked = on
        const path = `saves/${world}`
        c.local.files = c.local.files.filter((f) => f.path !== path)
        if (on) c.local.files.push({ path, kind: w.shared ? 'changed' : 'added', category: 'worlds', title: world, from: w.shared ? '9c1f20aa' : undefined, to: 'e3b0c442' })
      }
      changed(id)
      if (on) setTimeout(() => liveSync(id), 300)
      return wait(undefined, 100)
    },
    async invite(id, who, role) {
      const s = shareOf(id)
      const me = myRole(s)
      if (!can(s, 'invite')) return fail("your role can't invite players")
      if (!within(me, role, s.roles)) return fail("you can't give a role with more than yours")
      const uuid = Object.keys(NAMES).find((u) => u === who || NAMES[u].toLowerCase() === who.toLowerCase()) ?? FRIEND_CODES[cleanCode(who)]
      if (!uuid) return fail("there's no player by that name or friend code here")
      if (uuid === ME) return fail("that's you")
      if (s.members.some((m) => m.uuid === uuid)) return fail("they're already in it")
      s.invites.push({ uuid, name: NAMES[uuid], role, roleName: roleName(role, s.roles), by: ME, at: now() })
      log(s, 'invited', uuid, roleName(role, s.roles))
      changed(id)
      return wait({ ok: true })
    },
    async shareCode(id, on, role = 'viewer', reset = false) {
      const s = shareOf(id)
      if (!can(s, 'invite')) return fail("your role can't invite players")
      if (!on) {
        s.code = null
        log(s, 'code', '', 'off')
        changed(id)
        return wait({ code: null })
      }
      if (!within(myRole(s), role, s.roles)) return fail("you can't give a role with more than yours")
      if (!s.code || reset) {
        const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
        const pick = () => Array.from({ length: 4 }, () => abc[Math.floor(Math.random() * abc.length)]).join('')
        s.code = `S-${pick()}-${pick()}`
      }
      s.codeRole = role
      s.codeRoleName = roleName(role, s.roles)
      log(s, 'code', '', roleName(role, s.roles))
      changed(id)
      return wait({ code: s.code, role, roleName: s.codeRoleName })
    },
    async joinCode(code) {
      const typed = cleanCode(code)
      if (typed.length !== 8) return fail('a share code looks like S-ABCD-EF23')
      const s = Object.values(shares).find((x) => x.code && cleanCode(x.code) === typed)
      if (!s) return fail('no shared instance has that code (it may have been changed)')
      const here = Object.values(copies).find((c) => c.link.share === s.id)
      const inst = here && getInstances().find((i) => i.id === here.link.instanceId)
      if (inst) return wait(inst)
      return fail('in the preview, a share code only finds shares this PC already has')
    },
    async uninvite(id, uuid) {
      const s = shareOf(id)
      s.invites = s.invites.filter((i) => i.uuid !== uuid)
      changed(id)
      return wait({ ok: true })
    },
    async kick(id, uuid) {
      const s = shareOf(id)
      const target = s.members.find((m) => m.uuid === uuid)
      if (!target || target.role === 'owner' || !can(s, 'kick') || !within(myRole(s), target.role, s.roles)) return fail("you can't remove that player")
      s.members = s.members.filter((m) => m.uuid !== uuid)
      log(s, 'kicked', uuid)
      changed(id)
      return wait({ ok: true })
    },
    async setRole(id, uuid, role) {
      const s = shareOf(id)
      const target = s.members.find((m) => m.uuid === uuid)
      const me = myRole(s)
      if (!target || target.role === 'owner' || !can(s, 'roles') || !within(me, target.role, s.roles) || !within(me, role, s.roles)) return fail("you can't give a role with more than yours")
      target.role = role
      target.roleName = roleName(role, s.roles)
      log(s, 'role', uuid, target.roleName)
      changed(id)
      return wait({ ok: true })
    },
    async saveRoles(id, roles) {
      const s = shareOf(id)
      if (!can(s, 'roles')) return fail("your role can't change roles")
      const gone = s.roles.filter((r) => !roles.some((n) => n.id === r.id)).map((r) => r.id)
      s.roles = roles
      for (const m of s.members) if (gone.includes(m.role)) Object.assign(m, { role: 'viewer', roleName: 'viewer' })
      for (const m of s.members) m.roleName = roleName(m.role, roles)
      log(s, 'roles', '', roles.map((r) => r.name).join(', '))
      changed(id)
      return wait({ ok: true })
    },
    async transfer(id, uuid) {
      const s = shareOf(id)
      if (myRole(s) !== 'owner') return fail('only the owner hands the share over')
      for (const m of s.members) {
        if (m.uuid === ME) Object.assign(m, { role: 'editor', roleName: 'editor' })
        if (m.uuid === uuid) Object.assign(m, { role: 'owner', roleName: 'owner' })
      }
      s.owner = uuid
      s.ownerName = NAMES[uuid] ?? '?'
      log(s, 'transferred', uuid)
      changed(id)
      return wait({ ok: true })
    },
    async rename(id, name) {
      const s = shareOf(id)
      s.name = name
      copies[id].link.name = name
      log(s, 'renamed', '', name)
      changed(id)
      return wait({ ok: true })
    },
    async leave(id) {
      const s = shareOf(id)
      s.members = s.members.filter((m) => m.uuid !== ME)
      delete shares[s.id]
      if (s.onLeave === 'remove') removeCopy(id, 'left')
      else delete copies[id]
      changed(id)
      return wait(undefined, 600)
    },
    async setOnLeave(id, value) {
      const s = shareOf(id)
      if (myRole(s) !== 'owner') return fail("only the owner changes what happens to members' copies")
      s.onLeave = value
      log(s, 'settings', '', `onLeave=${value}`)
      changed(id)
      return wait({ ok: true, onLeave: value })
    },
    removedCopies: async () => wait(removed.splice(0)),
    copyRemoved(cb) {
      removedListeners.add(cb)
      return () => removedListeners.delete(cb)
    },
    openKept: () => wait(undefined),
    changesApplied(cb) {
      appliedListeners.add(cb)
      return () => appliedListeners.delete(cb)
    },
    async delete(id) {
      const s = shareOf(id)
      delete shares[s.id]
      delete copies[id]
      changed(id)
      return wait(undefined)
    },
    async unlink(id) {
      delete copies[id]
      changed(id)
      return wait(undefined)
    },
    async download(shareId) {
      const s = shares[shareId]
      if (!s) return fail("there's no such shared instance")
      const here = Object.values(copies).find((c) => c.link.share === shareId && !c.link.removed)
      const had = here && getInstances().find((i) => i.id === here.link.instanceId)
      if (had) return wait(had)
      const inst: Instance = { id: `${shareId.slice(0, 6)}-${Date.now().toString(36)}`, name: s.name, mcVersion: '1.20.1', loader: 'fabric', loaderVersion: '0.16.10', color: '#86efac', createdAt: Date.now(), playtime: 0 } as Instance
      addInstance(inst)
      const role = myRole(s)
      copies[inst.id] = { link: { instanceId: inst.id, share: shareId, name: s.name, role, rev: s.rev, pending: false, removed: false, conflicts: [] }, local: { files: [] }, worlds: [], base: '1.20.1 fabric 0.16.10', files: 52 }
      changed(inst.id)
      return wait(inst, 1500)
    },
    async relink(id, shareId) {
      const s = shares[shareId]
      if (!s) return fail("there's no such shared instance")
      if (copies[id] && !copies[id].link.removed) return fail('This instance is already shared.')
      if (Object.values(copies).some((c) => c.link.share === shareId && c.link.instanceId !== id)) return fail('This shared instance is already on this PC as another instance.')
      copies[id] = { link: { instanceId: id, share: shareId, name: s.name, role: myRole(s), rev: s.rev, pending: false, removed: false, conflicts: ['config/farmersdelight-client.toml'] }, local: { files: [] }, worlds: [], base: '1.20.1 fabric 0.16.10', files: 52 }
      changed(id)
      return wait(linkOf(copies[id]), 1200)
    },
    async deleteShare(shareId) {
      const s = shares[shareId]
      if (!s) return fail("there's no such shared instance")
      if (s.owner !== ME) return fail('only the owner deletes the share')
      delete shares[shareId]
      for (const [id, c] of Object.entries(copies)) {
        if (c.link.share === shareId) {
          delete copies[id]
          changed(id)
        }
      }
      return wait(undefined, 600)
    },
    async leaveShare(shareId) {
      const s = shares[shareId]
      if (!s) return fail("there's no such shared instance")
      if (myRole(s) === 'owner') return fail('hand the share over or delete it first')
      delete shares[shareId]
      for (const [id, c] of Object.entries(copies)) {
        if (c.link.share === shareId) {
          if (s.onLeave === 'remove') removeCopy(id, 'left')
          else delete copies[id]
          changed(id)
        }
      }
      return wait(undefined, 600)
    },
    openConflicts: () => wait(undefined),
    onRelay: () => wait([]),
    changed(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    }
  }
  // Joining a public instance (mock-sharepage.ts) adds a copy here, like a download.
  setMockShareAdopter(async (sid, name, role, mc, loader) => {
    shares[sid] ??= { id: sid, name, owner: STEVE, ownerName: '', rev: 3, role, roleName: role, perms: permsOf(role, []) ?? [], roles: [], members: [{ uuid: ME, name: NAMES[ME], role, roleName: role, joined: now(), online: true }], invites: [], revisions: [{ rev: 3, by: STEVE, byName: '', at: now() - 3600, note: '', added: 40, removed: 0, changed: 0, base: false }], events: [] }
    const inst: Instance = { id: `${sid.slice(0, 8)}-${Date.now().toString(36)}`, name, mcVersion: mc, loader, loaderVersion: '', color: '#93c5fd', createdAt: Date.now(), playtime: 0 } as Instance
    addInstance(inst)
    copies[inst.id] = { link: { instanceId: inst.id, share: sid, name, role, rev: 3, pending: false, removed: false, conflicts: [] }, local: { files: [] }, worlds: [], base: `${mc} ${loader}`, files: 40 }
    changed(inst.id)
    return wait(inst, 1500)
  })
  return self
}

/** Admin → Shared instances (`/api/shares…` over adminCall), as the relay's instshare.rs answers. */
const ADMIN_SHARES = [
  { id: 'a41c09e7b2d35f86', name: 'Tech & Automation', owner: STEVE, ownerName: 'SteveMines', rev: 7, members: 3, blobs: 14, bytes: 48_211_903, created: Math.floor(Date.now() / 1000) - 86400 * 12, updated: Math.floor(Date.now() / 1000) - 3600 * 5, code: true, onLeave: 'remove' },
  { id: '3f9c2a17d04b6e81', name: 'Cozy Farming', owner: ME, ownerName: 'Puirkle', rev: 4, members: 2, blobs: 3, bytes: 6_402_118, created: Math.floor(Date.now() / 1000) - 86400 * 20, updated: Math.floor(Date.now() / 1000) - 86400 * 2, code: false, onLeave: 'keep' },
  { id: '78c14f82992f6a69', name: '1.20.1', owner: ALEX, ownerName: 'Alex_Builds', rev: 1, members: 2, blobs: 0, bytes: 0, created: Math.floor(Date.now() / 1000) - 3600, updated: Math.floor(Date.now() / 1000) - 3600, code: false, onLeave: 'keep' }
]
export function mockSharesAdmin(method: string, path: string, b: Record<string, unknown>): unknown {
  if (path === '/api/shares/public' || path.startsWith('/api/shares/public/')) return mockPublicSharesAdmin(method, path, b)
  if (method === 'POST' && path === '/api/shares/delete') {
    const i = ADMIN_SHARES.findIndex((s) => s.id === b.id)
    if (i < 0) throw new Error("The relay refused: there's no such shared instance")
    ADMIN_SHARES.splice(i, 1)
    return { ok: true }
  }
  const sorted = [...ADMIN_SHARES].sort((a, b) => b.bytes - a.bytes)
  return {
    shares: sorted,
    totals: { shares: sorted.length, blobs: sorted.reduce((n, s) => n + s.blobs, 0), bytes: sorted.reduce((n, s) => n + s.bytes, 0) },
    caps: { shareBytes: 4 * 1024 ** 3, fileBytes: 500 * 1024 ** 2 },
    cache: { on: true, bytes: 734_003_200, files: 1612, capBytes: 20 * 1024 ** 3, hits: 48_211, misses: 1630, hitRate: 0.967, servedBytes: 91_226_112_000 }
  }
}
