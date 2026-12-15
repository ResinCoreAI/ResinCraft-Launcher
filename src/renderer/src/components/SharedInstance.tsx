// Shared instances (src-tauri/src/sharing): the instance page's Share tab (members, roles, invites, this copy's own
// changes and publishing them, history), the library's badge, and invites waiting on the Library page.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, ChevronDown, ChevronRight, Clock, Copy, Crown, Download, Earth, ExternalLink, FolderOpen, History, KeyRound, Link2, Loader2, LogOut, Pencil, Plus, RefreshCw, Shield, Trash2, Undo2, Upload, UserPlus, Users, X } from 'lucide-react'
import type { Instance, SharedCategory, SharedCustomRole, SharedDiff, SharedInfo, SharedInvite, SharedListEntry, SharedMember, SharedOnLeave, SharedPerm, SharedRole } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t, type Key } from '../i18n'
import { timeAgo } from '../util'
import { useChat } from '../chatState'
import { changeText, markSeen, refreshShared, useShared } from '../sharedState'
import { ConfirmModal, Modal, Segmented, useCopy } from './ui'
import PlayerHead from './PlayerHead'
import { LocksCard, ReportsCard } from './OwnerReports'
import { ShareOwnerTools, useUnreadNews } from './SharePage'
import '../shared-instance.css'

export const ShareTabIcon = Users

// ---------- The rules (the engine's sharing/model.rs and the relay check the same) ----------

export const PERMS: SharedPerm[] = ['mods', 'packs', 'configs', 'version', 'worlds', 'invite', 'kick', 'roles', 'reports', 'page', 'news']
/** An editor's: the content, the version, and the server page and its news (not the members). */
const EDITOR: SharedPerm[] = ['mods', 'packs', 'configs', 'version', 'worlds', 'page', 'news']
const MODERATOR: SharedPerm[] = ['invite', 'kick']
/** The roles every share has, before the ones its owner makes. */
const BUILT_IN = ['owner', 'editor', 'moderator', 'viewer'] as const

export function permsOf(role: SharedRole, custom: SharedCustomRole[]): SharedPerm[] | null {
  if (role === 'owner') return PERMS
  if (role === 'editor') return EDITOR
  if (role === 'moderator') return MODERATOR
  if (role === 'viewer') return []
  return custom.find((r) => r.id === role)?.perms ?? null
}
const can = (role: SharedRole, perm: SharedPerm, custom: SharedCustomRole[]) => !!permsOf(role, custom)?.includes(perm)
/** Whether `actor` may give (or act on someone with) `role`. */
export function within(actor: SharedRole, role: SharedRole, custom: SharedCustomRole[]): boolean {
  if (role === 'owner') return false
  if (actor === 'owner') return permsOf(role, custom) != null
  const mine = permsOf(actor, custom)
  const theirs = permsOf(role, custom)
  return !!mine && !!theirs && theirs.every((p) => mine.includes(p))
}
const PERM_OF: Record<SharedCategory, SharedPerm> = { mods: 'mods', resourcepacks: 'packs', shaders: 'packs', configs: 'configs', worlds: 'worlds' }

function roleLabel(role: SharedRole, roleName: string | undefined): string {
  if ((BUILT_IN as readonly string[]).includes(role)) return t(`sharedInst.role.${role as (typeof BUILT_IN)[number]}`)
  return roleName || role
}

const bad = (e: unknown) => (e as Error).message

const LOADER_NAMES: Record<string, string> = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge', vanilla: 'Vanilla', minecraft: 'Vanilla' }
/** "1.20.1 quilt 0.27.1" as the app shows it: "1.20.1 Quilt 0.27.1". */
const game = (label: string) => label.split(' ').map((w, i) => (i === 1 ? (LOADER_NAMES[w.toLowerCase()] ?? w) : w)).join(' ')

// ---------- Library ----------

/** "Shared" on a library card (with a dot when it updated on its own since the player last looked). */
export function SharedBadge({ instanceId }: { instanceId: string }) {
  const { links, unseen } = useShared()
  const l = links[instanceId]
  // News on its server page the player hasn't seen (components/SharePage.tsx).
  const news = useUnreadNews(l && !l.removed ? l.share : undefined)
  if (!l) return null
  const title = l.removed ? t('sharedInst.badge.removed') : l.pending ? t('sharedInst.badge.pending') : t('sharedInst.badge.title', { name: l.name, role: roleLabel(l.role, '') })
  return (
    <span className={`si-badge ${l.removed ? 'off' : ''}`} title={title}>
      <Users /> {t('sharedInst.badge')}
      {(unseen.includes(instanceId) || l.pending || news) && <i className="si-dot" aria-label={t('sharedInst.badge.updated')} />}
    </span>
  )
}

/** Invites to shared instances, on the Library page. */
export function SharedInvites() {
  const { invites: count } = useShared()
  const { toast, go, refreshInstances } = useStore()
  const [invites, setInvites] = useState<SharedInvite[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  useEffect(() => {
    api.sharedInst
      .list()
      .then((l) => setInvites(l.invites))
      .catch(() => setInvites([]))
  }, [count])
  if (!invites.length) return null
  const answer = async (inv: SharedInvite, accept: boolean) => {
    setBusy(inv.id)
    try {
      const inst = await api.sharedInst.respond(inv.id, accept)
      setInvites((l) => l.filter((i) => i.id !== inv.id))
      await refreshInstances()
      void refreshShared()
      if (inst) {
        toast(t('sharedInst.joined', { name: inv.name }), 'success')
        go({ page: 'instance', id: inst.id })
      }
    } catch (e) {
      toast(bad(e), 'error')
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="card si-invites">
      {invites.map((inv) => (
        <div className="setting" key={inv.id}>
          <PlayerHead who={inv.by} name={inv.byName} size={32} />
          <div className="text">
            <b>{t('sharedInst.invite.title', { name: inv.byName || '?', share: inv.name })}</b>
            <span>
              {t('sharedInst.invite.detail', { role: roleLabel(inv.role, inv.roleName), game: game(`${inv.mc} ${inv.loader}`) })} · {timeAgo(inv.at * 1000)}
            </span>
          </div>
          <button className="btn ghost" disabled={busy === inv.id} onClick={() => void answer(inv, false)}>
            {t('sharedInst.invite.decline')}
          </button>
          <button className="btn primary" disabled={busy === inv.id} onClick={() => void answer(inv, true)}>
            {busy === inv.id ? <Loader2 className="spin" /> : <Check />} {t('sharedInst.invite.accept')}
          </button>
        </div>
      ))}
    </div>
  )
}

// ---------- The Share tab ----------

export function ShareTab({ inst }: { inst: Instance }) {
  const { toast } = useStore()
  const { links } = useShared()
  const linked = links[inst.id]
  const [info, setInfo] = useState<SharedInfo | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      setInfo(await api.sharedInst.info(inst.id))
      setError('')
    } catch (e) {
      setInfo(null)
      setError(bad(e))
    } finally {
      setLoading(false)
    }
  }, [inst.id])

  useEffect(() => {
    markSeen(inst.id)
    if (!linked) {
      setLoading(false)
      setInfo(null)
      return
    }
    setLoading(true)
    void load()
    return api.sharedInst.changed((e) => {
      if (e.instanceId === inst.id) void load()
    })
  }, [inst.id, linked?.share, load]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!linked) return <StartSharing inst={inst} />
  if (loading && !info) {
    return (
      <div className="si-loading">
        <Loader2 className="spin" /> {t('sharedInst.loading')}
      </div>
    )
  }
  if (!info) {
    return (
      <div className="card pad si-error">
        <AlertTriangle /> {error}
        <button className="btn sm" onClick={() => void load()}>
          <RefreshCw /> {t('sharedInst.retry')}
        </button>
      </div>
    )
  }
  return <SharedPanel inst={inst} info={info} reload={load} toast={toast} />
}

