// The launcher's sounds: one per event (SOUND-LIST.md in resincraft-ringtone). Each plays the player's own file
// if they picked one in Settings → Sounds (kept in <data>/sounds by the engine, app:saveSound), otherwise the
// built-in one, played live from its notes (synth.ts). Which sounds are on and how loud is a taste of this PC,
// so it lives in the window's own storage.
import { useSyncExternalStore } from 'react'
import { api } from '../api'
import { DEFAULT_OFF, SOUND_DEFS, SOUND_GROUPS, type SoundGroup, type SoundName } from './soundData'
import { audioContext, playBuffer, playDef, type Playing } from './synth'

export type { SoundGroup, SoundName } from './soundData'
export { SOUND_GROUPS } from './soundData'
export type { Playing } from './synth'

export interface SoundSettings {
  /** All sounds on or off. */
  on: boolean
  /** 0..1 */
  volume: number
  /** Whole groups turned off. */
  groupsOff: SoundGroup[]
  /** Sounds the player turned on or off themselves (otherwise DEFAULT_OFF decides). */
  picked: Partial<Record<SoundName, boolean>>
  /** Sounds with the player's own file. */
  custom: SoundName[]
}

const KEY = 'resin.sounds'
const DEFAULTS: SoundSettings = { on: true, volume: 0.8, groupsOff: [], picked: {}, custom: [] }
function read(): SoundSettings {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SoundSettings>
    return { ...DEFAULTS, ...s }
  } catch {
    return DEFAULTS
  }
}
let settings = read()
const listeners = new Set<() => void>()
function save(next: Partial<SoundSettings>) {
  settings = { ...settings, ...next }
  try {
    localStorage.setItem(KEY, JSON.stringify(settings))
  } catch {}
  listeners.forEach((l) => l())
}
export function useSoundSettings(): SoundSettings {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => settings
  )
}

const GROUP_OF = new Map<SoundName, SoundGroup>(SOUND_GROUPS.flatMap((g) => g.sounds.map((s) => [s, g.id] as const)))
export const groupOf = (name: SoundName): SoundGroup => GROUP_OF.get(name)!
/** This sound's own switch, ignoring the group and master switches. */
export const soundPicked = (name: SoundName, s = settings): boolean => s.picked[name] ?? !DEFAULT_OFF.includes(name)
export function soundEnabled(name: SoundName, s = settings): boolean {
  return s.on && !s.groupsOff.includes(groupOf(name)) && soundPicked(name, s)
}
export const setSoundsOn = (on: boolean) => save({ on })
export const setSoundVolume = (volume: number) => save({ volume: Math.max(0, Math.min(1, volume)) })
export const setGroupOn = (g: SoundGroup, on: boolean) =>
  save({ groupsOff: on ? settings.groupsOff.filter((x) => x !== g) : [...new Set([...settings.groupsOff, g])] })
export const setSoundOn = (name: SoundName, on: boolean) => save({ picked: { ...settings.picked, [name]: on } })

// ----- The player's own files -----
const buffers = new Map<SoundName, Promise<AudioBuffer | null>>()
function customBuffer(name: SoundName): Promise<AudioBuffer | null> {
  let p = buffers.get(name)
  if (!p) {
    p = api.app
      .sound(name)
      .then(async (url) => {
        if (!url) return null
        const bytes = await (await fetch(url)).arrayBuffer()
        return await audioContext().decodeAudioData(bytes)
      })
      .catch(() => null)
    buffers.set(name, p)
  }
  return p
}
/** Uses a sound file (from a file input) for this sound. Throws with a message the player can read. */
export async function setCustomSound(name: SoundName, file: File): Promise<void> {
  const url = await new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(new Error('That sound file couldn’t be read'))
    r.readAsDataURL(file)
  })
  // Check it plays here before keeping it.
  const bytes = await (await fetch(url)).arrayBuffer()
  const buffer = await audioContext()
    .decodeAudioData(bytes)
    .catch(() => {
      throw new Error('This sound file can’t be played')
    })
  await api.app.saveSound(name, url)
  buffers.set(name, Promise.resolve(buffer))
  save({ custom: [...new Set([...settings.custom, name])] })
}
/** Back to the built-in sound. */
export async function resetCustomSound(name: SoundName): Promise<void> {
  await api.app.saveSound(name, null)
  buffers.delete(name)
  save({ custom: settings.custom.filter((x) => x !== name) })
}

// ----- Playing -----
const NONE: Playing = { stop() {} }
function start(name: SoundName, loop: boolean): Playing {
  const volume = settings.volume
  if (!settings.custom.includes(name)) return playDef(SOUND_DEFS[name], volume, loop)
  // The player's own file: it may take a moment to load the first time.
  let inner: Playing | null = null
  let stopped = false
  void customBuffer(name).then((b) => {
    if (stopped) return
    inner = b ? playBuffer(b, volume, loop) : playDef(SOUND_DEFS[name], volume, loop)
  })
  return {
    stop() {
      stopped = true
      inner?.stop()
    }
  }
}

// A toast sound (success, error, notify, copied) gives way to a more specific sound for the same moment,
// e.g. "Installed" plays install-done, not success as well.
const GENERIC = new Set<SoundName>(['success', 'error', 'notify', 'warning', 'copied'])
let lastSpecific = 0
const lastPlayed = new Map<SoundName, number>()

/** Plays the sound for an event, if it's on. */
export function playSound(name: SoundName): void {
  if (!soundEnabled(name)) return
  const now = performance.now()
  if (now - (lastPlayed.get(name) ?? -1e9) < 70) return // held keys, a burst of the same event
  lastPlayed.set(name, now)
  if (GENERIC.has(name)) {
    window.setTimeout(() => {
      if (performance.now() - lastSpecific > 500) {
        try {
          start(name, false)
        } catch {}
      }
    }, 60)
    return
  }
  lastSpecific = now
  try {
    start(name, false)
  } catch {}
}

/** Starts a looping sound (the ringtones); stop it with the handle. Nothing plays if it's off. */
export function startSound(name: SoundName): Playing {
  if (!soundEnabled(name)) return NONE
  try {
    return start(name, SOUND_DEFS[name].loop > 0)
  } catch {
    return NONE
  }
}

/** Settings' play button: plays even when the sound is off. */
export function previewSound(name: SoundName): Playing {
  try {
    return start(name, false)
  } catch {
    return NONE
  }
}

/** How long the built-in sound lasts, in seconds (the ringtones are 5 minutes). */
export function soundLength(name: SoundName): number {
  const d = SOUND_DEFS[name]
  const steps = d.loop || Math.max(...d.parts.flatMap(([, n]) => n.filter((_, i) => i % 4 === 1).map((st, i) => st + n[i * 4 + 2])))
  return (steps * 15) / d.bpm
}
