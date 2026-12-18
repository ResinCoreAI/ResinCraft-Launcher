// Calls in chat (voiceCall.ts): the header's call button, the call on top of a chat (people, screens, controls), the
// small card that keeps a call going while you're elsewhere in the launcher, a friend's call ringing (with a Windows
// notification while the launcher isn't in front), the call's message in the chat, and the Go Live panel.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AppWindow, AudioLines, Check, Gauge, Volume1, Headphones, HeadphoneOff, Lock, Maximize2, Mic, MicOff, Monitor, MonitorOff, MonitorUp, Phone, PhoneIncoming, PhoneMissed, PhoneOff, Radio, Settings2, Video, VideoOff, Volume2 } from 'lucide-react'
import type { ChatMessage, ChatSystemData, ChatVoicePerson, ScreenSource } from '@shared/types'
import { api } from '../../api'
import { displayName, isGroup, peerOf, showChat, useChat, type ChatView } from '../../chatState'
import {
  allowSound,
  attachCamera,
  attachScreen,
  callsSupported,
  joinCall,
  leaveCall,
  inWebView2,
  nativeShareSupported,
  setNoiseSuppression,
  setPersonVolume,
  setVoiceDevice,
  toggleCam,
  toggleDeaf,
  toggleMic,
  stopShare,
  toggleShare,
  useCall,
  useVoiceSettings,
  voiceDevices,
  type CallPerson,
  type CallView,
  type ShareOptions,
  type VoiceDevices
} from '../../voiceCall'
import { useStore } from '../../store'
import { playSound, startSound } from '../../sounds'
import { t } from '../../i18n'
import { Modal, Switch } from '../ui'
import { ChatAvatar } from './ChatMedia'
import { GroupTile } from './ChatGroups'
import '../../voice.css'

/** How long a friend's call rings before it stops (it stays joinable in the chat). */
const RING_SECS = 45

const callName = (v: ChatView, conv: string) => (isGroup(conv) ? (v.groups.find((g) => g.conv === conv)?.name ?? '') : displayName(conv, peerOf(conv, v.me)))

