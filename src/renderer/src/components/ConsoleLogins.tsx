// Console logins: usernames and passwords for the web console, made by the owner, with a role per server. A server's
// Web access tab lists the logins on that server and makes new ones; Settings → Remote control lists them all. The
// relay keeps the logins (and only a hash of each password); this PC keeps what each may do (remote_logins.rs).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Copy, Eye, EyeOff, KeyRound, Link2, Loader2, LockOpen, LogOut, MinusCircle, MoreHorizontal, Trash2, UserPlus, Wand2 } from 'lucide-react'
import type { ConsoleLogin, ConsoleLogins, RemoteRole, ServerInfo } from '@shared/types'
import { api } from '../api'
import { timeAgo } from '../util'
import { useStore } from '../store'
import { t, type Key } from '../i18n'
import { ConfirmModal, Modal, openMenuBelow, Segmented, useCopy, type ContextEntry } from './ui'

const ROLES: RemoteRole[] = ['viewer', 'operator', 'manager']
const NAME_OK = /^[A-Za-z0-9._-]{3,32}$/

/** A password that's easy to read out: 16 letters and digits, no look-alikes (0/O, 1/l/I). */
export function makePassword(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

const ago = (secs: number) => timeAgo(secs * 1000, true)

function signInLink(data: ConsoleLogins | undefined): string | undefined {
  if (!data?.consoleUrl || !data.owner) return undefined
  return `${data.consoleUrl}/login?owner=${encodeURIComponent(data.owner)}`
}

function useConsoleLogins() {
  const [data, setData] = useState<ConsoleLogins>()
  const [error, setError] = useState<string>()
  const reload = useCallback(async () => {
    try {
      setData(await api.remote.logins())
      setError(undefined)
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])
  useEffect(() => void reload(), [reload])
  return { data, setData, error, reload }
}

function PasswordInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const [shown, setShown] = useState(false)
  return (
    <div className="row" style={{ gap: 6 }}>
      <input
        className="input grow"
        type={shown ? 'text' : 'password'}
        value={value}
        minLength={10}
        maxLength={128}
        autoComplete="new-password"
        spellCheck={false}
        autoFocus={autoFocus}
        placeholder={t('consolelogins.passwordHint')}
        onChange={(e) => onChange(e.target.value)}
      />
      <button type="button" className="btn sm ghost icon-only" title={t(shown ? 'consolelogins.hide' : 'consolelogins.show')} aria-label={t(shown ? 'consolelogins.hide' : 'consolelogins.show')} onClick={() => setShown(!shown)}>
        {shown ? <EyeOff /> : <Eye />}
      </button>
      <button
        type="button"
        className="btn sm"
        onClick={() => {
          onChange(makePassword())
          setShown(true)
        }}
      >
        <Wand2 /> {t('consolelogins.generate')}
      </button>
    </div>
  )
}

/** A server's Web access tab. */
export function ServerWebAccess({ s }: { s: ServerInfo }) {
  const { settings, go, toast } = useStore()
  const copy = useCopy()
  const { data, setData, error, reload } = useConsoleLogins()
  const [busy, setBusy] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<RemoteRole>('operator')
  const [full, setFull] = useState(false)
  const [mustChange, setMustChange] = useState(true)
  const [existing, setExisting] = useState('')
  const [handOver, setHandOver] = useState<{ username: string; password: string }>()
  const [resetting, setResetting] = useState<ConsoleLogin>()
  const [deleting, setDeleting] = useState<ConsoleLogin>()
  const link = signInLink(data)
  const here = useMemo(() => (data?.logins ?? []).filter((l) => l.access.some((a) => a.server === s.id)), [data, s.id])
  const elsewhere = useMemo(() => (data?.logins ?? []).filter((l) => !l.access.some((a) => a.server === s.id)), [data, s.id])

  // One change, then the new list (or the error as a toast).
  const run = async (p: Promise<ConsoleLogins>, done?: string) => {
    setBusy(true)
    try {
      setData(await p)
      if (done) toast(done, 'success')
      return true
    } catch (e) {
      toast((e as Error).message, 'error')
      return false
    } finally {
      setBusy(false)
    }
  }
  const access = (l: ConsoleLogin) => l.access.find((a) => a.server === s.id)
  const setAccess = (l: ConsoleLogin, r: RemoteRole | null, fullControl: boolean, done?: string) => void run(api.remote.loginSetAccess(l.id, l.username, s.id, r, fullControl), done)

  const create = async () => {
    const name = username.trim()
    const ok = await run(api.remote.loginCreate({ username: name, password, mustChange, server: s.id, role, fullControl: full }), t('consolelogins.created', { name }))
    if (ok) {
      setHandOver({ username: name, password })
      setUsername('')
      setPassword('')
      setFull(false)
    }
  }

  const menu = (l: ConsoleLogin, anchor: HTMLElement, keyboard: boolean) => {
    const locked = !!l.lockedUntil && l.lockedUntil > Date.now() / 1000
    const entries: ContextEntry[] = [
      { label: t('consolelogins.resetPassword'), icon: <KeyRound />, onSelect: () => setResetting(l) },
      locked && { label: t('consolelogins.unlock'), icon: <LockOpen />, onSelect: () => void run(api.remote.loginUnlock(l.id), t('consolelogins.unlocked', { name: l.username })) },
      l.sessions > 0 && { label: t('consolelogins.signOut'), icon: <LogOut />, onSelect: () => void run(api.remote.loginSignout(l.id), t('consolelogins.signedOut', { name: l.username })) },
      '-',
      { label: t('consolelogins.removeHere'), icon: <MinusCircle />, onSelect: () => setAccess(l, null, false, t('consolelogins.removedHere', { name: l.username })) },
      { label: t('consolelogins.delete'), icon: <Trash2 />, danger: true, onSelect: () => setDeleting(l) }
    ]
    openMenuBelow(anchor, entries, keyboard, t('consolelogins.actions', { name: l.username }))
  }

  const remoteOff = settings && !settings.remoteControl
  const canCreate = NAME_OK.test(username.trim()) && password.length >= 10 && password.length <= 128 && !busy

  return (
    <>
      <div className="settings-section">
        <h3>{t('consolelogins.title')}</h3>
        <p>{t('consolelogins.lead')}</p>
        <div className="card">
          {remoteOff && (
            <div className="setting">
              <div className="text">
                <span>{t('consolelogins.remoteOff')}</span>
              </div>
              <button
                className="btn sm primary"
                onClick={() => {
                  go({ page: 'settings' })
                  window.setTimeout(() => document.getElementById('remote')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150)
                }}
              >
                {t('consolelogins.remoteOffButton')}
              </button>
            </div>
          )}
          {link && (
            <div className="setting">
              <Link2 size={18} style={{ flex: 'none', color: 'var(--text-dim)' }} />
              <div className="text">
                <b>{t('consolelogins.link')}</b>
                <span className="mono ellipsis" style={{ display: 'block', userSelect: 'text' }} title={link}>
                  {link}
                </span>
              </div>
              <button className="btn sm" onClick={() => void copy(link, t('consolelogins.linkCopied'))}>
                <Copy /> {t('consolelogins.copyLink')}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="settings-section">
        <h3>{t('consolelogins.onServer')}</h3>
        {error && !data ? (
          <div className="card">
            <div className="setting">
              <div className="text">
                <span>{t('consolelogins.loadError', { error })}</span>
              </div>
              <button className="btn sm" onClick={() => void reload()}>
                {t('consolelogins.retry')}
              </button>
            </div>
          </div>
        ) : !data ? (
          <div className="skeleton" style={{ height: 56 }} />
        ) : here.length === 0 ? (
          <p>{t('consolelogins.none')}</p>
        ) : (
          <div className="list remote-people">
            {here.map((l) => {
              const a = access(l)!
              const locked = !!l.lockedUntil && l.lockedUntil > Date.now() / 1000
              const others = l.access.length - 1
              return (
                <div key={l.id} className="remote-person">
                  <div className="list-row">
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="row" style={{ gap: 6 }}>
                        <b className="ellipsis">{l.username}</b>
                        {locked && (
                          <span className="chip danger" title={t('consolelogins.lockedHint', { time: new Date(l.lockedUntil! * 1000).toLocaleTimeString() })}>
                            {t('consolelogins.locked')}
                          </span>
                        )}
                        {l.mustChange && (
                          <span className="chip warn" title={t('consolelogins.mustChangeHint')}>
                            {t('consolelogins.mustChange')}
                          </span>
                        )}
                      </div>
                      <div className="hint">
                        {l.lastSignin ? t('consolelogins.lastSignin', { when: ago(l.lastSignin) }) : t('consolelogins.neverSignedIn')}
                        {l.sessions > 0 && <> · {t('consolelogins.signedIn', { count: l.sessions })}</>}
                        {others > 0 && <> · {t('consolelogins.otherServers', { count: others })}</>}
                      </div>
                    </div>
                    <Segmented<RemoteRole> value={a.role} onChange={(r) => setAccess(l, r, !!a.fullControl, t('consolelogins.saved'))} options={ROLES.map((r) => ({ value: r, label: t(`servers.people.role.${r}` as Key) }))} />
                    <label className="remote-full" title={t('consolelogins.fullHint')}>
                      <input type="checkbox" checked={!!a.fullControl} disabled={busy} onChange={(e) => setAccess(l, a.role, e.target.checked, t('consolelogins.saved'))} />
                      {t('consolelogins.full')}
                    </label>
                    <button
                      className="btn sm ghost icon-only"
                      title={t('consolelogins.actions', { name: l.username })}
                      aria-label={t('consolelogins.actions', { name: l.username })}
                      aria-haspopup="menu"
                      onClick={(e) => menu(l, e.currentTarget, e.detail === 0)}
                    >
                      <MoreHorizontal />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
        {elsewhere.length > 0 && (
          <form
            className="row"
            style={{ gap: 8, marginTop: 10 }}
            onSubmit={(e) => {
              e.preventDefault()
              const l = elsewhere.find((x) => x.id === existing)
              if (l) void run(api.remote.loginSetAccess(l.id, l.username, s.id, 'viewer', false), t('consolelogins.added', { name: l.username })).then(() => setExisting(''))
            }}
          >
            <select className="input grow" value={existing} onChange={(e) => setExisting(e.target.value)} aria-label={t('consolelogins.addExisting')}>
              <option value="">{t('consolelogins.addExistingPick')}</option>
              {elsewhere.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.username}
                </option>
              ))}
            </select>
            <button className="btn sm" type="submit" disabled={!existing || busy}>
              <UserPlus /> {t('consolelogins.addExistingButton')}
            </button>
          </form>
        )}
      </div>

      <div className="settings-section">
        <h3>{t('consolelogins.add')}</h3>
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault()
            if (canCreate) void create()
          }}
        >
          <div className="setting">
            <div className="text">
              <b>{t('consolelogins.username')}</b>
              <span>{t('consolelogins.usernameHint')}</span>
            </div>
            <div className="control">
              <input className="input" style={{ width: '100%' }} value={username} maxLength={32} autoComplete="off" spellCheck={false} aria-label={t('consolelogins.username')} onChange={(e) => setUsername(e.target.value)} />
            </div>
          </div>
          <div className="setting">
            <div className="text">
              <b>{t('consolelogins.password')}</b>
              <span>{t('consolelogins.passwordHint')}</span>
            </div>
            <div className="control">
              <PasswordInput value={password} onChange={setPassword} />
            </div>
          </div>
          <div className="setting">
            <div className="text">
              <b>{t('consolelogins.role')}</b>
              <span>{t(`servers.people.roleHint.${role}` as Key)}</span>
            </div>
            <div className="row" style={{ gap: 10, flex: 'none' }}>
              <Segmented<RemoteRole> value={role} onChange={setRole} options={ROLES.map((r) => ({ value: r, label: t(`servers.people.role.${r}` as Key) }))} />
              <label className="remote-full" title={t('consolelogins.fullHint')}>
                <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />
                {t('consolelogins.full')}
              </label>
            </div>
          </div>
          <div className="setting">
            <label className="row grow" style={{ gap: 8, cursor: 'pointer' }}>
              <input type="checkbox" checked={mustChange} onChange={(e) => setMustChange(e.target.checked)} />
              <span>{t('consolelogins.mustChangeLabel')}</span>
            </label>
            <button className="btn primary" type="submit" disabled={!canCreate}>
              {busy ? <Loader2 className="spin" /> : <UserPlus />} {t('consolelogins.create')}
            </button>
          </div>
        </form>
      </div>

      {handOver && (
        <HandOverModal
          username={handOver.username}
          password={handOver.password}
          link={link}
          onClose={() => setHandOver(undefined)}
        />
      )}
      {resetting && (
        <ResetPasswordModal
          login={resetting}
          onClose={() => setResetting(undefined)}
          onSave={async (pw, change) => {
            const ok = await run(api.remote.loginPassword(resetting.id, pw, change), t('consolelogins.passwordSet', { name: resetting.username }))
            if (ok) setHandOver({ username: resetting.username, password: pw })
            return ok
          }}
        />
      )}
      {deleting && (
        <ConfirmModal
          title={t('consolelogins.deleteTitle', { name: deleting.username })}
          body={t('consolelogins.deleteBody', { name: deleting.username })}
          confirm={t('consolelogins.delete')}
          onClose={() => setDeleting(undefined)}
          onConfirm={async () => void (await run(api.remote.loginDelete(deleting.id), t('consolelogins.deleted', { name: deleting.username })))}
        />
      )}
    </>
  )
}

/** Shown once after a login is made or gets a new password: what to send to the person. */
function HandOverModal({ username, password, link, onClose }: { username: string; password: string; link?: string; onClose: () => void }) {
  const copy = useCopy()
  const text = t('consolelogins.handText', { link: link ?? '', username, password })
  return (
    <Modal
      title={t('consolelogins.handTitle', { name: username })}
      subtitle={t('consolelogins.handBody')}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={() => void copy(text, t('consolelogins.handCopied'))}>
            <Copy /> {t('consolelogins.handCopy')}
          </button>
          <button className="btn primary" onClick={onClose}>
            {t('consolelogins.done')}
          </button>
        </>
      }
    >
      <pre className="mono" style={{ whiteSpace: 'pre-wrap', userSelect: 'text', margin: 0 }}>
        {text}
      </pre>
    </Modal>
  )
}

function ResetPasswordModal({ login, onClose, onSave }: { login: ConsoleLogin; onClose: () => void; onSave: (password: string, mustChange: boolean) => Promise<boolean> }) {
  const [pw, setPw] = useState(() => makePassword())
  const [change, setChange] = useState(true)
  const [busy, setBusy] = useState(false)
  const ok = pw.length >= 10 && pw.length <= 128
  return (
    <Modal
      title={t('consolelogins.resetTitle', { name: login.username })}
      subtitle={t('consolelogins.resetBody', { name: login.username })}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            className="btn primary"
            disabled={!ok || busy}
            onClick={async () => {
              setBusy(true)
              const saved = await onSave(pw, change)
              setBusy(false)
              if (saved) onClose()
            }}
          >
            {busy ? <Loader2 className="spin" /> : <KeyRound />} {t('consolelogins.resetSave')}
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label className="field">
          <span className="label">{t('consolelogins.password')}</span>
          <PasswordInput value={pw} onChange={setPw} autoFocus />
        </label>
        {!ok && <span className="hint">{t('consolelogins.mismatchShort')}</span>}
        <label className="row" style={{ gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" checked={change} onChange={(e) => setChange(e.target.checked)} />
          <span>{t('consolelogins.mustChangeLabel')}</span>
        </label>
      </div>
    </Modal>
  )
}

/** Settings → Remote control: every console login, with how many servers it reaches. */
export function ConsoleLoginsSettings() {
  const { toast } = useStore()
  const { data, setData, error } = useConsoleLogins()
  const [deleting, setDeleting] = useState<ConsoleLogin>()
  if (error && !data) return null
  return (
    <div className="setting stack">
      <div className="text">
        <b>{t('consolelogins.settingsTitle')}</b>
        <span>{t('consolelogins.settingsHint')}</span>
      </div>
      {!data ? (
        <div className="skeleton" style={{ height: 40 }} />
      ) : data.logins.length === 0 ? (
        <span className="hint">{t('consolelogins.settingsNone')}</span>
      ) : (
        <div className="list">
          {data.logins.map((l) => (
            <div key={l.id} className="list-row">
              <div className="grow">
                <b>{l.username}</b>
                <div className="hint">{l.access.length ? t('consolelogins.settingsServers', { count: l.access.length }) : t('consolelogins.settingsNoServer')}</div>
              </div>
              <button className="btn sm ghost icon-only" title={t('consolelogins.delete')} aria-label={t('consolelogins.delete')} onClick={() => setDeleting(l)}>
                <Trash2 />
              </button>
            </div>
          ))}
        </div>
      )}
      {deleting && (
        <ConfirmModal
          title={t('consolelogins.deleteTitle', { name: deleting.username })}
          body={t('consolelogins.deleteBody', { name: deleting.username })}
          confirm={t('consolelogins.delete')}
          onClose={() => setDeleting(undefined)}
          onConfirm={async () => {
            try {
              setData(await api.remote.loginDelete(deleting.id))
              toast(t('consolelogins.deleted', { name: deleting.username }), 'success')
            } catch (e) {
              toast((e as Error).message, 'error')
            }
          }}
        />
      )}
    </div>
  )
}
