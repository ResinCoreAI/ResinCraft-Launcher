// The Servers tab's reserved ResinCraft Relay names, under the account each belongs to (go to the server, update,
// move to another account, revoke), the request to the relay's admin for more names than the account's limit (also
// offered under a server's relay name), and the window that moves a server or a name to another account.
import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, ArrowRightLeft, Loader2, Pencil, Send, Tag, Trash2 } from 'lucide-react'
import type { RelayNameAccount, RelayNameEntry, RelayNames as Names, ServerInfo } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'
import { Avatar, ConfirmModal, Modal } from './ui'
import { relayNameOk } from './ServerRelay'
import { setRemotePc } from '../remotePc'
import { countText } from '../relayCount'

export function useNames() {
  const [names, setNames] = useState<Names>()
  const load = useCallback(async () => {
    try {
      setNames(await api.server.relayNames())
    } catch {
      setNames({ available: false, names: [], accounts: [] })
    }
  }, [])
  useEffect(() => void load(), [load])
  // A move, a new name or a revoke elsewhere changes the list too.
  useEffect(() => api.on.listChanged((what) => what === 'servers' && void load()), [load])
  return { names, load }
}

/** "2 of 3 names", or just how many when the account has no limit. */
export const namesCount = (a: RelayNameAccount) => (a.limit > 0 ? t('servers.account.names', { used: a.used, limit: countText(a.limit) }) : t('servers.account.namesNoLimit', { used: a.used }))

/** At the limit: "Ask for more names" with the state of the last request. */
export function AskLine({ a, showCount, reload }: { a: RelayNameAccount; showCount?: boolean; reload: () => Promise<void> }) {
  const [asking, setAsking] = useState(false)
  const r = a.request
  const atLimit = a.limit > 0 && a.used >= a.limit
  const waiting = r?.state === 'pending'
  const canAsk = atLimit && a.requestsOn && !waiting
  if (!showCount && !canAsk && !waiting) return null
  return (
    <div className="relay-names-ask">
      {showCount && a.limit > 0 && <span className="hint">{t('servers.relayNames.count', { used: a.used, limit: countText(a.limit), account: a.accountName })}</span>}
      {r && (
        <span className="hint">
          {t(`servers.relayNames.${r.state}`, { wanted: r.wanted })}
          {r.note ? ` “${r.note}”` : ''}
        </span>
      )}
      {canAsk && (
        <button className="btn sm" onClick={() => setAsking(true)}>
          <Send /> {t('servers.relayNames.ask')}
        </button>
      )}
      {asking && <AskModal a={a} onClose={() => setAsking(false)} onSent={reload} />}
    </div>
  )
}

/** Under a server's relay name: the same request, for the account that server uses. */
export function AskForNames({ account }: { account?: string }) {
  const { names, load } = useNames()
  const a = names?.accounts.find((x) => x.account === account) ?? names?.accounts[0]
  return a ? <AskLine a={a} reload={load} /> : null
}

function AskModal({ a, onClose, onSent }: { a: RelayNameAccount; onClose: () => void; onSent: () => Promise<void> }) {
  const { toast } = useStore()
  const [wanted, setWanted] = useState(a.limit + 1)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const valid = wanted > a.limit && wanted <= 100 && reason.trim().length > 0

  const send = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await api.server.relayRequestNames(a.account, wanted, reason.trim())
      toast(t('servers.relayNames.askSent'), 'success')
      await onSent()
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal
      title={t('servers.relayNames.askTitle')}
      subtitle={t('servers.relayNames.askSubtitle')}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!valid || busy} onClick={() => void send()}>
            {busy ? <Loader2 className="spin" /> : <Send />} {t('servers.relayNames.askSend')}
          </button>
        </>
      }
    >
      <div className="field">
        <label>{t('servers.relayNames.askAccount')}</label>
        <span className="hint">{t('servers.relayNames.count', { used: a.used, limit: countText(a.limit), account: a.accountName })}</span>
      </div>
      <div className="field">
        <label htmlFor="names-wanted">{t('servers.relayNames.askWanted')}</label>
        <input
          id="names-wanted"
          className="input"
          type="number"
          min={a.limit + 1}
          max={100}
          value={wanted}
          onChange={(e) => setWanted(Number(e.target.value))}
        />
      </div>
      <div className="field">
        <label htmlFor="names-reason">{t('servers.relayNames.askReason')}</label>
        <textarea id="names-reason" className="input" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        {error && <span className="hint it-warn">{error}</span>}
      </div>
    </Modal>
  )
}

