// What a friend is doing right now while their game runs: the pack or instance, its versions and mods, and where they
// are (a server by its public name, Singleplayer, never a world's name), with how long they've been playing. Shown in
// the chat's header, the friends lists and the profile card; the Friends page's Activity has the same play. It comes
// with the chat sync (the relay's `activity`), which wakes when a friend starts, moves or stops, so nothing here asks
// for it; the only timer re-draws "for 25m" once a minute. Once the game closes, a friend's latest play is "last
// played" in the Activity column again.
import { useEffect, useState, type ReactNode } from 'react'
import { Gamepad2, Globe, Puzzle, User } from 'lucide-react'
import type { FriendActivity, LoaderType } from '@shared/types'
import { useChat } from '../../chatState'
import { useStore } from '../../store'
import { currentLanguage, t } from '../../i18n'
import { LOADER_LABEL } from '../../util'

/** The pack's page in Discover, when it has one. */
export function activityProject(a: FriendActivity): string | null {
  if (!a.project) return null
  return a.source === 'curseforge' ? `cf:${a.project}` : a.source === 'modrinth' ? a.project : null
}

/** The friend's game in progress, if they share it. */
export function usePlaying(uuid: string | null | undefined): FriendActivity | undefined {
  const v = useChat()
  return uuid ? v.activity.find((a) => a.uuid === uuid && a.ended === null) : undefined
}

/** Re-draws once a minute while `on`, for the time played. */
export function useMinute(on: boolean) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!on) return
    const id = window.setInterval(() => tick((n) => n + 1), 60_000)
    return () => window.clearInterval(id)
  }, [on])
}

const unit = (u: 'hour' | 'minute', n: number) => new Intl.NumberFormat(currentLanguage(), { style: 'unit', unit: u, unitDisplay: 'narrow' }).format(n)

/** How long since `started` (Unix seconds): "25m", "1h 5m". */
export function playedFor(started: number, now = Date.now() / 1000): string {
  const mins = Math.max(1, Math.floor((now - started) / 60))
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (!h) return unit('minute', m)
  return m ? `${unit('hour', h)} ${unit('minute', m)}` : unit('hour', h)
}

/** "Minecraft 1.21.1 · NeoForge 21.1.77". */
export function versionLine(a: FriendActivity): string {
  const loader = a.loader && a.loader !== 'vanilla' ? (LOADER_LABEL[a.loader as LoaderType] ?? a.loader[0].toUpperCase() + a.loader.slice(1)) : ''
  return [`Minecraft ${a.mc}`, loader && (a.loaderVersion ? `${loader} ${a.loaderVersion}` : loader)].filter(Boolean).join(' · ')
}

/** Where they are: "on play.example.net" (a listed server by its title), "Multiplayer", "Singleplayer", or "". */
export function placeText(a: FriendActivity): string {
  if (a.place === 'singleplayer') return t('chat.now.singleplayer')
  const server = a.serverName || a.server
  if (server) return t('chat.activity.onServer', { server })
  return a.place === 'server' ? t('chat.now.multiplayer') : ''
}

/** The mods, for a tooltip: "412 mods: Create, Mekanism…". */
function modsText(a: FriendActivity): string {
  const count = a.mods ?? 0
  if (!count) return ''
  const names = a.modNames ?? []
  const more = count - names.length
  return t('chat.now.mods', { count }) + (names.length ? `: ${names.join(', ')}${more > 0 ? ` ${t('chat.now.modsMore', { count: more })}` : ''}` : '')
}

/** Everything about the play, a line each (a hover's text). */
export function playDetails(a: FriendActivity): string {
  return [a.instance ? `${a.name} — ${a.instance}` : a.name, versionLine(a), modsText(a), placeText(a), t('chat.now.for', { time: playedFor(a.started) })]
    .filter(Boolean)
    .join('\n')
}

/** One line under a friend's name: "Playing All the Mods 10 · on play.example.net" (and the time, with `time`). */
export function PlayingLine({ a, time = false, className = '' }: { a: FriendActivity; time?: boolean; className?: string }) {
  useMinute(time)
  const parts = [t('chat.now.playing', { name: a.name }), placeText(a), time ? playedFor(a.started) : ''].filter(Boolean)
  return (
    <span className={`np-line ${className}`} title={playDetails(a)}>
      <Gamepad2 aria-hidden />
      <span className="ellipsis">{parts.join(' · ')}</span>
    </span>
  )
}

/** The profile card's "Playing now": the pack, its versions, where, the mods (a few by name) and for how long. */
export function NowPlaying({ a, onOpen, action }: { a: FriendActivity; onOpen?: () => void; action?: ReactNode }) {
  useMinute(true)
  const { go } = useStore()
  const project = activityProject(a)
  const names = a.modNames ?? []
  const mods = a.mods ?? 0
  const where = placeText(a)
  const head = (
    <>
      {a.icon ? <img className="np-pic" src={a.icon} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="np-pic np-pic-none" aria-hidden><Gamepad2 /></span>}
      <span className="np-name">
        <b className="ellipsis">{a.name}</b>
        <span className="hint ellipsis">{versionLine(a)}</span>
      </span>
    </>
  )
  return (
    <section className="np-card" aria-label={t('chat.activity.playing')}>
      <h4 className="np-title">
        <span className="np-live" aria-hidden />
        {t('chat.activity.playing')}
        <span className="np-time">{t('chat.now.for', { time: playedFor(a.started) })}</span>
      </h4>
      {project ? (
        <button
          className="np-head click"
          title={t('chat.activity.open', { name: a.name })}
          onClick={() => {
            go({ page: 'discover', project })
            onOpen?.()
          }}
        >
          {head}
        </button>
      ) : (
        <div className="np-head">{head}</div>
      )}
      {a.instance && (
        <span className="np-row" title={t('chat.now.instance')}>
          <User aria-hidden /> <span className="ellipsis">{a.instance}</span>
        </span>
      )}
      {where && (
        <span className="np-row">
          <Globe aria-hidden /> <span className="ellipsis">{where}</span>
        </span>
      )}
      {mods > 0 && (
        <span className="np-row" title={modsText(a)}>
          <Puzzle aria-hidden /> <span>{t('chat.now.mods', { count: mods })}</span>
        </span>
      )}
      {names.length > 0 && (
        <span className="np-mods">
          {names.map((n) => (
            <span key={n} className="np-mod">
              {n}
            </span>
          ))}
          {mods > names.length && <span className="np-mod more">{t('chat.now.modsMore', { count: mods - names.length })}</span>}
        </span>
      )}
      {action && <div className="np-action">{action}</div>}
    </section>
  )
}
