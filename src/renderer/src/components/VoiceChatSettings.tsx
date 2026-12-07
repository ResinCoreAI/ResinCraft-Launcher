// Settings → Voice & chat: the microphone, speaker and camera calls use (kept on this PC, voiceCall.ts), a live test of
// each, noise suppression, and how chat tells you about messages, with the privacy switches that otherwise sit in chat's
// own menu (chatState.ts). The call's own settings window (VoiceCall.tsx) changes the same things.
import { useEffect, useRef, useState } from 'react'
import { Mic, Square, Volume2 } from 'lucide-react'
import { setVoiceDevice, setNoiseSuppression, useVoiceSettings, voiceDevices, type VoiceDevices } from '../voiceCall'
import { chat, popupsOn, setPopups, setSound, soundOn, useChat } from '../chatState'
import { useStore } from '../store'
import { t } from '../i18n'
import { Switch } from './ui'

const NONE: VoiceDevices = { mics: [], speakers: [], cameras: [] }

function DeviceSelect({ kind, value, list }: { kind: 'mic' | 'speaker' | 'camera'; value: string; list: MediaDeviceInfo[] }) {
  // A device that was unplugged still shows by its id, so the choice isn't silently lost.
  const missing = value && !list.some((d) => d.deviceId === value)
  return (
    <select
      className="select"
      style={{ width: 'auto', maxWidth: 280 }}
      value={value}
      onChange={(e) => void setVoiceDevice(kind, e.target.value)}
      aria-label={t(`voice.${kind}`)}
    >
      <option value="">{t('voice.systemDefault')}</option>
      {list.map((d) => (
        <option key={d.deviceId} value={d.deviceId}>
          {d.label || d.deviceId.slice(0, 8)}
        </option>
      ))}
      {missing && <option value={value}>{t('voice.unplugged')}</option>}
    </select>
  )
}

/** The microphone test: the chosen mic, with noise suppression as calls use it, and a bar that follows your voice. */
function MicTest({ mic, noise, onDevices }: { mic: string; noise: boolean; onDevices: () => void }) {
  const [level, setLevel] = useState<number | null>(null)
  const [denied, setDenied] = useState(false)
  const stop = useRef<() => void>(() => {})
  useEffect(() => () => stop.current(), [])
  // Another device or noise setting: the running test starts again with it.
  useEffect(() => {
    if (level !== null) void start()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mic, noise])
  const start = async () => {
    stop.current()
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: mic || undefined, noiseSuppression: noise, echoCancellation: true, autoGainControl: true }
      })
      setDenied(false)
      // The names of the devices show only once the microphone may be used.
      onDevices()
      const ctx = new AudioContext()
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 1024
      ctx.createMediaStreamSource(stream).connect(analyser)
      const data = new Float32Array(analyser.fftSize)
      let raf = 0
      const tick = () => {
        analyser.getFloatTimeDomainData(data)
        let sum = 0
        for (const x of data) sum += x * x
        // Loudness in about 0–1 (speech sits around the middle).
        setLevel(Math.min(1, Math.sqrt(sum / data.length) * 4))
        raf = requestAnimationFrame(tick)
      }
      tick()
      stop.current = () => {
        cancelAnimationFrame(raf)
        stream.getTracks().forEach((tr) => tr.stop())
        void ctx.close().catch(() => {})
        stop.current = () => {}
      }
      setLevel(0)
    } catch {
      setDenied(true)
      setLevel(null)
    }
  }
  const end = () => {
    stop.current()
    setLevel(null)
  }
  return (
    <div className="setting">
      <div className="text">
        <b>{t('voice.micTest')}</b>
        <span>{denied ? t('voice.micTest.denied') : t('voice.micTest.hint')}</span>
        {level !== null && (
          <div className="mic-meter" role="meter" aria-label={t('voice.micTest')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
            <i style={{ width: `${Math.round(level * 100)}%` }} />
          </div>
        )}
      </div>
      {level === null ? (
        <button className="btn sm" onClick={() => void start()}>
          <Mic /> {t('voice.micTest.start')}
        </button>
      ) : (
        <button className="btn sm" onClick={end}>
          <Square /> {t('voice.micTest.stop')}
        </button>
      )}
    </div>
  )
}

