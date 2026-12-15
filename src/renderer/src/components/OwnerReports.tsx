// Crash reports to an owner (the crash window's "Send to …", the share page's and the pack server's Reports, the
// Inbox's notices), locked files of a shared instance (the share page's Locked files), and starts from the tray menu.
// The engine side is src-tauri/src/sharing/ownerreports.rs, sharing/locks.rs and tray.rs; the relay keeps the reports.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Bug, Check, ChevronDown, ChevronRight, Copy, Loader2, Lock, LockOpen, Pencil, RotateCcw, Send, ShieldCheck, Trash2 } from 'lucide-react'
import type { CrashReportBody, Instance, ReportFinding, ReportFull, ReportNotice, ReportRow, ReportTarget, ShareLockFile, ShareLockList, SharedOnly } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'
import { timeAgo } from '../util'
import { setReportUnread } from '../inboxState'
import { ConfirmModal, Modal, Segmented, useCopy } from './ui'
import PlayerHead from './PlayerHead'
import '../ownerreports.css'

const msg = (e: unknown) => (e as Error)?.message ?? String(e)
const call = <T,>(method: 'GET' | 'POST', path: string, body?: unknown) => api.ownerReports.call<T>(method, path, body)
const q = encodeURIComponent

/** The relay's report routes (instshare/reports.rs). */
export const reports = {
  list: (kind: 'share' | 'listing', id: string) => call<{ reports: ReportRow[]; open: number }>('GET', `/api/chat/shares/reports?${kind}=${q(id)}`),
  get: (id: number) => call<ReportFull>('GET', `/api/chat/shares/reports/get?report=${id}`),
  reply: (id: number, text: string) => call('POST', '/api/chat/shares/reports/reply', { report: id, text }),
  status: (id: number, status: 'open' | 'solved') => call('POST', '/api/chat/shares/reports/status', { report: id, status }),
  remove: (id: number) => call('POST', '/api/chat/shares/reports/delete', { report: id }),
  target: (kind: 'share' | 'listing', id: string) => call<ReportTarget>('GET', `/api/chat/shares/reports/target?${kind}=${q(id)}`)
}

// ---------- Notices (new reports for owners, answers for players), counted on the Inbox badge ----------

let notices: ReportNotice[] = []
const noticeSubs = new Set<() => void>()
function gotNotices(list: ReportNotice[], unread: number) {
  notices = list
  setReportUnread(unread)
  noticeSubs.forEach((f) => f())
}
export function useReportNotices(): ReportNotice[] {
  return useSyncExternalStore(
    (cb) => (noticeSubs.add(cb), () => void noticeSubs.delete(cb)),
    () => notices
  )
}
export async function loadNotices(): Promise<ReportNotice[]> {
  const r = await call<{ notices: ReportNotice[]; unread: number }>('GET', '/api/chat/shares/reports/notices')
  gotNotices(r.notices, r.unread)
  return r.notices
}
/** Opened: its notices are read. */
export async function readNotices(report: number): Promise<void> {
  if (!notices.some((n) => n.report === report && !n.read)) return
  const r = await call<{ notices: ReportNotice[]; unread: number }>('POST', '/api/chat/shares/reports/notices/read', { report })
  gotNotices(r.notices, r.unread)
}

