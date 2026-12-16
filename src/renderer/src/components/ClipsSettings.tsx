// Settings → Clips (beta): record games for clips, the hotkey, length, quality, sound, clips that save themselves and
// the folder (src-tauri/src/clips).
import { useEffect, useState } from 'react'
import { FolderOpen, Keyboard, RotateCcw } from 'lucide-react'
import type { ClipQuality, ClipSettingsPatch } from '@shared/types'
import { api } from '../api'
import { t } from '../i18n'
import { useStore } from '../store'
import { bytes } from '../util'
import { clipBytesPerMinute, refreshClipsStatus, setClipSettings, useClips } from '../clipsState'
import { combo, showKey } from './OverlayKey'
import { Segmented, Switch } from './ui'
import '../clips.css'

const LENGTHS = [15, 30, 60, 90, 120]
const QUALITIES: ClipQuality[] = ['720p', '1080p', '1440p', 'source']
export const DEFAULT_CLIP_KEY = 'F8'

/** The hotkey, recorded like the in-game store's (OverlayKey.tsx). */
export function ClipKeySetting({ value, onChange, disabled }: { value: string; onChange: (k: string) => void; disabled?: boolean }) {
  const [recording, setRecording] = useState(false)
  const [invalid, setInvalid] = useState(false)
  useEffect(() => {
    if (!recording) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return setRecording(false)
      const got = combo(e)
      if (got === undefined) return
      if (got === null) return setInvalid(true)
      setInvalid(false)
      setRecording(false)
      onChange(got)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [recording, onChange])
  const on = value.trim() !== ''
  return (
    <div className="setting">
      <div className="text">
        <b>{t('clips.set.key')}</b>
        <span>{t('clips.set.keyHint')}</span>
        {invalid && recording && <span className="overlay-key-error">{t('clips.set.keyInvalid')}</span>}
      </div>
      <div className="overlay-key">
        {on && (
          <button type="button" disabled={disabled} className={`btn sm ${recording ? 'primary' : ''}`} onClick={() => (setInvalid(false), setRecording((r) => !r))} onBlur={() => setRecording(false)}>
            <Keyboard /> {recording ? t('clips.set.press') : showKey(value)}
          </button>
        )}
        <Switch on={on} disabled={disabled} onChange={(v) => onChange(v ? DEFAULT_CLIP_KEY : '')} label={t('clips.set.key')} />
      </div>
    </div>
  )
}

export function ClipsSection() {
  const { toast } = useStore()
  const { settings: s, status } = useClips()
  if (!s || !status) return null

  const set = (patch: ClipSettingsPatch) => void setClipSettings(patch).then(() => refreshClipsStatus(), (e) => toast((e as Error).message, 'error'))
  const off = !s.enabled
  const perMinute = bytes(clipBytesPerMinute(s.quality, s.fps))

  return (
    <section className="settings-section" id="clips">
      <h3>
        {t('clips.nav')} <span className="chip warn clips-beta">{t('clips.beta')}</span>
      </h3>
      <p>{t('clips.set.lead')}</p>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('clips.set.enabled')}</b>
            <span>{status.supported ? t('clips.set.enabledHint') : t('clips.rec.unsupported')}</span>
          </div>
          <Switch on={s.enabled} disabled={!status.supported && !s.enabled} onChange={(v) => set({ enabled: v })} label={t('clips.set.enabled')} />
        </div>
        <ClipKeySetting value={s.key} disabled={off} onChange={(key) => set({ key })} />
        <div className="setting">
          <div className="text">
            <b>{t('clips.set.length')}</b>
            <span>{t('clips.set.lengthHint')}</span>
          </div>
          <Segmented value={String(s.seconds)} options={LENGTHS.map((n) => ({ value: String(n), label: t('clips.set.seconds', { count: n }), disabled: off }))} onChange={(v) => set({ seconds: Number(v) })} />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('clips.set.quality')}</b>
            <span>{t('clips.set.qualityHint', { size: perMinute })}</span>
          </div>
          <Segmented
            value={s.quality}
            options={QUALITIES.map((q) => ({ value: q, label: q === 'source' ? t('clips.set.quality.source') : q, disabled: off }))}
            onChange={(quality) => set({ quality })}
          />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('clips.set.fps')}</b>
          </div>
          <Segmented value={String(s.fps)} options={[30, 60].map((n) => ({ value: String(n), label: t('clips.set.fpsValue', { count: n }), disabled: off }))} onChange={(v) => set({ fps: Number(v) as 30 | 60 })} />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('clips.set.audio')}</b>
            <span>{t('clips.set.audioHint')}</span>
          </div>
          <Switch on={s.audio} disabled={off} onChange={(audio) => set({ audio })} label={t('clips.set.audio')} />
        </div>
        <div className="setting clips-auto">
          <div className="text">
            <b>{t('clips.set.auto')}</b>
            <span>{t('clips.set.autoHint')}</span>
          </div>
          <div className="clips-auto-list">
            {(['kills', 'deaths', 'advancements'] as const).map((k) => (
              <label key={k}>
                <Switch on={s.auto[k]} disabled={off} onChange={(v) => set({ auto: { [k]: v } })} label={t(`clips.set.auto.${k}`)} />
                {t(`clips.set.auto.${k}`)}
              </label>
            ))}
          </div>
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('clips.set.folder')}</b>
            <span className="clips-path" title={status.folder}>
              {status.folder}
            </span>
          </div>
          <div className="clips-folder-btns">
            <button className="btn sm" onClick={() => void api.clips.openFolder().catch((e) => toast((e as Error).message, 'error'))}>
              <FolderOpen /> {t('clips.openFolder')}
            </button>
            <button className="btn sm" onClick={() => void api.clips.pickFolder().then(() => refreshClipsStatus(), (e) => toast((e as Error).message, 'error'))}>
              {t('clips.set.change')}
            </button>
            {s.folder && (
              <button className="btn sm ghost" title={t('clips.set.useDefault')} aria-label={t('clips.set.useDefault')} onClick={() => set({ folder: '' })}>
                <RotateCcw />
              </button>
            )}
          </div>
        </div>
        <p className="hint clips-note">{t('clips.set.fullscreen')}</p>
      </div>
    </section>
  )
}
