// The Inbox's Friends page, like Discord's: Online, All, Pending and Blocked tabs, a search, and Add friend (a name
// or a friend code). Each friend has Message and a "…" menu (profile, remove, block).
import { useState } from 'react'
import { Ban, Check, EyeOff, MessageCircle, MoreHorizontal, Pin, PinOff, Search, UserMinus, UserPlus, UserRound, Users, X } from 'lucide-react'
import type { ChatPerson } from '@shared/types'
import { chat, useChat } from '../../chatState'
import { useStore } from '../../store'
import { t } from '../../i18n'
import { ConfirmModal, openContextMenu, type ContextEntry } from '../ui'
import { ChatAvatar } from './ChatMedia'
import { ProfileCard, STATUS_LABEL } from './ChatProfile'
import { PlayingLine } from './NowPlaying'
import { closeRow, pinnedRowsFirst, toggleRowPin, usePinnedRows } from '../../inboxPins'

type Tab = 'online' | 'all' | 'pending' | 'blocked' | 'add'
const FRIEND_CODE = /^[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}$/

export default function FriendsHome({ onMessage }: { onMessage: (conv: string) => void }) {
  const v = useChat()
  const { toast } = useStore()
  const fail = (e: unknown) => toast((e as Error).message, 'error')
  const pending = v.friends.incoming.length + v.friends.outgoing.length
  const [tab, setTab] = useState<Tab>(() => (v.friends.incoming.length ? 'pending' : 'online'))
  const [q, setQ] = useState('')
  const [profile, setProfile] = useState<ChatPerson>()
  const [confirm, setConfirm] = useState<{ p: ChatPerson; action: 'remove' | 'block' }>()
  const [add, setAdd] = useState('')
  const [adding, setAdding] = useState(false)

  const statusOf = (p: ChatPerson) => p.status ?? (p.online ? 'online' : 'offline')
  const gameOf = (uuid: string) => v.activity.find((a) => a.uuid === uuid && a.ended === null)
  const match = (p: ChatPerson) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase())
  const byName = (a: ChatPerson, b: ChatPerson) => a.name.localeCompare(b.name)
  // A friend's chat pinned in the Inbox list comes first here too.
  const pins = usePinnedRows()
  const friends = pinnedRowsFirst([...v.friends.friends].sort(byName), (p) => p.conv ?? '', pins)
  const lastAt = (conv: string) => {
    const c = v.convs[conv]
    return c?.length ? c[c.length - 1].at : 0
  }
  const list = (tab === 'online' ? friends.filter((p) => statusOf(p) !== 'offline') : tab === 'all' ? friends : tab === 'blocked' ? [...v.friends.blocked].sort(byName) : []).filter(match)

  const moreMenu = (p: ChatPerson): ContextEntry[] => [
    { label: t('chat.profile.view'), icon: <UserRound size={14} />, onSelect: () => setProfile(p) },
    !!p.conv && { label: t('inbox.friends.message'), icon: <MessageCircle size={14} />, onSelect: () => onMessage(p.conv!) },
    !!p.conv &&
      (pins.includes(p.conv)
        ? { label: t('inbox.pin.unpin'), icon: <PinOff size={14} />, onSelect: () => toggleRowPin(p.conv!) }
        : { label: t('inbox.pin.pin'), icon: <Pin size={14} />, onSelect: () => toggleRowPin(p.conv!) }),
    !!p.conv && { label: t('inbox.close'), icon: <EyeOff size={14} />, onSelect: () => closeRow(p.conv!, lastAt(p.conv!)) },
    '-',
    { label: t('inbox.friends.remove'), icon: <UserMinus size={14} />, danger: true, onSelect: () => setConfirm({ p, action: 'remove' }) },
    { label: t('inbox.friends.block'), icon: <Ban size={14} />, danger: true, onSelect: () => setConfirm({ p, action: 'block' }) }
  ]
  const sendRequest = async () => {
    const what = add.trim()
    if (!what) return
    setAdding(true)
    try {
      if (FRIEND_CODE.test(what)) {
        const r = await chat.addByCode(what)
        toast(t('chat.addedByCode', { name: r.name }), 'success')
      } else {
        const r = await chat.addFriend(what)
        toast(r.state === 'friends' ? t('chat.nowFriends', { name: r.name }) : t('chat.requestSent', { name: r.name }), 'success')
      }
      setAdd('')
    } catch (e) {
      fail(e)
    } finally {
      setAdding(false)
    }
  }

  const TabButton = ({ id, label, count }: { id: Tab; label: string; count?: number }) => (
    <button className={`fh-tab ${tab === id ? 'on' : ''}`} aria-pressed={tab === id} onClick={() => setTab(id)}>
      {label}
      {!!count && <span className="ib-badge">{count > 99 ? '99+' : count}</span>}
    </button>
  )
  const heading = tab === 'online' ? t('inbox.friends.onlineCount', { count: list.length }) : tab === 'all' ? t('inbox.friends.allCount', { count: list.length }) : t('inbox.friends.blockedCount', { count: list.length })

  return (
    <section className="fh" aria-label={t('inbox.rail.friends')}>
      <header className="fh-bar">
        <span className="fh-title">
          <Users /> {t('inbox.rail.friends')}
        </span>
        <span className="fh-sep" aria-hidden />
        <TabButton id="online" label={t('inbox.friends.tab.online')} />
        <TabButton id="all" label={t('inbox.friends.tab.all')} />
        <TabButton id="pending" label={t('inbox.friends.tab.pending')} count={v.friends.incoming.length} />
        <TabButton id="blocked" label={t('inbox.friends.tab.blocked')} />
        <button className={`btn sm ${tab === 'add' ? 'ghost' : 'primary'} fh-add`} aria-pressed={tab === 'add'} onClick={() => setTab('add')}>
          <UserPlus /> {t('inbox.friends.add')}
        </button>
      </header>

      {tab === 'add' ? (
        <div className="fh-addbox">
          <h3>{t('inbox.friends.add')}</h3>
          <p className="hint">{t('inbox.friends.addLead')}</p>
          <form
            className="fh-addrow"
            onSubmit={(e) => {
              e.preventDefault()
              void sendRequest()
            }}
          >
            <input className="input" autoFocus value={add} onChange={(e) => setAdd(e.target.value)} placeholder={t('inbox.friends.addPlaceholder')} spellCheck={false} />
            <button className="btn primary" disabled={!add.trim() || adding}>
              {t('inbox.friends.send')}
            </button>
          </form>
        </div>
      ) : (
        <>
          <label className="fh-search">
            <Search aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('inbox.friends.search')} aria-label={t('inbox.friends.search')} />
            {q && (
              <button className="btn ghost icon sm" aria-label={t('common.close')} onClick={() => setQ('')}>
                <X />
              </button>
            )}
          </label>
          <div className="fh-list">
            {tab === 'pending' ? (
              <>
                <div className="fh-head">{t('inbox.friends.pendingCount', { count: pending })}</div>
                {v.friends.incoming.filter(match).map((p) => (
                  <div key={p.uuid} className="fh-row">
                    <ChatAvatar uuid={p.uuid} size={36} />
                    <span className="fh-text">
                      <b className="ellipsis">{p.name}</b>
                      <span className="hint">{t('inbox.friends.incoming')}</span>
                    </span>
                    <button className="fh-act ok" title={t('chat.accept')} aria-label={t('chat.accept')} onClick={() => void chat.friend('accept', p.uuid).catch(fail)}>
                      <Check />
                    </button>
                    <button className="fh-act no" title={t('chat.decline')} aria-label={t('chat.decline')} onClick={() => void chat.friend('decline', p.uuid).catch(fail)}>
                      <X />
                    </button>
                  </div>
                ))}
                {v.friends.outgoing.filter(match).map((p) => (
                  <div key={p.uuid} className="fh-row">
                    <ChatAvatar uuid={p.uuid} size={36} />
                    <span className="fh-text">
                      <b className="ellipsis">{p.name}</b>
                      <span className="hint">{t('inbox.friends.outgoing')}</span>
                    </span>
                    <button className="fh-act no" title={t('chat.cancelRequest')} aria-label={t('chat.cancelRequest')} onClick={() => void chat.friend('remove', p.uuid).catch(fail)}>
                      <X />
                    </button>
                  </div>
                ))}
                {!pending && <Nothing text={t('inbox.friends.nonePending')} />}
              </>
            ) : (
              <>
                {list.length > 0 && <div className="fh-head">{heading}</div>}
                {list.map((p) =>
                  tab === 'blocked' ? (
                    <div key={p.uuid} className="fh-row">
                      <ChatAvatar uuid={p.uuid} size={36} />
                      <span className="fh-text">
                        <b className="ellipsis">{p.name}</b>
                        <span className="hint">{t('inbox.friends.blockedLine')}</span>
                      </span>
                      <button className="btn sm ghost" onClick={() => void chat.friend('unblock', p.uuid).catch(fail)}>
                        {t('inbox.friends.unblock')}
                      </button>
                    </div>
                  ) : (
                    <div
                      key={p.uuid}
                      className="fh-row click"
                      role="button"
                      tabIndex={0}
                      onClick={() => p.conv && onMessage(p.conv)}
                      onKeyDown={(e) => e.key === 'Enter' && p.conv && onMessage(p.conv)}
                      onContextMenu={(e) => (e.preventDefault(), openContextMenu(e, moreMenu(p), p.name))}
                    >
                      <ChatAvatar uuid={p.uuid} size={36} dot status={statusOf(p)} />
                      <span className="fh-text">
                        <b className="ellipsis">
                          {p.name}
                          {!!p.conv && pins.includes(p.conv) && <Pin className="fh-pin" aria-label={t('inbox.pin.pinned')} />}
                        </b>
                        {gameOf(p.uuid) ? <PlayingLine a={gameOf(p.uuid)!} className="hint" /> : <span className="hint ellipsis">{p.statusText || t(STATUS_LABEL[statusOf(p)])}</span>}
                      </span>
                      <button
                        className="fh-act"
                        title={t('inbox.friends.message')}
                        aria-label={t('inbox.friends.message')}
                        disabled={!p.conv}
                        onClick={(e) => {
                          e.stopPropagation()
                          if (p.conv) onMessage(p.conv)
                        }}
                      >
                        <MessageCircle />
                      </button>
                      <button
                        className="fh-act"
                        title={t('inbox.friends.more')}
                        aria-label={t('inbox.friends.more')}
                        onClick={(e) => {
                          e.stopPropagation()
                          openContextMenu(e, moreMenu(p), p.name)
                        }}
                      >
                        <MoreHorizontal />
                      </button>
                    </div>
                  )
                )}
                {!list.length && <Nothing text={q ? t('inbox.noMatch') : tab === 'online' ? t('inbox.friends.noneOnline') : tab === 'all' ? t('inbox.friends.none') : t('inbox.friends.noneBlocked')} />}
              </>
            )}
          </div>
        </>
      )}

      {profile && <ProfileCard uuid={profile.uuid} conv={profile.conv ?? null} onClose={() => setProfile(undefined)} />}
      {confirm && (
        <ConfirmModal
          title={t(confirm.action === 'remove' ? 'inbox.friends.removeTitle' : 'inbox.friends.blockTitle', { name: confirm.p.name })}
          body={t(confirm.action === 'remove' ? 'inbox.friends.removeBody' : 'inbox.friends.blockBody', { name: confirm.p.name })}
          confirm={t(confirm.action === 'remove' ? 'inbox.friends.remove' : 'inbox.friends.block')}
          onClose={() => setConfirm(undefined)}
          onConfirm={() => chat.friend(confirm.action, confirm.p.uuid).catch(fail)}
        />
      )}
    </section>
  )
}

function Nothing({ text }: { text: string }) {
  return (
    <div className="fh-none">
      <Users aria-hidden />
      <span>{text}</span>
    </div>
  )
}
