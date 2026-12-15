// Admin → Public listings: every shared instance its owner listed publicly (relay-server instshare.rs), with the
// reports players sent about it. A listing can be hidden from the list with a note its owner sees, shown again, or
// have its reports cleared.
import { useState } from 'react'
import { ChevronDown, ChevronRight, Earth, EyeOff, Eye, Flag, Eraser } from 'lucide-react'
import { t } from '../../i18n'
import { Modal } from '../ui'
import { ago, Loading, shortId, Stat, useAct, useAdmin, when } from './common'
import '../../share-page.css'

interface Listing {
  id: string
  name: string
  title: string
  ownerName?: string | null
  owner: string
  members: number
  listed: boolean
  joinable: boolean
  hidden: boolean
  hiddenNote?: string | null
  hiddenBy?: string | null
  hiddenAt?: number | null
  category: string
  tags: string[]
  blurb: string
  reports: number
  lastReport?: number | null
  recent: { at: number; by: string; byName?: string | null; reason: string; text: string }[]
}
interface ListingsAnswer {
  listings: Listing[]
  totals: { listed: number; hidden: number; reported: number }
}

type Filter = 'all' | 'reported' | 'hidden'
const REASONS = ['spam', 'abuse', 'scam', 'nsfw', 'other'] as const

export function PublicSharesAdmin() {
  const { data, error, reload } = useAdmin<ListingsAnswer>('/api/shares/public', 60_000)
  const act = useAct(reload)
  const [filter, setFilter] = useState<Filter>('all')
  const [open, setOpen] = useState<string | null>(null)
  const [hiding, setHiding] = useState<Listing | null>(null)
  const [note, setNote] = useState('')
  if (!data) return <Loading error={error} />
  const shown = data.listings
    .filter((l) => (filter === 'reported' ? l.reports > 0 : filter === 'hidden' ? l.hidden : true))
    .sort((a, b) => b.reports - a.reports || (b.lastReport ?? 0) - (a.lastReport ?? 0) || b.members - a.members)
  const reason = (r: string) => ((REASONS as readonly string[]).includes(r) ? t(`sharePage.reason.${r as (typeof REASONS)[number]}`) : r)
  return (
    <>
      <div className="stats admin-stats">
        <Stat label={t('sharePage.admin.statListed')} value={data.totals.listed} />
        <Stat label={t('sharePage.admin.statReported')} value={data.totals.reported} />
        <Stat label={t('sharePage.admin.statHidden')} value={data.totals.hidden} />
      </div>
      <p className="hint">{t('sharePage.admin.hint')}</p>
      <div className="segmented admin-filter">
        {(['all', 'reported', 'hidden'] as Filter[]).map((f) => (
          <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>
            {t(`sharePage.admin.filter.${f}`)}
          </button>
        ))}
      </div>
      <div className="card admin-items">
        {shown.length === 0 && <div className="setting muted">{t('sharePage.admin.none')}</div>}
        {shown.map((l) => (
          <div key={l.id} className="sp-admin-row">
            <div className="setting">
              <button className="btn ghost icon sm" aria-expanded={open === l.id} aria-label={t('sharePage.admin.reports')} disabled={!l.recent.length} onClick={() => setOpen(open === l.id ? null : l.id)}>
                {open === l.id ? <ChevronDown /> : <ChevronRight />}
              </button>
              <Earth />
              <div className="text">
                <b>
                  {l.title || l.name}
                  {l.hidden && <span className="chip danger">{t('sharePage.admin.hiddenChip')}</span>}
                  {!l.listed && <span className="chip">{t('sharePage.admin.unlisted')}</span>}
                  {l.reports > 0 && (
                    <span className="chip warn">
                      <Flag /> {l.reports}
                    </span>
                  )}
                </b>
                <span>
                  <span className="mono">{l.id}</span> · {t('sharedInst.admin.owner', { name: l.ownerName || shortId(l.owner) })} · {t('sharedInst.members.title', { count: l.members })} · {l.category}
                  {l.tags.length > 0 && ` · ${l.tags.map((x) => `#${x}`).join(' ')}`}
                  {l.lastReport ? ` · ${t('sharePage.admin.lastReport', { when: ago(l.lastReport) })}` : ''}
                </span>
                {l.blurb && <span className="faint">{l.blurb}</span>}
                {l.hidden && (
                  <span className="faint">
                    {t('sharePage.admin.hiddenBy', { who: l.hiddenBy || '?', when: when(l.hiddenAt), note: l.hiddenNote || '—' })}
                  </span>
                )}
              </div>
              {l.reports > 0 && (
                <button className="btn sm" onClick={() => void act('/api/shares/public/reports/clear', { id: l.id }, 'sharePage.admin.cleared')}>
                  <Eraser /> {t('sharePage.admin.clear')}
                </button>
              )}
              {l.hidden ? (
                <button className="btn sm" onClick={() => void act('/api/shares/public/hide', { id: l.id, hidden: false, note: '' }, 'sharePage.admin.unhidden', { name: l.title || l.name })}>
                  <Eye /> {t('sharePage.admin.unhide')}
                </button>
              ) : (
                <button
                  className="btn sm danger"
                  onClick={() => {
                    setNote('')
                    setHiding(l)
                  }}
                >
                  <EyeOff /> {t('sharePage.admin.hide')}
                </button>
              )}
            </div>
            {open === l.id && (
              <div className="sp-admin-reports">
                {l.recent.map((r, i) => (
                  <div key={i} className="si-change">
                    <span className="si-kind removed">{reason(r.reason)}</span>
                    <span className="grow">{r.text || <i className="faint">{t('sharePage.admin.noText')}</i>}</span>
                    <span className="faint">
                      {r.byName || shortId(r.by)} · {ago(r.at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      {hiding && (
        <Modal
          title={t('sharePage.admin.hideTitle', { name: hiding.title || hiding.name })}
          subtitle={t('sharePage.admin.hideLead')}
          onClose={() => setHiding(null)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setHiding(null)}>
                {t('common.cancel')}
              </button>
              <button
                className="btn danger solid"
                onClick={async () => {
                  if (await act('/api/shares/public/hide', { id: hiding.id, hidden: true, note: note.trim() }, 'sharePage.admin.hiddenDone', { name: hiding.title || hiding.name })) setHiding(null)
                }}
              >
                <EyeOff /> {t('sharePage.admin.hide')}
              </button>
            </>
          }
        >
          <label className="field">
            <span>{t('sharePage.admin.note')}</span>
            <textarea className="input" rows={3} maxLength={300} value={note} autoFocus onChange={(e) => setNote(e.target.value)} />
          </label>
        </Modal>
      )}
    </>
  )
}
