import { useEffect, useState } from 'react'
import { Check, Copy, ExternalLink, Fingerprint, IdCard, Info, Link2, Loader2, LogIn, Mail, Shirt, ShieldCheck, Trash2, UserCheck, UserPlus, Users } from 'lucide-react'
import type { AccountView, DeviceCode } from '@shared/types'
import { api } from '../api'
import { accountKindLong, accountKindShort, Avatar, ConfirmModal, Empty, Modal, openContextMenu, useCopy } from '../components/ui'
import { useStore } from '../store'
import ProfileManager from '../components/ProfileManager'
import { CapesModal } from '../components/CustomCapes'
import EmailAddress from '../components/EmailAddress'
import { ResinAccountModal, useResinInfo } from '../components/ResinAccounts'
import { useInboxBadge } from '../inboxState'
import '../inbox.css'
import { rich, t, tx } from '../i18n'
import { playSound } from '../sounds'

export default function Accounts() {
  const { accounts, refreshAccounts, toast, go, settings, info } = useStore()
  const [signingIn, setSigningIn] = useState(false)
  const [offline, setOffline] = useState(false)
  const [resin, setResin] = useState(false)
  const resinInfo = useResinInfo()
  const [removing, setRemoving] = useState<string>()
  const [managing, setManaging] = useState<AccountView>()
  const [caping, setCaping] = useState<AccountView>()
  const copy = useCopy()
  const mail = useInboxBadge()
  // The inbox's email belongs to the account in use: a Microsoft account or a Resin Account.
  const activeMicrosoft = accounts.find((a) => a.active && (a.type === 'msa' || a.type === 'resin'))
  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <div className="page-head">
        <div>
          <h1>{t('accounts.title')}</h1>
          <p>{t('accounts.subtitle')}</p>
        </div>
        <div className="spacer" />
        <button className="btn" onClick={() => setOffline(true)}>
          <UserPlus /> {t('accounts.offlineProfile')}
        </button>
        {resinInfo?.available && (
          <button className="btn" title={t('resinAcc.create.subtitle')} onClick={() => setResin(true)}>
            <IdCard /> {t('resinAcc.create.button')}
          </button>
        )}
        <button className="btn primary" onClick={() => setSigningIn(true)}>
          <LogIn /> {t('accounts.signIn')}
        </button>
      </div>

      {info && !info.microsoft && (
        <div className="callout" style={{ marginBottom: 16 }}>
          <Info />
          <div>
            {rich('accounts.noMicrosoft', { b: (s) => <b>{s}</b> })}
          </div>
        </div>
      )}

      {accounts.length === 0 ? (
        <div className="card">
          <Empty
            icon={<Users />}
            title={t('accounts.empty.title')}
            action={
              <button className="btn primary" onClick={() => setSigningIn(true)}>
                <LogIn /> {t('accounts.signIn')}
              </button>
            }
          >
            {t('accounts.empty.body')}
          </Empty>
        </div>
      ) : (
        <div className="list">
          {accounts.map((a) => (
            <div
              key={a.id}
              className="list-row"
              style={{ padding: '14px 16px' }}
              onContextMenu={(e) =>
                openContextMenu(e, [
                  {
                    label: t('accounts.use'),
                    icon: <UserCheck />,
                    checked: a.active,
                    disabled: a.active,
                    onSelect: async () => {
                      await api.accounts.setActive(a.id)
                      await refreshAccounts()
                    }
                  },
                  a.type === 'msa' && { label: t('menu.account.manage'), icon: <Shirt />, onSelect: () => setManaging(a) },
                  a.type === 'resin' && { label: t('capes.manage'), icon: <Shirt />, onSelect: () => setCaping(a) },
                  a.type === 'resin' && !accountKindShort(a).endsWith('Signin') && { label: t('resinAcc.linkTo'), icon: <Link2 />, onSelect: () => go({ page: 'settings', section: 'resin-accounts' }) },
                  '-',
                  { label: t('menu.account.copyName'), icon: <Copy />, onSelect: () => void copy(a.username) },
                  { label: t('menu.account.copyUuid'), icon: <Fingerprint />, onSelect: () => void copy(a.uuid) },
                  '-',
                  { label: t('common.remove'), icon: <Trash2 />, danger: true, onSelect: () => setRemoving(a.id) }
                ])
              }
            >
              <Avatar account={a} size={44} />
              <div className="grow">
                <div className="title">{a.username}</div>
                <div className="file">{t(accountKindLong(a))}</div>
              </div>
              {a.type === 'msa' && (
                <button className="btn sm" onClick={() => setManaging(a)}>
                  <Shirt /> {t('accounts.manage')}
                </button>
              )}
              {a.type === 'resin' && (
                <button className="btn sm" onClick={() => setCaping(a)}>
                  <Shirt /> {t('capes.manage')}
                </button>
              )}
              {a.active ? (
                <span className="chip accent">
                  <Check /> {t('accounts.active')}
                </span>
              ) : (
                <button
                  className="btn sm"
                  onClick={async () => {
                    await api.accounts.setActive(a.id)
                    await refreshAccounts()
                  }}
                >
                  {t('accounts.use')}
                </button>
              )}
              <button className="btn ghost icon sm danger" title={t('common.remove')} onClick={() => setRemoving(a.id)}>
                <Trash2 />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Where ResinCraft's mail reaches the active Microsoft account by email (the Inbox page has the rest). */}
      {activeMicrosoft && mail.available && (
        <div className="card email-section" style={{ marginTop: 16, padding: '16px 18px' }}>
          <h2>
            <Mail className="inline" /> {t('inbox.email.title')}
          </h2>
          <p className="hint">{t('inbox.email.subtitle', { name: activeMicrosoft.username })}</p>
          <EmailAddress />
        </div>
      )}

      <div className="callout" style={{ marginTop: 16 }}>
        <ShieldCheck />
        <div>{t('accounts.security')}</div>
      </div>

      {signingIn && <MicrosoftLogin onClose={() => setSigningIn(false)} />}
      {offline && <OfflineModal onClose={() => setOffline(false)} />}
      {resin && <ResinAccountModal onClose={() => setResin(false)} />}
      {managing && <ProfileManager account={managing} onClose={() => setManaging(undefined)} />}
      {caping && <CapesModal account={caping} onClose={() => setCaping(undefined)} />}
      {removing && (
        <ConfirmModal
          title={t('accounts.remove.title')}
          body={t('accounts.remove.body')}
          confirm={t('common.remove')}
          onClose={() => setRemoving(undefined)}
          onConfirm={async () => {
            await api.accounts.remove(removing)
            await refreshAccounts()
            toast(t('accounts.removed'), 'info')
          }}
        />
      )}
    </div>
  )
}

/**
 * Microsoft sign-in. First choice: Microsoft's page in a private ResinCraft window, which always asks which
 * account to use. The code sign-in (microsoft.com/link in the browser) is the backup, and what this build uses
 * when its app registration doesn't allow the window.
 */
export function MicrosoftLogin({ onClose }: { onClose: () => void }) {
  const { refreshAccounts, toast } = useStore()
  const [mode, setMode] = useState<'starting' | 'window' | 'code'>('starting')
  const [code, setCode] = useState<DeviceCode>()
  const [error, setError] = useState<string>()
  const [copied, setCopied] = useState(false)

  const useCode = async () => {
    setError(undefined)
    setCode(undefined)
    setMode('code')
    await api.accounts.cancelMicrosoft()
    api.accounts.beginMicrosoft().then(setCode, (e) => setError((e as Error).message))
  }

  const useWindow = async () => {
    setError(undefined)
    setMode('starting')
    try {
      if (await api.accounts.beginMicrosoftWindow()) setMode('window')
      else await useCode()
    } catch {
      await useCode()
    }
  }

  useEffect(() => {
    const off = api.on.login(async (e) => {
      if (e.state === 'success') {
        await refreshAccounts()
        playSound('signed-in')
        toast(t('accounts.login.welcome', { name: e.account?.username ?? '' }))
        onClose()
      } else setError(tx(e.errorText, e.error))
    })
    void useWindow()
    return () => {
      off()
      void api.accounts.cancelMicrosoft()
    }
  }, [])

  const open = async () => {
    if (!code) return
    await navigator.clipboard.writeText(code.userCode)
    setCopied(true)
    await api.app.openExternal(code.verificationUri)
  }

  return (
    <Modal title={t('accounts.login.title')} subtitle={t('accounts.login.subtitle')} onClose={onClose}>
      {error ? (
        <>
          <div className="callout danger">
            <Info />
            <div>{error}</div>
          </div>
          <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
            <button className="btn primary" onClick={() => void (mode === 'code' ? useCode() : useWindow())}>
              {t('accounts.login.tryAgain')}
            </button>
            {mode !== 'code' && (
              <button className="btn" onClick={() => void useCode()}>
                {t('accounts.login.useCode')}
              </button>
            )}
          </div>
        </>
      ) : mode === 'window' ? (
        <>
          <div className="row muted" style={{ justifyContent: 'center', gap: 8, textAlign: 'center' }}>
            <Loader2 className="spin" size={14} /> {t('accounts.login.window')}
          </div>
          <button className="btn ghost sm" style={{ alignSelf: 'center' }} onClick={() => void useCode()}>
            {t('accounts.login.useCode')}
          </button>
        </>
      ) : !code ? (
        <div className="empty" style={{ padding: 30 }}>
          <Loader2 className="spin" />
        </div>
      ) : (
        <>
          <ol className="muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.9 }}>
            <li>{t('accounts.login.step1')}</li>
            <li>{t('accounts.login.step2')}</li>
            <li>{t('accounts.login.step3')}</li>
          </ol>
          <div className="device-code">{code.userCode}</div>
          <button className="btn primary lg" onClick={open}>
            {copied ? <Check /> : <Copy />} {t(copied ? 'accounts.login.opening' : 'accounts.login.open')} <ExternalLink />
          </button>
          <div className="row hint" style={{ justifyContent: 'center' }}>
            <Loader2 className="spin" size={14} /> {t('accounts.login.waiting')}
          </div>
        </>
      )}
    </Modal>
  )
}

export function OfflineModal({ onClose }: { onClose: () => void }) {
  const { refreshAccounts, toast } = useStore()
  const [name, setName] = useState('')
  const [error, setError] = useState<string>()
  const valid = /^[A-Za-z0-9_]{3,16}$/.test(name)

  const add = async () => {
    try {
      await api.accounts.addOffline(name)
      await refreshAccounts()
      toast(t('accounts.offline.added', { name }))
      onClose()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <Modal
      title={t('accounts.offline.title')}
      subtitle={t('accounts.offline.subtitle')}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!valid} onClick={add}>
            {t('accounts.offline.add')}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="off-name">{t('accounts.offline.username')}</label>
        <input
          id="off-name"
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Steve"
          autoFocus
          onKeyDown={(e) => e.key === 'Enter' && valid && void add()}
        />
        <span className="hint">{t('accounts.offline.rules')}</span>
      </div>
      {error && <div className="callout danger">{error}</div>}
    </Modal>
  )
}