function StartSharing({ inst }: { inst: Instance }) {
  const { toast } = useStore()
  const [name, setName] = useState(inst.name)
  const [busy, setBusy] = useState(false)
  const horizon = inst.loader === 'horizon'
  return (
    <div className="si-start">
      <div className="card pad">
        <h3>
          <Users /> {t('sharedInst.start.title')}
        </h3>
        <p className="muted">{t('sharedInst.start.lead')}</p>
        <ul className="si-start-list">
          <li>
            <Check /> {t('sharedInst.start.synced')}
          </li>
          <li>
            <Shield /> {t('sharedInst.start.roles')}
          </li>
          <li>
            <X /> {t('sharedInst.start.personal')}
          </li>
        </ul>
        <div className="row">
          <input className="input grow" value={name} maxLength={64} onChange={(e) => setName(e.target.value)} aria-label={t('sharedInst.start.name')} placeholder={t('sharedInst.start.name')} />
          <button
            className="btn primary"
            disabled={busy || horizon}
            onClick={async () => {
              setBusy(true)
              try {
                await api.sharedInst.create(inst.id, name)
                await refreshShared()
                toast(t('sharedInst.start.done', { name }), 'success')
              } catch (e) {
                toast(bad(e), 'error')
                // The share may be made with its files not all up yet: the tab then shows it, to publish the rest.
                await refreshShared().catch(() => {})
              } finally {
                setBusy(false)
              }
            }}
          >
            {busy ? <Loader2 className="spin" /> : <Users />} {t('sharedInst.start.button')}
          </button>
        </div>
        {horizon && <p className="hint">{t('sharedInst.start.horizon')}</p>}
      </div>
      {!horizon && <Relink inst={inst} />}
    </div>
  )
}

/** Shares this account owns with no copy on this PC (deleted here, or made on another PC): this instance can be tied
 *  to one of them in place of making a second share. */
function Relink({ inst }: { inst: Instance }) {
  const { toast } = useStore()
  const [mine, setMine] = useState<SharedListEntry[]>([])
  const [picked, setPicked] = useState<SharedListEntry | null>(null)
  useEffect(() => {
    let live = true
    api.sharedInst
      .list()
      .then((l) => {
        if (!live) return
        const here = new Set(l.links.filter((k) => !k.removed).map((k) => k.share))
        const same = (e: SharedListEntry) => (e.name.trim().toLowerCase() === inst.name.trim().toLowerCase() ? 0 : 1)
        setMine(l.shares.filter((e) => e.role === 'owner' && !here.has(e.id)).sort((a, b) => same(a) - same(b)))
      })
      .catch(() => live && setMine([]))
    return () => {
      live = false
    }
  }, [inst.id, inst.name])
  if (!mine.length) return null
  return (
    <div className="card si-relink">
      <div className="si-relink-head">
        <Link2 />
        <div className="text">
          <b>{t('sharedInst.relink.title')}</b>
          <span>{t('sharedInst.relink.lead')}</span>
        </div>
      </div>
      {mine.map((e) => (
        <div className="setting" key={e.id}>
          <div className="text">
            <b>{e.name}</b>
            <span>
              {game(`${e.mc} ${e.loader}`)} · {t('sharedInst.manager.rev', { rev: e.rev })} · <span className="mono">{e.id}</span>
            </span>
          </div>
          <button className="btn" onClick={() => setPicked(e)}>
            <Link2 /> {t('sharedInst.relink.button')}
          </button>
        </div>
      ))}
      {picked && (
        <ConfirmModal
          title={t('sharedInst.relink.title')}
          body={t('sharedInst.relink.confirm', { name: inst.name, share: picked.name })}
          confirm={t('sharedInst.relink.button')}
          onClose={() => setPicked(null)}
          onConfirm={async () => {
            try {
              await api.sharedInst.relink(inst.id, picked.id)
              await refreshShared()
              toast(t('sharedInst.relink.done', { name: picked.name }), 'success')
            } catch (e) {
              toast(bad(e), 'error')
              await refreshShared().catch(() => {})
            } finally {
              setPicked(null)
            }
          }}
        />
      )}
    </div>
  )
}

const CATEGORY_KEY: Record<SharedCategory, Key> = {
  mods: 'sharedInst.cat.mods',
  resourcepacks: 'sharedInst.cat.resourcepacks',
  shaders: 'sharedInst.cat.shaders',
  configs: 'sharedInst.cat.configs',
  worlds: 'sharedInst.cat.worlds'
}

/** A group with more files than this starts folded; its head opens it. */
const FOLD_OVER = 40

