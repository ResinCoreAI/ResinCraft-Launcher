// Preview stand-in for Clips (src-tauri/src/clips): a few clips of the preview's instances (with drawn thumbnails;
// the player has no video here), and a "game" that's recorded while Clips is on, so Save clip adds one. ?clips-off
// starts with Clips turned off.
import type { Clip, ClipSettings, ClipsEvent, ClipsStatus, ResinApi } from '@shared/types'

type Cb<T> = (v: T) => void
const listeners = { event: new Set<Cb<ClipsEvent>>(), status: new Set<Cb<ClipsStatus>>(), settings: new Set<Cb<ClipSettings>>() }
const on =
  <T>(set: Set<Cb<T>>) =>
  (cb: Cb<T>) => {
    set.add(cb)
    return () => void set.delete(cb)
  }
const wait = <T>(v: T, ms = 120) => new Promise<T>((r) => setTimeout(() => r(v), ms))

const FOLDER = 'C:\\Users\\Steve\\Videos\\ResinCraft Clips'
let settings: ClipSettings = {
  enabled: !new URLSearchParams(location.search).has('clips-off'),
  key: 'F8',
  seconds: 30,
  quality: '1080p',
  fps: 60,
  audio: true,
  auto: { kills: true, deaths: false, advancements: false },
  folder: ''
}
const started = Date.now() - 95_000

/** A flat picture of a world: sky, sun, hills and blocks, in a clip's own colours. */
function scene(sky: string, ground: string, block: string, seed: number): string {
  const hills = Array.from({ length: 12 }, (_, i) => {
    const h = 70 + ((seed * (i + 3) * 37) % 50)
    return `<rect x="${i * 40}" y="${270 - h}" width="40" height="${h}" fill="${ground}"/>`
  }).join('')
  const blocks = Array.from({ length: 5 }, (_, i) => `<rect x="${60 + ((seed * (i + 1) * 71) % 340)}" y="${150 + ((seed * (i + 2)) % 40)}" width="22" height="22" fill="${block}"/>`).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 270"><rect width="480" height="270" fill="${sky}"/><rect x="${330 + (seed % 60)}" y="30" width="44" height="44" fill="#f7e9a0"/>${hills}${blocks}</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

const clip = (id: string, title: string, instanceId: string, instanceName: string, mcVersion: string, minutesAgo: number, seconds: number, trigger: Clip['trigger'], thumb: string, server = ''): Clip => ({
  id,
  file: `${FOLDER}\\${id}.mp4`,
  video: `http://clip.localhost/${encodeURIComponent(id)}.mp4`,
  thumb,
  size: Math.round(seconds * 1.9e6),
  title,
  instanceId,
  instanceName,
  mcVersion,
  loader: 'fabric',
  server,
  username: 'Steve',
  created: Date.now() - minutesAgo * 60_000,
  durationMs: seconds * 1000,
  width: 1920,
  height: 1080,
  trigger
})

let clips: Clip[] = [
  clip('2026-12-16 20-41-07 Cozy Survival', 'First diamonds!', 'survival', 'Cozy Survival', '1.21.4', 14, 30, 'hotkey', scene('#7fb8e6', '#4f8a3a', '#8ad7d9', 3)),
  clip('2026-12-16 20-12-55 Cozy Survival', 'Cozy Survival', 'survival', 'Cozy Survival', '1.21.4', 43, 30, 'kill', scene('#2b3550', '#2f5a2a', '#c94b3f', 7), 'play.example.net'),
  clip('2026-12-15 22-03-18 Tech & Automation', 'Factory first start', 'create', 'Tech & Automation', '1.20.1', 60 * 22, 60, 'hotkey', scene('#d9a066', '#6b5a45', '#b0b6bd', 11)),
  clip('2026-12-14 18-30-41 Vanilla Latest', 'Vanilla Latest', 'vanilla', 'Vanilla Latest', '26.3', 60 * 48, 22, 'trim', scene('#9fd3f0', '#5c9e45', '#e0d39a', 5)),
  clip('2026-12-13 16-11-02 Vanilla Latest', 'Vanilla Latest', 'vanilla', 'Vanilla Latest', '26.3', 60 * 70, 30, 'death', scene('#3a1f2b', '#4a2b22', '#ff8a3d', 13))
]

function status(): ClipsStatus {
  const recording = settings.enabled ? { instanceId: 'survival', runId: 'survival', since: started, bufferedMs: Math.min(settings.seconds * 1000, Date.now() - started) } : null
  return { supported: true, recording, saving, folder: settings.folder || FOLDER }
}
let saving = 0
const tell = () => listeners.status.forEach((cb) => cb(status()))

export function mockClips(): Pick<ResinApi, 'clips'> {
  return {
    clips: {
      settings: () => wait(settings, 40),
      setSettings: async (patch) => {
        settings = { ...settings, ...patch, auto: { ...settings.auto, ...patch.auto } }
        listeners.settings.forEach((cb) => cb(settings))
        tell()
        return wait(settings, 40)
      },
      status: () => wait(status(), 40),
      list: () => wait([...clips].sort((a, b) => b.created - a.created)),
      save: async () => {
        if (!settings.enabled) throw new Error('No game is being recorded. Start a game with Clips on first.')
        saving++
        listeners.event.forEach((cb) => cb({ state: 'saving', trigger: 'button' }))
        await wait(null, 1400)
        saving--
        const n = clips.length + 1
        const made = clip(`2026-12-16 21-0${n % 10}-00 Cozy Survival`, 'Cozy Survival', 'survival', 'Cozy Survival', '1.21.4', 0, settings.seconds, 'button', scene('#86c5ec', '#55913f', '#f2c94c', n * 3))
        clips = [made, ...clips]
        listeners.event.forEach((cb) => cb({ state: 'saved', clip: made }))
        return made
      },
      rename: async (id, title) => {
        clips = clips.map((c) => (c.id === id ? { ...c, title } : c))
        return wait(clips.find((c) => c.id === id)!)
      },
      remove: async (id) => {
        clips = clips.filter((c) => c.id !== id)
        await wait(null)
      },
      trim: async (id, fromMs, toMs, replace) => {
        const src = clips.find((c) => c.id === id)!
        await wait(null, 1200)
        const made: Clip = { ...src, id: `${src.id} (trim)`, durationMs: toMs - fromMs, size: Math.round(((toMs - fromMs) / 1000) * 1.9e6), created: Date.now(), trigger: src.trigger || 'trim' }
        clips = [made, ...clips.filter((c) => !(replace && c.id === id))]
        return made
      },
      reveal: () => wait(undefined),
      openFolder: () => wait(undefined),
      pickFolder: async () => {
        settings = { ...settings, folder: 'D:\\Videos\\Minecraft' }
        listeners.settings.forEach((cb) => cb(settings))
        return wait(settings)
      },
      setStrings: () => wait(undefined, 0),
      onEvent: on(listeners.event),
      onStatus: on(listeners.status),
      onSettings: on(listeners.settings)
    }
  }
}
