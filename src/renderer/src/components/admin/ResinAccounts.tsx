// Admin → Resin Accounts: the relay's own player accounts and Minecraft accounts' Resin sign-ins (relay resinacc.rs,
// resinauth.rs), as on the dashboard's Resin Accounts page: whether new ones can be made and how many per address a
// day, the list (search, kind), and for each one a new password, turning two-factor sign-in off, and deleting a Resin
// Account or merging it into another account, or removing a Minecraft account's sign-in.
import { useEffect, useState } from 'react'
import { KeyRound, Merge, Save, Search, ShieldOff, Trash2, UserX } from 'lucide-react'
import { t } from '../../i18n'
import { ConfirmModal, Modal, Switch, useCopy } from '../ui'
import { ago, AskModal, Loading, post, shortId, useAct, useAdmin, when } from './common'

interface ResinRow {
  uuid: string
  /** A Resin Account's name; a Minecraft account's player name. */
  name: string
  /** The name it signs in with (null: a merged Resin Account, whose name was freed). */
  signinName?: string | null
  /** A Minecraft account's Resin sign-in (else a Resin Account). */
  minecraft?: boolean
  hasPassword?: boolean
  /** Masked (p****@gmail.com): admins never see the whole address. */
  email?: string | null
  emailVerified?: boolean
  twoFactor?: boolean
  code?: string
  created: number
  lastSeen?: number | null
  mergedInto?: string | null
  mergedName?: string | null
  mergedAt?: number | null
  banned?: boolean
  /** A Resin Account whose name a Minecraft player on ResinCraft has too. */
  clashWith?: { name: string; uuid: string } | null
}
interface ResinSettings {
  enabled: boolean
  perIpPerDay: number
}
interface ResinAdminData {
  settings: ResinSettings
  accounts: ResinRow[]
  total: number
  /** The relay sends email: new accounts confirm an address, Forgot password works. */
  emailOn?: boolean
}

export function ResinAccountsAdmin() {
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState<'' | 'resin' | 'minecraft'>('')
  const query = new URLSearchParams({ ...(search ? { q: search } : {}), ...(kind ? { kind } : {}) }).toString()
  const { data, error, reload } = useAdmin<ResinAdminData>(`/api/resin-admin${query ? `?${query}` : ''}`, 60_000)
  const act = useAct(reload)
  const copy = useCopy()
  const [s, setS] = useState<ResinSettings>()
  const [resetting, setResetting] = useState<ResinRow>()
  const [newPassword, setNewPassword] = useState<{ name: string; password: string }>()
  const [deleting, setDeleting] = useState<ResinRow>()
  const [merging, setMerging] = useState<ResinRow>()
  const [twoFactorOff, setTwoFactorOff] = useState<ResinRow>()
  const [removingSignin, setRemovingSignin] = useState<ResinRow>()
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
      {data.emailOn === false && <div className="callout">{t('servers.admin.resin.emailOff')}</div>}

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
          <select className="select" style={{ width: 'auto' }} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} aria-label={t('servers.admin.resin.kind.all')}>
            <option value="">{t('servers.admin.resin.kind.all')}</option>
            <option value="resin">{t('servers.admin.resin.kind.resin')}</option>
            <option value="minecraft">{t('servers.admin.resin.kind.minecraft')}</option>
          </select>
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
                    {a.minecraft ? <span className="chip">{t('servers.admin.resin.minecraft')}</span> : <span className="chip">{t('account.kind.resin')}</span>}
                    {a.banned && <span className="chip bad">{t('servers.admin.resin.banned')}</span>}
                    {a.clashWith && <span className="chip warn">{t('servers.admin.resin.clash', { name: a.clashWith.name })}</span>}
                    {a.mergedInto && <span className="chip">{t('servers.admin.resin.merged', { name: a.mergedName || shortId(a.mergedInto) })}</span>}
                    {a.mergedInto && <span className="chip">{t('servers.admin.resin.nameFreed')}</span>}
                    {a.emailVerified && <span className="chip ok" title={a.email ?? undefined}>{t('servers.admin.resin.emailVerified')}</span>}
                    {a.twoFactor && <span className="chip ok">{t('servers.admin.resin.twoFactor')}</span>}
                  </div>
                  <div className="file">
                    <button className="text-btn mono" title={a.uuid} onClick={() => void copy(a.uuid)}>
                      {shortId(a.uuid)}
                    </button>
                    {a.code && <span className="mono"> · {a.code}</span>} · <span title={when(a.created)}>{t('servers.admin.resin.created', { when: ago(a.created) })}</span>
                    {a.lastSeen ? <> · {t('servers.admin.resin.lastSeen', { when: ago(a.lastSeen) })}</> : null}
                    {a.minecraft && a.signinName && (
                      <>
                        {' '}
                        · {t('servers.admin.resin.signsInAs', { name: a.signinName })}
                        {!a.hasPassword && <> ({t('servers.admin.resin.noPassword')})</>}
                      </>
                    )}
                    {a.email && <span className="mono"> · {a.email}</span>}
                  </div>
                </div>
                {!a.mergedInto && (
                  <>
                    {!a.minecraft && (
                      <button className="btn sm" onClick={() => setMerging(a)}>
                        <Merge /> {t('servers.admin.resin.merge')}
                      </button>
                    )}
                    <button className="btn sm ghost" onClick={() => setResetting(a)}>
                      <KeyRound /> {t('servers.admin.resin.resetPassword')}
                    </button>
                    {a.twoFactor && (
                      <button className="btn sm ghost" onClick={() => setTwoFactorOff(a)}>
                        <ShieldOff /> {t('servers.admin.resin.twoFactorOff')}
                      </button>
                    )}
                  </>
                )}
                {a.minecraft ? (
                  <button className="btn sm ghost icon danger" title={t('servers.admin.resin.removeSignin')} onClick={() => setRemovingSignin(a)}>
                    <UserX />
                  </button>
                ) : (
                  <button className="btn sm ghost icon danger" title={t('servers.admin.resin.delete')} onClick={() => setDeleting(a)}>
                    <Trash2 />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {resetting && (
        <ConfirmModal
          title={t('servers.admin.resin.resetPassword')}
          body={t(resetting.minecraft ? 'servers.admin.resin.resetBodySignin' : 'servers.admin.resin.resetBody', { name: resetting.name })}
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
      {twoFactorOff && (
        <ConfirmModal
          title={t('servers.admin.resin.twoFactorOff')}
          body={t('servers.admin.resin.twoFactorOffBody', { name: twoFactorOff.name })}
          confirm={t('servers.admin.resin.twoFactorOff')}
          onClose={() => setTwoFactorOff(undefined)}
          onConfirm={async () => void (await act('/api/resin-admin/2fa-off', { uuid: twoFactorOff.uuid }, 'servers.admin.resin.twoFactorOffDone', { name: twoFactorOff.name }))}
        />
      )}
      {removingSignin && (
        <ConfirmModal
          title={t('servers.admin.resin.removeSignin')}
          body={t('servers.admin.resin.removeSigninBody', { name: removingSignin.name })}
          confirm={t('servers.admin.resin.removeSignin')}
          onClose={() => setRemovingSignin(undefined)}
          onConfirm={async () => void (await act('/api/resin-admin/remove-signin', { uuid: removingSignin.uuid }, 'servers.admin.resin.signinRemoved', { name: removingSignin.name }))}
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