function DiffList({
  diff,
  picked,
  onPick,
  onPickAll,
  allowed
}: {
  diff: SharedDiff
  picked?: Set<string>
  onPick?: (path: string, on: boolean) => void
  onPickAll?: (paths: string[], on: boolean) => void
  allowed?: (c: SharedCategory) => boolean
}) {
  const groups = useMemo(() => {
    const out = new Map<SharedCategory, SharedDiff['files']>()
    for (const f of diff.files) out.set(f.category, [...(out.get(f.category) ?? []), f])
    return [...out.entries()]
  }, [diff])
  // Groups the player folded or opened by hand; the rest follow FOLD_OVER.
  const [flipped, setFlipped] = useState<Set<SharedCategory>>(new Set())
  const flip = (c: SharedCategory) =>
    setFlipped((s) => {
      const n = new Set(s)
      if (n.has(c)) n.delete(c)
      else n.add(c)
      return n
    })
  return (
    <div className="si-diff">
      {diff.base && (
        <div className="si-change">
          <span className="si-kind changed">{t('sharedInst.kind.version')}</span>
          <span className="grow ellipsis">
            {game(diff.base.from)} → <b>{game(diff.base.to)}</b>
          </span>
        </div>
      )}
      {groups.map(([cat, files]) => {
        const open = files.length > FOLD_OVER === flipped.has(cat)
        const ok = allowed ? allowed(cat) : true
        const on = picked ? files.filter((f) => picked.has(f.path)).length : 0
        return (
        <div key={cat} className="si-group">
          <div className="si-group-head">
            {picked && onPickAll && (
              <input
                type="checkbox"
                disabled={!ok}
                checked={ok && on === files.length}
                ref={(el) => {
                  if (el) el.indeterminate = ok && on > 0 && on < files.length
                }}
                aria-label={t('sharedInst.local.pickGroup', { what: t(CATEGORY_KEY[cat]) })}
                onChange={(e) => onPickAll(files.map((f) => f.path), e.target.checked)}
              />
            )}
            <button className="si-group-toggle" aria-expanded={open} onClick={() => flip(cat)}>
              {open ? <ChevronDown /> : <ChevronRight />}
              {t(CATEGORY_KEY[cat])} <span className="faint">{files.length}</span>
              {picked && on !== files.length && ok && <span className="faint si-group-picked">{t('sharedInst.local.picked', { count: on })}</span>}
            </button>
          </div>
          {open && files.map((f) => {
            return (
              <label key={f.path} className={`si-change ${ok ? '' : 'locked'}`} title={ok ? f.path : t('sharedInst.local.notAllowed', { what: t(CATEGORY_KEY[cat]) })}>
                {picked && onPick && <input type="checkbox" disabled={!ok} checked={ok && picked.has(f.path)} onChange={(e) => onPick(f.path, e.target.checked)} />}
                <span className={`si-kind ${f.kind}`}>{t(`sharedInst.kind.${f.kind}`)}</span>
                <span className="grow ellipsis">{f.title}</span>
                <span className="faint mono si-ver">
                  {f.kind === 'changed' ? `${f.from} → ${f.to}` : (f.to ?? f.from ?? '')}
                </span>
              </label>
            )
          })}
        </div>
        )
      })}
    </div>
  )
}

function SharedPanel({ inst, info, reload, toast }: { inst: Instance; info: SharedInfo; reload: () => Promise<void>; toast: (text: string, kind?: 'success' | 'error' | 'info') => void }) {
  const share = info.share
  const link = info.link
  const role = share?.role ?? link.role
  const custom = share?.roles ?? []
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<null | 'leave' | 'delete' | 'reset'>(null)
  const { go, refreshInstances } = useStore()
  const run = async (what: string, f: () => Promise<unknown>, done?: string) => {
    setBusy(what)
    try {
      await f()
      if (done) toast(done, 'success')
      await reload()
      void refreshShared()
    } catch (e) {
      toast(bad(e), 'error')
    } finally {
      setBusy(null)
    }
  }

  if (link.removed && link.removing) {
    // Out of it, and its owner chose to remove copies: it goes once the game closes.
    return (
      <div className="card pad si-removed">
        <h3>
          <Clock /> {t('sharedInst.removed.removingTitle')}
        </h3>
        <p className="muted">{t('sharedInst.removed.removing', { name: link.name })}</p>
      </div>
    )
  }
  if (link.removed) {
    return (
      <div className="card pad si-removed">
        <h3>
          <AlertTriangle /> {t('sharedInst.removed.title')}
        </h3>
        <p className="muted">{t('sharedInst.removed.body', { name: link.name })}</p>
        <button className="btn" onClick={() => void run('unlink', () => api.sharedInst.unlink(inst.id))}>
          {t('sharedInst.removed.keep')}
        </button>
      </div>
    )
  }

  const pull = () =>
    run('pull', async () => {
      const r = await api.sharedInst.pull(inst.id)
      if (r.deferred) toast(t('sharedInst.status.pending'), 'info')
      else if (r.conflicts.length) toast(t('sharedInst.conflicts.toast', { count: r.conflicts.length }), 'info')
      else toast(t('sharedInst.updated', { rev: r.rev }), 'success')
    })

  const latest = share?.revisions[0]
  // The owner's choice for members' copies when they're out (the relay's, else the last one seen here).
  const onLeave: SharedOnLeave = share?.onLeave ?? link.onLeave ?? 'keep'
  return (
    <div className="si-panel">
      <div className="card si-head">
        <div className="setting">
          <div className="si-icon">
            <Users />
          </div>
          <div className="text">
            <b className="row">
              {share?.name ?? link.name}
              <span className={`si-role ${role}`}>{roleLabel(role, share?.roleName)}</span>
            </b>
            <span>
              {t('sharedInst.head.detail', { game: game(info.base), count: info.files })}
              {share && <> · {t('sharedInst.head.owner', { name: share.ownerName || '?' })}</>}
            </span>
          </div>
          {info.behind || link.pending ? (
            <button className="btn primary" disabled={!!busy || info.running} title={info.running ? t('sharedInst.status.pending') : undefined} onClick={() => void pull()}>
              {busy === 'pull' ? <Loader2 className="spin" /> : <RefreshCw />} {t('sharedInst.update')}
            </button>
          ) : (
            <span className="si-uptodate">
              <Check /> {t('sharedInst.status.upToDate', { rev: link.rev })}
            </span>
          )}
        </div>
        <SyncLine inst={inst} info={info} run={run} />
        {link.pending && <div className="si-note">{t('sharedInst.status.pending')}</div>}
        {info.error && (
          <div className="si-note warn">
            <AlertTriangle /> {info.error}
          </div>
        )}
        {latest && latest.rev === link.rev && latest.rev > 1 && (
          <div className="si-note">
            <History />{' '}
            {t('sharedInst.head.last', { name: latest.byName || '?', when: timeAgo(latest.at * 1000) })}
            {latest.note && <i> “{latest.note}”</i>}
          </div>
        )}
        {link.conflicts.length > 0 && (
          <div className="si-note warn">
            <AlertTriangle /> {t('sharedInst.conflicts.body', { count: link.conflicts.length })}
            <button className="btn sm" onClick={() => void api.sharedInst.openConflicts(inst.id)}>
              <FolderOpen /> {t('sharedInst.conflicts.open')}
            </button>
          </div>
        )}
      </div>

      <LocalChanges info={info} role={role} custom={custom} busy={busy} onReset={() => setConfirm('reset')} />

      <Worlds inst={inst} info={info} role={role} custom={custom} run={run} />

      {share && <Members inst={inst} info={info} run={run} busy={busy} />}

      {share && (role === 'owner' || can(role, 'roles', custom)) && <Roles inst={inst} role={role} custom={custom} run={run} />}

      {share && <LocksCard inst={inst} role={role} perms={share.perms} rev={link.rev} />}

      {share && (role === 'owner' || can(role, 'reports', custom)) && <ReportsCard kind="share" id={share.id} />}

      {share && <HistoryList inst={inst} info={info} />}

      {share && <ShareOwnerTools inst={inst} share={link.share} role={role} perms={share.perms} custom={custom} />}

      <div className="card si-danger">
        {role === 'owner' ? (
          <>
            <Rename inst={inst} name={share?.name ?? link.name} run={run} />
            <div className="setting">
              <div className="text">
                <b>{t('sharedInst.onLeave.title')}</b>
                <span>{t('sharedInst.onLeave.hint')}</span>
              </div>
              <Segmented<SharedOnLeave>
                value={onLeave}
                options={[
                  { value: 'keep', label: t('sharedInst.onLeave.keep'), disabled: !!busy || !share },
                  { value: 'remove', label: t('sharedInst.onLeave.remove'), disabled: !!busy || !share }
                ]}
                onChange={(v) => v !== onLeave && void run('onLeave', () => api.sharedInst.setOnLeave(inst.id, v))}
              />
            </div>
            <div className="setting">
              <div className="text">
                <b>{t('sharedInst.delete.title')}</b>
                <span>{onLeave === 'remove' ? t('sharedInst.delete.hintRemove') : t('sharedInst.delete.hint')}</span>
              </div>
              <button className="btn danger" onClick={() => setConfirm('delete')}>
                <Trash2 /> {t('sharedInst.delete.button')}
              </button>
            </div>
          </>
        ) : (
          <div className="setting">
            <div className="text">
              <b>{t('sharedInst.leave.title')}</b>
              <span>{onLeave === 'remove' ? t('sharedInst.leave.hintRemove') : t('sharedInst.leave.hint')}</span>
            </div>
            <button className="btn danger" onClick={() => setConfirm('leave')}>
              <LogOut /> {t('sharedInst.leave.button')}
            </button>
          </div>
        )}
      </div>

      {confirm === 'leave' && (
        <ConfirmModal
          title={t('sharedInst.leave.title')}
          body={onLeave === 'remove' ? t('sharedInst.leave.confirmRemove', { name: link.name, instance: inst.name }) : t('sharedInst.leave.confirm', { name: link.name })}
          confirm={t('sharedInst.leave.button')}
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            setBusy('leave')
            try {
              await api.sharedInst.leave(inst.id)
              void refreshShared()
              // Removed as the owner chose (not while the game runs): back to the library; a toast says where its own files went.
              if (!(await api.instances.list()).some((i) => i.id === inst.id)) {
                await refreshInstances()
                go({ page: 'library' })
                return
              }
              await reload()
            } catch (e) {
              toast(bad(e), 'error')
            } finally {
              setBusy(null)
            }
          }}
        />
      )}
      {confirm === 'delete' && (
        <ConfirmModal
          title={t('sharedInst.delete.title')}
          body={onLeave === 'remove' ? t('sharedInst.delete.confirmRemove', { name: link.name }) : t('sharedInst.delete.confirm', { name: link.name })}
          confirm={t('sharedInst.delete.button')}
          onClose={() => setConfirm(null)}
          onConfirm={() => run('delete', () => api.sharedInst.delete(inst.id))}
        />
      )}
      {confirm === 'reset' && (
        <ConfirmModal
          title={t('sharedInst.reset.title')}
          body={t('sharedInst.reset.confirm')}
          confirm={t('sharedInst.reset.button')}
          onClose={() => setConfirm(null)}
          onConfirm={() => run('reset', () => api.sharedInst.reset(inst.id, null), t('sharedInst.reset.done'))}
        />
      )}
    </div>
  )
}

