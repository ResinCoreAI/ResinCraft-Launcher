// Admin → Console logins: usernames and passwords owners made for their web console (relay console_logins.rs), as on
// the dashboard's Console logins page: the list (search), and for each one unlock, sign out everywhere and delete.
import { useEffect, useState } from 'react'
import { LockOpen, LogOut, Search, Trash2 } from 'lucide-react'
import { t } from '../../i18n'
import { ConfirmModal, useCopy } from '../ui'
import { ago, Loading, shortId, useAct, useAdmin, when } from './common'

interface LoginRow {
  id: string
  username: string
  owner: string
  ownerName: string
  created: number
  lastSignin?: number | null
  lockedUntil?: number | null
  mustChange: boolean
  sessions: number
}

export function ConsoleLoginsAdmin() {
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const { data, error, reload } = useAdmin<{ logins: LoginRow[]; total: number }>(`/api/console-logins-admin${search ? `?q=${encodeURIComponent(search)}` : ''}`, 60_000)
  const act = useAct(reload)
  const copy = useCopy()
  const [deleting, setDeleting] = useState<LoginRow>()
  useEffect(() => {
    const h = setTimeout(() => setSearch(q.trim()), 350)
    return () => clearTimeout(h)
  }, [q])
  if (!data) return <Loading error={error} />
  const now = Date.now() / 1000
  return (
    <>
      <p className="hint">{t('consolelogins.admin.lead')}</p>
      <div className="settings-section">
        <div className="card">
          <div className="row" style={{ gap: 8, marginBottom: 10 }}>
            <b className="grow">{t('consolelogins.admin.total', { count: data.total })}</b>
            <div className="search" style={{ minWidth: 240 }}>
              <Search size={14} />
              <input className="input" value={q} placeholder={t('consolelogins.admin.search')} onChange={(e) => setQ(e.target.value)} spellCheck={false} />
            </div>
          </div>
          {data.logins.length === 0 ? (
            <p className="hint">{t('consolelogins.admin.none')}</p>
          ) : (
            <div className="list">
              {data.logins.map((l) => {
                const locked = !!l.lockedUntil && l.lockedUntil > now
                return (
                  <div className="list-row" key={l.id}>
                    <div className="grow">
                      <div className="title">
                        {l.username} <span className="hint">{t('consolelogins.admin.of', { owner: l.ownerName || shortId(l.owner) })}</span>{' '}
                        {locked && <span className="chip bad">{t('consolelogins.locked')}</span>}
                        {l.mustChange && <span className="chip">{t('consolelogins.mustChange')}</span>}
                      </div>
                      <div className="file">
                        <button className="text-btn mono" title={l.id} onClick={() => void copy(l.id)}>
                          {shortId(l.id)}
                        </button>{' '}
                        · <span title={when(l.created)}>{t('consolelogins.admin.created', { when: ago(l.created) })}</span>
                        {' · '}
                        {l.lastSignin ? t('consolelogins.lastSignin', { when: ago(l.lastSignin) }) : t('consolelogins.neverSignedIn')}
                        {l.sessions > 0 && <> · {t('consolelogins.signedIn', { count: l.sessions })}</>}
                      </div>
                    </div>
                    {locked && (
                      <button className="btn sm ghost" onClick={() => void act('/api/console-logins-admin/unlock', { id: l.id }, 'consolelogins.unlocked', { name: l.username })}>
                        <LockOpen /> {t('consolelogins.unlock')}
                      </button>
                    )}
                    {l.sessions > 0 && (
                      <button className="btn sm ghost" onClick={() => void act('/api/console-logins-admin/signout', { id: l.id }, 'consolelogins.signedOut', { name: l.username })}>
                        <LogOut /> {t('consolelogins.signOut')}
                      </button>
                    )}
                    <button className="btn sm ghost icon danger" title={t('consolelogins.delete')} aria-label={t('consolelogins.delete')} onClick={() => setDeleting(l)}>
                      <Trash2 />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
      {deleting && (
        <ConfirmModal
          title={t('consolelogins.deleteTitle', { name: deleting.username })}
          body={t('consolelogins.deleteBody', { name: deleting.username })}
          confirm={t('consolelogins.delete')}
          onClose={() => setDeleting(undefined)}
          onConfirm={async () => void (await act('/api/console-logins-admin/delete', { id: deleting.id }, 'consolelogins.deleted', { name: deleting.username }))}
        />
      )}
    </>
  )
}