/** A short chime through the chosen speaker. */
async function testSpeaker(speaker: string) {
  const ctx = new AudioContext()
  try {
    const sink = (ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId
    if (speaker && sink) await sink.call(ctx, speaker)
    let at = ctx.currentTime + 0.02
    for (const [freq, secs] of [
      [523, 0.16],
      [659, 0.16],
      [784, 0.3]
    ] as const) {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = freq
      g.gain.setValueAtTime(0, at)
      g.gain.linearRampToValueAtTime(0.12, at + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, at + secs)
      o.connect(g).connect(ctx.destination)
      o.start(at)
      o.stop(at + secs + 0.02)
      at += secs * 0.85
    }
    setTimeout(() => void ctx.close().catch(() => {}), 1200)
  } catch {
    void ctx.close().catch(() => {})
  }
}

export function VoiceChatSection() {
  const voice = useVoiceSettings()
  const v = useChat()
  const { toast } = useStore()
  const [devices, setDevices] = useState<VoiceDevices>(NONE)
  const [sound, setSoundState] = useState(soundOn)
  const [popups, setPopupsState] = useState(popupsOn)
  const look = () => void voiceDevices().then(setDevices)
  useEffect(() => {
    look()
    // A headset plugged in or out while Settings is open.
    navigator.mediaDevices?.addEventListener?.('devicechange', look)
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', look)
  }, [])
  const fail = (e: unknown) => toast((e as Error).message, 'error')
  const p = v.profile
  return (
    <section className="settings-section" id="voice-chat">
      <h3>{t('settings.voiceChat')}</h3>
      <p>{t('settings.voiceChat.lead')}</p>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('voice.mic')}</b>
            <span>{t('voice.deviceHint')}</span>
          </div>
          <DeviceSelect kind="mic" value={voice.mic} list={devices.mics} />
        </div>
        <MicTest mic={voice.mic} noise={voice.noise} onDevices={look} />
        <div className="setting">
          <div className="text">
            <b>{t('voice.noise')}</b>
            <span>{t('voice.noiseHint')}</span>
          </div>
          <Switch on={voice.noise} label={t('voice.noise')} onChange={(on) => void setNoiseSuppression(on)} />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('voice.speaker')}</b>
            <span>{t('voice.speakerHint')}</span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            {devices.speakers.length > 0 && <DeviceSelect kind="speaker" value={voice.speaker} list={devices.speakers} />}
            <button className="btn sm" onClick={() => void testSpeaker(voice.speaker)}>
              <Volume2 /> {t('voice.speakerTest')}
            </button>
          </div>
        </div>
        {devices.cameras.length > 0 && (
          <div className="setting">
            <div className="text">
              <b>{t('voice.camera')}</b>
              <span>{t('voice.cameraHint')}</span>
            </div>
            <DeviceSelect kind="camera" value={voice.camera} list={devices.cameras} />
          </div>
        )}
      </div>

      <h4 className="settings-sub">{t('chat.settings.title')}</h4>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('chat.settings.sound')}</b>
            <span>{t('chat.settings.soundHint')}</span>
          </div>
          <Switch on={sound} label={t('chat.settings.sound')} onChange={(on) => (setSound(on), setSoundState(on))} />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('chat.settings.popups')}</b>
            <span>{t('chat.popups.hint')}</span>
          </div>
          <Switch on={popups} label={t('chat.settings.popups')} onChange={(on) => (setPopups(on), setPopupsState(on))} />
        </div>
        {/* These live on the relay with your account, so they need chat signed in. */}
        {v.status === 'ready' && p ? (
          <>
            <div className="setting">
              <div className="text">
                <b>{t('chat.settings.activity')}</b>
                <span>{t('chat.settings.activityHint')}</span>
              </div>
              <Switch on={p.activity !== false} label={t('chat.settings.activity')} onChange={(on) => void chat.setPrivacy({ activity: on }).catch(fail)} />
            </div>
            <div className="setting">
              <div className="text">
                <b>{t('chat.settings.activityServer')}</b>
                <span>{t('chat.settings.activityServerHint')}</span>
              </div>
              <Switch
                on={p.activity !== false && p.activityServer !== false}
                disabled={p.activity === false}
                label={t('chat.settings.activityServer')}
                onChange={(on) => void chat.setPrivacy({ activityServer: on }).catch(fail)}
              />
            </div>
            <div className="setting">
              <div className="text">
                <b>{t('chat.settings.receipts')}</b>
                <span>{t('chat.receipts.hint')}</span>
              </div>
              <Switch on={p.readReceipts !== false} label={t('chat.settings.receipts')} onChange={(on) => void chat.setReadReceipts(on).catch(fail)} />
            </div>
            <div className="setting">
              <div className="text">
                <b>{t('chat.settings.byName')}</b>
                <span>{t('chat.privacy.byNameHint')}</span>
              </div>
              <Switch on={p.byName !== false} label={t('chat.settings.byName')} onChange={(on) => void chat.setPrivacy({ byName: on }).catch(fail)} />
            </div>
            <div className="setting">
              <div className="text">
                <b>{t('chat.settings.giftsByName')}</b>
                <span>{t('chat.privacy.giftsHint')}</span>
              </div>
              <Switch
                on={p.giftsByName !== false}
                label={t('chat.settings.giftsByName')}
                onChange={(on) => void chat.setPrivacy({ giftsByName: on }).catch(fail)}
              />
            </div>
          </>
        ) : (
          <div className="setting">
            <div className="text">
              <span>{t('chat.settings.signIn')}</span>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