function UpdateModal({ n, onClose, onDone }: { n: RelayNameEntry; onClose: () => void; onDone: () => Promise<void> }) {
  const { toast } = useStore()
  const [name, setName] = useState(n.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const domain = n.address.slice(n.name.length + 1)
  const valid = name !== n.name && relayNameOk(name)

  const save = async () => {
    if (!valid || busy) return
    setBusy(true)
    setError(undefined)
    try {
      await api.server.relayRename(n.account, n.name, name)
      toast(t('servers.relayNames.updated', { address: `${name}.${domain}` }), 'success')
      await onDone()
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal
      title={t('servers.relayNames.updateTitle', { name: n.name })}
      subtitle={t('servers.relayNames.updateHint')}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!valid || busy} onClick={() => void save()}>
            {busy && <Loader2 className="spin" />} {t('servers.relayNames.update')}
          </button>
        </>
      }
    >
      <div className="field">
        <label className="sv-relay-field">
          <input
            className="mono"
            autoFocus
            value={name}
            spellCheck={false}
            maxLength={24}
            aria-label={t('servers.relay.title')}
            onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))}
            onKeyDown={(e) => e.key === 'Enter' && void save()}
          />
          <span className="mono">.{domain}</span>
        </label>
        {error && <span className="hint it-warn">{error}</span>}
      </div>
    </Modal>
  )
}

/** One account's reserved names on the Servers page: go to the server that uses it, update, move, revoke. `accounts`
 * are every account's, for Move. */
export function NameRows({ list, accounts, reload }: { list: RelayNameEntry[]; accounts: RelayNameAccount[]; reload: () => Promise<void> }) {
  const { go, toast } = useStore()
  const [updating, setUpdating] = useState<RelayNameEntry>()
  const [revoking, setRevoking] = useState<RelayNameEntry>()
  const [moving, setMoving] = useState<RelayNameEntry>()
  const [finding, setFinding] = useState<string>()

  /** The server that uses the name: here, or on one of the player's other PCs with remote control on. */
  const goTo = async (n: RelayNameEntry) => {
    const here = n.servers[0]
    if (here) {
      await setRemotePc(undefined)
      go({ page: 'servers', id: here.id })
      return
    }
    setFinding(n.name)
    try {
      const pcs = (await api.remoteView.devices()).filter((d) => !d.shared)
      for (const pc of pcs) {
        const list = (await api.remoteView.call(pc.id, 'server.list', []).catch(() => [])) as ServerInfo[]
        const found = Array.isArray(list) ? list.find((s) => s.relayName === n.name) : undefined
        if (found) {
          await setRemotePc(pc)
          go({ page: 'servers', id: found.id })
          toast(t('servers.relayNames.openedOn', { pc: pc.name }))
          return
        }
      }
      toast(t('servers.relayNames.notFound'), 'info')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setFinding(undefined)
    }
  }

  if (list.length === 0) return <div className="sv-none">{t('servers.account.namesEmpty')}</div>
  return (
    <>
      <div className="list relay-names">
        {list.map((n) => {
          const server = n.servers[0]
          // Names the admin gave, and names on FreeMcHosting servers, can't move (relay.rs move_name).
          const movable = !n.assigned && !n.fmch && accounts.length > 1
          return (
            <div key={`${n.account}/${n.name}`} className="list-row">
              <div className="ico">
                <Tag />
              </div>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="title ellipsis mono">
                  {n.address}
                  {n.online && <span className="chip compact success">{t('servers.relayNames.online')}</span>}
                  {n.assigned && <span className="chip compact">{t('servers.relayNames.given')}</span>}
                  {n.fmch && <span className="chip compact">FreeMcHosting</span>}
                </div>
                <div className="hint ellipsis">
                  {n.fmch
                    ? t('servers.account.onFmch')
                    : n.servers.length > 0
                      ? t('servers.account.usedBy', { servers: n.servers.map((s) => s.name).join(', ') })
                      : t('servers.account.unused')}
                </div>
              </div>
              <button className="btn sm" disabled={finding != null} title={server ? undefined : t('servers.relayNames.goToRemoteHint')} onClick={() => void goTo(n)}>
                {finding === n.name ? <Loader2 className="spin" /> : <ArrowRight />} {t('servers.relayNames.goTo')}
              </button>
              <button className="btn sm" onClick={() => setUpdating(n)}>
                <Pencil /> {t('servers.relayNames.update')}
              </button>
              {movable && (
                <button className="btn sm" onClick={() => setMoving(n)}>
                  <ArrowRightLeft /> {t('servers.move.button')}
                </button>
              )}
              <button className="btn sm danger" onClick={() => setRevoking(n)}>
                <Trash2 /> {t('servers.relayNames.revoke')}
              </button>
            </div>
          )
        })}
      </div>
      {updating && <UpdateModal n={updating} onClose={() => setUpdating(undefined)} onDone={reload} />}
      {moving && <MoveAccountModal what={{ name: moving }} from={moving.account} accounts={accounts} onClose={() => setMoving(undefined)} onMoved={reload} />}
      {revoking && (
        <ConfirmModal
          title={t('servers.relayNames.revokeTitle', { name: revoking.name })}
          body={t('servers.relayNames.revokeBody')}
          confirm={t('servers.relayNames.revoke')}
          onClose={() => setRevoking(undefined)}
          onConfirm={async () => {
            try {
              await api.server.relayRevoke(revoking.account, revoking.name)
              toast(t('servers.relayNames.revoked', { name: revoking.name }))
              await reload()
            } catch (e) {
              toast((e as Error).message, 'error')
            }
          }}
        />
      )}
    </>
  )
}

