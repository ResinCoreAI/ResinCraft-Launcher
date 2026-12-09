import { useEffect, useRef, useState } from 'react'
import { Fingerprint, Info, KeyRound, Link2, Loader2, LogIn, Merge, Trash2, UserPlus, UserRoundCheck } from 'lucide-react'
import type { AccountView, ResinInfo, ResinMerged } from '@shared/types'
import { api } from '../api'
import { Avatar, ConfirmModal, Modal, openMenuBelow, useCopy } from './ui'
import { useStore } from '../store'
import { t } from '../i18n'
import { playSound } from '../sounds'

/**
 * Resin Accounts: ResinCraft Relay's own accounts for players without Minecraft. One has the launcher's online
 * features (friends, chat, shared instances, the servers list, the inbox) and can't start the game. When the player
 * signs in with a Microsoft account later, ResinLinkWatch asks whether to link the two; Settings → Resin Accounts
 * links, merges and manages them any time (engine: player/resin.rs).
 */

const plain = (uuid: string) => uuid.replace(/-/g, '').toLowerCase()

let infoCache: Promise<ResinInfo> | undefined
/** Whether this build has a relay and the relay makes Resin Accounts (asked once per launcher run). */
export function useResinInfo(): ResinInfo | undefined {
  const [info, setInfo] = useState<ResinInfo>()
  useEffect(() => {
    infoCache ??= api.accounts.resinInfo().catch(() => ({ available: false, enabled: false, minPassword: 8 }))
    void infoCache.then(setInfo)
  }, [])
  return info
}

