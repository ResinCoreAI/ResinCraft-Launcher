// Admin → FreeMcHosting → Find servers partner key (relay fmch_partner.rs), as on the dashboard's FreeMcHosting page:
// the client id and key FreeMcHosting lists players' servers in Find servers with. Make, rotate or revoke it; the
// relay keeps only the key's hash, so the key is shown here once (with Copy), from the create or rotate answer.
import { useState } from 'react'
import { Copy, KeyRound, Loader2, RefreshCw, Trash2 } from 'lucide-react'
import { t, type Key } from '../../i18n'
import { useStore } from '../../store'
import { ConfirmModal, useCopy } from '../ui'
import { ago, post, Stat, useAdmin } from './common'

interface PartnerKeyInfo {
  clientId: string
  created: number
  createdBy: string
  rotated?: number | null
  lastUsed?: number | null
  callsToday: number
  callsTotal: number
  perHour: number
}

/** The create and rotate answers: the only time the key is ever sent. */
interface Made {
  clientId: string
  key: string
  partner: PartnerKeyInfo | null
}

export function FmchPartner() {
  // Relays before 2.1.9 leave `partner` out: no card.
  const { data, reload } = useAdmin<{ partner?: PartnerKeyInfo | null }>('/api/fmch-admin')
  const { toast } = useStore()
  const copy = useCopy()
  const [fresh, setFresh] = useState<{ clientId: string; key: string }>()
  const [asking, setAsking] = useState<'rotate' | 'revoke'>()
  const [busy, setBusy] = useState(false)
  if (!data || data.partner === undefined) return null
  const p = data.partner

  const run = async (what: 'create' | 'rotate' | 'revoke', done: Key) => {
    setBusy(true)
    try {
      const r = await post<Made | { ok: boolean }>(`/api/fmch-admin/partner/${what}`)
      setFresh('key' in r ? { clientId: r.clientId, key: r.key } : undefined)
      toast(t(done), 'success')
      await reload()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="settings-section">
      <h3>{t('servers.admin.fmch.partner.title')}</h3>
      <p className="hint">{t('servers.admin.fmch.partner.lead')}</p>
      {fresh && (
        <div className="card">
          <p className="hint bad">{t('servers.admin.fmch.partner.copyNow')}</p>
          {(
            [
              ['servers.admin.fmch.partner.clientId', fresh.clientId],
              ['servers.admin.fmch.partner.key', fresh.key]
            ] as [Key, string][]
          ).map(([label, value]) => (
            <div className="list-row" key={label}>
              <div className="grow">
                <div className="title">{t(label)}</div>
                <div className="file mono" style={{ overflowWrap: 'anywhere', userSelect: 'text' }}>
                  {value}
                </div>
              </div>
              <button className="btn sm" onClick={() => void copy(value)}>
                <Copy /> {t('servers.admin.fmch.partner.copy')}
              </button>
            </div>
          ))}
          <div className="row wrap">
            <button className="btn sm" onClick={() => setFresh(undefined)}>
              {t('servers.admin.fmch.partner.done')}
            </button>
          </div>
        </div>
      )}
      {p ? (
        <>
          <div className="stats admin-stats">
            <Stat label={t('servers.admin.fmch.partner.lastUsed')} value={p.lastUsed ? ago(p.lastUsed) : t('servers.admin.fmch.partner.never')} />
            <Stat label={t('servers.admin.fmch.partner.callsToday')} value={p.callsToday} />
            <Stat label={t('servers.admin.fmch.partner.callsTotal')} value={p.callsTotal} />
          </div>
          <div className="list">
            <div className="list-row">
              <div className="grow">
                <div className="title">
                  {t('servers.admin.fmch.partner.clientId')}{' '}
                  <button className="text-btn mono" title={p.clientId} onClick={() => void copy(p.clientId)}>
                    {p.clientId}
                  </button>
                </div>
                <div className="file">
                  {t('servers.admin.fmch.partner.made', { ago: ago(p.created), by: p.createdBy || '—', perHour: String(p.perHour) })}
                  {p.rotated ? ` ${t('servers.admin.fmch.partner.rotatedAt', { ago: ago(p.rotated) })}` : ''}
                </div>
              </div>
              <button className="btn sm" disabled={busy} onClick={() => setAsking('rotate')}>
                <RefreshCw /> {t('servers.admin.fmch.partner.rotate')}
              </button>
              <button className="btn sm ghost danger" disabled={busy} onClick={() => setAsking('revoke')}>
                <Trash2 /> {t('servers.admin.fmch.partner.revoke')}
              </button>
            </div>
          </div>
        </>
      ) : (
        <div className="row wrap">
          <span className="hint">{t('servers.admin.fmch.partner.none')}</span>
          <button className="btn sm primary" disabled={busy} onClick={() => void run('create', 'servers.admin.fmch.partner.madeToast')}>
            {busy ? <Loader2 className="spin" /> : <KeyRound />} {t('servers.admin.fmch.partner.create')}
          </button>
        </div>
      )}
      {asking && (
        <ConfirmModal
          title={t(asking === 'rotate' ? 'servers.admin.fmch.partner.rotateTitle' : 'servers.admin.fmch.partner.revokeTitle')}
          body={t(asking === 'rotate' ? 'servers.admin.fmch.partner.rotateBody' : 'servers.admin.fmch.partner.revokeBody')}
          confirm={t(asking === 'rotate' ? 'servers.admin.fmch.partner.rotate' : 'servers.admin.fmch.partner.revoke')}
          onClose={() => setAsking(undefined)}
          onConfirm={async () => void (await run(asking, asking === 'rotate' ? 'servers.admin.fmch.partner.rotated' : 'servers.admin.fmch.partner.revoked'))}
        />
      )}
    </div>
  )
}