type Run = (what: string, f: () => Promise<unknown>, done?: string) => Promise<void>

/** Live sync's line: this copy's own changes go to everyone on their own (no Publish button). */
function SyncLine({ inst, info, run }: { inst: Instance; info: SharedInfo; run: Run }) {
  const { links } = useShared()
  const sync = links[inst.id]?.sync ?? info.link.sync
  // "Synced just now" grows old on its own.
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000)
    return () => clearInterval(timer)
  }, [])
  if (!sync) return null
  // Who changed what last, and what waits for the game to close.
  const more = (
    <>
      {sync.last && (
        <div className="si-sync faint">
          <History /> {changeText(sync.last)} · {timeAgo(sync.last.at * 1000, true)}
        </div>
      )}
      {!!sync.restart && (
        <div className="si-sync">
          <Clock /> {t('sharedInst.sync.restart', { count: sync.restart })}
        </div>
      )}
    </>
  )
  if (sync.state === 'viewer') return sync.last || sync.restart ? more : null
  if (sync.state === 'error') {
    return (
      <>
        <div className="si-sync error">
          <AlertTriangle /> <span className="grow">{t('sharedInst.sync.error', { error: sync.error ?? '?' })}</span>
          <button className="btn sm" onClick={() => void run('sync', () => api.sharedInst.syncNow(inst.id))}>
            <RefreshCw /> {t('sharedInst.retry')}
          </button>
        </div>
        {more}
      </>
    )
  }
  if (sync.state === 'syncing') {
    const parts = [
      sync.mods && t('sharedInst.sync.mods', { count: sync.mods }),
      sync.packs && t('sharedInst.sync.packs', { count: sync.packs }),
      sync.other && t('sharedInst.sync.other', { count: sync.other })
    ].filter(Boolean)
    return (
      <>
        <div className="si-sync busy">
          <Loader2 className="spin" /> {parts.length ? t('sharedInst.sync.syncing', { what: parts.join(', ') }) : t('sharedInst.sync.syncingAll')}
        </div>
        {more}
      </>
    )
  }
  if (sync.state === 'waiting') {
    return (
      <>
        <div className="si-sync">
          <Clock /> {t('sharedInst.sync.waiting')}
        </div>
        {more}
      </>
    )
  }
  return (
    <>
      <div className="si-sync ok" title={t('sharedInst.sync.hint')}>
        <Check /> {t('sharedInst.sync.syncedAgo', { ago: timeAgo(sync.at * 1000, true) })}
      </div>
      {more}
    </>
  )
}

/** This copy's own changes that live sync doesn't send: a viewer's, or ones the role may not make. They stay here. */
function LocalChanges({ info, role, custom, busy, onReset }: { info: SharedInfo; role: SharedRole; custom: SharedCustomRole[]; busy: string | null; onReset: () => void }) {
  const editor = EDITOR.some((p) => can(role, p, custom))
  const kept = useMemo(() => new Set(info.kept ?? info.local.files.map((f) => f.path)), [info])
  const files = info.local.files.filter((f) => kept.has(f.path))
  const [hidden, setHidden] = useState(() => localStorage.getItem('resin.sharedInst.hideChanges') === '1')
  const hide = (h: boolean) => {
    setHidden(h)
    localStorage.setItem('resin.sharedInst.hideChanges', h ? '1' : '0')
  }
  const version = info.local.base && !can(role, 'version', custom) ? info.local.base : undefined
  const count = files.length + (version ? 1 : 0)
  if (!count) return null
  return (
    <div className="card si-local">
      <div className="setting">
        <div className="text">
          <b>{t('sharedInst.kept.title', { count })}</b>
          <span>{editor ? t('sharedInst.kept.hintEditor') : t('sharedInst.local.hintViewer')}</span>
        </div>
        <button className="btn ghost" aria-expanded={!hidden} onClick={() => hide(!hidden)}>
          {hidden ? <ChevronRight /> : <ChevronDown />} {hidden ? t('sharedInst.local.show') : t('sharedInst.local.hide')}
        </button>
        <button className="btn" disabled={!!busy || info.running} onClick={onReset} title={t('sharedInst.reset.title')}>
          <Undo2 /> {t('sharedInst.reset.button')}
        </button>
      </div>
      {!hidden && <DiffList diff={{ files, base: version }} />}
    </div>
  )
}

