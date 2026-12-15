// Admin → Capes: players' custom capes on the relay (relay-server src/server/capes.rs), as on the relay dashboard's
// Capes page. Capes show at once, so this is where reports land: hide a picture (everywhere it's used, and it can't
// be uploaded again), dismiss the reports, or block a player from uploading.
import { useEffect, useState } from 'react'
import { Ban, Eraser, Eye, EyeOff, Flag, Shirt, UserCheck } from 'lucide-react'
import { t } from '../../i18n'
import { Modal } from '../ui'
import { ago, AskModal, get, Loading, shortId, size, Stat, useAct, useAdmin, when } from './common'
import '../../capes.css'

interface AdminCape {
  id: string
  owner: string
  ownerName: string
  name: string
  hash: string
  width: number
  height: number
  bytes: number
  createdAt: number
  hidden: boolean
  worn: number
  reports: number
  ownerBlocked: boolean
}
interface Reported {
  hash: string
  count: number
  lastAt: number
  recent: { at: number; by: string; byName?: string; game?: string; reason: string }[]
  capes: { id: string; owner: string; ownerName: string; name: string }[]
  hidden: boolean
}
interface Blocked {
  uuid: string
  name: string
  reason: string
  by: string
  at: number
}
interface CapesAnswer {
  capes: AdminCape[]
  reports: Reported[]
  blocked: Blocked[]
  totals: { capes: number; players: number; worn: number; reported: number; hidden: number; blocked: number; bytes: number }
  limits: { perPlayer: number; pngKb: number; uploadsPerHour: number }
}
type Filter = 'recent' | 'reported' | 'hidden'

/** Pictures already fetched, by hash (they never change: the hash is of the picture). */
const pictures = new Map<string, string>()

/** A cape's picture, through the admin API (which also serves hidden ones). */
function CapeImg({ hash }: { hash: string }) {
  const [src, setSrc] = useState(pictures.get(hash))
  useEffect(() => {
    let live = true
    if (pictures.has(hash)) setSrc(pictures.get(hash))
    else
      get<{ png: string }>(`/api/capes-admin/png?hash=${hash}`).then(
        (r) => {
          pictures.set(hash, r.png)
          if (live) setSrc(r.png)
        },
        () => live && setSrc(undefined)
      )
    return () => {
      live = false
    }
  }, [hash])
  return src ? <img className="cape-img" src={src} alt="" width={128} height={64} /> : <span className="cape-img" />
}