const plain = (u: string) => u.replace(/-/g, '').toLowerCase()
/** Two ways of writing an account's UUID (with and without dashes) are the same account. */
export const sameAccount = (a?: string | null, b?: string | null) => !!a && !!b && plain(a) === plain(b)

/** Moves a server on this PC (`server`) or a reserved name (`name`) to another signed-in account. */
export function MoveAccountModal({
  what,
  from,
  accounts,
  onClose,
  onMoved
}: {
  what: { server: ServerInfo } | { name: RelayNameEntry }
  /** The account it's with now (none: a server not tied to one). */
  from?: string
  accounts: RelayNameAccount[]
  onClose: () => void
  onMoved: () => Promise<void> | void
}) {
  const { toast, accounts: signedIn } = useStore()
  const others = accounts.filter((a) => !sameAccount(a.account, from))
  const label = 'server' in what ? what.server.name : what.name.address
  // The name that moves along (a server's address), and the servers here that go with a name.
  const name = 'server' in what ? what.server.relayName : what.name.name
  const along = 'name' in what ? what.name.servers.map((s) => s.name) : []
  const full = (a: RelayNameAccount) => !!name && a.limit > 0 && a.used >= a.limit
  const [to, setTo] = useState(others.find((a) => !full(a))?.account)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const target = others.find((a) => a.account === to)

  const move = async () => {
    if (!target || busy) return
    setBusy(true)
    setError(undefined)
    try {
      if ('server' in what) await api.server.moveAccount(what.server.id, target.account)
      else await api.server.relayMoveName(what.name.account, what.name.name, target.account)
      toast(t('servers.move.done', { name: label, account: target.accountName }), 'success')
      await onMoved()
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal
      title={t('servers.move.title', { name: label })}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!target || busy} onClick={() => void move()}>
            {busy ? <Loader2 className="spin" /> : <ArrowRightLeft />} {t('servers.move.button')}
          </button>
        </>
      }
    >
      {others.length === 0 ? (
        <p className="hint">{t('servers.move.none')}</p>
      ) : (
        <div className="field">
          <label>{t('servers.move.to')}</label>
          <div className="sv-move-list" role="radiogroup">
            {others.map((a) => {
              const view = signedIn.find((x) => sameAccount(x.uuid, a.account))
              const off = full(a)
              return (
                <label key={a.account} className={`sv-move-item${to === a.account ? ' on' : ''}${off ? ' off' : ''}`}>
                  <input type="radio" name="move-to" checked={to === a.account} disabled={off} onChange={() => setTo(a.account)} />
                  {view ? <Avatar account={view} size={24} /> : <Tag />}
                  <span className="grow">
                    <b>{a.accountName}</b>
                    <span className="hint">{off ? t('servers.move.full') : namesCount(a)}</span>
                  </span>
                </label>
              )
            })}
          </div>
        </div>
      )}
      {'server' in what && <p className="hint">{t('servers.move.serverBody')}</p>}
      {name && <p className="hint">{t('servers.move.nameBody', { address: 'server' in what ? (what.server.relayName ?? '') : what.name.name })}</p>}
      {along.length > 0 && <p className="hint">{t('servers.move.along', { servers: along.join(', ') })}</p>}
      {error && <p className="hint it-warn">{error}</p>}
    </Modal>
  )
}
