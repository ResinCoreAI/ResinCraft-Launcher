// Plays a launcher sound live with Web Audio from its notes in soundData.ts: WebView2 can't play MIDI, and this
// way the launcher ships no audio files. The voices match resincraft-ringtone/render_sounds.py (which renders the
// WAV previews and works out each sound's loudness gain): change both together.
import type { SoundDef, Voice } from './soundData'

/** Sine partials: [ratio, level, decay time constant]. */
const PERC: Partial<Record<Voice, [number, number, number][]>> = {
  marimba: [[1, 1, 0.35], [3.9, 0.2, 0.05]],
  kalimba: [[1, 1, 0.5], [2, 0.08, 0.2], [5.4, 0.15, 0.06]],
  bell: [[1, 1, 1], [2, 0.3, 0.6], [3, 0.12, 0.3], [4.2, 0.06, 0.15]],
  pluck: [[1, 1, 0.4], [2, 0.35, 0.15], [3, 0.15, 0.08], [4, 0.06, 0.05]]
}
const PAD: [number, number][] = [[1, 0.5], [1.004, 0.5], [2, 0.12], [3, 0.04]]
const BASS: [number, number][] = [[1, 1], [2, 0.2]]
const GAIN: Record<Voice, number> = { marimba: 0.5, kalimba: 0.45, bell: 0.38, pluck: 0.42, pad: 0.1, bass: 0.38, drums: 1 }
const DRUM_GAIN: Record<number, number> = { 36: 0.6, 37: 0.35, 70: 0.3, 42: 0.2 }
const MAX_HZ = 12000

let ctx: AudioContext | null = null
export function audioContext(): AudioContext {
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
  return ctx
}
let noise: AudioBuffer | null = null
function noiseBuffer(c: AudioContext): AudioBuffer {
  if (noise) return noise
  noise = c.createBuffer(1, c.sampleRate, c.sampleRate)
  const d = noise.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  return noise
}
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12)

function osc(c: AudioContext, f: number, to: AudioNode, t: number, end: number, level = 1) {
  const o = c.createOscillator()
  o.frequency.value = f
  const g = c.createGain()
  g.gain.value = level
  o.connect(g).connect(to)
  o.start(t)
  o.stop(end)
  return g
}

function note(c: AudioContext, voice: Voice, pitch: number, t: number, dur: number, g: number, wet: AudioNode, dry: AudioNode) {
  if (voice === 'drums') return drum(c, pitch, t, g * (DRUM_GAIN[pitch] ?? 0.3), dry)
  const f = hz(pitch)
  const perc = PERC[voice]
  if (perc) {
    const parts = perc.filter(([r]) => f * r < MAX_HZ)
    const end = t + dur + Math.min(0.8, 4 * Math.max(...parts.map(([, , tc]) => tc)))
    const damp = c.createGain()
    damp.gain.setValueAtTime(1, t)
    damp.gain.setTargetAtTime(0, t + dur, 0.12)
    damp.connect(wet)
    for (const [r, a, tc] of parts) {
      const pg = osc(c, f * r, damp, t, end)
      pg.gain.setValueAtTime(0, t)
      pg.gain.linearRampToValueAtTime(a * g, t + 0.003)
      pg.gain.setTargetAtTime(0, t + 0.003, tc)
    }
  } else if (voice === 'pad') {
    const env = c.createGain()
    env.gain.setValueAtTime(0, t)
    env.gain.setTargetAtTime(g, t, 0.06)
    env.gain.setTargetAtTime(0, t + dur, 0.25)
    env.connect(wet)
    for (const [r, a] of PAD) osc(c, f * r, env, t, t + dur + 1, a)
  } else {
    // bass
    const env = c.createGain()
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(g, t + 0.005)
    env.gain.setTargetAtTime(0.7 * g, t + 0.005, 0.3)
    env.gain.setTargetAtTime(0, t + dur, 0.08)
    env.connect(dry)
    for (const [r, a] of BASS) osc(c, f * r, env, t, t + dur + 0.4, a)
  }
}