/** What moved in a merge, as one line ("12 friends · 3 chats · 1 shared instance"). */
function movedText(m: ResinMerged): string {
  const n = (k: string) => (typeof m.moved?.[k] === 'number' ? m.moved[k] : 0)
  return [
    n('friends') && t('resinAcc.moved.friends', { count: n('friends') }),
    n('conversations') && t('resinAcc.moved.chats', { count: n('conversations') }),
    n('shares') && t('resinAcc.moved.shares', { count: n('shares') })
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Create a Resin Account, or sign in to one made on another PC (`mode`). */
export function ResinAccountModal({ onClose, initial = 'create' }: { onClose: () => void; initial?: 'create' | 'signin' }) {
  const { refreshAccounts, toast } = useStore()
  const info = useResinInfo()
  const [mode, setMode] = useState(initial)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const min = info?.minPassword ?? 8
  const nameOk = /^[A-Za-z0-9_]{3,16}$/.test(name.trim())
  const closed = mode === 'create' && info && !info.enabled
  const valid = mode === 'create' ? nameOk && password.length >= min && password.length <= 128 && password === again && !closed : name.trim() !== '' && password !== ''

  const go = async () => {
    if (!valid || busy) return
    setBusy(true)
    setError(undefined)
    try {
      const a = mode === 'create' ? await api.accounts.createResin(name.trim(), password) : await api.accounts.signInResin(name.trim(), password)
      await refreshAccounts()
      playSound('signed-in')
      toast(t(mode === 'create' ? 'resinAcc.created' : 'resinAcc.signedIn', { name: a.username }))
      onClose()
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  const enter = (e: React.KeyboardEvent) => e.key === 'Enter' && void go()

  return (
    <Modal
      title={t(mode === 'create' ? 'resinAcc.create.title' : 'resinAcc.signin.title')}
      subtitle={t(mode === 'create' ? 'resinAcc.create.subtitle' : 'resinAcc.signin.subtitle')}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={() => (setMode(mode === 'create' ? 'signin' : 'create'), setError(undefined))}>
            {t(mode === 'create' ? 'resinAcc.haveOne' : 'resinAcc.makeOne')}
          </button>
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!valid || busy} onClick={() => void go()}>
            {busy ? <Loader2 className="spin" /> : mode === 'create' ? <UserPlus /> : <LogIn />}{' '}
            {t(mode === 'create' ? 'resinAcc.create.button' : 'resinAcc.signin.button')}
          </button>
        </>
      }
    >
      {mode === 'create' && (
        <div className="callout">
          <Info />
          <div>{t('resinAcc.create.what')}</div>
        </div>
      )}
      {closed && <div className="callout danger">{t('resinAcc.create.closed')}</div>}
      <div className="field">
        <label htmlFor="resin-name">{t('resinAcc.name')}</label>
        <input id="resin-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Sprout" autoFocus autoComplete="username" onKeyDown={enter} />
        {mode === 'create' && <span className="hint">{t('resinAcc.nameRules')}</span>}
      </div>
      <div className="field">
        <label htmlFor="resin-pass">{t('resinAcc.password')}</label>
        <input
          id="resin-pass"
          className="input"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
          onKeyDown={enter}
        />
        {mode === 'create' && <span className="hint">{t('resinAcc.passwordRules', { min })}</span>}
      </div>
      {mode === 'create' && (
        <div className="field">
          <label htmlFor="resin-again">{t('resinAcc.passwordAgain')}</label>
          <input id="resin-again" className="input" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" onKeyDown={enter} />
          {again !== '' && again !== password && <span className="hint bad">{t('resinAcc.passwordsDiffer')}</span>}
        </div>
      )}
      {error && <div className="callout danger">{error}</div>}
    </Modal>
  )
}

/** Links (merges) `resin` into `target` after saying what that does; the Resin Account leaves this PC. */
export function LinkResinModal({ resin, target, onClose, onKeepApart }: { resin: AccountView; target: AccountView; onClose: () => void; onKeepApart?: () => Promise<void> }) {
  const { refreshAccounts, toast } = useStore()
  const [busy, setBusy] = useState<'link' | 'apart'>()
  const [error, setError] = useState<string>()
  const link = async () => {
    setBusy('link')
    setError(undefined)
    try {
      const m = await api.accounts.mergeResin(resin.id, target.id)
      await refreshAccounts()
      const moved = movedText(m)
      toast(moved ? t('resinAcc.linkedMoved', { resin: resin.username, name: m.name, moved }) : t('resinAcc.linked', { resin: resin.username, name: m.name }))
      onClose()
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(undefined)
  }
  const apart = async () => {
    if (!onKeepApart) return onClose()
    setBusy('apart')
    try {
      await onKeepApart()
      onClose()
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(undefined)
  }
  return (
    <Modal
      title={t('resinAcc.link.title')}
      subtitle={t('resinAcc.link.subtitle', { resin: resin.username, name: target.username })}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" disabled={!!busy} onClick={() => void apart()}>
            {busy === 'apart' && <Loader2 className="spin" />} {t(onKeepApart ? 'resinAcc.link.keepApart' : 'common.cancel')}
          </button>
          <button className="btn primary" disabled={!!busy} onClick={() => void link()}>
            {busy === 'link' ? <Loader2 className="spin" /> : <Link2 />} {t('resinAcc.link.button')}
          </button>
        </>
      }
    >
      <div className="row" style={{ gap: 12, justifyContent: 'center', padding: '6px 0' }}>
        <Avatar account={resin} size={40} />
        <Merge />
        <Avatar account={target} size={40} />
      </div>
      <ul className="muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
        <li>{t('resinAcc.link.moves', { name: target.username })}</li>
        <li>{t('resinAcc.link.gone', { resin: resin.username })}</li>
        {onKeepApart && <li>{t('resinAcc.link.apartHint')}</li>}
      </ul>
      {error && <div className="callout danger">{error}</div>}
    </Modal>
  )
}

/**
 * Asks to link a Resin Account when a Microsoft account is signed in while one is on this PC. Asks once per new
 * sign-in (and not for a pair the player chose to keep apart); closing the question leaves both as they are, and
 * Settings → Resin Accounts can link them later.
 */
export function ResinLinkWatch() {
  const { accounts } = useStore()
  const seen = useRef<Set<string> | undefined>(undefined)
  const [ask, setAsk] = useState<{ resin: AccountView; target: AccountView }>()
  useEffect(() => {
    const ms = accounts.filter((a) => a.type === 'msa')
    // The first list is what was signed in when the launcher started: nothing new yet. The store starts
    // with an empty list before it loads; with no accounts at all there is no Resin Account to link either.
    if (!seen.current) {
      if (accounts.length === 0) return
      seen.current = new Set(ms.map((a) => a.id))
      return
    }
    const fresh = ms.find((a) => !seen.current!.has(a.id))
    ms.forEach((a) => seen.current!.add(a.id))
    if (!fresh || ask) return
    const resin = accounts.find((a) => a.type === 'resin' && !(a.keptApart ?? []).includes(plain(fresh.uuid)))
    if (resin) setAsk({ resin, target: fresh })
  }, [accounts])
  if (!ask) return null
  return (
    <LinkResinModal
      resin={ask.resin}
      target={ask.target}
      onClose={() => setAsk(undefined)}
      onKeepApart={async () => {
        await api.accounts.keepResinApart(ask.resin.id, ask.target.id)
      }}
    />
  )
}

/** Changes a Resin Account's password (its other PCs are signed out). */
function PasswordModal({ account, onClose }: { account: AccountView; onClose: () => void }) {
  const { toast } = useStore()
  const [old, setOld] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const valid = old !== '' && next.length >= 8 && next.length <= 128 && next === again
  const save = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await api.accounts.resinPassword(account.id, old, next)
      toast(t('resinAcc.passwordChanged'))
      onClose()
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  return (
    <Modal
      title={t('resinAcc.changePassword')}
      subtitle={t('resinAcc.changePassword.subtitle', { name: account.username })}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!valid || busy} onClick={() => void save()}>
            {busy && <Loader2 className="spin" />} {t('common.save')}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="rp-old">{t('resinAcc.oldPassword')}</label>
        <input id="rp-old" className="input" type="password" value={old} onChange={(e) => setOld(e.target.value)} autoComplete="current-password" autoFocus />
      </div>
      <div className="field">
        <label htmlFor="rp-new">{t('resinAcc.newPassword')}</label>
        <input id="rp-new" className="input" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
        <span className="hint">{t('resinAcc.passwordRules', { min: 8 })}</span>
      </div>
      <div className="field">
        <label htmlFor="rp-again">{t('resinAcc.passwordAgain')}</label>
        <input id="rp-again" className="input" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
        {again !== '' && again !== next && <span className="hint bad">{t('resinAcc.passwordsDiffer')}</span>}
      </div>
      {error && <div className="callout danger">{error}</div>}
    </Modal>
  )
}

/** Merges a Resin Account by its name and password (one not on this PC) into an account here. */
function MergeLoginModal({ targets, onClose }: { targets: AccountView[]; onClose: () => void }) {
  const { refreshAccounts, toast } = useStore()
  const [target, setTarget] = useState(targets.find((a) => a.active)?.id ?? targets[0]?.id ?? '')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string>()
  const into = targets.find((a) => a.id === target)
  const run = async () => {
    try {
      const m = await api.accounts.mergeResinLogin(name.trim(), password, target)
      await refreshAccounts()
      const moved = movedText(m)
      toast(moved ? t('resinAcc.linkedMoved', { resin: name.trim(), name: m.name, moved }) : t('resinAcc.linked', { resin: name.trim(), name: m.name }))
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setConfirming(false)
    }
  }
  return (
    <>
      <Modal
        title={t('resinAcc.mergeOther.title')}
        subtitle={t('resinAcc.mergeOther.subtitle')}
        onClose={onClose}
        footer={
          <>
            <button className="btn ghost" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button className="btn primary" disabled={!name.trim() || !password || !into} onClick={() => setConfirming(true)}>
              <Merge /> {t('resinAcc.mergeOther.button')}
            </button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="rm-into">{t('resinAcc.mergeOther.into')}</label>
          <select id="rm-into" className="select" value={target} onChange={(e) => setTarget(e.target.value)}>
            {targets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.username} · {t(a.type === 'resin' ? 'account.kind.resin' : 'account.kind.java')}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="rm-name">{t('resinAcc.name')}</label>
          <input id="rm-name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoFocus />
        </div>
        <div className="field">
          <label htmlFor="rm-pass">{t('resinAcc.password')}</label>
          <input id="rm-pass" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
        </div>
        {error && <div className="callout danger">{error}</div>}
      </Modal>
      {confirming && into && (
        <ConfirmModal
          title={t('resinAcc.link.title')}
          body={`${t('resinAcc.link.moves', { name: into.username })} ${t('resinAcc.link.gone', { resin: name.trim() })}`}
          confirm={t('resinAcc.mergeOther.button')}
          onClose={() => setConfirming(false)}
          onConfirm={run}
        />
      )}
    </>
  )
}

/** Settings → Resin Accounts: the Resin Accounts on this PC, linking and merging them, and their passwords. */
export function ResinAccountsSection() {
  const { accounts, refreshAccounts, toast } = useStore()
  const info = useResinInfo()
  const copy = useCopy()
  const [dialog, setDialog] = useState<'create' | 'signin' | 'merge'>()
  const [linking, setLinking] = useState<{ resin: AccountView; target: AccountView }>()
  const [password, setPassword] = useState<AccountView>()
  const [removing, setRemoving] = useState<AccountView>()
  if (!info?.available) return null
  const resin = accounts.filter((a) => a.type === 'resin')
  const targets = accounts.filter((a) => a.type === 'msa' || a.type === 'resin')

  return (
    <section className="settings-section" id="resin-accounts">
      <h3>{t('resinAcc.section')}</h3>
      <p>{t('resinAcc.section.lead')}</p>
      <div className="card">
        {resin.length === 0 && (
          <div className="setting">
            <div className="text">
              <b>{t('resinAcc.none')}</b>
              <span>{t('resinAcc.none.hint')}</span>
            </div>
          </div>
        )}
        {resin.map((a) => {
          const others = targets.filter((x) => x.id !== a.id)
          return (
            <div className="setting" key={a.id}>
              <Avatar account={a} size={32} />
              <div className="text">
                <b>
                  {a.username} {a.active && <span className="chip accent">{t('accounts.active')}</span>}
                </b>
                <span>{t('accounts.kind.resin')}</span>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button
                  className="btn sm"
                  disabled={others.length === 0}
                  title={others.length === 0 ? t('resinAcc.linkNone') : undefined}
                  onClick={(e) =>
                    openMenuBelow(
                      e.currentTarget,
                      others.map((x) => ({
                        label: x.username,
                        icon: <Avatar account={x} size={20} />,
                        hint: t(x.type === 'resin' ? 'account.kind.resin' : 'account.kind.java'),
                        onSelect: () => setLinking({ resin: a, target: x })
                      })),
                      e.detail === 0
                    )
                  }
                >
                  <Link2 /> {t('resinAcc.linkTo')}
                </button>
                <button className="btn sm ghost" onClick={() => setPassword(a)}>
                  <KeyRound /> {t('resinAcc.changePassword')}
                </button>
                <button className="btn sm ghost icon" title={t('menu.account.copyUuid')} onClick={() => void copy(a.uuid)}>
                  <Fingerprint />
                </button>
                <button className="btn sm ghost icon danger" title={t('resinAcc.signOut')} onClick={() => setRemoving(a)}>
                  <Trash2 />
                </button>
              </div>
            </div>
          )
        })}
        <div className="setting">
          <div className="text">
            <b>{t('resinAcc.mergeOther.title')}</b>
            <span>{t('resinAcc.mergeOther.hint')}</span>
          </div>
          <button className="btn sm" disabled={targets.length === 0} onClick={() => setDialog('merge')}>
            <Merge /> {t('resinAcc.mergeOther.open')}
          </button>
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('resinAcc.add')}</b>
            <span>{t(info.enabled ? 'resinAcc.add.hint' : 'resinAcc.create.closed')}</span>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button className="btn sm" onClick={() => setDialog('signin')}>
              <UserRoundCheck /> {t('resinAcc.signin.button')}
            </button>
            <button className="btn sm primary" disabled={!info.enabled} onClick={() => setDialog('create')}>
              <UserPlus /> {t('resinAcc.create.button')}
            </button>
          </div>
        </div>
      </div>

      {(dialog === 'create' || dialog === 'signin') && <ResinAccountModal initial={dialog} onClose={() => setDialog(undefined)} />}
      {dialog === 'merge' && <MergeLoginModal targets={targets} onClose={() => setDialog(undefined)} />}
      {linking && <LinkResinModal resin={linking.resin} target={linking.target} onClose={() => setLinking(undefined)} />}
      {password && <PasswordModal account={password} onClose={() => setPassword(undefined)} />}
      {removing && (
        <ConfirmModal
          title={t('resinAcc.signOut')}
          body={t('resinAcc.signOut.body', { name: removing.username })}
          confirm={t('resinAcc.signOut')}
          onClose={() => setRemoving(undefined)}
          onConfirm={async () => {
            await api.accounts.remove(removing.id)
            await refreshAccounts()
            toast(t('accounts.removed'), 'info')
          }}
        />
      )}
    </section>
  )
}

