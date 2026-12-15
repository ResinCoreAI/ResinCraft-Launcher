// Preview stand-in for crash reports to an owner, locked files and the tray (sharing/ownerreports.rs, sharing/locks.rs,
// tray.rs and the relay's instshare/reports.rs). Any share or pack server you own has two reports from friends; the
// "Tech & Automation" share (SteveMines's) takes the reports you send, and SteveMines answers one a little later.
import type { CrashReportBody, OwnerReportsApi, ReportFull, ReportNotice, ReportRow, ShareLockFile, ShareLocksApi, SharedOnly, SharedLink, TrayApi } from '@shared/types'

const ME = '8667ba71b85a4004af54457a9734eed7'
const STEVE = '1f2e3d4c5b6a49788796a5b4c3d2e1f0'
const ALEX = '2a3b4c5d6e7f40818293a4b5c6d7e8f9'
const now = () => Math.floor(Date.now() / 1000)
const wait = <T>(v: T, ms = 200) => new Promise<T>((r) => setTimeout(() => r(v), ms))

const LOG = `[12:01:04] [main/INFO]: Loading Minecraft 1.21.1 with Fabric Loader 0.16.9
[12:01:05] [main/INFO]: Setting user: <player>
[12:01:09] [Render thread/INFO]: Backend library: LWJGL version 3.3.3
[12:02:41] [Render thread/ERROR]: Reported exception thrown!
java.lang.NullPointerException: Cannot invoke "net.minecraft.class_1937.method_8320()" because "world" is null
\tat create.mixin.ContraptionRenderer.render(ContraptionRenderer.java:88)`
const CRASH = `---- Minecraft Crash Report ----
// Who set us up the TNT?

Time: 2026-12-15 12:02:41
Description: Rendering entity in world

java.lang.NullPointerException: Cannot invoke "net.minecraft.class_1937.method_8320()" because "world" is null
\tat create.mixin.ContraptionRenderer.render(ContraptionRenderer.java:88)

-- System Details --
\tMinecraft Version: 1.21.1
\tOperating System: Windows 11 (amd64) version 10.0
\tJava Version: 21.0.5, Eclipse Adoptium
\tMemory: 1288490188 bytes (1228 MiB) / 4294967296 bytes (4096 MiB) up to 4294967296 bytes (4096 MiB)
\tLaunched Version: fabric-loader-0.16.9-1.21.1
\tUser folder: C:\\Users\\<user>\\AppData\\Roaming\\ResinCraft`

function body(note = ''): CrashReportBody {
  return {
    kind: 'crash',
    instance: 'Tech & Automation',
    mc: '1.21.1',
    loader: 'fabric',
    loaderVersion: '0.16.9',
    java: '21.0.5, Eclipse Adoptium',
    os: 'Windows 11 (amd64)',
    ramMb: 32768,
    gameMb: 4096,
    mods: [
      { file: 'create-fabric-0.6.0.jar', name: 'Create', version: '0.6.0', enabled: true },
      { file: 'fabric-api-0.110.0.jar', name: 'Fabric API', version: '0.110.0', enabled: true },
      { file: 'sodium-fabric-0.6.5.jar', name: 'Sodium', version: '0.6.5', enabled: true },
      { file: 'iris-1.8.1.jar.disabled', name: 'iris-1.8.1', version: '', enabled: false }
    ],
    findings: [{ title: 'Create crashed while drawing a contraption', detail: 'Its renderer ran before the world was loaded.' }],
    crash: CRASH,
    crashFile: 'crash-2026-12-15_12.02.41-client.txt',
    log: LOG,
    note
  }
}

interface Kept {
  row: ReportRow
  full: CrashReportBody
  thread: ReportFull['thread']
}

