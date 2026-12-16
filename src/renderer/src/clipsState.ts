// Clips (beta): the settings and the recorder's status, shared by the header (the Clips link and its dot), the Clips
// page and Settings → Clips, read once and kept current from the engine's events (src-tauri/src/clips).
import { useSyncExternalStore } from 'react'
import type { ClipSettings, ClipSettingsPatch, ClipsEvent, ClipsStatus } from '@shared/types'
import { api } from './api'
import { t } from './i18n'

interface State {
  settings?: ClipSettings
  status?: ClipsStatus
}

let state: State = {}
const listeners = new Set<() => void>()
let started = false

function set(next: Partial<State>) {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

/** The Windows notification after a save is the engine's; it gets its texts in the UI language. */
export function pushClipStrings() {
  void api.clips.setStrings({ saved: t('clips.saved'), savedBody: t('clips.savedBody'), failed: t('clips.failed') }).catch(() => {})
}

function start() {
  if (started) return
  started = true
  void api.clips.settings().then((settings) => set({ settings }), () => {})
  void api.clips.status().then((status) => set({ status }), () => {})
  api.clips.onSettings((settings) => set({ settings }))
  api.clips.onStatus((status) => set({ status }))
  // A save starting or ending changes the count of saves under way.
  api.clips.onEvent((e) => {
    if (e.state === 'saving' || e.state === 'saved' || e.state === 'failed') void refreshClipsStatus()
  })
  pushClipStrings()
}

export function refreshClipsStatus(): Promise<void> {
  return api.clips.status().then((status) => set({ status }), () => {})
}

export function setClipSettings(patch: ClipSettingsPatch): Promise<ClipSettings> {
  return api.clips.setSettings(patch).then((settings) => {
    set({ settings })
    return settings
  })
}

const subscribe = (l: () => void) => {
  start()
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useClips(): State {
  return useSyncExternalStore(subscribe, () => state)
}

/** Listens for saved and failed clips (App.tsx shows a message for each). */
export function onClipsEvent(cb: (e: ClipsEvent) => void): () => void {
  start()
  return api.clips.onEvent(cb)
}

/** "0:42" or "1:05:09". */
export function clipTime(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** About how much a minute of clip takes, in bytes (the engine's bitrates, engine `bitrate`, plus sound). */
export function clipBytesPerMinute(quality: ClipSettings['quality'], fps: number): number {
  const at60 = quality === '720p' ? 9e6 : quality === '1440p' ? 24e6 : quality === 'source' ? 15e6 : 15e6
  const video = fps <= 30 ? (at60 * 2) / 3 : at60
  return ((video + 192_000) / 8) * 60
}