function drum(c: AudioContext, pitch: number, t: number, g: number, out: AudioNode) {
  const env = c.createGain()
  env.connect(out)
  if (pitch === 36) {
    // felt kick: a sine sweeping from 120 Hz down to 50
    const o = c.createOscillator()
    o.frequency.setValueAtTime(120, t)
    o.frequency.setTargetAtTime(50, t, 0.03)
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(g, t + 0.001)
    env.gain.setTargetAtTime(0, t + 0.001, 0.12)
    o.connect(env)
    o.start(t)
    o.stop(t + 0.5)
  } else if (pitch === 37) {
    // wood click
    env.gain.setValueAtTime(g, t)
    env.gain.setTargetAtTime(0, t, 0.015)
    osc(c, 1000, env, t, t + 0.08)
    osc(c, 1580, env, t, t + 0.08, 0.6)
  } else {
    // shaker (70) or hat (42): highpassed noise
    const src = c.createBufferSource()
    src.buffer = noiseBuffer(c)
    const hp = c.createBiquadFilter()
    hp.type = 'highpass'
    hp.frequency.value = pitch === 70 ? 5000 : 7000
    const rise = pitch === 70 ? 0.02 : 0.001
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(g, t + rise)
    env.gain.setTargetAtTime(0, t + rise, pitch === 70 ? 0.015 : 0.02)
    src.connect(hp).connect(env)
    src.start(t, Math.random() * 0.8)
    src.stop(t + 0.12)
  }
}

export interface Playing {
  stop(): void
}

/** Plays a sound; a looping one (loop > 0) goes round until stop(). volume is 0..1. */
export function playDef(def: SoundDef, volume: number, loop: boolean): Playing {
  const c = audioContext()
  const step = 15 / def.bpm
  const out = c.createGain()
  out.gain.value = def.gain * volume
  out.connect(c.destination)
  // An echo three sixteenths later, darkened, on everything but the bass and drums.
  const wet = c.createGain()
  wet.connect(out)
  const delay = c.createDelay(2)
  delay.delayTime.value = 3 * step
  const dark = c.createBiquadFilter()
  dark.type = 'lowpass'
  dark.frequency.value = 3000
  const feedback = c.createGain()
  feedback.gain.value = 0.25
  const echo = c.createGain()
  echo.gain.value = 0.18
  wet.connect(delay)
  delay.connect(dark)
  dark.connect(feedback).connect(delay)
  dark.connect(echo).connect(out)

  // Every note in time order; long pieces are scheduled a second ahead at a time.
  const events: [number, Voice, number, number, number][] = []
  for (const [voice, n] of def.parts) for (let i = 0; i < n.length; i += 4) events.push([n[i + 1], voice, n[i], n[i + 2], n[i + 3]])
  events.sort((a, b) => a[0] - b[0])
  const loopSecs = def.loop * step
  let base = c.currentTime + 0.03
  let next = 0
  let timer = 0
  let stopped = false
  const schedule = () => {
    const until = c.currentTime + 1.2
    for (;;) {
      if (next >= events.length) {
        if (!(loop && loopSecs)) return
        next = 0
        base += loopSecs
      }
      const [st, voice, pitch, len, vel] = events[next]
      const t = base + st * step
      if (t > until) return
      note(c, voice, pitch, t, len * step, (GAIN[voice] * vel) / 127, wet, out)
      next++
    }
  }
  schedule()
  const total = events.length ? Math.max(...events.map(([st, , , len]) => st + len)) * step : 0
  if ((loop && loopSecs) || total > 1.5) timer = window.setInterval(schedule, 250)
  const cleanup = window.setTimeout(() => !loop && finish(), (total + 2) * 1000)
  function finish() {
    clearInterval(timer)
    clearTimeout(cleanup)
    window.setTimeout(() => out.disconnect(), 400)
  }
  return {
    stop() {
      if (stopped) return
      stopped = true
      out.gain.setTargetAtTime(0, c.currentTime, 0.06)
      next = events.length
      loop = false
      finish()
    }
  }
}

/** Plays a player's own sound file (decoded once); loops until stop() when asked. */
export function playBuffer(buffer: AudioBuffer, volume: number, loop: boolean): Playing {
  const c = audioContext()
  const src = c.createBufferSource()
  src.buffer = buffer
  src.loop = loop
  const g = c.createGain()
  g.gain.value = volume
  src.connect(g).connect(c.destination)
  src.start()
  let stopped = false
  return {
    stop() {
      if (stopped) return
      stopped = true
      g.gain.setTargetAtTime(0, c.currentTime, 0.05)
      src.stop(c.currentTime + 0.3)
    }
  }
}