export function mockOwnerReports(links: () => Promise<SharedLink[]>): { ownerReports: OwnerReportsApi; shareLocks: ShareLocksApi; tray: TrayApi } {
  let next = 1
  const kept: Kept[] = []
  const notices: ReportNotice[] = []
  const seeded = new Set<string>()
  const row = (kind: 'share' | 'listing', target: string, by: string, byName: string, at: number, b: CrashReportBody): Kept => ({
    row: { id: next++, kind, target, targetName: kind === 'share' ? 'My shared pack' : 'My server', by, byName, at, updated: at, status: 'open', title: `${b.instance}: ${b.findings[0]?.title ?? ''}`, summary: { kind: b.kind, instance: b.instance, mc: b.mc, loader: b.loader, loaderVersion: b.loaderVersion, java: b.java, os: b.os, ramMb: b.ramMb, gameMb: b.gameMb, mods: b.mods.length, finding: b.findings[0]?.title ?? '', hasNote: !!b.note }, replies: 0 },
    full: b,
    thread: []
  })
  const seed = (kind: 'share' | 'listing', target: string) => {
    const k = `${kind}:${target}`
    if (seeded.has(k)) return
    seeded.add(k)
    const a = row(kind, target, ALEX, 'Alex_Builds', now() - 3600 * 5, body('It happened when I got on the train.'))
    const s = row(kind, target, STEVE, 'SteveMines', now() - 86400 * 3, { ...body(), findings: [{ title: 'Not enough memory for the game', detail: '' }] })
    s.row.status = 'solved'
    s.thread.push({ by: ME, byName: 'Puirkle', at: now() - 86400 * 2, text: 'Give it 6 GB in the instance settings.' })
    s.row.replies = 1
    kept.push(a, s)
    notices.unshift({ id: next++, kind: 'report', report: a.row.id, at: a.row.at, read: false, targetKind: kind, target, targetName: a.row.targetName, title: a.row.title, status: 'open', by: ALEX, byName: 'Alex_Builds' })
  }
  // A crash you sent to SteveMines last week, and his answer (the Inbox shows it).
  {
    const mine = row('share', 'tech', ME, 'Puirkle', now() - 86400 * 6, { ...body('Right after joining.'), findings: [{ title: 'Sodium and Iris versions don’t match', detail: '' }] })
    mine.row.targetName = 'Tech & Automation'
    mine.row.status = 'solved'
    mine.thread.push({ by: STEVE, byName: 'SteveMines', at: now() - 86400 * 5, text: 'Fixed in the pack, update and it starts again.' })
    mine.row.replies = 1
    kept.push(mine)
    notices.push({ id: next++, kind: 'reply', report: mine.row.id, at: now() - 86400 * 5, read: false, targetKind: 'share', target: 'tech', targetName: 'Tech & Automation', title: mine.row.title, status: 'solved', by: ME, byName: 'Puirkle', fromName: 'SteveMines', text: 'Fixed in the pack, update and it starts again.' })
  }
  const linkOf = async (id: string) => (await links()).find((l) => l.instanceId === id)
  const fail = (m: string) => Promise.reject(new Error(`ResinCraft Relay: ${m}`))
  const unread = () => notices.filter((n) => !n.read).length
  const noticeList = () => ({ notices: notices.map((n) => ({ ...n, status: kept.find((k) => k.row.id === n.report)?.row.status ?? n.status })), unread: unread() })

  const ownerReports: OwnerReportsApi = {
    target: async (instanceId) => {
      const l = await linkOf(instanceId)
      if (!l || l.removed) return null
      if (l.role === 'owner') return { ok: true, kind: 'share', id: l.share, name: l.name, ownerName: 'Puirkle', mine: true }
      return { ok: true, kind: 'share', id: l.share, name: l.name, ownerName: 'SteveMines', mine: false, maxBytes: 384 * 1024 }
    },
    preview: (_id, _findings, _crash, note) => wait(body(note), 400),
    send: async (instanceId, _findings, _crash, note) => {
      const l = await linkOf(instanceId)
      if (!l) return fail("there's no such share")
      const k = row('share', l.share, ME, 'Puirkle', now(), body(note))
      k.row.targetName = l.name
      kept.push(k)
      // SteveMines answers in a bit (the Inbox shows it).
      setTimeout(() => {
        k.thread.push({ by: STEVE, byName: 'SteveMines', at: now(), text: 'Thanks! Update Create to 0.6.1, it fixes that one.' })
        k.row.replies = 1
        notices.unshift({ id: next++, kind: 'reply', report: k.row.id, at: now(), read: false, targetKind: 'share', target: l.share, targetName: l.name, title: k.row.title, status: 'open', by: ME, byName: 'Puirkle', fromName: 'SteveMines', text: 'Thanks! Update Create to 0.6.1, it fixes that one.' })
      }, 20_000)
      return wait({ ok: true, id: k.row.id, to: 'SteveMines' }, 500)
    },
    call: async <T>(method: 'GET' | 'POST', path: string, b?: unknown): Promise<T> => {
      const url = new URL(path, 'http://relay')
      const p = url.pathname.replace('/api/chat/shares/reports', '')
      const input = (b ?? {}) as { report?: number; text?: string; status?: 'open' | 'solved' }
      const id = input.report ?? Number(url.searchParams.get('report'))
      const k = kept.find((x) => x.row.id === id)
      const out = (v: unknown) => wait(v as T, 150)
      if (method === 'GET' && p === '') {
        const kind = url.searchParams.has('share') ? 'share' : 'listing'
        const target = url.searchParams.get(kind) ?? ''
        seed(kind, target)
        const list = kept.filter((x) => x.row.kind === kind && x.row.target === target && x.row.by !== ME).map((x) => x.row)
        return out({ reports: list, open: list.filter((r) => r.status === 'open').length })
      }
      if (method === 'GET' && p === '/target') return out({ ok: true, kind: 'listing', id: url.searchParams.get('listing'), name: 'My server', ownerName: 'Puirkle', mine: true })
      if (method === 'GET' && p === '/notices') return out(noticeList())
      if (method === 'POST' && p === '/notices/read') {
        notices.forEach((n) => n.report === id && (n.read = true))
        return out(noticeList())
      }
      if (!k) return fail("there's no such report") as Promise<T>
      const manage = k.row.by !== ME
      if (p === '/get') return out({ ...k.row, report: k.full, thread: k.thread, canManage: manage } satisfies ReportFull)
      if (!manage) return fail("your role doesn't read crash reports") as Promise<T>
      if (p === '/status') k.row.status = input.status ?? 'open'
      if (p === '/reply') {
        k.thread.push({ by: ME, byName: 'Puirkle', at: now(), text: input.text ?? '' })
        k.row.replies = k.thread.length
      }
      if (p === '/delete') kept.splice(kept.indexOf(k), 1)
      return out({ ok: true })
    }
  }

  // Locked files: the admin tools only for the Mod helpers and Alex.
  const locks: Record<string, SharedOnly> = {
    'mods/admin-tools-2.1.jar': { roles: [{ id: 'c-modhelper', name: 'Mod helper' }], members: [{ uuid: ALEX, name: 'Alex_Builds' }] }
  }
  const files = (): ShareLockFile[] =>
    [
      ['mods/create-fabric-0.6.0.jar', 'Create', 'mods'],
      ['mods/sodium-fabric-0.6.5.jar', 'Sodium', 'mods'],
      ['mods/admin-tools-2.1.jar', 'Admin Tools', 'mods'],
      ['resourcepacks/Stay True.zip', 'Stay True', 'resourcepacks'],
      ['shaderpacks/ComplementaryReimagined.zip', 'Complementary Reimagined', 'shaders'],
      ['config/create-server.toml', null, 'configs']
    ].map(([path, title, category]) => ({ path: path!, title, category: category!, perm: category === 'configs' ? 'configs' : category === 'mods' ? 'mods' : 'packs', only: locks[path!] ?? null }))
  const shareLocks: ShareLocksApi = {
    list: async (instanceId) => {
      const l = await linkOf(instanceId)
      const role = l?.role ?? 'viewer'
      return wait({
        files: files(),
        role,
        perms: role === 'owner' ? ['mods', 'packs', 'configs', 'version', 'worlds', 'invite', 'kick', 'roles', 'reports'] : role === 'editor' ? ['mods', 'packs', 'configs', 'version', 'worlds'] : [],
        roles: [{ id: 'c-modhelper', name: 'Mod helper', perms: ['mods', 'packs'] }],
        members: [
          { uuid: STEVE, name: 'SteveMines', role: role === 'owner' ? 'editor' : 'owner' },
          { uuid: ME, name: 'Puirkle', role },
          { uuid: ALEX, name: 'Alex_Builds', role: 'c-modhelper' }
        ],
        me: ME
      })
    },
    set: async (_id, path, roles, members) => {
      const names: Record<string, string> = { editor: 'editor', moderator: 'moderator', viewer: 'viewer', 'c-modhelper': 'Mod helper' }
      const people: Record<string, string> = { [STEVE]: 'SteveMines', [ME]: 'Puirkle', [ALEX]: 'Alex_Builds' }
      if (!roles.length && !members.length) delete locks[path]
      else locks[path] = { roles: roles.map((id) => ({ id, name: names[id] ?? id })), members: members.map((uuid) => ({ uuid, name: people[uuid] ?? uuid })) }
      return wait({ ok: true })
    }
  }

  const tray: TrayApi = { show: async () => undefined, onPlay: () => () => {} }
  return { ownerReports, shareLocks, tray }
}