/** Asks for notices while signed in (every few minutes, and on focus); a new one shows a toast. */
function useNoticeWatch(accountId: string | undefined) {
  const { toast } = useStore()
  useEffect(() => {
    gotNotices([], 0)
    if (!accountId) return
    let live = true
    let seen: Set<number> | null = null
    let asked = 0
    const ask = () => {
      asked = Date.now()
      loadNotices().then(
        (list) => {
          if (!live) return
          const fresh = seen ? list.filter((n) => !n.read && !seen!.has(n.id)) : []
          seen = new Set(list.map((n) => n.id))
          const first = fresh[0]
          if (first) toast(first.kind === 'reply' ? t('ownerReports.toast.reply', { name: first.fromName || '?' }) : t('ownerReports.toast.report', { name: first.byName || '?', target: first.targetName || '?' }), 'info')
        },
        () => {}
      )
    }
    ask()
    const timer = window.setInterval(() => !document.hidden && ask(), 3 * 60_000)
    const again = () => !document.hidden && Date.now() - asked > 60_000 && ask()
    window.addEventListener('focus', again)
    return () => {
      live = false
      window.clearInterval(timer)
      window.removeEventListener('focus', again)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId])
}

// ---------- Starts from the tray menu ----------

/**
 * The tray menu started an instance (tray.rs): the same Play as the window's, with its checks. The window comes
 * forward only when that asks something (a dialog opens) or the game didn't start (its message is in the window).
 */
function useTrayPlay() {
  const { play } = useStore()
  const playRef = useRef(play)
  playRef.current = play
  useEffect(
    () =>
      api.tray.onPlay(({ id }) => {
        let shown = false
        const show = () => {
          if (shown) return
          shown = true
          void api.tray.show().catch(() => {})
        }
        const dialogs = () => document.querySelectorAll('[role="dialog"]').length
        const before = dialogs()
        const watch = new MutationObserver(() => dialogs() > before && show())
        watch.observe(document.body, { childList: true, subtree: true })
        void playRef
          .current(id)
          .then(async () => {
            const runs = await api.instances.runs().catch(() => [])
            if (!runs.some((r) => r.instanceId === id)) show()
          })
          .finally(() => watch.disconnect())
      }),
    []
  )
}

/** App.tsx: the notices' watch and the tray's starts. */
export function OwnerReportsHost() {
  const { activeAccount } = useStore()
  useNoticeWatch(activeAccount?.id)
  useTrayPlay()
  return null
}

// ---------- The crash window's "Send to {owner}" ----------

/** The crash window's button: shown for a shared instance (not the owner's own) or a "Players must use my pack" server's pack. */
export function SendReportButton({ instanceId, findings, crashReport }: { instanceId: string; findings: ReportFinding[]; crashReport: string | null }) {
  const [target, setTarget] = useState<ReportTarget | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let live = true
    setTarget(null)
    api.ownerReports.target(instanceId).then(
      (r) => live && setTarget(r),
      () => {}
    )
    return () => {
      live = false
    }
  }, [instanceId])
  if (!target || target.mine) return null
  if (!target.ok)
    return (
      <button className="btn ghost" disabled title={t('ownerReports.send.cant', { why: target.why ?? '' })}>
        <Send /> {t('ownerReports.send.button', { name: t('ownerReports.send.owner') })}
      </button>
    )
  return (
    <>
      <button className="btn ghost" onClick={() => setOpen(true)} title={t('ownerReports.send.hint', { name: target.ownerName || '?' })}>
        <Send /> {t('ownerReports.send.button', { name: target.ownerName || t('ownerReports.send.owner') })}
      </button>
      {open && <SendReportModal instanceId={instanceId} target={target} findings={findings} crashReport={crashReport} onClose={() => setOpen(false)} />}
    </>
  )
}