function Worlds({ inst, info, role, custom, run }: { inst: Instance; info: SharedInfo; role: SharedRole; custom: SharedCustomRole[]; run: Run }) {
  const [open, setOpen] = useState(false)
  if (!info.worlds.length) return null
  const mayShare = can(role, 'worlds', custom)
  const sharedCount = info.worlds.filter((w) => w.shared).length
  return (
    <div className="card si-worlds">
      <button className="setting si-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open ? <ChevronDown /> : <ChevronRight />}
        <div className="text">
          <b>
            <Earth /> {t('sharedInst.worlds.title')}
          </b>
          <span>{t('sharedInst.worlds.hint', { count: sharedCount })}</span>
        </div>
      </button>
      {open &&
        info.worlds.map((w) => (
          <div className="setting" key={w.name}>
            <div className="text">
              <b>{w.name}</b>
              <span>{w.shared ? (w.changed ? t('sharedInst.worlds.changed') : t('sharedInst.worlds.shared')) : w.picked ? t('sharedInst.worlds.picked') : t('sharedInst.worlds.local')}</span>
            </div>
            {w.shared && w.changed && mayShare && !w.picked && (
              <button className="btn sm" onClick={() => void run('world', () => api.sharedInst.pickWorld(inst.id, w.name, true), t('sharedInst.worlds.sending', { name: w.name }))}>
                <Upload /> {t('sharedInst.worlds.send')}
              </button>
            )}
            {!w.shared && (
              <button className="btn sm" disabled={!mayShare} title={mayShare ? undefined : t('sharedInst.local.notAllowed', { what: t('sharedInst.cat.worlds') })} onClick={() => void run('world', () => api.sharedInst.pickWorld(inst.id, w.name, !w.picked))}>
                {w.picked ? t('sharedInst.worlds.unpick') : t('sharedInst.worlds.pick')}
              </button>
            )}
          </div>
        ))}
    </div>
  )
}

function Members({ inst, info, run, busy }: { inst: Instance; info: SharedInfo; run: Run; busy: string | null }) {
  const share = info.share!
  const me = share.role
  const custom = share.roles
  const chat = useChat()
  const [who, setWho] = useState('')
  const [inviteRole, setInviteRole] = useState<SharedRole>('viewer')
  const [transfer, setTransfer] = useState<SharedMember | null>(null)
  const [kicking, setKicking] = useState<SharedMember | null>(null)
  const roleChoices = (actor: SharedRole) => ['editor', 'moderator', 'viewer', ...custom.map((r) => r.id)].filter((r) => within(actor, r, custom))
  const inside = new Set([...share.members.map((m) => m.uuid), ...share.invites.map((i) => i.uuid)].map((u) => u.replace(/-/g, '')))
  const friends = chat.friends.friends.filter((f) => !inside.has(f.uuid.replace(/-/g, '')))
  const mayInvite = can(me, 'invite', custom)
  return (
    <div className="card si-members">
      <div className="setting">
        <div className="text">
          <b>{t('sharedInst.members.title', { count: share.members.length })}</b>
          <span>{t('sharedInst.members.hint')}</span>
        </div>
      </div>
      {share.members.map((m) => {
        const mayRole = m.role !== 'owner' && can(me, 'roles', custom) && within(me, m.role, custom)
        const mayKick = m.role !== 'owner' && can(me, 'kick', custom) && within(me, m.role, custom) && m.uuid !== chat.me
        return (
          <div className="setting si-member" key={m.uuid}>
            <PlayerHead who={m.uuid} name={m.name} size={28} />
            <div className="text">
              <b className="row">
                {m.name || m.uuid.slice(0, 8)}
                {m.online && <i className="si-online" title={t('sharedInst.members.online')} />}
              </b>
              <span>{t('sharedInst.members.joined', { when: timeAgo(m.joined * 1000) })}</span>
            </div>
            {mayRole ? (
              <select className="select" value={m.role} aria-label={t('sharedInst.members.role')} onChange={(e) => void run('role', () => api.sharedInst.setRole(inst.id, m.uuid, e.target.value))}>
                {[...new Set([m.role, ...roleChoices(me)])].map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(r, custom.find((c) => c.id === r)?.name)}
                  </option>
                ))}
              </select>
            ) : (
              <span className={`si-role ${m.role}`}>
                {m.role === 'owner' && <Crown />}
                {roleLabel(m.role, m.roleName)}
              </span>
            )}
            {me === 'owner' && m.role !== 'owner' && (
              <button className="btn ghost icon sm" title={t('sharedInst.transfer.button')} onClick={() => setTransfer(m)}>
                <Crown />
              </button>
            )}
            {mayKick && (
              <button className="btn ghost icon sm" title={t('sharedInst.members.kick')} aria-label={t('sharedInst.members.kick')} disabled={!!busy} onClick={() => setKicking(m)}>
                <X />
              </button>
            )}
          </div>
        )
      })}
      {share.invites.map((i) => (
        <div className="setting si-member invited" key={i.uuid}>
          <PlayerHead who={i.uuid} name={i.name} size={28} />
          <div className="text">
            <b>{i.name || i.uuid.slice(0, 8)}</b>
            <span>{t('sharedInst.members.invited', { role: roleLabel(i.role, i.roleName), when: timeAgo(i.at * 1000) })}</span>
          </div>
          {mayInvite && (
            <button className="btn ghost sm" onClick={() => void run('uninvite', () => api.sharedInst.uninvite(inst.id, i.uuid))}>
              {t('sharedInst.members.cancelInvite')}
            </button>
          )}
        </div>
      ))}
      {mayInvite && (
        <div className="setting si-invite">
          <UserPlus />
          <input className="input grow" list={`si-friends-${inst.id}`} value={who} placeholder={t('sharedInst.invite.placeholder')} onChange={(e) => setWho(e.target.value)} />
          <datalist id={`si-friends-${inst.id}`}>
            {friends.map((f) => (
              <option key={f.uuid} value={f.name} />
            ))}
          </datalist>
          <select className="select" value={inviteRole} aria-label={t('sharedInst.members.role')} onChange={(e) => setInviteRole(e.target.value)}>
            {roleChoices(me).map((r) => (
              <option key={r} value={r}>
                {roleLabel(r, custom.find((c) => c.id === r)?.name)}
              </option>
            ))}
          </select>
          <button
            className="btn primary"
            disabled={!who.trim() || !!busy}
            onClick={() => {
              const friend = friends.find((f) => f.name.toLowerCase() === who.trim().toLowerCase())
              void run('invite', () => api.sharedInst.invite(inst.id, friend?.uuid ?? who.trim(), inviteRole).then(() => setWho('')), t('sharedInst.invite.sent', { name: who.trim() }))
            }}
          >
            {busy === 'invite' ? <Loader2 className="spin" /> : <Plus />} {t('sharedInst.invite.button')}
          </button>
        </div>
      )}
      {mayInvite && <ShareCode inst={inst} info={info} run={run} busy={busy} choices={roleChoices(me)} />}
      {kicking && (
        <ConfirmModal
          title={t('sharedInst.members.kick')}
          body={t(share.onLeave === 'remove' ? 'sharedInst.members.kickConfirmRemove' : 'sharedInst.members.kickConfirmKeep', { name: kicking.name || kicking.uuid.slice(0, 8) })}
          confirm={t('sharedInst.members.kickButton')}
          onClose={() => setKicking(null)}
          onConfirm={() => run('kick', () => api.sharedInst.kick(inst.id, kicking.uuid), t('sharedInst.members.kicked', { name: kicking.name })).then(() => setKicking(null))}
        />
      )}
      {transfer && (
        <ConfirmModal
          title={t('sharedInst.transfer.button')}
          body={t('sharedInst.transfer.confirm', { name: transfer.name })}
          confirm={t('sharedInst.transfer.button')}
          onClose={() => setTransfer(null)}
          onConfirm={() => run('transfer', () => api.sharedInst.transfer(inst.id, transfer.uuid))}
        />
      )}
    </div>
  )
}