export function CapesAdmin() {
  const [filter, setFilter] = useState<Filter>('recent')
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    const h = setTimeout(() => setSearch(q.trim()), 300)
    return () => clearTimeout(h)
  }, [q])
  const { data, error, reload } = useAdmin<CapesAnswer>(`/api/capes-admin?filter=${filter}${search ? `&q=${encodeURIComponent(search)}` : ''}`, 60_000)
  const act = useAct(reload)
  const [hiding, setHiding] = useState<{ hash: string; name: string }>()
  const [note, setNote] = useState('')
  const [blocking, setBlocking] = useState<{ uuid?: string; name: string }>()
  const [blockForm, setBlockForm] = useState(false)
  if (!data) return <Loading error={error} />
  const T = data.totals
  return (
    <>
      <div className="stats admin-stats">
        <Stat label={t('capes.admin.statCapes')} value={T.capes} />
        <Stat label={t('capes.admin.statPlayers')} value={T.players} />
        <Stat label={t('capes.admin.statWorn')} value={T.worn} />
        <Stat label={t('capes.admin.statReported')} value={T.reported} tone={T.reported ? 'warn' : undefined} />
        <Stat label={t('capes.admin.statHidden')} value={T.hidden} />
        <Stat label={t('capes.admin.statBlocked')} value={T.blocked} />
      </div>
      <p className="hint">{t('capes.admin.lead')}</p>
      <p className="hint">
        {t('capes.admin.limits', { perPlayer: data.limits.perPlayer, pngKb: data.limits.pngKb, uploads: data.limits.uploadsPerHour })} · {size(T.bytes)}
      </p>

      <h3>{t('capes.admin.reports')}</h3>
      <div className="card admin-items">
        {data.reports.length === 0 && <div className="setting muted">{t('capes.admin.noReports')}</div>}
        {data.reports.map((r) => {
          const first = r.capes[0]
          return (
            <div key={r.hash} className="setting">
              <CapeImg hash={r.hash} />
              <div className="text cc-admin-text">
                <b>
                  {first?.name ?? r.hash.slice(0, 12)}
                  <span className="chip warn">
                    <Flag /> {t('capes.admin.reportCount', { count: r.count })}
                  </span>
                  {r.hidden && <span className="chip danger">{t('capes.hidden')}</span>}
                </b>
                <span>
                  {r.capes.map((c) => c.ownerName || shortId(c.owner)).join(', ')} · {ago(r.lastAt)}
                </span>
                {r.recent.map((x, i) => (
                  <span key={i} className="faint">
                    “{x.reason || '—'}” · {x.byName || shortId(x.by)} · {ago(x.at)}
                  </span>
                ))}
              </div>
              <button className="btn sm" onClick={() => void act('/api/capes-admin/reports/dismiss', { hash: r.hash }, 'capes.admin.dismissed')}>
                <Eraser /> {t('capes.admin.dismiss')}
              </button>
              {!r.hidden && (
                <button
                  className="btn sm danger"
                  onClick={() => {
                    setNote('')
                    setHiding({ hash: r.hash, name: first?.name ?? r.hash.slice(0, 12) })
                  }}
                >
                  <EyeOff /> {t('capes.admin.hide')}
                </button>
              )}
            </div>
          )
        })}
      </div>

      <h3>{t('capes.admin.capes')}</h3>
      <div className="row wrap" style={{ gap: 8, marginBottom: 8 }}>
        <input className="input grow" value={q} placeholder={t('capes.admin.search')} spellCheck={false} onChange={(e) => setQ(e.target.value)} />
        <div className="segmented admin-filter">
          {(['recent', 'reported', 'hidden'] as Filter[]).map((f) => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
              {t(`capes.admin.filter.${f}`)}
            </button>
          ))}
        </div>
      </div>
      <div className="card admin-items">
        {data.capes.length === 0 && <div className="setting muted">{t('capes.admin.none')}</div>}
        {data.capes.map((c) => (
          <div key={c.id} className="setting">
            <CapeImg hash={c.hash} />
            <div className="text cc-admin-text">
              <b>
                {c.name}
                {c.hidden && <span className="chip danger">{t('capes.hidden')}</span>}
                {c.reports > 0 && (
                  <span className="chip warn">
                    <Flag /> {c.reports}
                  </span>
                )}
                {c.ownerBlocked && <span className="chip">{t('capes.admin.ownerBlocked')}</span>}
              </b>
              <span>
                {t('capes.admin.owner', { name: c.ownerName || shortId(c.owner) })} · <span className="mono">{c.owner}</span>
              </span>
              <span className="faint">
                {c.width}×{c.height} · {size(c.bytes)} · {when(c.createdAt)}
                {c.worn > 0 && ` · ${t('capes.admin.worn', { count: c.worn })}`}
              </span>
            </div>
            {c.hidden ? (
              <button className="btn sm" onClick={() => void act('/api/capes-admin/hide', { hash: c.hash, hidden: false, note: '' }, 'capes.admin.unhiddenDone')}>
                <Eye /> {t('capes.admin.unhide')}
              </button>
            ) : (
              <button
                className="btn sm danger"
                onClick={() => {
                  setNote('')
                  setHiding({ hash: c.hash, name: c.name })
                }}
              >
                <EyeOff /> {t('capes.admin.hide')}
              </button>
            )}
            {c.ownerBlocked ? (
              <button className="btn sm" onClick={() => void act('/api/capes-admin/block', { uuid: c.owner, blocked: false }, 'capes.admin.unblockedDone', { name: c.ownerName || shortId(c.owner) })}>
                <UserCheck /> {t('capes.admin.unblock')}
              </button>
            ) : (
              <button className="btn sm" onClick={() => setBlocking({ uuid: c.owner, name: c.ownerName || shortId(c.owner) })}>
                <Ban /> {t('capes.admin.block')}
              </button>
            )}
          </div>
        ))}
      </div>

      <div className="row" style={{ marginTop: 16 }}>
        <h3 className="grow" style={{ margin: 0 }}>
          {t('capes.admin.blocked')}
        </h3>
        <button className="btn sm" onClick={() => setBlockForm(true)}>
          <Ban /> {t('capes.admin.block')}
        </button>
      </div>
      <div className="card admin-items" style={{ marginTop: 8 }}>
        {data.blocked.length === 0 && <div className="setting muted">{t('capes.admin.noBlocked')}</div>}
        {data.blocked.map((b) => (
          <div key={b.uuid} className="setting">
            <Shirt />
            <div className="text cc-admin-text">
              <b>{b.name || shortId(b.uuid)}</b>
              <span>
                <span className="mono">{b.uuid}</span> · {t('capes.admin.blockedBy', { who: b.by || '?', when: ago(b.at) })}
              </span>
              {b.reason && <span className="faint">{b.reason}</span>}
            </div>
            <button className="btn sm" onClick={() => void act('/api/capes-admin/block', { uuid: b.uuid, blocked: false }, 'capes.admin.unblockedDone', { name: b.name || shortId(b.uuid) })}>
              <UserCheck /> {t('capes.admin.unblock')}
            </button>
          </div>
        ))}
      </div>

      {hiding && (
        <Modal
          title={t('capes.admin.hideTitle', { name: hiding.name })}
          subtitle={t('capes.admin.hideLead')}
          onClose={() => setHiding(undefined)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setHiding(undefined)}>
                {t('common.cancel')}
              </button>
              <button
                className="btn danger solid"
                onClick={async () => {
                  if (await act('/api/capes-admin/hide', { hash: hiding.hash, hidden: true, note: note.trim() }, 'capes.admin.hiddenDone')) setHiding(undefined)
                }}
              >
                <EyeOff /> {t('capes.admin.hide')}
              </button>
            </>
          }
        >
          <label className="field">
            <span>{t('capes.admin.note')}</span>
            <input className="input" autoFocus value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          </label>
        </Modal>
      )}
      {blocking && (
        <AskModal
          title={t('capes.admin.blockTitle', { name: blocking.name })}
          body={<p className="hint">{t('capes.admin.blockLead')}</p>}
          fields={[{ key: 'reason', label: t('capes.admin.reason') }]}
          confirm={t('capes.admin.block')}
          danger
          onSubmit={(v) => act('/api/capes-admin/block', { uuid: blocking.uuid, blocked: true, reason: v.reason.trim() }, 'capes.admin.blockedDone', { name: blocking.name })}
          onClose={() => setBlocking(undefined)}
        />
      )}
      {blockForm && (
        <AskModal
          title={t('capes.admin.block')}
          body={<p className="hint">{t('capes.admin.blockLead')}</p>}
          fields={[
            { key: 'who', label: t('capes.admin.blockWho') },
            { key: 'reason', label: t('capes.admin.reason') }
          ]}
          confirm={t('capes.admin.block')}
          danger
          onSubmit={(v) => {
            const who = v.who.trim()
            if (!who) return Promise.resolve(false)
            const isUuid = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(who)
            return act('/api/capes-admin/block', { ...(isUuid ? { uuid: who } : { name: who }), blocked: true, reason: v.reason.trim() }, 'capes.admin.blockedDone', { name: who })
          }}
          onClose={() => setBlockForm(false)}
        />
      )}
    </>
  )
}
