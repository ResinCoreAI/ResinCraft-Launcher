// The Friends page's Activity column, like Discord's: each friend's latest game (the pack, its picture, when) with the
// relay's tag for it: New Player, Returning or a streak. The launcher reports plays (src-tauri/src/activity.rs); the
// relay keeps them and sends friends' with the chat sync. A click opens the pack in Discover when it's on Modrinth or
// CurseForge. While a friend plays, the card says where they are (a server, Singleplayer), how many mods and for how
// long (NowPlaying.tsx has the rest); once the game closes it says when they last played.
import { Gamepad2, RefreshCw, Settings2, Sprout, Zap } from 'lucide-react'
import type { FriendActivity } from '@shared/types'
import { useChat } from '../../chatState'
import { useStore } from '../../store'
import { t } from '../../i18n'
import { timeAgo } from '../../util'
import { BlockArt } from '../ui'
import { ChatAvatar } from './ChatMedia'
import { activityProject, placeText, playDetails, playedFor, useMinute, versionLine } from './NowPlaying'

export { activityProject }

/** A pack without a picture gets block art in one of these, the same one each time. */
const ART = ['#b26bff', '#22d3ee', '#3ddc84', '#f5c542', '#ff7a59', '#5b8cff']
const artColor = (key: string) => ART[[...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % ART.length]

function Tag({ a }: { a: FriendActivity }) {
  if (a.tag === 'new')
    return (
      <span className="fa-tag new">
        <Sprout aria-hidden /> {t('chat.activity.new')}
      </span>
    )
  if (a.tag === 'returning')
    return (
      <span className="fa-tag">
        <RefreshCw aria-hidden /> {t('chat.activity.returning')}
      </span>
    )
  if (a.tag === 'streak' && a.streak >= 2)
    return (
      <span className="fa-tag streak">
        <Zap aria-hidden /> {t('chat.activity.streak', { count: a.streak })}
      </span>
    )
  return null
}

export default function FriendsActivity() {
  const v = useChat()
  const { go } = useStore()
  const list = v.activity
  useMinute(list.some((a) => a.ended === null))
  const nameOf = (uuid: string) => v.friends.friends.find((f) => f.uuid === uuid)?.name ?? uuid.slice(0, 8)
  return (
    <aside className="fa" aria-label={t('chat.activity.title', { count: list.length })}>
      <header className="fa-head">
        <span>{t('chat.activity.title', { count: list.length })}</span>
        <button
          className="btn ghost icon sm"
          title={t('chat.activity.settings')}
          aria-label={t('chat.activity.settings')}
          onClick={() => go({ page: 'settings', section: 'voice-chat' })}
        >
          <Settings2 />
        </button>
      </header>
      {list.length === 0 ? (
        <p className="fa-none">{t('chat.activity.none')}</p>
      ) : (
        <div className="fa-list">
          {list.map((a) => {
            const project = activityProject(a)
            const playing = a.ended === null
            const detail = playing ? playDetails(a) : [versionLine(a), placeText(a)].filter(Boolean).join(' · ')
            const where = playing ? placeText(a) : ''
            const body = (
              <>
                <span className="fa-text">
                  <span className="fa-who">
                    <ChatAvatar uuid={a.uuid} size={18} />
                    <span className="ellipsis">{nameOf(a.uuid)}</span>
                  </span>
                  <b className="ellipsis" title={detail}>
                    {a.name}
                  </b>
                  {(where || (playing && !!a.mods)) && (
                    <span className="fa-where ellipsis">{[where, playing && a.mods ? t('chat.now.mods', { count: a.mods }) : ''].filter(Boolean).join(' · ')}</span>
                  )}
                  <span className="fa-meta">
                    <span className={playing ? 'fa-when on' : 'fa-when'}>
                      <Gamepad2 aria-hidden /> {playing ? `${t('chat.activity.playing')} · ${playedFor(a.started)}` : timeAgo((a.ended ?? a.started) * 1000, true)}
                    </span>
                    <Tag a={a} />
                  </span>
                </span>
                <span className="fa-pic" aria-hidden>
                  {a.icon ? <img src={a.icon} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <BlockArt seed={a.key} color={artColor(a.key)} />}
                </span>
              </>
            )
            return project ? (
              <button
                key={a.uuid}
                className="fa-card click"
                title={t('chat.activity.open', { name: a.name })}
                onClick={() => go({ page: 'discover', project })}
              >
                {body}
              </button>
            ) : (
              <div key={a.uuid} className="fa-card" title={detail}>
                {body}
              </div>
            )
          })}
        </div>
      )}
    </aside>
  )
}