function Elapsed({ since }: { since: number }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const id = window.setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [])
  const s = Math.max(0, Math.floor((Date.now() - since) / 1000))
  const h = Math.floor(s / 3600)
  const mm = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, '0')
  const ss = String(s % 60).padStart(2, '0')
  return <span className="call-time">{h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`}</span>
}

/** The chat header's button: start or join this chat's call. */
export function CallButton({ conv, disabled }: { conv: string; disabled?: boolean }) {
  const v = useChat()
  const c = useCall()
  if (!v.voiceOn || !callsSupported()) return null
  if (c.conv === conv && c.state !== 'idle') return null
  const inCall = (v.voice[conv] ?? []).filter((p) => p.uuid !== v.me).length
  const label = t(inCall ? 'voice.join' : isGroup(conv) ? 'voice.joinVoice' : 'voice.start')
  return (
    <button className={`btn ghost icon sm call-btn ${inCall ? 'live' : ''}`} aria-label={label} title={label} disabled={disabled} onClick={() => void joinCall(conv)}>
      <Phone />
      {inCall > 0 && <span className="call-btn-count">{inCall}</span>}
    </button>
  )
}

/** The controls every call view has: microphone, sound, screen, settings, leave. */
function Controls({ c, compact, onSettings }: { c: CallView; compact?: boolean; onSettings?: () => void }) {
  const live = c.state === 'connected'
  const [goLive, setGoLive] = useState(false)
  return (
    <div className="call-controls">
      <button className={`call-ctl ${c.mic ? '' : 'off'}`} aria-pressed={!c.mic} aria-label={t(c.mic ? 'voice.mute' : 'voice.unmute')} title={t(c.mic ? 'voice.mute' : 'voice.unmute')} onClick={() => void toggleMic()}>
        {c.mic ? <Mic /> : <MicOff />}
      </button>
      <button className={`call-ctl ${c.deaf ? 'off' : ''}`} aria-pressed={c.deaf} aria-label={t(c.deaf ? 'voice.undeafen' : 'voice.deafen')} title={t(c.deaf ? 'voice.undeafen' : 'voice.deafen')} onClick={() => void toggleDeaf()}>
        {c.deaf ? <HeadphoneOff /> : <Headphones />}
      </button>
      {!compact && (
        <button className={`call-ctl ${c.cam ? 'on' : ''}`} aria-pressed={c.cam} disabled={!live} aria-label={t(c.cam ? 'voice.camOff' : 'voice.camOn')} title={t(c.cam ? 'voice.camOff' : 'voice.camOn')} onClick={() => void toggleCam()}>
          {c.cam ? <Video /> : <VideoOff />}
        </button>
      )}
      {!compact && (
        <button className={`call-ctl ${c.sharing ? 'on' : ''}`} aria-pressed={c.sharing} disabled={!live} aria-label={t(c.sharing ? 'voice.stopShare' : 'voice.share')} title={t(c.sharing ? 'voice.stopShare' : 'voice.share')} onClick={() => (c.sharing ? void stopShare() : setGoLive(true))}>
          {c.sharing ? <MonitorOff /> : <MonitorUp />}
        </button>
      )}
      {goLive && <GoLive c={c} onClose={() => setGoLive(false)} />}
      {onSettings && (
        <button className="call-ctl" aria-label={t('voice.settings')} title={t('voice.settings')} onClick={onSettings}>
          <Settings2 />
        </button>
      )}
      <button className="call-ctl leave" aria-label={t('voice.leave')} title={t('voice.leave')} onClick={() => void leaveCall()}>
        <PhoneOff />
      </button>
    </div>
  )
}

function Screen({ uuid, name, ver, focus, onFocus }: { uuid: string; name: string; ver: number; focus: boolean; onFocus: () => void }) {
  const el = useRef<HTMLVideoElement>(null)
  useEffect(() => (el.current ? attachScreen(uuid, el.current) : undefined), [uuid, ver])
  return (
    <figure className={`call-screen ${focus ? 'focus' : ''}`}>
      <video ref={el} autoPlay playsInline muted onDoubleClick={() => void el.current?.requestFullscreen().catch(() => {})} onClick={onFocus} />
      <figcaption>
        <MonitorUp aria-hidden /> {name}
      </figcaption>
      <button className="call-screen-full" aria-label={t('voice.fullScreen')} title={t('voice.fullScreen')} onClick={() => void el.current?.requestFullscreen().catch(() => {})}>
        <Maximize2 />
      </button>
    </figure>
  )
}

/** Someone's camera, in their tile (mine mirrored, like a mirror). */
function Camera({ uuid, ver, me }: { uuid: string; ver: number; me: boolean }) {
  const el = useRef<HTMLVideoElement>(null)
  useEffect(() => (el.current ? attachCamera(uuid, el.current) : undefined), [uuid, ver])
  return <video ref={el} className={me ? 'mirror' : ''} autoPlay playsInline muted />
}

const muteBadge = (p: CallPerson) =>
  (!p.mic || p.deaf) && <span className="call-badge">{p.deaf ? <HeadphoneOff aria-label={t('voice.deafened')} /> : <MicOff aria-label={t('voice.muted')} />}</span>

/** A tile in the people row: a click shows it big (again: back), a double click full screen. */
function Person({ conv, p, ver, focus, small, onFocus, onFull }: { conv: string; p: CallPerson; ver: number; focus: boolean; small: boolean; onFocus: () => void; onFull: () => void }) {
  const name = p.me ? t('voice.you') : displayName(conv, p.uuid)
  return (
    <li className={`call-person ${p.speaking ? 'speaking' : ''} ${p.cam ? 'cam' : ''} ${focus ? 'focus' : ''}`}>
      <button
        type="button"
        className="call-person-btn"
        aria-pressed={focus}
        title={focus ? t('voice.unfocus') : t('voice.focusOn', { name })}
        onClick={onFocus}
        onDoubleClick={onFull}
      >
        <span className="call-face">
          {/* Drawn at its size: a skin head is a picture scaled to it, which CSS can't shrink. */}
          {p.cam ? <Camera uuid={p.uuid} ver={ver} me={p.me} /> : <ChatAvatar uuid={p.uuid} size={small ? 36 : 52} />}
          {muteBadge(p)}
        </span>
        <span className="ellipsis">{name}</span>
      </button>
    </li>
  )
}

/** One person shown big (their camera, else their picture), with Full screen; a click goes back to everyone. */
/** The face's size in the big view: 128, or 30% of the screen's height while it's full screen (a skin head is a
 * picture scaled to its size, so CSS can't make it bigger). */
function useSpotSize(el: React.RefObject<HTMLElement | null>): number {
  const [size, setSize] = useState(128)
  useEffect(() => {
    const update = () => setSize(document.fullscreenElement && document.fullscreenElement === el.current ? Math.round(window.innerHeight * 0.3) : 128)
    document.addEventListener('fullscreenchange', update)
    window.addEventListener('resize', update)
    return () => {
      document.removeEventListener('fullscreenchange', update)
      window.removeEventListener('resize', update)
    }
  }, [el])
  return size
}

function Spotlight({ conv, p, ver, full, onDone, onBack }: { conv: string; p: CallPerson; ver: number; full: boolean; onDone: () => void; onBack: () => void }) {
  const el = useRef<HTMLElement>(null)
  const faceSize = useSpotSize(el)
  const goFull = () => void el.current?.requestFullscreen().catch(() => {})
  // A double click on a tile: full screen as soon as the big view is there.
  const asked = useRef(false)
  useEffect(() => {
    if (!full) {
      asked.current = false
      return
    }
    // Once per double click, also where effects run twice (React's strict mode).
    if (asked.current) return
    asked.current = true
    goFull()
    onDone()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [full])
  return (
    <figure ref={el} className={`call-spot ${p.speaking ? 'speaking' : ''} ${p.cam ? 'cam' : ''}`} onClick={(e) => e.target === e.currentTarget && onBack()}>
      <span className="call-spot-face" onClick={onBack}>
        {p.cam ? <Camera uuid={p.uuid} ver={ver} me={p.me} /> : <ChatAvatar uuid={p.uuid} size={faceSize} />}
        {muteBadge(p)}
      </span>
      <figcaption>{p.me ? t('voice.you') : displayName(conv, p.uuid)}</figcaption>
      <button className="call-screen-full" aria-label={t('voice.fullScreen')} title={t('voice.fullScreen')} onClick={goFull}>
        <Maximize2 />
      </button>
    </figure>
  )
}

/** On top of a chat: its call. Joined: the people, the screens and the controls; else who's in it, and Join. */
export function CallStage({ conv }: { conv: string }) {
  const v = useChat()
  const c = useCall()
  const [focus, setFocus] = useState<string | null>(null)
  // A person shown big (their uuid), and whether to go full screen once it shows.
  const [spot, setSpot] = useState<string | null>(null)
  const [spotFull, setSpotFull] = useState(false)
  const [settings, setSettings] = useState(false)
  useDeclined()
  if (!v.voiceOn) return null
  const mine = c.conv === conv && c.state !== 'idle'
  if (!mine) {
    const others = (v.voice[conv] ?? []).filter((p) => p.uuid !== v.me)
    if (!others.length || !callsSupported()) return null
    // A friend's call rings here with Join and Decline. Declined, the strip goes away until they start a new call;
    // the call's note in the chat still has Join. A group's voice channel just shows who's in it.
    const friend = !isGroup(conv)
    if (friend && callDeclined(conv, others[0].since)) return null
    const ringing = friend && Date.now() / 1000 - startOf(conv, others[0].since) <= RING_SECS
    return (
      <div className={`call-strip ${ringing ? 'ringing' : ''}`}>
        <span className="call-strip-heads">
          {others.slice(0, 5).map((p) => (
            <ChatAvatar key={p.uuid} uuid={p.uuid} size={26} />
          ))}
        </span>
        <span className="grow call-strip-text">
          <b>{ringing ? t('voice.calling', { name: displayName(conv, others[0].uuid) }) : t('voice.inCall', { count: others.length })}</b>
          {others.some((p) => p.sharing) && <span className="hint">{t('voice.sharingNow')}</span>}
        </span>
        {friend && (
          <button
            className="btn sm danger"
            onClick={() => {
              declineCall(conv, others[0].since)
              playSound('call-end')
            }}
          >
            <PhoneOff /> {t('voice.decline')}
          </button>
        )}
        <button className="btn sm play call-join" onClick={() => void joinCall(conv)}>
          <Phone /> {t('voice.join')}
        </button>
      </div>
    )
  }
  const screens = c.people.filter((p) => p.sharing)
  const shown = focus && screens.some((s) => s.uuid === focus) ? focus : null
  const spotted = spot ? c.people.find((p) => p.uuid === spot) : undefined
  const big = !!spotted || screens.length > 0
  return (
    <section className={`call-stage ${big ? 'with-screens' : ''}`} aria-label={t('voice.connected')}>
      {spotted && <Spotlight conv={conv} p={spotted} ver={c.screensV} full={spotFull} onDone={() => setSpotFull(false)} onBack={() => setSpot(null)} />}
      {!spotted && screens.length > 0 && (
        <div className={`call-screens ${shown ? 'focused' : ''} n${Math.min(screens.length, 4)}`}>
          {screens
            .filter((s) => !shown || s.uuid === shown)
            .map((s) => (
              <Screen key={s.uuid} uuid={s.uuid} ver={c.screensV} name={s.me ? t('voice.yourScreen') : t('voice.screenOf', { name: displayName(conv, s.uuid) })} focus={s.uuid === shown} onFocus={() => setFocus(shown ? null : s.uuid)} />
            ))}
        </div>
      )}
      <ul className="call-people">
        {c.people.map((p) => (
          <Person
            key={p.uuid}
            conv={conv}
            p={p}
            ver={c.screensV}
            focus={p.uuid === spotted?.uuid}
            small={big}
            onFocus={() => setSpot(p.uuid === spotted?.uuid ? null : p.uuid)}
            onFull={() => {
              setSpot(p.uuid)
              setSpotFull(true)
            }}
          />
        ))}
      </ul>
      <div className="call-bar">
        <span className="call-status">
          <AudioLines aria-hidden />
          {c.state === 'connecting' ? t('voice.connecting') : c.state === 'reconnecting' ? t('voice.reconnecting') : <Elapsed since={c.since} />}
        </span>
        {c.needsClick && (
          <button className="btn sm" onClick={allowSound}>
            <Volume2 /> {t('voice.allowSound')}
          </button>
        )}
        <Controls c={c} onSettings={() => setSettings(true)} />
      </div>
      {settings && <VoiceSettingsModal conv={conv} c={c} onClose={() => setSettings(false)} />}
    </section>
  )
}

function VoiceSettingsModal({ conv, c, onClose }: { conv: string; c: CallView; onClose: () => void }) {
  const s = useVoiceSettings()
  const [devices, setDevices] = useState<VoiceDevices>({ mics: [], speakers: [], cameras: [] })
  useEffect(() => {
    void voiceDevices().then(setDevices)
  }, [])
  const others = c.people.filter((p) => !p.me)
  return (
    <Modal title={t('voice.settings')} onClose={onClose}>
      <div className="call-settings">
        <label className="field">
          <span>{t('voice.mic')}</span>
          <select className="select" value={s.mic} onChange={(e) => void setVoiceDevice('mic', e.target.value)}>
            <option value="">{t('voice.systemDefault')}</option>
            {devices.mics.map((d) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || d.deviceId.slice(0, 8)}
              </option>
            ))}
          </select>
        </label>
        {devices.speakers.length > 0 && (
          <label className="field">
            <span>{t('voice.speaker')}</span>
            <select className="select" value={s.speaker} onChange={(e) => void setVoiceDevice('speaker', e.target.value)}>
              <option value="">{t('voice.systemDefault')}</option>
              {devices.speakers.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || d.deviceId.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
        )}
        {devices.cameras.length > 0 && (
          <label className="field">
            <span>{t('voice.camera')}</span>
            <select className="select" value={s.camera} onChange={(e) => void setVoiceDevice('camera', e.target.value)}>
              <option value="">{t('voice.systemDefault')}</option>
              {devices.cameras.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || d.deviceId.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="row call-setting">
          <span className="grow">
            <b>{t('voice.noise')}</b>
            <span className="hint">{t('voice.noiseHint')}</span>
          </span>
          <Switch on={s.noise} label={t('voice.noise')} onChange={(on) => void setNoiseSuppression(on)} />
        </div>
        {others.length > 0 && (
          <div className="field">
            <span>{t('voice.volumes')}</span>
            {others.map((p) => (
              <label key={p.uuid} className="row call-volume">
                <ChatAvatar uuid={p.uuid} size={22} />
                <span className="ellipsis">{displayName(conv, p.uuid)}</span>
                <input type="range" min={0} max={2} step={0.05} value={s.volumes[p.uuid] ?? 1} onChange={(e) => setPersonVolume(p.uuid, Number(e.target.value))} aria-label={t('voice.volumeOf', { name: displayName(conv, p.uuid) })} />
                <span className="call-volume-n">{Math.round((s.volumes[p.uuid] ?? 1) * 100)}%</span>
              </label>
            ))}
          </div>
        )}
        {c.screen && <p className="hint">{t(c.screen.plan ? 'voice.screenPlan' : 'voice.screenFree', { height: c.screen.height, fps: c.screen.fps })}</p>}
      </div>
    </Modal>
  )
}

/** Above the update banners, which share the bottom-left corner (they come and go, so it looks every second). */
function useAboveBanners(on: boolean): number | undefined {
  const [bottom, setBottom] = useState<number>()
  useEffect(() => {
    if (!on) return
    const look = () => {
      const tops = [...document.querySelectorAll('.update-banner')].map((el) => el.getBoundingClientRect().top).filter((t) => t > 0)
      setBottom(tops.length ? Math.round(window.innerHeight - Math.min(...tops) + 10) : undefined)
    }
    look()
    const id = window.setInterval(look, 1000)
    return () => clearInterval(id)
  }, [on])
  return bottom
}

/**
 * Within this many seconds two starts of a chat's call are the same call. The relay's start for a caller can move by
 * a few seconds, and the call can drop out of a sync for a moment and come back: it re-reads the voice server after a
 * hiccup and takes the voice server's own join time. Keyed on the exact start, a declined ring rang again after that.
 */
const SAME_CALL_SECS = 30
/** The first start seen for each chat's call, so a ring keeps one key (and one ringtone) while the start moves. */
const callStart = new Map<string, number>()
function startOf(conv: string, since: number): number {
  const first = callStart.get(conv)
  if (first !== undefined && Math.abs(since - first) <= SAME_CALL_SECS) return first
  callStart.set(conv, since)
  return since
}
/** Declined rings: chat → the declined call's start. A new call (a later start) rings again. */
const declined = new Map<string, number>()
const declinedListeners = new Set<() => void>()
let declinedVer = 0
function callDeclined(conv: string, since: number): boolean {
  const d = declined.get(conv)
  return d !== undefined && Math.abs(startOf(conv, since) - d) <= SAME_CALL_SECS
}
function declineCall(conv: string, since: number) {
  declined.set(conv, startOf(conv, since))
  declinedVer++
  declinedListeners.forEach((l) => l())
}
/** Re-renders when a ring is declined (the chat's call strip stops saying "calling"). */
const useDeclined = () =>
  useSyncExternalStore(
    (l) => (declinedListeners.add(l), () => declinedListeners.delete(l)),
    () => declinedVer
  )

/** Anywhere in the launcher: the call you're in (while its chat isn't on screen), and a friend calling. */
export function CallDock() {
  const v = useChat()
  const c = useCall()
  const { toast } = useStore()
  const [, rerender] = useState(0)
  // Declined from the chat's strip: the ringtone and this card stop too.
  useDeclined()
  // A call that ended on its own says why.
  useEffect(() => {
    if (!c.error) return
    toast(c.error === 'removed' ? t('voice.removed') : c.error === 'lost' ? t('voice.lost') : t('voice.failed', { error: c.error }), 'error')
  }, [c.error, toast])
  // Signed out, or chat went away: the call ends.
  useEffect(() => {
    if (v.status !== 'ready' && c.state !== 'idle') void leaveCall(true)
  }, [v.status, c.state])
  const now = Date.now() / 1000
  // Ringing: the sound and the notification even while its chat is open (that shows a Join strip, not this card).
  const ringing = v.voiceOn && callsSupported() ? ringingCall(v, c, now) : null
  const ring = ringing && !(v.open === ringing.conv && !document.hidden) ? ringing : null
  const ringKey = ringing ? `${ringing.conv}@${ringing.person.since}` : ''
  const dnd = v.profile?.status === 'dnd'
  // The ringtone plays while it rings (not on Do Not Disturb), and stops after RING_SECS with the missed-call
  // sound. A Windows notification when the launcher isn't in front; clicking it opens the chat.
  useEffect(() => {
    if (!ringing || dnd) return
    const tone = startSound('call-ring')
    const stop = window.setTimeout(() => {
      tone.stop()
      playSound('call-missed')
      rerender((n) => n + 1)
    }, Math.max(0, (ringing.person.since + RING_SECS - Date.now() / 1000) * 1000))
    if (document.hidden || !document.hasFocus()) {
      void api.chat.notify(t('voice.calling', { name: displayName(ringing.conv, ringing.person.uuid) }), t('voice.notifyHint'), ringing.conv).catch(() => {})
      void api.chat.attention().catch(() => {})
    }
    return () => (tone.stop(), clearTimeout(stop))
  }, [ringKey, dnd])
  // My call to a friend rings on my side too until they join (RING_SECS at most).
  const alone = c.state === 'connected' && !!c.conv && !isGroup(c.conv) && c.people.length <= 1 && Date.now() - c.since < RING_SECS * 1000
  useEffect(() => {
    if (!alone) return
    const tone = startSound('call-ringback')
    const stop = window.setTimeout(() => rerender((n) => n + 1), Math.max(0, c.since + RING_SECS * 1000 - Date.now()))
    return () => (tone.stop(), clearTimeout(stop))
  }, [alone, c.since])
  const showCall = c.state !== 'idle' && !!c.conv && v.open !== c.conv
  // The Inbox has the call at the bottom of its list (CallPanel): no floating card over it.
  const inline = useSyncExternalStore(inlineSub, () => inlineHosts > 0)
  const bottom = useAboveBanners((showCall && !inline) || !!ring)
  if ((!showCall || inline) && !ring) return null
  return (
    <div className="call-dock-host" style={bottom ? { bottom } : undefined}>
      {ring && (
        <div className="call-ring" role="alertdialog" aria-label={t('voice.calling', { name: displayName(ring.conv, ring.person.uuid) })}>
          <span className="call-ring-face">
            <ChatAvatar uuid={ring.person.uuid} size={44} />
          </span>
          <span className="grow call-ring-text">
            <b className="ellipsis">{displayName(ring.conv, ring.person.uuid)}</b>
            <span className="hint">{t('voice.callingYou')}</span>
          </span>
          <button
            className="call-ctl leave"
            aria-label={t('voice.decline')}
            title={t('voice.decline')}
            onClick={() => {
              declineCall(ring.conv, ring.person.since)
              playSound('call-end')
              rerender((n) => n + 1)
            }}
          >
            <PhoneOff />
          </button>
          <button
            className="call-ctl accept"
            aria-label={t('voice.join')}
            title={t('voice.join')}
            onClick={() => {
              void joinCall(ring.conv)
              showChat(ring.conv)
            }}
          >
            <Phone />
          </button>
        </div>
      )}
      {showCall && !inline && <DockCard v={v} c={c} />}
    </div>
  )
}

/** The call you're in: its chat, who's talking, the controls. */
function DockCard({ v, c, inline }: { v: ChatView; c: CallView; inline?: boolean }) {
  if (!c.conv) return null
  return (
    <div className={`call-dock ${inline ? 'inline' : ''}`} aria-label={t('voice.connected')}>
      <button className="call-dock-top" title={t('voice.openChat')} onClick={() => showChat(c.conv)}>
        {isGroup(c.conv) ? <GroupTile name={callName(v, c.conv)} icon={v.groups.find((g) => g.conv === c.conv)?.icon} size={30} /> : <ChatAvatar uuid={peerOf(c.conv, v.me)} size={30} />}
        <span className="grow call-dock-text">
          <b className={c.state === 'connected' ? 'live' : ''}>{c.state === 'connected' ? t('voice.connected') : c.state === 'reconnecting' ? t('voice.reconnecting') : t('voice.connecting')}</b>
          <span className="hint ellipsis">
            {callName(v, c.conv)} · <Elapsed since={c.since} />
          </span>
        </span>
      </button>
      <ul className="call-dock-people">
        {c.people.map((p) => (
          <li key={p.uuid} className={p.speaking ? 'speaking' : ''} title={p.me ? t('voice.you') : displayName(c.conv, p.uuid)}>
            <ChatAvatar uuid={p.uuid} size={24} />
          </li>
        ))}
      </ul>
      <Controls c={c} compact />
    </div>
  )
}

// Pages that show the call themselves (the Inbox's list).
let inlineHosts = 0
const inlineListeners = new Set<() => void>()
const inlineSub = (cb: () => void) => {
  inlineListeners.add(cb)
  return () => inlineListeners.delete(cb)
}

/** At the bottom of the Inbox's list, like Discord's voice panel: the call you're in (while its chat isn't open). */
export function CallPanel() {
  const v = useChat()
  const c = useCall()
  useEffect(() => {
    inlineHosts++
    inlineListeners.forEach((l) => l())
    return () => {
      inlineHosts--
      inlineListeners.forEach((l) => l())
    }
  }, [])
  if (c.state === 'idle' || !c.conv || v.open === c.conv) return null
  return <DockCard v={v} c={c} inline />
}

/**
 * A friend calling me: they're in our chat's call, I'm not (in it), it started just now, and I didn't decline. Its
 * `since` is the call's first start (startOf), so the ring's key holds while the relay's start moves.
 */
function ringingCall(v: ChatView, c: CallView, now: number): { conv: string; person: ChatVoicePerson } | null {
  for (const [conv, people] of Object.entries(v.voice)) {
    if (isGroup(conv) || c.conv === conv || people.some((p) => p.uuid === v.me)) continue
    const peer = people.find((p) => p.uuid === peerOf(conv, v.me))
    if (!peer) continue
    const since = startOf(conv, peer.since)
    if (now - since > RING_SECS || callDeclined(conv, since)) continue
    return { conv, person: { ...peer, since } }
  }
  return null
}


// ----- The call's message in the chat -----

/** "5 min", "1 h 20 min", "less than a minute". */
function callLength(secs: number): string {
  const min = Math.round(secs / 60)
  if (min < 1) return t('voice.dur.short')
  if (min < 60) return t('voice.dur.min', { n: min })
  return t('voice.dur.hm', { h: Math.floor(min / 60), m: min % 60 })
}

/** A call in the chat, like Discord's and Instagram's: going on (with Join), how long it lasted, or missed (Call back). */
export function CallNote({ m, conv }: { m: ChatMessage; conv: string }) {
  const v = useChat()
  const c = useCall()
  const d = m.data as ChatSystemData
  const mine = d.by === v.me
  const name = displayName(conv, d.by)
  const live = (v.voice[conv] ?? []).length > 0 && d.ended == null
  const inIt = c.conv === conv && c.state !== 'idle'
  const missed = !!d.missed
  const text = live
    ? mine
      ? t('voice.note.youStarted')
      : t('voice.note.started', { name })
    : missed
      ? mine
        ? t('voice.note.noAnswer', { name: displayName(conv, peerOf(conv, v.me)) })
        : t('voice.note.missed', { name })
      : d.duration != null
        ? mine
          ? t('voice.note.youLasted', { time: callLength(d.duration) })
          : t('voice.note.lasted', { name, time: callLength(d.duration) })
        : mine
          ? t('voice.note.youStarted')
          : t('voice.note.started', { name })
  const when = new Date(m.at * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const canCall = v.voiceOn && callsSupported() && !inIt
  return (
    <div className={`call-note ${live ? 'live' : ''} ${missed && !mine ? 'missed' : ''}`}>
      <span className="call-note-icon" aria-hidden>
        {live ? <PhoneIncoming /> : missed ? <PhoneMissed /> : <Phone />}
      </span>
      <span className="grow call-note-text">
        <b>{text}</b>
        <span className="hint">{when}</span>
      </span>
      {(d.people?.length ?? 0) > 1 && (
        <span className="call-strip-heads">
          {d.people!.slice(0, 5).map((u) => (
            <ChatAvatar key={u} uuid={u} size={22} />
          ))}
        </span>
      )}
      {live && canCall && (
        <button className="btn sm call-join" onClick={() => void joinCall(conv)}>
          <Phone /> {t('voice.join')}
        </button>
      )}
      {!live && canCall && (
        <button className="btn sm" onClick={() => void joinCall(conv)}>
          <Phone /> {t(missed && !mine ? 'voice.callBack' : 'voice.callAgain')}
        </button>
      )}
    </div>
  )
}

// ----- Go Live -----

const HEIGHTS = [480, 720, 1080] as const
const RATES = [15, 30, 60] as const
const SHARE_KEY = 'resin.voice.share'

/** The share options last used (kept on this PC), held to this account's limit. */
function useShareOptions(c: CallView) {
  const limit = c.screen ?? { height: 720, fps: 30, plan: false }
  const [o, setO] = useState<ShareOptions>(() => {
    let saved: Partial<ShareOptions> = {}
    try {
      saved = JSON.parse(localStorage.getItem(SHARE_KEY) ?? '{}') as Partial<ShareOptions>
    } catch {}
    return {
      surface: saved.surface ?? 'window',
      height: Math.min(saved.height ?? limit.height, limit.height),
      fps: Math.min(saved.fps ?? limit.fps, limit.fps),
      audio: saved.audio ?? true,
      systemSound: saved.systemSound ?? false
    }
  })
  const save = (next: ShareOptions) => {
    try {
      localStorage.setItem(SHARE_KEY, JSON.stringify({ ...next, source: undefined }))
    } catch {}
  }
  return { o, setO, save, limit }
}

/** The quality and sound settings of Go Live: resolution and frame rate (more with a Store plan, like Nitro). */
function ShareQuality({ o, setO, limit, sound = true }: { o: ShareOptions; setO: (o: ShareOptions) => void; limit: { height: number; fps: number; plan: boolean }; sound?: boolean }) {
  const lock = <Lock className="golive-lock" aria-label={t('voice.golive.planLock')} />
  return (
    <>
      <div className="golive-quality">
        <span className="golive-label">{t('voice.golive.resolution')}</span>
        <div className="golive-pills" role="radiogroup" aria-label={t('voice.golive.resolution')}>
          {HEIGHTS.map((h) => (
            <button key={h} role="radio" aria-checked={o.height === h} disabled={h > limit.height} className={`golive-pill ${o.height === h ? 'on' : ''}`} onClick={() => setO({ ...o, height: h })}>
              {h}p {h > limit.height && lock}
            </button>
          ))}
        </div>
        <span className="golive-label">{t('voice.golive.fps')}</span>
        <div className="golive-pills" role="radiogroup" aria-label={t('voice.golive.fps')}>
          {RATES.map((f) => (
            <button key={f} role="radio" aria-checked={o.fps === f} disabled={f > limit.fps} className={`golive-pill ${o.fps === f ? 'on' : ''}`} onClick={() => setO({ ...o, fps: f })}>
              {f} FPS {f > limit.fps && lock}
            </button>
          ))}
        </div>
        {!limit.plan && (limit.height < 1080 || limit.fps < 60) && <p className="hint golive-plan">{t('voice.golive.planHint')}</p>}
      </div>
      {sound && (
        <div className="row call-setting">
          <span className="grow">
            <b>{t('voice.golive.sound')}</b>
            <span className="hint">{t('voice.golive.soundHint')}</span>
          </span>
          <Switch on={o.audio} label={t('voice.golive.sound')} onChange={(audio) => setO({ ...o, audio })} />
        </div>
      )}
    </>
  )
}

/** Go Live: the launcher's own picker in the launcher on Windows (never WebView2's "Choose what to share" box), else
 * the browser's after a choice of kind and quality. */
function GoLive({ c, onClose }: { c: CallView; onClose: () => void }) {
  const [native, setNative] = useState<boolean>()
  useEffect(() => {
    void nativeShareSupported().then(setNative)
  }, [])
  if (native === undefined) return null
  return native || inWebView2() ? <SharePicker c={c} onClose={onClose} unsupported={!native} /> : <GoLiveModal c={c} onClose={onClose} />
}

/** The sound shared with the picture: none, the shared app's alone, or the whole PC's (but the launcher's). */
type Sound = 'off' | 'app' | 'system'

/** Like Discord's screen picker: Applications and Entire Screen, a live picture of each, the sound to send with it,
 * and Share and Cancel; the quality sits behind the gear. Double-click shares at once. Nothing from Windows or the
 * browser asks again after it. `unsupported`: this Windows can't capture (older than Windows 10 2004). */
function SharePicker({ c, onClose, unsupported }: { c: CallView; onClose: () => void; unsupported?: boolean }) {
  const { toast } = useStore()
  const { o, setO, save, limit } = useShareOptions(c)
  const [tab, setTab] = useState<'window' | 'screen'>(o.surface === 'monitor' ? 'screen' : 'window')
  const [sources, setSources] = useState<ScreenSource[]>()
  const [failed, setFailed] = useState(false)
  const [settings, setSettings] = useState(false)
  const [picked, setPicked] = useState<string>()

  useEffect(() => {
    if (unsupported) return
    let alive = true
    const load = () =>
      api.screen
        .sources()
        .then((s) => alive && (setSources(s), setFailed(false)))
        .catch(() => alive && setFailed(true))
    void load()
    // The pictures stay current while the picker is open.
    const timer = window.setInterval(() => void load(), 4000)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [unsupported])

  const update = (next: ShareOptions) => {
    setO(next)
    save(next)
  }
  const shown = (sources ?? []).filter((s) => s.kind === tab)
  const screens = (sources ?? []).filter((s) => s.kind === 'screen')
  // The pick, while it's still there and on the tab shown.
  const chosen = shown.find((s) => s.id === picked)
  const isScreen = chosen ? chosen.kind === 'screen' : tab === 'screen'
  const sound: Sound = !o.audio ? 'off' : isScreen || o.systemSound ? 'system' : 'app'
  const setSound = (v: Sound) => update({ ...o, audio: v !== 'off', systemSound: v === 'off' ? o.systemSound : v === 'system' })
  const title = (s: ScreenSource) => (s.kind === 'screen' ? t('voice.picker.screenN', { n: screens.indexOf(s) + 1 }) : s.title)

  const share = (s: ScreenSource | undefined = chosen) => {
    if (!s) return
    const next: ShareOptions = { ...o, surface: s.kind === 'screen' ? 'monitor' : 'window', source: s.id }
    save(next)
    onClose()
    void toggleShare(next).catch((e: unknown) => toast((e as Error | undefined)?.message || t('voice.picker.startFailed'), 'error'))
  }

  return (
    <Modal title={t('voice.golive.title')} onClose={onClose} wide>
      <div className="picker">
        <div className="picker-tabs" role="tablist" aria-label={t('voice.golive.title')}>
          {(['window', 'screen'] as const).map((k) => (
            <button key={k} role="tab" aria-selected={tab === k} className={`picker-tab ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>
              {k === 'window' ? <AppWindow /> : <Monitor />} {t(k === 'window' ? 'voice.picker.apps' : 'voice.picker.screens')}
            </button>
          ))}
        </div>
        <div className="picker-grid" role="listbox" aria-label={t(tab === 'window' ? 'voice.picker.apps' : 'voice.picker.screens')}>
          {unsupported && <p className="hint picker-empty">{t('voice.picker.unsupported')}</p>}
          {!unsupported &&
            !sources &&
            !failed &&
            [0, 1, 2, 3].map((i) => (
              <div key={i} className="picker-tile skeleton" aria-hidden>
                <div className="picker-thumb" />
                <div className="picker-name" />
              </div>
            ))}
          {failed && !sources && <p className="hint picker-empty">{t('voice.picker.failed')}</p>}
          {sources && shown.length === 0 && <p className="hint picker-empty">{t(tab === 'window' ? 'voice.picker.noApps' : 'voice.picker.noScreens')}</p>}
          {shown.map((s) => (
            <button
              key={s.id}
              role="option"
              aria-selected={chosen === s}
              className={`picker-tile ${chosen === s ? 'on' : ''}`}
              onClick={() => setPicked(s.id)}
              onDoubleClick={() => share(s)}
              title={s.title}
            >
              <div className="picker-thumb">
                {s.thumb ? <img src={s.thumb} alt="" draggable={false} /> : <span className="picker-nothumb">{s.kind === 'screen' ? <Monitor /> : <AppWindow />}</span>}
                {chosen === s && (
                  <span className="picker-check" aria-hidden>
                    <Check />
                  </span>
                )}
              </div>
              <div className="picker-name">
                {s.kind === 'screen' ? <Monitor className="picker-icon" /> : s.icon ? <img className="picker-icon" src={s.icon} alt="" /> : <AppWindow className="picker-icon" />}
                <span className="picker-title">{title(s)}</span>
                {s.kind === 'screen' && s.width > 0 && <span className="picker-size">{`${s.width}×${s.height}`}</span>}
              </div>
            </button>
          ))}
        </div>
        {settings && (
          <div className="picker-settings">
            <ShareQuality o={o} setO={update} limit={limit} sound={false} />
          </div>
        )}
        <div className="picker-sound">
          <span className="golive-label">
            <Volume1 /> {t('voice.picker.sound')}
          </span>
          <div className="golive-pills" role="radiogroup" aria-label={t('voice.picker.sound')}>
            {(['off', 'app', 'system'] as const).map((v) => (
              <button
                key={v}
                role="radio"
                aria-checked={sound === v}
                disabled={v === 'app' && isScreen}
                className={`golive-pill ${sound === v ? 'on' : ''}`}
                title={t(v === 'off' ? 'voice.picker.soundOffHint' : v === 'app' ? 'voice.picker.soundAppHint' : 'voice.picker.soundSystemHint')}
                onClick={() => setSound(v)}
              >
                {t(v === 'off' ? 'voice.picker.soundNone' : v === 'app' ? 'voice.picker.soundApp' : 'voice.picker.soundSystem')}
              </button>
            ))}
          </div>
        </div>
        <div className="picker-foot">
          <button className={`btn icon picker-gear ${settings ? 'on' : ''}`} aria-pressed={settings} onClick={() => setSettings(!settings)} title={t('voice.picker.qualityOnly')} aria-label={t('voice.picker.qualityOnly')}>
            <Gauge />
          </button>
          <div className="grow picker-quality">
            <b>{t(o.fps >= 60 ? 'voice.picker.smooth' : 'voice.picker.sharp')}</b>
            <span>
              {o.height}p · {o.fps} FPS
            </span>
          </div>
          <button className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!chosen} onClick={() => share()}>
            <MonitorUp /> {t('voice.picker.share')}
          </button>
        </div>
      </div>
    </Modal>
  )
}

