// Admin → FreeMcHosting: players' FMCH links on the relay (relay fmch.rs), as on the dashboard's FreeMcHosting page:
// whether it's set up (never a secret), linked accounts, calls to FMCH today, recent errors, and Unlink.
import { useState } from 'react'
import { Unlink } from 'lucide-react'
import { t } from '../../i18n'
import { ConfirmModal, useCopy } from '../ui'
import { ago, Loading, shortId, Stat, useAct, useAdmin, when } from './common'

interface FmchLinkRow {
  uuid: string
  name: string
  fmchId: string
  fmchName: string
  linkedAt: number
  lastUsed?: number | null
}
interface FmchErrorRow {
  at: number
  uuid: string
  name: string
  what: string
}
interface FmchAdminData {
  configured: boolean
  partnerReady: boolean
  /** relay.toml [fmch] keys still empty (names only). */
  missing: string[]
  apiHost: string
  redirectUrl: string
  linked: number
  day: string
  callsToday: number
  errors: FmchErrorRow[]
  accounts: FmchLinkRow[]
}

export function FmchAdmin() {
  const { data, error, reload } = useAdmin<FmchAdminData>('/api/fmch-admin', 30_000)
  const act = useAct(reload)
  const copy = useCopy()
  const [unlinking, setUnlinking] = useState<FmchLinkRow>()
  if (!data) return <Loading error={error} />
  const linkKeys = data.missing.filter((k) => k !== 'api_key' && k !== 'partner_id')

  return (
    <>
      <p className="hint">{t('servers.admin.fmch.lead')}</p>
      {!data.configured && <p className="hint bad">{t('servers.admin.fmch.notSetUp', { keys: linkKeys.join(', ') || '[fmch]' })}</p>}
      {!data.partnerReady && <p className="hint">{t('servers.admin.fmch.noPartner')}</p>}
      <p className="hint">{t('servers.admin.fmch.callback', { url: data.redirectUrl })}</p>
      <div className="stats admin-stats">
        <Stat label={t('servers.admin.fmch.linked')} value={data.linked} />
        <Stat label={t('servers.admin.fmch.calls')} value={data.callsToday} />
        <Stat label={t('servers.admin.fmch.errors')} value={data.errors.length} tone={data.errors.length ? 'warn' : 'ok'} />
      </div>

      <div className="settings-section">
        <h3>{t('servers.admin.fmch.players')}</h3>
        {data.accounts.length === 0 ? (
          <p className="hint">{t('servers.admin.fmch.empty')}</p>
        ) : (
          <div className="list">
            {data.accounts.map((a) => (
              <div className="list-row" key={a.uuid}>
                <div className="grow">
                  <div className="title">
                    {a.name || shortId(a.uuid)} <span className="hint">{a.fmchName || a.fmchId}</span>
                  </div>
                  <div className="file">
                    <button className="text-btn mono" title={a.uuid} onClick={() => void copy(a.uuid)}>
                      {shortId(a.uuid)}
                    </button>{' '}
                    · {t('servers.admin.fmch.col.fmch')}: <span className="mono">{a.fmchId}</span> · <span title={when(a.linkedAt)}>{t('servers.admin.fmch.col.linked')}: {ago(a.linkedAt)}</span> ·{' '}
                    {t('servers.admin.fmch.col.last')}: {ago(a.lastUsed)}
                  </div>
                </div>
                <button className="btn sm ghost danger" onClick={() => setUnlinking(a)}>
                  <Unlink /> {t('servers.admin.fmch.unlink')}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="settings-section">
        <h3>{t('servers.admin.fmch.errors')}</h3>
        {data.errors.length === 0 ? (
          <p className="hint">{t('servers.admin.fmch.noErrors')}</p>
        ) : (
          <div className="list">
            {data.errors.map((e, i) => (
              <div className="list-row" key={`${e.at}-${i}`}>
                <div className="grow">
                  <div className="title">
                    {e.name || '—'} <span className="hint" title={when(e.at)}>{ago(e.at)}</span>
                  </div>
                  <div className="file">{e.what}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {unlinking && (
        <ConfirmModal
          title={t('servers.admin.fmch.unlinkTitle', { name: unlinking.name || shortId(unlinking.uuid) })}
          body={t('servers.admin.fmch.unlinkBody', { account: unlinking.fmchName || unlinking.fmchId })}
          confirm={t('servers.admin.fmch.unlink')}
          onClose={() => setUnlinking(undefined)}
          onConfirm={async () => void (await act('/api/fmch-admin/unlink', { uuid: unlinking.uuid }, 'servers.admin.fmch.unlinked', { name: unlinking.name }))}
        />
      )}
    </>
  )
}
