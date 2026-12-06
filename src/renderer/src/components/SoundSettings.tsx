// Settings → Sounds: every launcher sound (sounds/), grouped, each with its switch, a play button and the player's
// own file in place of the built-in one.
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Play, RotateCcw, Square, Upload } from 'lucide-react'
import {
  SOUND_GROUPS,
  previewSound,
  resetCustomSound,
  setCustomSound,
  setGroupOn,
  setSoundOn,
  setSoundsOn,
  setSoundVolume,
  soundLength,
  soundPicked,
  useSoundSettings,
  type Playing,
  type SoundName
} from '../sounds'
import { useStore } from '../store'
import { t, type Key } from '../i18n'
import { Switch } from './ui'
import '../sounds.css'

const label = (name: SoundName) => t(`sounds.name.${name}` as Key)

export function SoundSection() {
  const s = useSoundSettings()
  const { toast } = useStore()
  const [open, setOpen] = useState<Set<string>>(() => new Set(['calls']))
  const [playing, setPlaying] = useState<SoundName | null>(null)
  const current = useRef<{ name: SoundName; sound: Playing; timer: number } | null>(null)
  const fileFor = useRef<SoundName | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const stop = () => {
    if (!current.current) return
    current.current.sound.stop()
    clearTimeout(current.current.timer)
    current.current = null
    setPlaying(null)
  }
  useEffect(() => stop, [])
  const play = (name: SoundName) => {
    const again = current.current?.name === name
    stop()
    if (again) return
    // The player's own file may be longer than the built-in sound; the Stop button ends it either way.
    const secs = s.custom.includes(name) ? 30 : soundLength(name) + 0.6
    const timer = window.setTimeout(() => (current.current = null, setPlaying(null)), secs * 1000)
    current.current = { name, sound: previewSound(name), timer }
    setPlaying(name)
  }
  const pick = (name: SoundName) => {
    fileFor.current = name
    input.current?.click()
  }
  const picked = async (file: File | undefined) => {
    const name = fileFor.current
    if (!file || !name) return
    stop()
    try {
      await setCustomSound(name, file)
      toast(t('sounds.saved', { name: label(name) }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const reset = async (name: SoundName) => {
    stop()
    try {
      await resetCustomSound(name)
      toast(t('sounds.resetDone', { name: label(name) }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  const toggle = (g: string) => setOpen((o) => (o.has(g) ? (o.delete(g), new Set(o)) : new Set(o.add(g))))

  return (
    <section className="settings-section sound-settings" id="sounds">
      <h3>{t('sounds.title')}</h3>
      <p>{t('sounds.lead')}</p>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('sounds.on')}</b>
            <span>{t('sounds.onHint')}</span>
          </div>
          <Switch on={s.on} label={t('sounds.on')} onChange={setSoundsOn} />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('sounds.volume')}</b>
            <span>{t('sounds.volumeHint')}</span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={s.volume}
              disabled={!s.on}
              aria-label={t('sounds.volume')}
              onChange={(e) => setSoundVolume(Number(e.target.value))}
            />
            <span className="sound-volume">{Math.round(s.volume * 100)}%</span>
          </div>
        </div>
      </div>

      <input
        ref={input}
        type="file"
        accept="audio/*,.ogg,.mp3,.wav,.flac,.m4a,.webm"
        hidden
        onChange={(e) => {
          void picked(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {SOUND_GROUPS.map((g) => {
        const groupOn = !s.groupsOff.includes(g.id)
        const shown = open.has(g.id)
        return (
          <div key={g.id} className={`card sound-group ${s.on && groupOn ? '' : 'off'}`}>
            <div className="setting sound-group-head">
              <button className="btn sm ghost icon" onClick={() => toggle(g.id)} aria-expanded={shown} aria-label={t(`sounds.group.${g.id}` as Key)}>
                {shown ? <ChevronDown /> : <ChevronRight />}
              </button>
              <div className="text" onClick={() => toggle(g.id)}>
                <b>{t(`sounds.group.${g.id}` as Key)}</b>
                <span>{t('sounds.groupHint', { n: g.sounds.length })}</span>
              </div>
              <Switch on={groupOn} label={t(`sounds.group.${g.id}` as Key)} onChange={(on) => setGroupOn(g.id, on)} />
            </div>
            {shown &&
              g.sounds.map((name) => {
                const custom = s.custom.includes(name)
                const on = soundPicked(name, s)
                const len = soundLength(name)
                return (
                  <div key={name} className={`setting sound-row ${on ? '' : 'off'}`}>
                    <button
                      className={`btn sm icon ${playing === name ? 'primary' : ''}`}
                      title={playing === name ? t('sounds.stop') : t('sounds.play')}
                      aria-label={playing === name ? t('sounds.stop') : t('sounds.play')}
                      onClick={() => play(name)}
                    >
                      {playing === name ? <Square /> : <Play />}
                    </button>
                    <div className="text">
                      <b>{label(name)}</b>
                      <span>
                        {custom ? t('sounds.yours') : len >= 60 ? t('sounds.minutes', { n: Math.round(len / 60) }) : `${len.toFixed(1)} s`}
                      </span>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      {custom && (
                        <button className="btn sm ghost icon" title={t('sounds.reset')} aria-label={t('sounds.reset')} onClick={() => void reset(name)}>
                          <RotateCcw />
                        </button>
                      )}
                      <button className="btn sm ghost icon" title={`${t('sounds.pick')}. ${t('sounds.fileHint')}`} aria-label={t('sounds.pick')} onClick={() => pick(name)}>
                        <Upload />
                      </button>
                      <Switch on={on} label={label(name)} onChange={(v) => setSoundOn(name, v)} />
                    </div>
                  </div>
                )
              })}
          </div>
        )
      })}
    </section>
  )
}
