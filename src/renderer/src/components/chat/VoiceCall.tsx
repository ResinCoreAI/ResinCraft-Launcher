// Calls in chat (voiceCall.ts): the header's call button, the call on top of a chat (people, screens, controls), the
// small card that keeps a call going while you're elsewhere in the launcher, and a friend's call ringing.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { AudioLines, Headphones, HeadphoneOff, Maximize2, Mic, MicOff, MonitorOff, MonitorUp, Phone, PhoneOff, Settings2, Video, VideoOff, Volume2 } from 'lucide-react'
import type { ChatVoicePerson } from '@shared/types'
import { displayName, isGroup, peerOf, showChat, useChat, type ChatView } from '../../chatState'
import {
  allowSound,
  attachCamera,
  attachScreen,
  callsSupported,
  joinCall,
  leaveCall,
  playRing,
  setNoiseSuppression,
  setPersonVolume,
  setVoiceDevice,
  toggleCam,
  toggleDeaf,
  toggleMic,
  toggleShare,
  useCall,
  useVoiceSettings,
  voiceDevices,
  type CallPerson,
  type CallView,
  type VoiceDevices
} from '../../voiceCall'
import { useStore } from '../../store'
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
        <button className={`call-ctl ${c.sharing ? 'on' : ''}`} aria-pressed={c.sharing} disabled={!live} aria-label={t(c.sharing ? 'voice.stopShare' : 'voice.share')} title={t(c.sharing ? 'voice.stopShare' : 'voice.share')} onClick={() => void toggleShare()}>
          {c.sharing ? <MonitorOff /> : <MonitorUp />}
        </button>
      )}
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

function Person({ conv, p, ver }: { conv: string; p: CallPerson; ver: number }) {
  return (
    <li className={`call-person ${p.speaking ? 'speaking' : ''} ${p.cam ? 'cam' : ''}`}>
      <span className="call-face">
        {p.cam ? <Camera uuid={p.uuid} ver={ver} me={p.me} /> : <ChatAvatar uuid={p.uuid} size={52} />}
        {(!p.mic || p.deaf) && <span className="call-badge">{p.deaf ? <HeadphoneOff aria-label={t('voice.deafened')} /> : <MicOff aria-label={t('voice.muted')} />}</span>}
      </span>
      <span className="ellipsis">{p.me ? t('voice.you') : displayName(conv, p.uuid)}</span>
    </li>
  )
}

/** On top of a chat: its call. Joined: the people, the screens and the controls; else who's in it, and Join. */
export function CallStage({ conv }: { conv: string }) {
  const v = useChat()
  const c = useCall()
  const [focus, setFocus] = useState<string | null>(null)
  const [settings, setSettings] = useState(false)
  if (!v.voiceOn) return null
  const mine = c.conv === conv && c.state !== 'idle'
  if (!mine) {
    const others = (v.voice[conv] ?? []).filter((p) => p.uuid !== v.me)
    if (!others.length || !callsSupported()) return null
    const ringing = !isGroup(conv)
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
        <button className="btn sm play call-join" onClick={() => void joinCall(conv)}>
          <Phone /> {t('voice.join')}
        </button>
      </div>
    )
  }
  const screens = c.people.filter((p) => p.sharing)
  const shown = focus && screens.some((s) => s.uuid === focus) ? focus : null
  return (
    <section className={`call-stage ${screens.length ? 'with-screens' : ''}`} aria-label={t('voice.connected')}>
      {screens.length > 0 && (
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
          <Person key={p.uuid} conv={conv} p={p} ver={c.screensV} />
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

/** Dismissed rings: "conv@since". */
const declined = new Set<string>()

/** Anywhere in the launcher: the call you're in (while its chat isn't on screen), and a friend calling. */
export function CallDock() {
  const v = useChat()
  const c = useCall()
  const { toast } = useStore()
  const [, rerender] = useState(0)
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
  const ring = v.voiceOn && callsSupported() ? ringingCall(v, c, now) : null
  const ringKey = ring ? `${ring.conv}@${ring.person.since}` : ''
  // Ring every 2.5 seconds while it rings (not on Do Not Disturb), and stop after RING_SECS.
  useEffect(() => {
    if (!ring) return
    if (v.profile?.status !== 'dnd') playRing()
    const id = window.setInterval(() => {
      if (v.profile?.status !== 'dnd') playRing()
    }, 2500)
    const stop = window.setTimeout(() => rerender((n) => n + 1), Math.max(0, (ring.person.since + RING_SECS - Date.now() / 1000) * 1000))
    return () => (clearInterval(id), clearTimeout(stop))
  }, [ringKey])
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
              declined.add(ringKey)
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

/** A friend calling me: they're in our chat's call, I'm not (in it), it started just now, and I didn't decline. */
function ringingCall(v: ChatView, c: CallView, now: number): { conv: string; person: ChatVoicePerson } | null {
  for (const [conv, people] of Object.entries(v.voice)) {
    if (isGroup(conv) || c.conv === conv || people.some((p) => p.uuid === v.me)) continue
    const peer = people.find((p) => p.uuid === peerOf(conv, v.me))
    if (!peer || now - peer.since > RING_SECS || declined.has(`${conv}@${peer.since}`)) continue
    // On screen already: the chat's own strip says so.
    if (v.open === conv && !document.hidden) continue
    return { conv, person: peer }
  }
  return null
}
