// Admin → Shared instances: every share on the relay with its owner, members and the storage its custom files take
// (relay-server's instshare.rs, the relay's Shares page). Files Modrinth or CurseForge host take none: each player
// downloads those from there. Delete removes a share for everyone, like its owner deleting it.
import { useState } from 'react'
import { Trash2, Users } from 'lucide-react'
import { t } from '../../i18n'
import { ConfirmModal } from '../ui'
import { ago, Loading, shortId, size, Stat, useAct, useAdmin } from './common'

interface ShareRow {
  id: string
  name: string
  owner: string
  ownerName?: string | null
  rev: number
  members: number
  blobs: number
  bytes: number
  created: number
  updated: number
  code: boolean
  /** The owner's choice for members' copies when they're out (relays from before leave it out: keep). */
  onLeave?: 'keep' | 'remove'
}
interface SharesAnswer {
  shares: ShareRow[]
  totals: { shares: number; blobs: number; bytes: number }
  caps: { shareBytes: number; fileBytes: number }
  /** The relay's disk cache for shares' files (relays from before it leave it out). */
  cache?: { on: boolean; bytes: number; capBytes: number; hits: number; misses: number; hitRate: number | null }
}

export function SharesAdmin() {
  const { data, error, reload } = useAdmin<SharesAnswer>('/api/shares')
  const act = useAct(reload)
  const [deleting, setDeleting] = useState<ShareRow>()
  if (!data) return <Loading error={error} />
  return (
    <>
      <div className="stats admin-stats">
        <Stat label={t('sharedInst.admin.statShares')} value={data.totals.shares} />
        <Stat label={t('sharedInst.admin.statStored')} value={size(data.totals.bytes)} />
        <Stat label={t('sharedInst.admin.statFiles')} value={data.totals.blobs} />
        <Stat label={t('sharedInst.admin.statCaps')} value={`${size(data.caps.shareBytes)} · ${size(data.caps.fileBytes)}`} />
        {data.cache && (
          <Stat
            label={t('sharedInst.admin.statCache')}
            value={data.cache.on ? t('sharedInst.admin.cacheOf', { size: size(data.cache.bytes), cap: size(data.cache.capBytes) }) : t('sharedInst.admin.cacheOff')}
          />
        )}
        {data.cache?.on && (
          <Stat
            label={t('sharedInst.admin.statHitRate')}
            value={data.cache.hitRate == null ? '—' : t('sharedInst.admin.hitRate', { percent: Math.round(data.cache.hitRate * 100), count: data.cache.hits + data.cache.misses })}
          />
        )}
      </div>
      <p className="hint">{t('sharedInst.admin.hint')}</p>
      <div className="card admin-items">
        {data.shares.length === 0 && <div className="setting muted">{t('sharedInst.admin.none')}</div>}
        {data.shares.map((s) => (
          <div key={s.id} className="setting">
            <Users />
            <div className="text">
              <b>{s.name}</b>
              <span>
                <span className="mono">{s.id}</span> · {t('sharedInst.admin.owner', { name: s.ownerName || shortId(s.owner) })} · {t('sharedInst.members.title', { count: s.members })} ·{' '}
                {t('sharedInst.manager.rev', { rev: s.rev })} · {t('sharedInst.admin.stored', { size: size(s.bytes), count: s.blobs })} · {ago(s.updated)}
                {s.code && ` · ${t('sharedInst.admin.hasCode')}`}
                {s.onLeave === 'remove' && ` · ${t('sharedInst.admin.removesCopies')}`}
              </span>
            </div>
            <button className="btn sm danger" onClick={() => setDeleting(s)}>
              <Trash2 /> {t('sharedInst.manager.delete')}
            </button>
          </div>
        ))}
      </div>
      {deleting && (
        <ConfirmModal
          title={t('sharedInst.manager.delete')}
          body={t('sharedInst.admin.deleteConfirm', { name: deleting.name, id: deleting.id, owner: deleting.ownerName || shortId(deleting.owner) })}
          confirm={t('sharedInst.manager.delete')}
          onClose={() => setDeleting(undefined)}
          onConfirm={async () => {
            await act('/api/shares/delete', { id: deleting.id }, 'sharedInst.manager.deleted', { name: deleting.name })
            setDeleting(undefined)
          }}
        />
      )}
    </>
  )
}
