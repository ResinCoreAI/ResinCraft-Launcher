// Crash reports to an owner, locked files of a shared instance, and the tray's recent games
// (src-tauri/src/sharing/ownerreports.rs, sharing/locks.rs, tray.rs; the relay's instshare/reports.rs and locks.rs).

/** Who gets a locked file besides the owner. */
export interface SharedOnly {
  roles: { id: string; name: string }[]
  members: { uuid: string; name: string }[]
}

/** One file of a shared copy, as the Locks card lists it. */
export interface ShareLockFile {
  path: string
  title?: string | null
  category: string
  /** The permission that changes it ("mods", "packs", "configs"). */
  perm: string
  only?: SharedOnly | null
}

export interface ShareLockList {
  files: ShareLockFile[]
  role: string
  perms: string[]
  roles: { id: string; name: string; perms: string[] }[]
  members: { uuid: string; name?: string; role: string; roleName?: string }[]
  me: string
}

export interface ShareLocksApi {
  list(instanceId: string): Promise<ShareLockList>
  /** Who gets `path` besides the owner; both empty: everyone again. */
  set(instanceId: string, path: string, roles: string[], members: string[]): Promise<unknown>
}

/** Where an instance's crash reports go: `ok` false with `why` when they can't. */
export interface ReportTarget {
  ok: boolean
  why?: string
  kind: 'share' | 'listing'
  id: string
  name?: string
  ownerName?: string
  /** This account owns it: there's no one to send to. */
  mine?: boolean
  maxBytes?: number
}

export interface ReportFinding {
  title: string
  detail: string
}

export interface ReportMod {
  file: string
  name: string
  version: string
  enabled: boolean
}

/** A report as it's sent (masked and trimmed on this PC first). */
export interface CrashReportBody {
  kind: 'crash' | 'exit'
  instance: string
  mc: string
  loader: string
  loaderVersion: string
  java: string
  os: string
  ramMb: number
  gameMb: number
  mods: ReportMod[]
  findings: ReportFinding[]
  crash: string
  crashFile: string
  log: string
  note: string
}

export interface ReportSummary {
  kind: 'crash' | 'exit'
  instance: string
  mc: string
  loader: string
  loaderVersion: string
  java: string
  os: string
  ramMb: number | null
  gameMb: number | null
  mods: number
  finding: string
  hasNote: boolean
}

export interface ReportRow {
  id: number
  kind: 'share' | 'listing'
  target: string
  targetName: string
  by: string
  byName: string
  at: number
  updated: number
  status: 'open' | 'solved'
  title: string
  summary: ReportSummary
  replies: number
}

export interface ReportFull extends ReportRow {
  report: CrashReportBody
  thread: { by: string; byName: string; at: number; text: string }[]
  /** The owner or a role with "reports": may answer, mark solved and delete. */
  canManage: boolean
}

export interface ReportNotice {
  id: number
  kind: 'report' | 'reply'
  report: number
  at: number
  read: boolean
  targetKind: 'share' | 'listing'
  target: string
  targetName: string
  title: string
  status: 'open' | 'solved'
  by: string
  byName: string
  /** A reply: who answered and what (the start of it). */
  fromName?: string
  text?: string
}

export interface OwnerReportsApi {
  /** Null: the instance isn't shared and isn't a server's pack. */
  target(instanceId: string): Promise<ReportTarget | null>
  /** What will be sent, masked and trimmed, for the window to show first. */
  preview(instanceId: string, findings: ReportFinding[], crashReport: string | null, note: string): Promise<CrashReportBody>
  send(instanceId: string, findings: ReportFinding[], crashReport: string | null, note: string): Promise<{ ok: boolean; id: number; already?: boolean; to?: string }>
  /** The relay's report routes (`/api/chat/shares/reports…`): the list, one report, answers, notices. */
  call<T = unknown>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T>
}

export interface TrayApi {
  /** Brings the window forward (a start from the tray has something to ask). */
  show(): Promise<void>
  /** The tray menu started an instance: the window's Play does it. */
  onPlay(cb: (e: { id: string }) => void): () => void
}
