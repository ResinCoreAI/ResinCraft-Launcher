// Admin → Resin Accounts: the relay's own player accounts (relay resinacc.rs), as on the dashboard's Resin Accounts
// page: whether new ones can be made and how many per address a day, the list (search), and for each one a new
// password, deleting it, or merging it into another account.
import { useEffect, useState } from 'react'
import { KeyRound, Merge, Save, Search, Trash2 } from 'lucide-react'
import { t } from '../../i18n'
import { ConfirmModal, Modal, Switch, useCopy } from '../ui'
import { ago, AskModal, Loading, post, shortId, useAct, useAdmin, when } from './common'

interface ResinRow {
  uuid: string
  name: string
  code?: string
  created: number
  lastSeen?: number | null
  mergedInto?: string | null
  mergedName?: string | null
  mergedAt?: number | null
  banned?: boolean
}
interface ResinSettings {
  enabled: boolean
  perIpPerDay: number
}
interface ResinAdminData {
  settings: ResinSettings
  accounts: ResinRow[]
  total: number
}

export function ResinAccountsAdmin() {
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const { data, error, reload } = useAdmin<ResinAdminData>(`/api/resin-admin${search ? `?q=${encodeURIComponent(search)}` : ''}`, 60_000)
  const act = useAct(reload)
  const copy = useCopy()
  const [s, setS] = useState<ResinSettings>()
  const [resetting, setResetting] = useState<ResinRow>()
  const [newPassword, setNewPassword] = useState<{ name: string; password: string }>()
  const [deleting, setDeleting] = useState<ResinRow>()
  const [merging, setMerging] = useState<ResinRow>()
  useEffect(() => {
    if (data && !s) setS(data.settings)
  }, [data])
  // Typing searches after a short pause.
  useEffect(() => {
    const h = setTimeout(() => setSearch(q.trim()), 350)
    return () => clearTimeout(h)
  }, [q])
  if (!data || !s) return <Loading error={error} />
  const changed = s.enabled !== data.settings.enabled || s.perIpPerDay !== data.settings.perIpPerDay
  const perIpOk = Number.isInteger(s.perIpPerDay) && s.perIpPerDay >= 1 && s.perIpPerDay <= 50

  return (
    <>
      <p className="hint">{t('servers.admin.resin.lead')}</p>

      <div className="settings-section">
        <div className="card">
          <div className="setting">
            <div className="text">
              <b>{t('servers.admin.resin.enabled')}</b>
              <span>{t('servers.admin.resin.enabledHint')}</span>
            </div>
            <Switch on={s.enabled} onChange={(v) => setS({ ...s, enabled: v })} label={t('servers.admin.resin.enabled')} />
          </div>
          <div className="setting">
            <div className="text">
              <b>{t('servers.admin.resin.perIp')}</b>
              <span>{t('servers.admin.resin.perIpHint')}</span>
            </div>
            <input className="input" type="number" min={1} max={50} style={{ width: 90 }} value={s.perIpPerDay} onChange={(e) => setS({ ...s, perIpPerDay: Number(e.target.value) })} />
          </div>
          <div className="setting">
            <div className="text" />
            <button className="btn sm primary" disabled={!changed || !perIpOk} onClick={() => void act('/api/resin-admin/settings', s, 'servers.admin.resin.saved')}>
              <Save /> {t('common.save')}
            </button>
          </div>
        </div>
      </div>

      <div className="settings-section">
        <div className="row" style={{ gap: 8 }}>
          <h3 className="grow">{t('servers.admin.resin.count', { count: data.total })}</h3>
          <div className="search" style={{ minWidth: 240 }}>
            <Search size={14} />
            <input className="input" value={q} placeholder={t('servers.admin.resin.search')} onChange={(e) => setQ(e.target.value)} spellCheck={false} />
          </div>
        </div>
        {data.accounts.length === 0 ? (
          <p className="hint">{t('servers.admin.resin.none')}</p>
        ) : (
          <div className="list">
            {data.accounts.map((a) => (
              <div className="list-row" key={a.uuid}>
                <div className="grow">
                  <div className="title">
                    {a.name}{' '}
                    {a.banned && <span className="chip bad">{t('servers.admin.resin.banned')}</span>}
                    {a.mergedInto && <span className="chip">{t('servers.admin.resin.merged', { name: a.mergedName || shortId(a.mergedInto) })}</span>}
                  </div>
                  <div className="file">
                    <button className="text-btn mono" title={a.uuid} onClick={() => void copy(a.uuid)}>
                      {shortId(a.uuid)}
                    </button>
                    {a.code && <span className="mono"> · {a.code}</span>} · <span title={when(a.created)}>{t('servers.admin.resin.created', { when: ago(a.created) })}</span>
                    {a.lastSeen ? <> · {t('servers.admin.resin.lastSeen', { when: ago(a.lastSeen) })}</> : null}
                  </div>
                </div>
                {!a.mergedInto && (
                  <>
                    <button className="btn sm" onClick={() => setMerging(a)}>
                      <Merge /> {t('servers.admin.resin.merge')}
                    </button>
                    <button className="btn sm ghost" onClick={() => setResetting(a)}>
                      <KeyRound /> {t('servers.admin.resin.resetPassword')}
                    </button>
                  </>
                )}
                <button className="btn sm ghost icon danger" title={t('servers.admin.resin.delete')} onClick={() => setDeleting(a)}>
                  <Trash2 />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {resetting && (
        <ConfirmModal
          title={t('servers.admin.resin.resetPassword')}
          body={t('servers.admin.resin.resetBody', { name: resetting.name })}
          confirm={t('servers.admin.resin.resetPassword')}
          onClose={() => setResetting(undefined)}
          onConfirm={async () => {
            const name = resetting.name
            const r = await post<{ password: string }>('/api/resin-admin/password', { uuid: resetting.uuid })
            setNewPassword({ name, password: r.password })
          }}
        />
      )}
      {newPassword && (
        <Modal title={t('servers.admin.resin.newPassword', { name: newPassword.name })} onClose={() => setNewPassword(undefined)}>
          <button className="device-code mono" style={{ cursor: 'copy' }} onClick={() => void copy(newPassword.password)}>
            {newPassword.password}
          </button>
        </Modal>
      )}
      {deleting && (
        <ConfirmModal
          title={t('servers.admin.resin.delete')}
          body={t('servers.admin.resin.deleteBody', { name: deleting.name })}
          confirm={t('servers.admin.resin.delete')}
          onClose={() => setDeleting(undefined)}
          onConfirm={async () => void (await act('/api/resin-admin/delete', { uuid: deleting.uuid }, 'servers.admin.resin.deleted', { name: deleting.name }))}
        />
      )}
      {merging && (
        <AskModal
          title={t('servers.admin.resin.mergeTitle', { name: merging.name })}
          body={<p className="hint">{t('servers.admin.resin.mergeBody', { name: merging.name })}</p>}
          fields={[{ key: 'to', label: t('servers.admin.resin.mergeTo') }]}
          confirm={t('resinAcc.mergeOther.button')}
          danger
          onClose={() => setMerging(undefined)}
          onSubmit={async (v) => {
            const to = v.to.trim()
            if (!to) return false
            return act('/api/resin-admin/merge', { from: merging.uuid, to }, 'servers.admin.resin.mergedToast', { name: merging.name, into: to })
          }}
        />
      )}
    </>
  )
}
