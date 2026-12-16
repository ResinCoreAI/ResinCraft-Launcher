// Joining a friend's game without typing anything: their world while they invite friends into it (the invite code
// comes with their "Now playing", relay `joinCode`; friends/mod.rs share_join), the server they're on, or an invite
// link in chat (Embeds.tsx). Joining a world connects as pasting the code would, then Quick join's Join a friend picks
// the instance (Friends.tsx).
import { useState } from 'react'
import { Loader2, Play } from 'lucide-react'
import type { FriendActivity } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'
import { nameOf, useChat } from '../chatState'
import { JoinButton } from './QuickJoin'
import { PlayingLine } from './chat/NowPlaying'
import PlayerHead from './PlayerHead'

/**
 * Joining a friend's world from its invite code: connects (the same as pasting the code into Join a friend), then
 * opens Quick join on that panel to pick the instance and play.
 */
export function useJoinFriend() {
  const { go, toast } = useStore()
  const [busy, setBusy] = useState(false)
  const join = async (code: string, from?: string) => {
    if (busy) return
    setBusy(true)
    try {
      await api.friends.open(code)
      go({ page: 'quickjoin', focus: 'friends' })
      toast(from ? t('friendjoin.connected', { name: from }) : t('friendjoin.connectedAny'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
    setBusy(false)
  }
  return { busy, join }
}

/** A friend's game that can be joined now: their world (they let friends in) or a public server they're on. */
export function joinable(a: FriendActivity): boolean {
  return a.ended === null && (!!a.joinCode || (a.place === 'server' && !!a.server))
}

/** Join for a friend's game: their world by the invite code they share, or the server they're on (with an instance). */
export function FriendJoinButton({ a, name }: { a: FriendActivity; name: string }) {
  const { busy, join } = useJoinFriend()
  if (!joinable(a)) return null
  if (a.joinCode) {
    const code = a.joinCode
    return (
      <button
        className="btn primary sm"
        disabled={busy}
        title={t('friendjoin.joinWorld', { name })}
        onClick={(e) => {
          e.stopPropagation()
          void join(code, name)
        }}
      >
        {busy ? <Loader2 className="spin" /> : <Play />} {t('friends.join.play')}
      </button>
    )
  }
  const server = a.serverName || a.server
  return <JoinButton item={{ key: `friend:${a.uuid}`, source: 'mine', name: server, address: a.server, edition: 'java', instanceIds: [] }} />
}

/** Quick join's "Friends playing now": friends whose game can be joined, each with Join. Nothing when there are none. */
export function FriendsPlaying() {
  const v = useChat()
  const list = v.activity.filter(joinable)
  if (!list.length) return null
  return (
    <div className="friends-playing" aria-label={t('friendjoin.playingNow')}>
      <span className="label hint">{t('friendjoin.playingNow')}</span>
      <div className="list">
        {list.map((a) => (
          <div className="list-row" key={a.uuid}>
            <PlayerHead who={a.uuid} name={nameOf(a.uuid)} size={32} />
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="title ellipsis">{nameOf(a.uuid)}</div>
              <PlayingLine a={a} time className="hint" />
            </div>
            <FriendJoinButton a={a} name={nameOf(a.uuid)} />
          </div>
        ))}
      </div>
    </div>
  )
}