/** Before the browser's own window picker (where the launcher can't capture by itself): what kind of thing to share,
 * its quality and its sound. The browser then asks which window or screen, opened on that kind. */
function GoLiveModal({ c, onClose }: { c: CallView; onClose: () => void }) {
  const { o, setO, save, limit } = useShareOptions(c)
  const go = () => {
    save(o)
    onClose()
    void toggleShare(o)
  }
  return (
    <Modal
      title={t('voice.golive.title')}
      onClose={onClose}
      footer={
        <>
          <span className="hint grow">{t('voice.golive.pickerHint')}</span>
          <button className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" onClick={go}>
            <Radio /> {t('voice.golive.go')}
          </button>
        </>
      }
    >
      <div className="golive">
        <div className="golive-kinds" role="radiogroup" aria-label={t('voice.golive.title')}>
          {(['window', 'monitor'] as const).map((k) => (
            <button key={k} role="radio" aria-checked={o.surface === k} className={`golive-kind ${o.surface === k ? 'on' : ''}`} onClick={() => setO({ ...o, surface: k })}>
              <span className="golive-art" aria-hidden>
                {k === 'window' ? <AppWindow /> : <Monitor />}
              </span>
              <b>{t(k === 'window' ? 'voice.golive.window' : 'voice.golive.screen')}</b>
              <span className="hint">{t(k === 'window' ? 'voice.golive.windowHint' : 'voice.golive.screenHint')}</span>
            </button>
          ))}
        </div>
        <ShareQuality o={o} setO={setO} limit={limit} />
      </div>
    </Modal>
  )
}