function SendReportModal({ instanceId, target, findings, crashReport, onClose }: { instanceId: string; target: ReportTarget; findings: ReportFinding[]; crashReport: string | null; onClose: () => void }) {
  const { toast } = useStore()
  const [preview, setPreview] = useState<CrashReportBody | string | null>(null)
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  useEffect(() => {
    api.ownerReports.preview(instanceId, findings, crashReport, '').then(setPreview, (e) => setPreview(msg(e)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instanceId])
  const send = async () => {
    setSending(true)
    try {
      const r = await api.ownerReports.send(instanceId, findings, crashReport, note)
      toast(r.already ? t('ownerReports.send.already') : t('ownerReports.send.sent', { name: r.to || target.ownerName || '?' }), 'success')
      onClose()
    } catch (e) {
      toast(msg(e), 'error')
    } finally {
      setSending(false)
    }
  }
  const where = target.kind === 'share' ? t('ownerReports.send.toShare', { name: target.ownerName || '?', share: target.name || '' }) : t('ownerReports.send.toServer', { name: target.ownerName || '?', server: target.name || '' })
  return (
    <Modal
      title={t('ownerReports.send.title', { name: target.ownerName || '?' })}
      subtitle={where}
      wide
      onClose={onClose}
      footer={
        <>
          <span className="hint grow">{t('ownerReports.send.nothingYet')}</span>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={sending || typeof preview !== 'object' || !preview} onClick={() => void send()}>
            {sending ? <Loader2 className="spin" /> : <Send />} {t('ownerReports.send.send')}
          </button>
        </>
      }
    >
      <p className="or-privacy">
        <ShieldCheck /> {t('ownerReports.send.masked')}
      </p>
      <label className="or-field">
        <span>{t('ownerReports.send.note')}</span>
        <textarea className="input" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('ownerReports.send.notePlaceholder')} />
      </label>
      {preview == null ? (
        <div className="or-loading">
          <Loader2 className="spin" />
        </div>
      ) : typeof preview === 'string' ? (
        <div className="si-note warn">{preview}</div>
      ) : (
        <>
          <h4 className="or-h">{t('ownerReports.send.whatGoes')}</h4>
          <ReportBody r={preview} />
        </>
      )}
    </Modal>
  )
}

// ---------- One report, as the owner and the sender see it ----------

function Facts({ r }: { r: CrashReportBody }) {
  const facts: [string, string][] = [
    [t('ownerReports.fact.instance'), r.instance],
    [t('ownerReports.fact.game'), [`Minecraft ${r.mc}`, r.loader !== 'vanilla' ? `${r.loader} ${r.loaderVersion}`.trim() : ''].filter(Boolean).join(' · ')],
    [t('ownerReports.fact.java'), r.java || '?'],
    [t('ownerReports.fact.system'), r.os],
    [t('ownerReports.fact.memory'), t('ownerReports.fact.memoryValue', { game: r.gameMb ? Math.round(r.gameMb / 102.4) / 10 : '?', total: r.ramMb ? Math.round(r.ramMb / 102.4) / 10 : '?' })],
    [t('ownerReports.fact.mods'), String(r.mods?.length ?? 0)]
  ]
  return (
    <dl className="or-facts">
      {facts.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  )
}

function Fold({ title, children, open: start = false }: { title: string; children: React.ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(start)
  return (
    <div className="or-fold">
      <button className="or-fold-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown /> : <ChevronRight />} {title}
      </button>
      {open && <div className="or-fold-body">{children}</div>}
    </div>
  )
}

function TextBlock({ text }: { text: string }) {
  const copy = useCopy()
  return (
    <div className="or-text">
      <button className="btn sm ghost or-copy" onClick={() => void copy(text)} title={t('common.copy')}>
        <Copy />
      </button>
      <pre>{text}</pre>
    </div>
  )
}

function ReportBody({ r }: { r: CrashReportBody }) {
  return (
    <div className="or-body">
      <Facts r={r} />
      {r.note && (
        <blockquote className="or-note">
          <b>{t('ownerReports.send.note')}</b> {r.note}
        </blockquote>
      )}
      {r.findings.length > 0 && (
        <div className="or-findings">
          <b>{t('ownerReports.findings')}</b>
          <ul>
            {r.findings.map((f, i) => (
              <li key={i}>
                {f.title}
                {f.detail && <span className="faint"> · {f.detail}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <Fold title={t('ownerReports.modsList', { count: r.mods.length })}>
        <table className="or-mods">
          <tbody>
            {r.mods.map((m) => (
              <tr key={m.file} className={m.enabled ? '' : 'off'}>
                <td>{m.name}</td>
                <td className="faint">{m.version || '—'}</td>
                <td className="faint ellipsis">{m.file}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Fold>
      {r.crash ? (
        <Fold title={t('ownerReports.crashReport', { file: r.crashFile || 'crash-report.txt' })}>
          <TextBlock text={r.crash} />
        </Fold>
      ) : (
        <p className="hint">{t('ownerReports.noCrashReport')}</p>
      )}
      {r.log && (
        <Fold title={t('ownerReports.log')}>
          <TextBlock text={r.log} />
        </Fold>
      )}
    </div>
  )
}

export function ReportModal({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged?: () => void }) {
  const { toast } = useStore()
  const [r, setR] = useState<ReportFull | string | null>(null)
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const load = () =>
    reports.get(id).then(
      (x) => setR(x),
      (e) => setR(msg(e))
    )
  useEffect(() => {
    void load()
    void readNotices(id).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  const act = async (f: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try {
      await f()
      if (done) toast(done, 'success')
      await load()
      onChanged?.()
    } catch (e) {
      toast(msg(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const full = typeof r === 'object' && r ? r : null
  return (
    <Modal
      title={full ? full.title || t('ownerReports.untitled') : t('ownerReports.title')}
      subtitle={full ? t('ownerReports.from', { name: full.byName || '?', target: full.targetName || '?', when: timeAgo(full.at * 1000) }) : undefined}
      wide
      onClose={onClose}
      footer={
        full?.canManage ? (
          <>
            <button className="btn ghost danger" disabled={busy} onClick={() => setDeleting(true)}>
              <Trash2 /> {t('common.delete')}
            </button>
            <span className="grow" />
            {full.status === 'open' ? (
              <button className="btn" disabled={busy} onClick={() => void act(() => reports.status(id, 'solved'), t('ownerReports.solvedToast'))}>
                <Check /> {t('ownerReports.markSolved')}
              </button>
            ) : (
              <button className="btn" disabled={busy} onClick={() => void act(() => reports.status(id, 'open'))}>
                <RotateCcw /> {t('ownerReports.reopen')}
              </button>
            )}
          </>
        ) : (
          <button className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
        )
      }
    >
      {r == null ? (
        <div className="or-loading">
          <Loader2 className="spin" />
        </div>
      ) : typeof r === 'string' ? (
        <div className="si-note warn">{r}</div>
      ) : (
        <>
          <div className="or-status-line">
            <span className={`chip compact ${r.status === 'open' ? 'warn' : 'success'}`}>{t(r.status === 'open' ? 'ownerReports.status.open' : 'ownerReports.status.solved')}</span>
            {r.summary.kind === 'exit' && <span className="chip compact">{t('ownerReports.kind.exit')}</span>}
          </div>
          <ReportBody r={r.report} />
          <div className="or-thread">
            <b>{t('ownerReports.thread')}</b>
            {r.thread.length === 0 && <p className="hint">{t(r.canManage ? 'ownerReports.thread.emptyOwner' : 'ownerReports.thread.empty')}</p>}
            {r.thread.map((m, i) => (
              <div key={i} className="or-msg">
                <PlayerHead who={m.by} name={m.byName} size={22} />
                <div>
                  <span className="or-msg-head">
                    <b>{m.byName || '?'}</b> <span className="faint">{timeAgo(m.at * 1000)}</span>
                  </span>
                  <p>{m.text}</p>
                </div>
              </div>
            ))}
            {r.canManage && (
              <div className="or-reply">
                <textarea className="input" rows={2} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} placeholder={t('ownerReports.replyPlaceholder', { name: r.byName || '?' })} />
                <button className="btn primary" disabled={busy || !reply.trim()} onClick={() => void act(() => reports.reply(id, reply.trim()).then(() => setReply('')), t('ownerReports.replied', { name: r.byName || '?' }))}>
                  <Send /> {t('ownerReports.reply')}
                </button>
              </div>
            )}
          </div>
        </>
      )}
      {deleting && (
        <ConfirmModal
          title={t('ownerReports.deleteTitle')}
          body={t('ownerReports.deleteBody')}
          confirm={t('common.delete')}
          onClose={() => setDeleting(false)}
          onConfirm={async () => {
            setDeleting(false)
            await act(() => reports.remove(id), t('ownerReports.deleted'))
            onClose()
          }}
        />
      )}
    </Modal>
  )
}

// ---------- The Reports card (share page and pack server) ----------

/** The reports players sent: for the owner and the roles with "reports". */
export function ReportsCard({ kind, id }: { kind: 'share' | 'listing'; id: string }) {
  const [list, setList] = useState<ReportRow[] | string | null>(null)
  const [show, setShow] = useState<'open' | 'solved'>('open')
  const [openId, setOpenId] = useState<number | null>(null)
  const load = () =>
    reports.list(kind, id).then(
      (r) => setList(r.reports),
      (e) => setList(msg(e))
    )
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, id])
  const rows = Array.isArray(list) ? list.filter((r) => r.status === show) : []
  const openCount = Array.isArray(list) ? list.filter((r) => r.status === 'open').length : 0
  const solvedCount = Array.isArray(list) ? list.length - openCount : 0
  const unreadIds = new Set(useReportNotices().filter((n) => !n.read && n.kind === 'report').map((n) => n.report))
  return (
    <div className="card or-card">
      <div className="setting">
        <div className="text">
          <b>
            <Bug /> {t('ownerReports.title')}
          </b>
          <span>{t(kind === 'share' ? 'ownerReports.hint.share' : 'ownerReports.hint.server')}</span>
        </div>
        <Segmented
          value={show}
          onChange={setShow}
          options={[
            { value: 'open', label: <>{t('ownerReports.status.open')} {openCount > 0 && <span className="or-n">{openCount}</span>}</> },
            { value: 'solved', label: <>{t('ownerReports.status.solved')} {solvedCount > 0 && <span className="or-n muted">{solvedCount}</span>}</> }
          ]}
        />
      </div>
      {list == null ? (
        <div className="or-loading">
          <Loader2 className="spin" />
        </div>
      ) : typeof list === 'string' ? (
        <div className="si-note warn">{list}</div>
      ) : rows.length === 0 ? (
        <p className="hint or-empty">{t(show === 'open' ? 'ownerReports.empty.open' : 'ownerReports.empty.solved')}</p>
      ) : (
        <div className="or-list">
          {rows.map((r) => (
            <button key={r.id} className={`or-row ${unreadIds.has(r.id) ? 'unread' : ''}`} onClick={() => setOpenId(r.id)}>
              <PlayerHead who={r.by} name={r.byName} size={24} />
              <span className="grow or-row-text">
                <b className="ellipsis">{r.title || t('ownerReports.untitled')}</b>
                <span className="faint ellipsis">
                  {[r.byName, r.summary.mc && `Minecraft ${r.summary.mc}`, r.summary.java && `Java ${r.summary.java.split(/[ ,]/)[0]}`, t('ownerReports.modsCount', { count: r.summary.mods })].filter(Boolean).join(' · ')}
                </span>
              </span>
              {r.replies > 0 && <span className="chip compact">{t('ownerReports.replies', { count: r.replies })}</span>}
              <span className="faint">{timeAgo(r.at * 1000)}</span>
            </button>
          ))}
        </div>
      )}
      {openId != null && <ReportModal id={openId} onClose={() => setOpenId(null)} onChanged={() => void load()} />}
    </div>
  )
}

/** A pack server's Reports, for its owner (ServerList.tsx's pack settings): only when the relay takes them. */
export function ServerReports({ listingId }: { listingId: string }) {
  const [target, setTarget] = useState<ReportTarget | null>(null)
  useEffect(() => {
    let live = true
    reports.target('listing', listingId).then(
      (r) => live && setTarget(r),
      () => {}
    )
    return () => {
      live = false
    }
  }, [listingId])
  if (!target) return null
  if (!target.ok) return <p className="hint">{t('ownerReports.server.off', { why: target.why ?? '' })}</p>
  return <ReportsCard kind="listing" id={listingId} />
}

// ---------- The Inbox's rows ----------

export function ReportNoticeRow({ n, className = '' }: { n: ReportNotice; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className={`ib2-row or-ib-row ${n.read ? '' : 'unread'} ${className}`} onClick={() => setOpen(true)}>
        <span className="ib-mark or-ib-mark" aria-hidden>
          <Bug />
        </span>
        <span className="ib2-row-text">
          <span className="ib2-l1">
            <b className="ellipsis">{n.kind === 'reply' ? t('ownerReports.notice.reply', { name: n.fromName || '?' }) : t('ownerReports.notice.report', { name: n.byName || '?', target: n.targetName || '?' })}</b>
            <span className={`chip compact ${n.status === 'open' ? 'warn' : 'success'}`}>{t(n.status === 'open' ? 'ownerReports.status.open' : 'ownerReports.status.solved')}</span>
          </span>
          <span className="ib2-l2 ellipsis">{n.kind === 'reply' ? n.text || n.title : n.title}</span>
        </span>
        <span className="ib2-r">
          <span className="ib2-time">{timeAgo(n.at * 1000)}</span>
          {!n.read && <span className="ib-dot" />}
        </span>
      </button>
      {open && <ReportModal id={n.report} onClose={() => setOpen(false)} />}
    </>
  )
}

// ---------- Locked files ----------

/** "Only for: Admins, Puirkle". */
export function onlyText(only: SharedOnly | null | undefined): string {
  if (!only) return ''
  return t('shareLocks.onlyFor', { who: [...only.roles.map((r) => r.name || r.id), ...only.members.map((m) => m.name || m.uuid.slice(0, 8))].join(', ') })
}

const LOCKABLE = ['mods', 'resourcepacks', 'shaders', 'configs']

/**
 * The share page's Locked files: files only some roles or players get. Everyone sees the locked files they get
 * (with who else does); the owner and those whose role may change a kind of file can lock and unlock those files.
 */
export function LocksCard({ inst, role, perms, rev }: { inst: Instance; role: string; perms: string[]; rev: number }) {
  const { toast } = useStore()
  const [list, setList] = useState<ShareLockList | string | null>(null)
  const [editing, setEditing] = useState<ShareLockFile | null>(null)
  const [showAll, setShowAll] = useState(false)
  const [filter, setFilter] = useState('')
  const load = () =>
    api.shareLocks.list(inst.id).then(
      (l) => setList(l),
      (e) => setList(msg(e))
    )
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inst.id, rev])
  const mayChange = (f: ShareLockFile) => role === 'owner' || perms.includes(f.perm)
  const files = useMemo(() => (typeof list === 'object' && list ? list.files.filter((f) => LOCKABLE.includes(f.category)) : []), [list])
  const locked = files.filter((f) => f.only)
  const canLockAny = files.some(mayChange)
  if (list == null || typeof list === 'string' || (!locked.length && !canLockAny)) return null
  const shown = (showAll ? files : locked).filter((f) => !filter || `${f.title ?? ''} ${f.path}`.toLowerCase().includes(filter.toLowerCase()))
  const save = async (f: ShareLockFile, roles: string[], members: string[]) => {
    try {
      await api.shareLocks.set(inst.id, f.path, roles, members)
      toast(roles.length || members.length ? t('shareLocks.saved', { name: f.title || f.path }) : t('shareLocks.unlocked', { name: f.title || f.path }), 'success')
      setEditing(null)
      await load()
    } catch (e) {
      toast(msg(e), 'error')
    }
  }
  return (
    <div className="card or-card">
      <div className="setting">
        <div className="text">
          <b>
            <Lock /> {t('shareLocks.title')}
          </b>
          <span>{t(canLockAny ? 'shareLocks.hint' : 'shareLocks.hintViewer')}</span>
        </div>
        {canLockAny && (
          <button className="btn" onClick={() => setShowAll(!showAll)}>
            {showAll ? t('shareLocks.showLocked') : t('shareLocks.showAll')}
          </button>
        )}
      </div>
      {showAll && <input className="input or-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('shareLocks.filter')} />}
      {shown.length === 0 ? (
        <p className="hint or-empty">{t(showAll ? 'shareLocks.noMatch' : 'shareLocks.none')}</p>
      ) : (
        <div className="or-list">
          {shown.slice(0, showAll ? 300 : 100).map((f) => (
            <div key={f.path} className="or-row static">
              {f.only ? <Lock className="or-lock" /> : <LockOpen className="faint" />}
              <span className="grow or-row-text">
                <b className="ellipsis">{f.title || f.path.split('/').pop()}</b>
                <span className="faint ellipsis">{f.only ? onlyText(f.only) : f.path}</span>
              </span>
              {mayChange(f) && (
                <button className="btn sm" onClick={() => setEditing(f)}>
                  <Pencil /> {t(f.only ? 'shareLocks.change' : 'shareLocks.lock')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {editing && <LockModal file={editing} list={list} role={role} onClose={() => setEditing(null)} onSave={(r, m) => void save(editing, r, m)} />}
    </div>
  )
}

function LockModal({ file, list, role, onClose, onSave }: { file: ShareLockFile; list: ShareLockList; role: string; onClose: () => void; onSave: (roles: string[], members: string[]) => void }) {
  const [roles, setRoles] = useState<Set<string>>(new Set(file.only?.roles.map((r) => r.id) ?? []))
  const [members, setMembers] = useState<Set<string>>(new Set(file.only?.members.map((m) => m.uuid) ?? []))
  const builtIn = [
    { id: 'editor', name: t('shareLocks.role.editor') },
    { id: 'moderator', name: t('shareLocks.role.moderator') },
    { id: 'viewer', name: t('shareLocks.role.viewer') }
  ]
  const allRoles = [...builtIn, ...list.roles.map((r) => ({ id: r.id, name: r.name }))]
  const people = list.members.filter((m) => m.role !== 'owner')
  const flip = (set: Set<string>, v: string, on: boolean) => {
    const next = new Set(set)
    if (on) next.add(v)
    else next.delete(v)
    return next
  }
  // Whoever isn't the owner keeps the file themselves (the relay says the same).
  const keepsIt = role === 'owner' || roles.has(role) || members.has(list.me) || (roles.size === 0 && members.size === 0)
  return (
    <Modal
      title={t('shareLocks.editTitle', { name: file.title || file.path })}
      subtitle={t('shareLocks.editHint')}
      onClose={onClose}
      footer={
        <>
          {file.only && (
            <button className="btn ghost" onClick={() => onSave([], [])}>
              <LockOpen /> {t('shareLocks.unlock')}
            </button>
          )}
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={(roles.size === 0 && members.size === 0) || !keepsIt} onClick={() => onSave([...roles], [...members])}>
            <Lock /> {t('shareLocks.save')}
          </button>
        </>
      }
    >
      <p className="hint">{file.path}</p>
      <div className="or-pick">
        <b>{t('shareLocks.roles')}</b>
        {allRoles.map((r) => (
          <label key={r.id} className="or-check">
            <input type="checkbox" checked={roles.has(r.id)} onChange={(e) => setRoles(flip(roles, r.id, e.target.checked))} /> {r.name}
          </label>
        ))}
      </div>
      {people.length > 0 && (
        <div className="or-pick">
          <b>{t('shareLocks.members')}</b>
          {people.map((m) => (
            <label key={m.uuid} className="or-check">
              <input type="checkbox" checked={members.has(m.uuid)} onChange={(e) => setMembers(flip(members, m.uuid, e.target.checked))} /> {m.name || m.uuid.slice(0, 8)}
            </label>
          ))}
        </div>
      )}
      <p className="hint">{t('shareLocks.ownerAlways')}</p>
      {!keepsIt && <div className="si-note warn">{t('shareLocks.notYourself')}</div>}
    </Modal>
  )
}
