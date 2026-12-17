import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Copy, Fingerprint, Info, KeyRound, Link2, Loader2, LogIn, Mail, Merge, PenLine, ShieldCheck, Trash2, UserPlus, UserRoundCheck } from 'lucide-react'
import type { AccountView, ResinInfo, ResinMe, ResinMerged } from '@shared/types'
import { api } from '../api'
import { Avatar, ConfirmModal, Modal, openMenuBelow, useCopy } from './ui'
import { useStore } from '../store'
import { t } from '../i18n'
import { playSound } from '../sounds'
import '../resin-accounts.css'

/**
 * Resin Accounts: ResinCraft Relay's own accounts for players without Minecraft. One has the launcher's online
 * features (friends, chat, shared instances, the servers list, the inbox) and plays offline under its name. Every
 * Minecraft account also has a Resin sign-in (a name and, once set, a password) for the same account without
 * Microsoft: online features and offline play, no Resin Credit. When the player
 * signs in with a Microsoft account later, ResinLinkWatch asks whether to link the two; Settings → Resin Accounts
 * links, merges and manages them any time (engine: player/resin.rs).
 */

const plain = (uuid: string) => uuid.replace(/-/g, '').toLowerCase()

let infoCache: Promise<ResinInfo> | undefined
/** Whether this build has a relay and the relay makes Resin Accounts (asked once per launcher run). */
export function useResinInfo(): ResinInfo | undefined {
  const [info, setInfo] = useState<ResinInfo>()
  useEffect(() => {
    infoCache ??= api.accounts.resinInfo().catch(() => ({ available: false, enabled: false, minPassword: 8, email: false }))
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

/** A Resin Account's ID: a UUID whose version nibble is 8 (Mojang never hands those out). */
export const isResinUuid = (uuid: string) => /^[0-9a-f]{12}8[0-9a-f]{19}$/.test(plain(uuid))

/** A Minecraft account signed in with its Resin sign-in (not Microsoft): kind "resin" with a Minecraft UUID. */
export const isResinSignin = (a: AccountView) => a.type === 'resin' && !isResinUuid(a.uuid)

/** A 6-digit code field (email codes and authenticator codes; recovery codes are longer, so `recovery` allows those). */
function CodeField({ id, label, value, onChange, hint, recovery, onEnter }: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string; recovery?: boolean; onEnter?: () => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="input mono"
        inputMode={recovery ? 'text' : 'numeric'}
        autoComplete="one-time-code"
        maxLength={recovery ? 24 : 6}
        placeholder="123456"
        autoFocus
        value={value}
        onChange={(e) => onChange(recovery ? e.target.value : e.target.value.replace(/\D/g, ''))}
        onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
      />
      {hint && <span className="hint">{hint}</span>}
    </div>
  )
}

/**
 * Create a Resin Account, sign in to one (or to a Minecraft account's Resin sign-in) made on another PC, or get a new
 * password by email (`mode`). Where the relay sends email, a new account confirms its address with a code first;
 * an account with two-factor sign-in asks for the authenticator's code after the password.
 */
export function ResinAccountModal({ onClose, initial = 'create' }: { onClose: () => void; initial?: 'create' | 'signin' }) {
  const { refreshAccounts, toast } = useStore()
  const info = useResinInfo()
  const [mode, setMode] = useState<'create' | 'signin' | 'forgot'>(initial)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [code, setCode] = useState('')
  // create: 'code' once the email code is sent; signin: 'code' once the relay asked for the two-factor code;
  // forgot: 'code' once the code is sent (then the new password).
  const [step, setStep] = useState<'form' | 'code'>('form')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [note, setNote] = useState<string>()
  const min = info?.minPassword ?? 8
  const withEmail = !!info?.email
  const nameOk = /^[A-Za-z0-9_]{3,16}$/.test(name.trim())
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  const passOk = password.length >= min && password.length <= 128 && password === again
  const closed = mode === 'create' && info && !info.enabled
  const valid =
    mode === 'create'
      ? nameOk && passOk && !closed && (!withEmail || emailOk) && (step === 'form' || code.length === 6)
      : mode === 'signin'
        ? name.trim() !== '' && password !== '' && (step === 'form' || code.trim().length >= 6)
        : name.trim() !== '' && (step === 'form' || (code.length === 6 && passOk))
  const switchTo = (m: 'create' | 'signin' | 'forgot') => {
    setMode(m)
    setStep('form')
    setCode('')
    setError(undefined)
    setNote(undefined)
  }

  const done = async (a: AccountView, key: 'resinAcc.created' | 'resinAcc.signedIn') => {
    await refreshAccounts()
    playSound('signed-in')
    toast(t(key, { name: a.username }))
    onClose()
  }
  const go = async () => {
    if (!valid || busy) return
    setBusy(true)
    setError(undefined)
    try {
      if (mode === 'create') {
        if (withEmail && step === 'form') {
          await api.accounts.createResinStart(name.trim(), password, email.trim())
          setStep('code')
          setNote(t('resinAcc.codeSent', { email: email.trim() }))
        } else {
          await done(await api.accounts.createResin(name.trim(), password, withEmail ? email.trim() : '', withEmail ? code : ''), 'resinAcc.created')
        }
      } else if (mode === 'signin') {
        const r = await api.accounts.signInResin(name.trim(), password, step === 'code' ? code.trim() : '')
        if (r.account) await done(r.account, 'resinAcc.signedIn')
        else if (r.twoFactor) {
          setStep('code')
          setNote(t('resinAcc.twoFactor.asked'))
        }
      } else if (step === 'form') {
        await api.accounts.resinForgot(name.trim())
        setStep('code')
        setNote(t('resinAcc.forgot.sent'))
      } else {
        await api.accounts.resinReset(name.trim(), code, password)
        toast(t('resinAcc.forgot.done'), 'success')
        switchTo('signin')
        setPassword('')
        setAgain('')
      }
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  const enter = (e: React.KeyboardEvent) => e.key === 'Enter' && void go()
  const title = mode === 'create' ? 'resinAcc.create.title' : mode === 'signin' ? 'resinAcc.signin.title' : 'resinAcc.forgot.title'
  const subtitle = mode === 'create' ? 'resinAcc.create.subtitle' : mode === 'signin' ? 'resinAcc.signin.subtitle' : 'resinAcc.forgot.subtitle'
  const button =
    mode === 'forgot'
      ? t(step === 'form' ? 'resinAcc.sendCode' : 'common.save')
      : mode === 'create'
        ? t(withEmail && step === 'form' ? 'resinAcc.sendCode' : 'resinAcc.create.button')
        : t('resinAcc.signin.button')

  return (
    <Modal
      title={t(title)}
      subtitle={t(subtitle)}
      onClose={onClose}
      footer={
        <>
          {step === 'code' ? (
            <button className="btn ghost" onClick={() => (setStep('form'), setCode(''), setError(undefined), setNote(undefined))}>
              {t('resinAcc.back')}
            </button>
          ) : (
            <button className="btn ghost" onClick={() => switchTo(mode === 'create' ? 'signin' : 'create')}>
              {t(mode === 'create' ? 'resinAcc.haveOne' : 'resinAcc.makeOne')}
            </button>
          )}
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!valid || busy} onClick={() => void go()}>
            {busy ? <Loader2 className="spin" /> : mode === 'create' ? <UserPlus /> : mode === 'signin' ? <LogIn /> : <Mail />} {button}
          </button>
        </>
      }
    >
      {mode === 'create' && step === 'form' && (
        <div className="callout">
          <Info />
          <div>{t('resinAcc.create.what')}</div>
        </div>
      )}
      {closed && <div className="callout danger">{t('resinAcc.create.closed')}</div>}
      {note && <div className="callout">{note}</div>}
      {mode === 'forgot' && step === 'form' && <p className="hint">{t(info?.email === false ? 'resinAcc.forgot.emailOff' : 'resinAcc.forgot.noEmail')}</p>}

      {step === 'form' && (
        <div className="field">
          <label htmlFor="resin-name">{t(mode === 'create' ? 'resinAcc.name' : 'resinAcc.signin.who')}</label>
          <input id="resin-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Sprout" autoFocus autoComplete="username" onKeyDown={enter} />
          {mode === 'create' && <span className="hint">{t('resinAcc.nameRules')}</span>}
        </div>
      )}
      {mode === 'create' && withEmail && step === 'form' && (
        <div className="field">
          <label htmlFor="resin-email">{t('resinAcc.email')}</label>
          <input id="resin-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="sprout@example.com" autoComplete="email" onKeyDown={enter} />
          <span className="hint">{t('resinAcc.emailHint')}</span>
        </div>
      )}
      {mode !== 'forgot' && step === 'form' && (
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
          {mode === 'signin' && (
            <button className="text-btn" style={{ alignSelf: 'flex-start' }} onClick={() => switchTo('forgot')}>
              {t('resinAcc.forgot')}
            </button>
          )}
        </div>
      )}
      {mode === 'create' && step === 'form' && (
        <div className="field">
          <label htmlFor="resin-again">{t('resinAcc.passwordAgain')}</label>
          <input id="resin-again" className="input" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" onKeyDown={enter} />
          {again !== '' && again !== password && <span className="hint bad">{t('resinAcc.passwordsDiffer')}</span>}
        </div>
      )}

      {step === 'code' && mode === 'signin' && (
        <CodeField id="resin-2fa" label={t('resinAcc.twoFactor.code')} hint={t('resinAcc.twoFactor.codeHint')} recovery value={code} onChange={setCode} onEnter={() => void go()} />
      )}
      {step === 'code' && mode !== 'signin' && <CodeField id="resin-code" label={t('resinAcc.code')} value={code} onChange={setCode} onEnter={() => void go()} />}
      {step === 'code' && mode === 'forgot' && (
        <>
          <div className="field">
            <label htmlFor="resin-new">{t('resinAcc.newPassword')}</label>
            <input id="resin-new" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            <span className="hint">{t('resinAcc.passwordRules', { min })}</span>
          </div>
          <div className="field">
            <label htmlFor="resin-new2">{t('resinAcc.passwordAgain')}</label>
            <input id="resin-new2" className="input" type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" onKeyDown={enter} />
            {again !== '' && again !== password && <span className="hint bad">{t('resinAcc.passwordsDiffer')}</span>}
          </div>
        </>
      )}
      {step === 'code' && mode === 'create' && (
        <button
          className="text-btn"
          style={{ alignSelf: 'flex-start' }}
          disabled={busy}
          onClick={() => void api.accounts.createResinStart(name.trim(), password, email.trim()).then(() => setNote(t('resinAcc.codeSent', { email: email.trim() })), (e) => setError((e as Error).message))}
        >
          {t('resinAcc.sendAgain')}
        </button>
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
    const resin = accounts.find((a) => a.type === 'resin' && isResinUuid(a.uuid) && !(a.keptApart ?? []).includes(plain(fresh.uuid)))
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

// The Microsoft sign-in window, loaded with the Accounts page only when "It's my Minecraft account" needs it.
const MicrosoftLogin = lazy(() => import('../pages/Accounts').then((m) => ({ default: m.MicrosoftLogin })))

/**
 * A Resin Account named like a Minecraft player on ResinCraft (the relay's `clash`): asked once each time the launcher
 * starts (and when one is signed in or made) whether that player is them, to link the two, or else to pick a new name
 * so friends don't mix them up. "Later" asks again next time.
 */
export function ResinClashWatch() {
  const { accounts } = useStore()
  const checked = useRef(new Set<string>())
  const [ask, setAsk] = useState<{ resin: AccountView; clash: { name: string; uuid: string } }>()
  useEffect(() => {
    if (ask) return
    for (const a of accounts) {
      if (a.type !== 'resin' || !isResinUuid(a.uuid) || checked.current.has(a.id)) continue
      checked.current.add(a.id)
      api.accounts.resinMe(a.id).then(
        (me) => me.clash && setAsk((cur) => cur ?? { resin: a, clash: me.clash! }),
        () => {}
      )
    }
  }, [accounts, ask])
  if (!ask) return null
  return <NameClashModal resin={ask.resin} clash={ask.clash} onClose={() => setAsk(undefined)} />
}

export function NameClashModal({ resin, clash, onClose }: { resin: AccountView; clash: { name: string; uuid: string }; onClose: () => void }) {
  const { accounts, refreshAccounts, toast } = useStore()
  const [step, setStep] = useState<'ask' | 'rename' | 'login'>('ask')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  // The Minecraft player signed in with Microsoft here already: linking needs nothing else.
  const mine = accounts.find((a) => a.type === 'msa' && plain(a.uuid) === plain(clash.uuid))
  const [link, setLink] = useState(false)
  const rename = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const n = await api.accounts.resinRename(resin.id, name.trim())
      await refreshAccounts()
      toast(t('resinAcc.renamedResin', { name: n }), 'success')
      onClose()
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  if (link && mine) return <LinkResinModal resin={resin} target={mine} onClose={onClose} />
  // Signing in with Microsoft: once it's in, "Link your Resin Account?" asks (ResinLinkWatch).
  if (step === 'login')
    return (
      <Suspense fallback={null}>
        <MicrosoftLogin onClose={onClose} />
      </Suspense>
    )
  const valid = /^[A-Za-z0-9_]{3,16}$/.test(name.trim()) && name.trim().toLowerCase() !== resin.username.toLowerCase()
  return (
    <Modal
      title={t('resinAcc.clash.title')}
      subtitle={t('resinAcc.clash.subtitle', { name: resin.username, player: clash.name })}
      onClose={onClose}
      footer={
        step === 'rename' ? (
          <>
            <button className="btn ghost" disabled={busy} onClick={() => (setStep('ask'), setError(undefined))}>
              {t('resinAcc.back')}
            </button>
            <button className="btn primary" disabled={busy || !valid} onClick={() => void rename()}>
              {busy ? <Loader2 className="spin" /> : <PenLine />} {t('resinAcc.clash.renameButton')}
            </button>
          </>
        ) : (
          <button className="btn ghost" onClick={onClose}>
            {t('resinAcc.clash.later')}
          </button>
        )
      }
    >
      {step === 'ask' ? (
        <div className="resin-clash-choices">
          <button className="resin-clash-choice" onClick={() => (mine ? setLink(true) : setStep('login'))}>
            <Link2 />
            <span>
              <b>{t('resinAcc.clash.mine', { player: clash.name })}</b>
              <span>{t(mine ? 'resinAcc.clash.mineHint' : 'resinAcc.clash.mineSignIn')}</span>
            </span>
          </button>
          <button className="resin-clash-choice" onClick={() => setStep('rename')}>
            <PenLine />
            <span>
              <b>{t('resinAcc.clash.notMine')}</b>
              <span>{t('resinAcc.clash.notMineHint')}</span>
            </span>
          </button>
        </div>
      ) : (
        <>
          <label className="field">
            <span>{t('resinAcc.clash.newName')}</span>
            <input
              className="input"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && valid && !busy && void rename()}
              spellCheck={false}
              maxLength={16}
            />
          </label>
          <p className="hint" style={{ margin: 0 }}>{t('resinAcc.clash.renameHint')}</p>
          {error && <div className="callout danger">{error}</div>}
        </>
      )}
    </Modal>
  )
}

/**
 * Sets or changes the password of an account's Resin sign-in; its other Resin sign-ins are signed out. `needOld`:
 * a Resin Account, or a Resin sign-in that has one (a Minecraft account signed in with Microsoft here doesn't).
 */
function PasswordModal({ account, needOld, setting, onClose, onDone }: { account: AccountView; needOld: boolean; setting?: boolean; onClose: () => void; onDone?: () => void }) {
  const { toast } = useStore()
  const [old, setOld] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const valid = (!needOld || old !== '') && next.length >= 8 && next.length <= 128 && next === again
  const save = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await api.accounts.resinPassword(account.id, needOld ? old : '', next)
      toast(t(setting ? 'resinAcc.passwordSet' : 'resinAcc.passwordChanged'))
      onDone?.()
      onClose()
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  return (
    <Modal
      title={t(setting ? 'resinAcc.setPassword' : 'resinAcc.changePassword')}
      subtitle={t(setting ? 'resinAcc.setPassword.subtitle' : 'resinAcc.changePassword.subtitle', { name: account.username })}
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
      {needOld && (
        <div className="field">
          <label htmlFor="rp-old">{t('resinAcc.oldPassword')}</label>
          <input id="rp-old" className="input" type="password" value={old} onChange={(e) => setOld(e.target.value)} autoComplete="current-password" autoFocus />
        </div>
      )}
      <div className="field">
        <label htmlFor="rp-new">{t('resinAcc.newPassword')}</label>
        <input id="rp-new" className="input" type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" autoFocus={!needOld} />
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

/** Merges a Resin Account by its name (or email) and password (one not on this PC) into an account here. */
function MergeLoginModal({ targets, onClose }: { targets: AccountView[]; onClose: () => void }) {
  const { refreshAccounts, toast } = useStore()
  const [target, setTarget] = useState(targets.find((a) => a.active)?.id ?? targets[0]?.id ?? '')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string>()
  const into = targets.find((a) => a.id === target)
  const run = async () => {
    try {
      const m = await api.accounts.mergeResinLogin(name.trim(), password, target, code.trim())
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
          <label htmlFor="rm-name">{t('resinAcc.signin.who')}</label>
          <input id="rm-name" className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoFocus />
        </div>
        <div className="field">
          <label htmlFor="rm-pass">{t('resinAcc.password')}</label>
          <input id="rm-pass" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="rm-code">{t('resinAcc.mergeOther.code')}</label>
          <input id="rm-code" className="input mono" value={code} maxLength={24} placeholder="123456" onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" />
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

/** Adds (or replaces) the account's email address: a code goes to it, and typing the code confirms it. */
function EmailModal({ account, pending, onClose, onDone }: { account: AccountView; pending?: string | null; onClose: () => void; onDone: () => void }) {
  const { toast } = useStore()
  const [email, setEmail] = useState(pending ?? '')
  const [sent, setSent] = useState(!!pending)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  const go = async () => {
    setBusy(true)
    setError(undefined)
    try {
      if (!sent) {
        await api.accounts.resinEmail(account.id, email.trim())
        setSent(true)
      } else {
        await api.accounts.resinEmailConfirm(account.id, code)
        toast(t('resinAcc.emailConfirmed'), 'success')
        onDone()
        onClose()
      }
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  return (
    <Modal
      title={t('resinAcc.addEmail')}
      subtitle={t('resinAcc.emailHint')}
      onClose={onClose}
      footer={
        <>
          {sent && (
            <button className="btn ghost" onClick={() => (setSent(false), setCode(''), setError(undefined))}>
              {t('resinAcc.back')}
            </button>
          )}
          <span className="grow" />
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={busy || (sent ? code.length !== 6 : !ok)} onClick={() => void go()}>
            {busy ? <Loader2 className="spin" /> : <Mail />} {t(sent ? 'common.save' : 'resinAcc.sendCode')}
          </button>
        </>
      }
    >
      {!sent ? (
        <div className="field">
          <label htmlFor="re-email">{t('resinAcc.email')}</label>
          <input id="re-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus onKeyDown={(e) => e.key === 'Enter' && ok && void go()} />
        </div>
      ) : (
        <>
          <div className="callout">{t('resinAcc.codeSent', { email: email.trim() })}</div>
          <CodeField id="re-code" label={t('resinAcc.code')} value={code} onChange={setCode} onEnter={() => code.length === 6 && void go()} />
        </>
      )}
      {error && <div className="callout danger">{error}</div>}
    </Modal>
  )
}

/** Turns on two-factor sign-in: the key (QR code, drawn on this PC), a code from the app, then the recovery codes once. */
function TwoFactorSetupModal({ account, onClose, onDone }: { account: AccountView; onClose: () => void; onDone: () => void }) {
  const copy = useCopy()
  const [secret, setSecret] = useState<{ secret: string; uri: string }>()
  const [qr, setQr] = useState<string>()
  const [code, setCode] = useState('')
  const [recovery, setRecovery] = useState<string[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  useEffect(() => {
    api.accounts.resin2faSetup(account.id).then(
      (s) => {
        setSecret(s)
        // Drawn on this PC: the key never goes to a QR website.
        api.app.qrSvg(s.uri).then(setQr, () => {})
      },
      (e) => setError((e as Error).message)
    )
  }, [account.id])
  const confirm = async () => {
    setBusy(true)
    setError(undefined)
    try {
      const r = await api.accounts.resin2faConfirm(account.id, code)
      setRecovery(r.recoveryCodes)
      onDone()
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  return (
    <Modal
      title={t('resinAcc.twoFactor.setupTitle')}
      subtitle={t(recovery ? 'resinAcc.twoFactor.recoveryHint' : 'resinAcc.twoFactor.setupHint')}
      onClose={onClose}
      footer={
        recovery ? (
          <button className="btn primary" onClick={onClose}>
            {t('resinAcc.twoFactor.saved')}
          </button>
        ) : (
          <>
            <button className="btn ghost" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button className="btn primary" disabled={!secret || code.length !== 6 || busy} onClick={() => void confirm()}>
              {busy ? <Loader2 className="spin" /> : <ShieldCheck />} {t('resinAcc.twoFactor.turnOn')}
            </button>
          </>
        )
      }
    >
      {recovery ? (
        <>
          <div className="recovery-codes mono">
            {recovery.map((c) => (
              <span key={c}>{c}</span>
            ))}
          </div>
          <div className="row end recovery-actions">
            <button className="btn sm" onClick={() => void copy(recovery.join('\n'), t('resinAcc.twoFactor.copied'))}>
              <Copy /> {t('resinAcc.twoFactor.copy')}
            </button>
          </div>
        </>
      ) : !secret ? (
        error ? (
          <div className="callout danger">{error}</div>
        ) : (
          <Loader2 className="spin" />
        )
      ) : (
        <>
          {qr && (
            <div className="twofa-qr">
              <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr)}`} alt="" width={200} height={200} />
            </div>
          )}
          <div className="field">
            <label>{t('resinAcc.twoFactor.key')}</label>
            <code className="secret-key">{secret.secret.replace(/(.{4})/g, '$1 ').trim()}</code>
          </div>
          <CodeField id="r2fa-code" label={t('resinAcc.twoFactor.code')} value={code} onChange={setCode} onEnter={() => code.length === 6 && void confirm()} />
          {error && <div className="callout danger">{error}</div>}
        </>
      )}
    </Modal>
  )
}

/** Turns two-factor sign-in off: the password and a code from the app (or a recovery code). */
function TwoFactorOffModal({ account, onClose, onDone }: { account: AccountView; onClose: () => void; onDone: () => void }) {
  const { toast } = useStore()
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const go = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await api.accounts.resin2faOff(account.id, password, code)
      toast(t('resinAcc.twoFactor.nowOff'))
      onDone()
      onClose()
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy(false)
  }
  return (
    <Modal
      title={t('resinAcc.twoFactor.offTitle')}
      subtitle={t('resinAcc.twoFactor.offHint')}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn danger" disabled={busy || !password || code.trim().length < 6} onClick={() => void go()}>
            {busy && <Loader2 className="spin" />} {t('resinAcc.twoFactor.turnOff')}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="r2off-pass">{t('resinAcc.password')}</label>
        <input id="r2off-pass" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus />
      </div>
      <div className="field">
        <label htmlFor="r2off-code">{t('resinAcc.twoFactor.code')}</label>
        <input id="r2off-code" className="input mono" value={code} maxLength={24} placeholder="123456" onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" />
        <span className="hint">{t('resinAcc.twoFactor.codeHint')}</span>
      </div>
      {error && <div className="callout danger">{error}</div>}
    </Modal>
  )
}

/**
 * An account's sign-in and security (Settings → Resin Accounts → Manage): a Minecraft account's sign-in name, the
 * password (set or change), the email address and two-factor sign-in, as the relay has them (accounts.resinMe).
 */
function ManageModal({ account, onClose }: { account: AccountView; onClose: () => void }) {
  const { toast } = useStore()
  const [me, setMe] = useState<ResinMe>()
  const [error, setError] = useState<string>()
  const [name, setName] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [dialog, setDialog] = useState<'password' | 'email' | '2fa' | '2faOff'>()
  const load = () =>
    api.accounts.resinMe(account.id).then(
      (m) => {
        setMe(m)
        setName(m.signin?.name ?? m.name)
      },
      (e) => setError((e as Error).message)
    )
  useEffect(() => void load(), [account.id])
  const minecraft = !!me && !me.resin
  // A Resin Account always has a password; a Minecraft account's sign-in once the player set one.
  const hasPassword = !!me && (me.resin || !!me.signin?.password)
  // A Minecraft account signed in with Microsoft here sets or replaces it without the old one.
  const needOld = !!me && (me.resin || (!!me.fromSignin && hasPassword))
  const { refreshAccounts } = useStore()
  const current = me ? (me.resin ? me.name : me.signin?.name) : undefined
  const rename = async () => {
    setRenaming(true)
    try {
      const n = await api.accounts.resinRename(account.id, name.trim())
      toast(t(me?.resin ? 'resinAcc.renamedResin' : 'resinAcc.renamed', { name: n }), 'success')
      await load()
      if (me?.resin) await refreshAccounts()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
    setRenaming(false)
  }
  const removeEmail = async () => {
    try {
      await api.accounts.resinEmailRemove(account.id)
      toast(t('resinAcc.emailRemoved'))
      await load()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  return (
    <>
      <Modal title={t('resinAcc.manage.title', { name: account.username })} subtitle={minecraft ? t('resinAcc.mc.lead') : undefined} onClose={onClose}>
        {!me ? (
          error ? (
            <div className="callout danger">{error}</div>
          ) : (
            <Loader2 className="spin" />
          )
        ) : (
          <div className="card">
            {me.clash && <div className="callout warn">{t('resinAcc.clash.callout', { player: me.clash.name })}</div>}
            <div className="setting">
              <div className="text">
                <b>{t(minecraft ? 'resinAcc.signinName' : 'resinAcc.name')}</b>
                <span>{t(minecraft ? 'resinAcc.signinName.hint' : 'resinAcc.rename.hint')}</span>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <input className="input" style={{ width: 150 }} value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} aria-label={t(minecraft ? 'resinAcc.signinName' : 'resinAcc.name')} />
                <button className="btn sm" disabled={renaming || !/^[A-Za-z0-9_]{3,16}$/.test(name.trim()) || name.trim() === current} onClick={() => void rename()}>
                  {renaming && <Loader2 className="spin" />} {t('common.save')}
                </button>
              </div>
            </div>
            <div className="setting">
              <div className="text">
                <b>{t('resinAcc.password')}</b>
                <span>{t(hasPassword ? 'resinAcc.hasPassword' : 'resinAcc.noPassword')}</span>
              </div>
              <button className="btn sm" onClick={() => setDialog('password')}>
                <KeyRound /> {t(hasPassword ? 'resinAcc.changePassword' : 'resinAcc.setPassword')}
              </button>
            </div>
            <div className="setting">
              <div className="text">
                <b>{t('resinAcc.email')}</b>
                <span>
                  {me.email ? me.email : me.emailPending ? t('resinAcc.emailPending', { email: me.emailPending }) : t('resinAcc.noEmail')}
                  {!me.emailOn && <> · {t('resinAcc.emailOffHint')}</>}
                </span>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {me.email && (
                  <button className="btn sm ghost" onClick={() => void removeEmail()}>
                    {t('resinAcc.removeEmail')}
                  </button>
                )}
                <button className="btn sm" disabled={!me.emailOn} onClick={() => setDialog('email')}>
                  <Mail /> {t('resinAcc.addEmail')}
                </button>
              </div>
            </div>
            <div className="setting">
              <div className="text">
                <b>
                  {t('resinAcc.twoFactor')} <span className={`chip ${me.twoFactor ? 'ok' : ''}`}>{t(me.twoFactor ? 'resinAcc.twoFactor.isOn' : 'resinAcc.twoFactor.isOff')}</span>
                </b>
                <span>{t(hasPassword ? 'resinAcc.twoFactor.hint' : 'resinAcc.twoFactor.needsPassword')}</span>
              </div>
              {me.twoFactor ? (
                <button className="btn sm ghost danger" onClick={() => setDialog('2faOff')}>
                  {t('resinAcc.twoFactor.turnOff')}
                </button>
              ) : (
                <button className="btn sm" disabled={!hasPassword} onClick={() => setDialog('2fa')}>
                  <ShieldCheck /> {t('resinAcc.twoFactor.setUp')}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
      {dialog === 'password' && me && <PasswordModal account={account} needOld={needOld} setting={!hasPassword} onClose={() => setDialog(undefined)} onDone={() => void load()} />}
      {dialog === 'email' && me && <EmailModal account={account} pending={me.emailPending} onClose={() => setDialog(undefined)} onDone={() => void load()} />}
      {dialog === '2fa' && <TwoFactorSetupModal account={account} onClose={() => (setDialog(undefined), void load())} onDone={() => toast(t('resinAcc.twoFactor.nowOn'), 'success')} />}
      {dialog === '2faOff' && <TwoFactorOffModal account={account} onClose={() => setDialog(undefined)} onDone={() => void load()} />}
    </>
  )
}

/**
 * Settings → Resin Accounts: the Resin Accounts on this PC (linking, merging, security), Minecraft accounts signed in
 * with their Resin sign-in, and the Resin sign-ins of the Minecraft accounts signed in with Microsoft here.
 */
export function ResinAccountsSection() {
  const { accounts, refreshAccounts, toast } = useStore()
  const info = useResinInfo()
  const copy = useCopy()
  const [dialog, setDialog] = useState<'create' | 'signin' | 'merge'>()
  const [linking, setLinking] = useState<{ resin: AccountView; target: AccountView }>()
  const [managing, setManaging] = useState<AccountView>()
  const [removing, setRemoving] = useState<AccountView>()
  if (!info?.available) return null
  const resin = accounts.filter((a) => a.type === 'resin' && isResinUuid(a.uuid))
  const signins = accounts.filter(isResinSignin)
  const microsoft = accounts.filter((a) => a.type === 'msa')
  const targets = accounts.filter((a) => a.type === 'msa' || (a.type === 'resin' && isResinUuid(a.uuid)))

  return (
    <section className="settings-section" id="resin-accounts">
      <h3>{t('resinAcc.section')}</h3>
      <p>{t('resinAcc.section.lead')}</p>
      <div className="card">
        {resin.length === 0 && signins.length === 0 && (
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
                <button className="btn sm ghost" onClick={() => setManaging(a)}>
                  <ShieldCheck /> {t('resinAcc.manage')}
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
        {signins.map((a) => (
          <div className="setting" key={a.id}>
            <Avatar account={a} size={32} />
            <div className="text">
              <b>
                {a.username} <span className="chip">{t('account.kind.resinSignin')}</span> {a.active && <span className="chip accent">{t('accounts.active')}</span>}
              </b>
              <span>{t('resinAcc.mc.signinRow')}</span>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm ghost" onClick={() => setManaging(a)}>
                <ShieldCheck /> {t('resinAcc.manage')}
              </button>
              <button className="btn sm ghost icon danger" title={t('resinAcc.signOut')} onClick={() => setRemoving(a)}>
                <Trash2 />
              </button>
            </div>
          </div>
        ))}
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

      {microsoft.length > 0 && (
        <>
          <h3 style={{ marginTop: 18 }}>{t('resinAcc.mc.title')}</h3>
          <p>{t('resinAcc.mc.lead')}</p>
          <div className="card">
            {microsoft.map((a) => (
              <div className="setting" key={a.id}>
                <Avatar account={a} size={32} />
                <div className="text">
                  <b>{a.username}</b>
                  <span>{t('account.kind.java')}</span>
                </div>
                <button className="btn sm" onClick={() => setManaging(a)}>
                  <ShieldCheck /> {t('resinAcc.manage')}
                </button>
              </div>
            ))}
          </div>
        </>
      )}

      {(dialog === 'create' || dialog === 'signin') && <ResinAccountModal initial={dialog} onClose={() => setDialog(undefined)} />}
      {dialog === 'merge' && <MergeLoginModal targets={targets} onClose={() => setDialog(undefined)} />}
      {linking && <LinkResinModal resin={linking.resin} target={linking.target} onClose={() => setLinking(undefined)} />}
      {managing && <ManageModal account={managing} onClose={() => setManaging(undefined)} />}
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