/** The share code: anyone who has it joins (as the role it gives) from Library → Join with a code. */
function ShareCode({ inst, info, run, busy, choices }: { inst: Instance; info: SharedInfo; run: Run; busy: string | null; choices: SharedRole[] }) {
  const share = info.share!
  const custom = share.roles
  const copy = useCopy()
  const { toast } = useStore()
  const code = share.code
  const role = share.codeRole ?? 'viewer'
  const make = (r: SharedRole, reset: boolean) => run('code', () => api.sharedInst.shareCode(inst.id, true, r, reset), reset && code ? t('sharedInst.code.renewed') : undefined)
  return (
    <div className="setting si-code">
      <KeyRound />
      <div className="text">
        <b>{t('sharedInst.code.title')}</b>
        <span>{code ? t('sharedInst.code.on', { role: roleLabel(role, share.codeRoleName ?? undefined) }) : t('sharedInst.code.hint')}</span>
      </div>
      {code ? (
        <>
          <button className="btn ghost si-code-value" title={t('sharedInst.code.copy')} onClick={() => void copy(code, t('sharedInst.code.copied'))}>
            <span className="mono">{code}</span> <Copy />
          </button>
          <button className="btn ghost" title={t('shareLink.copyHint')} onClick={() => void api.shareLinks.link(code).then((url) => copy(url, t('shareLink.copied')), (e) => toast(bad(e), 'error'))}>
            <Link2 /> {t('shareLink.copy')}
          </button>
          <select className="select" value={role} aria-label={t('sharedInst.code.role')} disabled={!!busy} onChange={(e) => void make(e.target.value, false)}>
            {choices.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r, custom.find((c) => c.id === r)?.name)}
              </option>
            ))}
          </select>
          <button className="btn ghost" disabled={!!busy} title={t('sharedInst.code.renewHint')} onClick={() => void make(role, true)}>
            {busy === 'code' ? <Loader2 className="spin" /> : <RefreshCw />} {t('sharedInst.code.renew')}
          </button>
          <button className="btn ghost" disabled={!!busy} onClick={() => void run('code', () => api.sharedInst.shareCode(inst.id, false), t('sharedInst.code.offDone'))}>
            {t('sharedInst.code.off')}
          </button>
        </>
      ) : (
        <button className="btn" disabled={!!busy} onClick={() => void make('viewer', false)}>
          {busy === 'code' ? <Loader2 className="spin" /> : <KeyRound />} {t('sharedInst.code.make')}
        </button>
      )}
    </div>
  )
}

/** Library → "Join with a code": joins a share by the share code someone gave, as a new instance. */
export function JoinByCode() {
  const { toast, go, refreshInstances } = useStore()
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const join = async () => {
    setBusy(true)
    try {
      const inst = await api.sharedInst.joinCode(code.trim())
      await refreshInstances()
      void refreshShared()
      setOpen(false)
      setCode('')
      toast(t('sharedInst.joined', { name: inst.name }), 'success')
      go({ page: 'instance', id: inst.id })
    } catch (e) {
      toast(bad(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>
        <KeyRound /> {t('sharedInst.join.button')}
      </button>
      {open && (
        <Modal
          title={t('sharedInst.join.title')}
          subtitle={t('sharedInst.join.hint')}
          onClose={() => !busy && setOpen(false)}
          footer={
            <>
              <button className="btn ghost" disabled={busy} onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </button>
              <button className="btn primary" disabled={busy || code.replace(/[^A-Za-z0-9]/g, '').length < 8} onClick={() => void join()}>
                {busy ? <Loader2 className="spin" /> : <Check />} {t('sharedInst.join.go')}
              </button>
            </>
          }
        >
          <input
            className="input mono"
            autoFocus
            value={code}
            maxLength={16}
            placeholder="S-ABCD-EF23"
            aria-label={t('sharedInst.join.title')}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy && code.replace(/[^A-Za-z0-9]/g, '').length >= 8) void join()
            }}
          />
        </Modal>
      )}
    </>
  )
}

/** Library → "Shares": every share this account is in (its own first), each with its id. A share stays on the relay
 *  under its owner's account when a copy is deleted, so from here it downloads again (still owned, not a second
 *  share), updates, opens, or is deleted for everyone (left, for a member). */
export function ShareManager() {
  const { toast, go, refreshInstances, instances } = useStore()
  const { links } = useShared()
  const copy = useCopy()
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<SharedListEntry[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<{ kind: 'delete' | 'leave'; share: SharedListEntry } | null>(null)

  const load = useCallback(async () => {
    try {
      const l = await api.sharedInst.list()
      setList(l.shares)
      setError('')
    } catch (e) {
      setError(bad(e))
    }
  }, [])
  useEffect(() => {
    if (!open) return
    void load()
    return api.sharedInst.changed(() => void load())
  }, [open, load])

  /** The copy of each share on this PC (a removed one doesn't count). */
  const here = useMemo(() => {
    const out: Record<string, string> = {}
    for (const l of Object.values(links)) if (!l.removed) out[l.share] = l.instanceId
    return out
  }, [links])
  const owned = (list ?? []).filter((e) => e.role === 'owner')
  const joined = (list ?? []).filter((e) => e.role !== 'owner')

  const run = async (key: string, f: () => Promise<unknown>, done?: string) => {
    setBusy(key)
    try {
      await f()
      if (done) toast(done, 'success')
    } catch (e) {
      toast(bad(e), 'error')
    } finally {
      setBusy(null)
      await refreshShared().catch(() => {})
      await load()
    }
  }
  const openCopy = (id: string) => {
    setOpen(false)
    go({ page: 'instance', id, tab: 'share' })
  }
  const download = (e: SharedListEntry) =>
    run(`dl:${e.id}`, async () => {
      const inst = await api.sharedInst.download(e.id)
      await refreshInstances()
      toast(t('sharedInst.manager.downloaded', { name: e.name }), 'success')
      openCopy(inst.id)
    })

  const row = (e: SharedListEntry) => {
    const inst = here[e.id]
    const behind = inst ? e.rev > (links[inst]?.rev ?? e.rev) : false
    return (
      <div className="setting si-manager-row" key={e.id}>
        <div className="text">
          <b>
            {e.name} <span className={`si-role ${e.role}`}>{roleLabel(e.role, e.roleName)}</span>
          </b>
          <span>
            {game(`${e.mc} ${e.loader}`)} · {t('sharedInst.manager.rev', { rev: e.rev })} · {t('sharedInst.members.title', { count: e.members })}
            {e.role !== 'owner' && ` · ${t('sharedInst.manager.by', { name: e.ownerName || '?' })}`}
            {e.updated ? ` · ${timeAgo(e.updated * 1000)}` : ''}
          </span>
          <span className="si-manager-id">
            {t('sharedInst.manager.id')} <span className="mono">{e.id}</span>
            <button className="btn ghost icon sm" title={t('sharedInst.manager.copyId')} aria-label={t('sharedInst.manager.copyId')} onClick={() => void copy(e.id, t('sharedInst.manager.idCopied'))}>
              <Copy />
            </button>
            <span className={`si-manager-where ${inst ? 'on' : ''}`}>{inst ? t('sharedInst.manager.onPc') : t('sharedInst.manager.notOnPc')}</span>
          </span>
        </div>
        <div className="si-manager-actions">
          {inst ? (
            <>
              {behind && (
                <button className="btn sm" disabled={!!busy} onClick={() => void run(`up:${e.id}`, () => api.sharedInst.pull(inst), t('sharedInst.updated', { rev: e.rev }))}>
                  {busy === `up:${e.id}` ? <Loader2 className="spin" /> : <RefreshCw />} {t('sharedInst.manager.update')}
                </button>
              )}
              <button className="btn sm" onClick={() => openCopy(inst)}>
                <ExternalLink /> {t('sharedInst.manager.open')}
              </button>
            </>
          ) : (
            <button className="btn sm primary" disabled={!!busy} onClick={() => void download(e)}>
              {busy === `dl:${e.id}` ? <Loader2 className="spin" /> : <Download />} {t('sharedInst.manager.download')}
            </button>
          )}
          {e.role === 'owner' ? (
            <button className="btn ghost icon sm danger" title={t('sharedInst.manager.delete')} aria-label={t('sharedInst.manager.delete')} disabled={!!busy} onClick={() => setConfirm({ kind: 'delete', share: e })}>
              <Trash2 />
            </button>
          ) : (
            <button className="btn ghost icon sm" title={t('sharedInst.leave.button')} aria-label={t('sharedInst.leave.button')} disabled={!!busy} onClick={() => setConfirm({ kind: 'leave', share: e })}>
              <LogOut />
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>
        <Users /> {t('sharedInst.manager.button')}
      </button>
      {/* Hidden while a confirm is up (one modal at a time), and back after it. */}
      {open && !confirm && (
        <Modal wide title={t('sharedInst.manager.title')} subtitle={t('sharedInst.manager.hint')} onClose={() => setOpen(false)}>
          {list == null && !error ? (
            <div className="si-loading">
              <Loader2 className="spin" /> {t('sharedInst.loading')}
            </div>
          ) : error && list == null ? (
            <div className="si-error">
              <AlertTriangle /> {error}
              <button className="btn sm" onClick={() => void load()}>
                <RefreshCw /> {t('sharedInst.retry')}
              </button>
            </div>
          ) : (
            <div className="si-manager">
              <h4>{t('sharedInst.manager.mine', { count: owned.length })}</h4>
              {owned.length ? owned.map(row) : <p className="muted">{t('sharedInst.manager.noneMine')}</p>}
              {joined.length > 0 && (
                <>
                  <h4>{t('sharedInst.manager.joined', { count: joined.length })}</h4>
                  {joined.map(row)}
                </>
              )}
            </div>
          )}
        </Modal>
      )}
      {confirm?.kind === 'delete' && (
        <ConfirmModal
          title={t('sharedInst.manager.delete')}
          body={t(confirm.share.onLeave === 'remove' ? 'sharedInst.manager.deleteConfirmRemove' : 'sharedInst.manager.deleteConfirm', { name: confirm.share.name, id: confirm.share.id })}
          confirm={t('sharedInst.manager.delete')}
          onClose={() => setConfirm(null)}
          onConfirm={() => run(`del:${confirm.share.id}`, () => api.sharedInst.deleteShare(confirm.share.id), t('sharedInst.manager.deleted', { name: confirm.share.name })).then(() => setConfirm(null))}
        />
      )}
      {confirm?.kind === 'leave' && (
        <ConfirmModal
          title={t('sharedInst.leave.title')}
          body={
            confirm.share.onLeave === 'remove' && here[confirm.share.id]
              ? t('sharedInst.leave.confirmRemove', { name: confirm.share.name, instance: instances.find((i) => i.id === here[confirm.share.id])?.name ?? confirm.share.name })
              : t('sharedInst.leave.confirm', { name: confirm.share.name })
          }
          confirm={t('sharedInst.leave.button')}
          onClose={() => setConfirm(null)}
          onConfirm={() => run(`leave:${confirm.share.id}`, () => api.sharedInst.leaveShare(confirm.share.id)).then(() => setConfirm(null))}
        />
      )}
    </>
  )
}

function Roles({ inst, role, custom, run }: { inst: Instance; role: SharedRole; custom: SharedCustomRole[]; run: Run }) {
  const [editing, setEditing] = useState<SharedCustomRole[] | null>(null)
  const mine = permsOf(role, custom) ?? []
  const save = (next: SharedCustomRole[]) => run('roles', () => api.sharedInst.saveRoles(inst.id, next).then(() => setEditing(null)), t('sharedInst.roles.saved'))
  return (
    <div className="card si-roles">
      <div className="setting">
        <div className="text">
          <b>{t('sharedInst.roles.title')}</b>
          <span>{t('sharedInst.roles.hint')}</span>
        </div>
        <button className="btn" onClick={() => setEditing(custom.map((r) => ({ ...r, perms: [...r.perms] })))}>
          <Pencil /> {t('sharedInst.roles.edit')}
        </button>
      </div>
      <div className="si-role-table">
        {BUILT_IN.map((r) => (
          <div key={r} className="si-role-row">
            <span className={`si-role ${r}`}>{roleLabel(r, '')}</span>
            <span className="faint">{(permsOf(r, []) ?? []).map((p) => t(`sharedInst.perm.${p}`)).join(', ') || t('sharedInst.perm.none')}</span>
          </div>
        ))}
        {custom.map((r) => (
          <div key={r.id} className="si-role-row">
            <span className="si-role custom">{r.name}</span>
            <span className="faint">{r.perms.map((p) => t(`sharedInst.perm.${p}`)).join(', ') || t('sharedInst.perm.none')}</span>
          </div>
        ))}
      </div>
      {editing && (
        <Modal
          title={t('sharedInst.roles.editTitle')}
          subtitle={t('sharedInst.roles.editHint')}
          wide
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setEditing(null)}>
                {t('common.cancel')}
              </button>
              <button className="btn primary" disabled={editing.some((r) => !r.name.trim())} onClick={() => void save(editing.map((r) => ({ ...r, name: r.name.trim() })))}>
                {t('common.save')}
              </button>
            </>
          }
        >
          <div className="si-role-editor">
            {editing.map((r, i) => (
              <div key={r.id} className="si-role-edit">
                <div className="row">
                  <input
                    className="input grow"
                    value={r.name}
                    maxLength={32}
                    placeholder={t('sharedInst.roles.name')}
                    onChange={(e) => setEditing(editing.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                  />
                  <button className="btn ghost icon sm" title={t('sharedInst.roles.delete')} aria-label={t('sharedInst.roles.delete')} onClick={() => setEditing(editing.filter((_, j) => j !== i))}>
                    <Trash2 />
                  </button>
                </div>
                <div className="si-perms">
                  {PERMS.map((p) => (
                    <label key={p} className={mine.includes(p) ? '' : 'locked'} title={mine.includes(p) ? t(`sharedInst.permHint.${p}`) : t('sharedInst.roles.notYours')}>
                      <input
                        type="checkbox"
                        disabled={!mine.includes(p)}
                        checked={r.perms.includes(p)}
                        onChange={(e) => setEditing(editing.map((x, j) => (j === i ? { ...x, perms: e.target.checked ? [...x.perms, p] : x.perms.filter((q) => q !== p) } : x)))}
                      />
                      {t(`sharedInst.perm.${p}`)}
                    </label>
                  ))}
                </div>
              </div>
            ))}
            <button
              className="btn"
              disabled={editing.length >= 20}
              onClick={() => setEditing([...editing, { id: `c-${Date.now().toString(36)}`, name: '', perms: mine.includes('mods') ? ['mods'] : [] }])}
            >
              <Plus /> {t('sharedInst.roles.add')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function HistoryList({ inst, info }: { inst: Instance; info: SharedInfo }) {
  const share = info.share!
  const [open, setOpen] = useState<number | null>(null)
  const [diffs, setDiffs] = useState<Record<number, SharedDiff | string>>({})
  const items = useMemo(() => {
    const revs = share.revisions.map((r) => ({ at: r.at, rev: r }))
    const events = share.events.filter((e) => e.kind !== 'created').map((e) => ({ at: e.at, event: e }))
    return [...revs, ...events].sort((a, b) => b.at - a.at).slice(0, 80)
  }, [share])
  const show = async (rev: number) => {
    setOpen(open === rev ? null : rev)
    if (diffs[rev]) return
    try {
      const d = await api.sharedInst.revision(inst.id, rev)
      setDiffs((x) => ({ ...x, [rev]: d }))
    } catch (e) {
      setDiffs((x) => ({ ...x, [rev]: bad(e) }))
    }
  }
  return (
    <div className="card si-history">
      <div className="setting">
        <div className="text">
          <b>
            <History /> {t('sharedInst.history.title')}
          </b>
          <span>{t('sharedInst.history.hint')}</span>
        </div>
      </div>
      {items.map((it) =>
        'rev' in it && it.rev ? (
          <div key={`r${it.rev.rev}`} className="si-hist">
            <button className="si-hist-row" onClick={() => void show(it.rev.rev)} aria-expanded={open === it.rev.rev}>
              {open === it.rev.rev ? <ChevronDown /> : <ChevronRight />}
              <PlayerHead who={it.rev.by} name={it.rev.byName} size={20} />
              <span className="grow ellipsis">
                {it.rev.rev === 1
                  ? t('sharedInst.history.created', { name: it.rev.byName || '?' })
                  : it.rev.note === 'access'
                    ? t('shareLocks.history.access', { name: it.rev.byName || '?' })
                    : t('sharedInst.history.published', { name: it.rev.byName || '?', added: it.rev.added, removed: it.rev.removed, changed: it.rev.changed })}
                {it.rev.rev > 1 && it.rev.base && ` · ${t('sharedInst.kind.version')}`}
                {it.rev.rev > 1 && it.rev.note && it.rev.note !== 'access' && <i className="faint"> “{it.rev.note}”</i>}
              </span>
              <span className="faint">
                #{it.rev.rev} · {timeAgo(it.rev.at * 1000)}
              </span>
            </button>
            {open === it.rev.rev &&
              (typeof diffs[it.rev.rev] === 'string' ? (
                <div className="si-note warn">{diffs[it.rev.rev] as string}</div>
              ) : diffs[it.rev.rev] ? (
                <DiffList diff={diffs[it.rev.rev] as SharedDiff} />
              ) : (
                <div className="si-loading">
                  <Loader2 className="spin" />
                </div>
              ))}
          </div>
        ) : 'event' in it && it.event ? (
          <div key={`e${it.event.at}${it.event.kind}${it.event.target}`} className="si-hist si-hist-row event">
            <Users />
            <span className="grow ellipsis">
              {it.event.kind === 'code' && it.event.detail === 'off'
                ? t('sharedInst.event.codeOff', { name: it.event.byName || '?' })
                : it.event.kind === 'joined' && it.event.detail === 'code'
                  ? t('sharedInst.event.joinedCode', { name: it.event.byName || '?' })
                  : it.event.kind === 'settings'
                    ? t(it.event.detail === 'onLeave=remove' ? 'sharedInst.event.onLeaveRemove' : 'sharedInst.event.onLeaveKeep', { name: it.event.byName || '?' })
                    : t(`sharedInst.event.${it.event.kind}`, { name: it.event.byName || '?', target: it.event.targetName || '?', detail: it.event.detail })}
            </span>
            <span className="faint">{timeAgo(it.event.at * 1000)}</span>
          </div>
        ) : null
      )}
    </div>
  )
}

function Rename({ inst, name, run }: { inst: Instance; name: string; run: Run }) {
  const [value, setValue] = useState(name)
  useEffect(() => setValue(name), [name])
  return (
    <div className="setting">
      <div className="text">
        <b>{t('sharedInst.rename.title')}</b>
        <span>{t('sharedInst.rename.hint')}</span>
      </div>
      <div className="control">
        <input className="input" value={value} maxLength={64} onChange={(e) => setValue(e.target.value)} aria-label={t('sharedInst.rename.title')} />
      </div>
      <button className="btn" disabled={!value.trim() || value.trim() === name} onClick={() => void run('rename', () => api.sharedInst.rename(inst.id, value.trim()))}>
        {t('common.save')}
      </button>
    </div>
  )
}
