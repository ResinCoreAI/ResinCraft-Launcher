// Plays a launcher sound live with Web Audio from its notes in soundData.ts: WebView2 can't play MIDI, and this
// way the launcher ships no audio files. The voices match resincraft-ringtone/render_sounds.py (which renders the
// WAV previews and works out each sound's loudness gain): change both together.
import type { SoundDef, Voice } from './soundData'

/** Struck voices, sine partials: [ratio, level, decay time constant]. */
const PERC: Partial<Record<Voice, [number, number, number][]>> = {
  marimba: [[1, 1, 0.35], [3.9, 0.2, 0.05]],
  kalimba: [[1, 1, 0.5], [2, 0.08, 0.2], [5.4, 0.15, 0.06]],
  bell: [[1, 1, 1], [2, 0.3, 0.6], [3, 0.12, 0.3], [4.2, 0.06, 0.15]],
  pluck: [[1, 1, 0.4], [2, 0.35, 0.15], [3, 0.15, 0.08], [4, 0.06, 0.05]],
  epiano: [[1, 1, 1.2], [2, 0.25, 0.35], [3, 0.08, 0.12], [7, 0.05, 0.03]],
  piano: [[1, 1, 0.9], [2, 0.45, 0.5], [3, 0.2, 0.3], [4, 0.1, 0.2], [5, 0.05, 0.12]],
  guitar: [[1, 1, 0.6], [2, 0.5, 0.3], [3, 0.3, 0.15], [4, 0.15, 0.08], [5, 0.08, 0.05]],
  vibes: [[1, 1, 1.5], [4, 0.15, 0.3]]
}
/** Held voices: sine partials [ratio, level], rise and release time constants. */
const SUS: Partial<Record<Voice, [[number, number][], number, number]>> = {
  pad: [[[1, 0.5], [1.004, 0.5], [2, 0.12], [3, 0.04]], 0.06, 0.25],
  strings: [[[1, 0.5], [1.003, 0.5], [2, 0.25], [3, 0.12], [4, 0.06], [5, 0.03]], 0.12, 0.3],
  organ: [[[1, 0.6], [2, 0.4], [3, 0.2], [4, 0.15], [6, 0.08]], 0.01, 0.06],
  flute: [[[1, 1], [2, 0.12], [3, 0.05]], 0.04, 0.1],
  horn: [[[1, 1], [2, 0.5], [3, 0.3], [4, 0.18], [5, 0.1], [6, 0.05]], 0.05, 0.12]
}
const BASS: Partial<Record<Voice, [number, number][]>> = {
  bass: [[1, 1], [2, 0.2]],
  ebass: [[1, 1], [2, 0.45], [3, 0.2], [4, 0.08]]
}
const GAIN: Record<Voice, number> = {
  marimba: 0.5, kalimba: 0.45, bell: 0.38, pluck: 0.42, pad: 0.1, bass: 0.38, epiano: 0.42, piano: 0.36, guitar: 0.3,
  drums: 1, vibes: 0.4, strings: 0.09, organ: 0.07, flute: 0.2, horn: 0.13, ebass: 0.3
}
const DRUM_GAIN: Record<number, number> = { 36: 0.7, 37: 0.35, 38: 0.4, 39: 0.35, 42: 0.2, 45: 0.45, 46: 0.15, 47: 0.45, 49: 0.12, 70: 0.3 }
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
  noise = c.createBuffer(1, 2 * c.sampleRate, c.sampleRate)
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
  } else if (SUS[voice]) {
    const [partials, rise, rel] = SUS[voice]!
    const env = c.createGain()
    env.gain.setValueAtTime(0, t)
    env.gain.setTargetAtTime(g, t, rise)
    env.gain.setTargetAtTime(0, t + dur, rel)
    env.connect(wet)
    const end = t + dur + Math.max(0.4, 4 * rel)
    for (const [r, a] of partials) if (f * r < MAX_HZ) osc(c, f * r, env, t, end, a)
  } else {
    // bass, ebass
    const env = c.createGain()
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(g, t + 0.005)
    env.gain.setTargetAtTime(0.7 * g, t + 0.005, 0.3)
    env.gain.setTargetAtTime(0, t + dur, 0.08)
    env.connect(dry)
    for (const [r, a] of BASS[voice] ?? BASS.bass!) osc(c, f * r, env, t, t + dur + 0.4, a)
  }
}

/** A sine falling from f0 to f1, 1 ms attack, decaying with atc. */
function sweep(c: AudioContext, env: GainNode, t: number, g: number, f0: number, f1: number, ftc: number, atc: number, secs: number) {
  const o = c.createOscillator()
  o.frequency.setValueAtTime(f0, t)
  o.frequency.setTargetAtTime(f1, t, ftc)
  env.gain.setValueAtTime(0, t)
  env.gain.linearRampToValueAtTime(g, t + 0.001)
  env.gain.setTargetAtTime(0, t + 0.001, atc)
  o.connect(env)
  o.start(t)
  o.stop(t + secs)
}

/** Highpassed noise into `env`, which the caller shapes. */
function noiseInto(c: AudioContext, env: GainNode, t: number, cut: number, secs: number) {
  const src = c.createBufferSource()
  src.buffer = noiseBuffer(c)
  const hp = c.createBiquadFilter()
  hp.type = 'highpass'
  hp.frequency.value = cut
  src.connect(hp).connect(env)
  src.start(t, Math.random() * Math.max(0, 2 - secs))
  src.stop(t + secs)
}

function hit(c: AudioContext, env: GainNode, t: number, g: number, cut: number, tc: number, secs: number, rise = 0.001) {
  env.gain.setValueAtTime(0, t)
  env.gain.linearRampToValueAtTime(g, t + rise)
  env.gain.setTargetAtTime(0, t + rise, tc)
  noiseInto(c, env, t, cut, secs)
}

function drum(c: AudioContext, pitch: number, t: number, g: number, out: AudioNode) {
  const env = c.createGain()
  env.connect(out)
  if (pitch === 36) sweep(c, env, t, g, 150, 50, 0.035, 0.16, 0.6) // round kick
  else if (pitch === 45) sweep(c, env, t, g, 140, 90, 0.05, 0.15, 0.5) // low tom
  else if (pitch === 47) sweep(c, env, t, g, 180, 120, 0.05, 0.15, 0.5) // high tom
  else if (pitch === 37) {
    // rim / wood click
    env.gain.setValueAtTime(g, t)
    env.gain.setTargetAtTime(0, t, 0.015)
    osc(c, 1000, env, t, t + 0.08)
    osc(c, 1580, env, t, t + 0.08, 0.6)
  } else if (pitch === 38) {
    // soft snare: noise and a 190 Hz body
    hit(c, env, t, g, 1200, 0.06, 0.3)
    const body = c.createGain()
    body.connect(out)
    body.gain.setValueAtTime(0.6 * g, t)
    body.gain.setTargetAtTime(0, t, 0.05)
    osc(c, 190, body, t, t + 0.3)
  } else if (pitch === 39) {
    // clap: three quick bursts
    env.gain.setValueAtTime(0, t)
    for (const k of [0, 0.01, 0.02]) {
      env.gain.setValueAtTime(g, t + k)
      env.gain.setTargetAtTime(0, t + k, k < 0.02 ? 0.004 : 0.05)
    }
    noiseInto(c, env, t, 900, 0.3)
  } else if (pitch === 42) hit(c, env, t, g, 7000, 0.02, 0.12) // closed hat
  else if (pitch === 46) hit(c, env, t, g, 7000, 0.12, 0.45) // open hat
  else if (pitch === 49) hit(c, env, t, g, 5000, 0.45, 1.6) // quiet crash
  else hit(c, env, t, g, 5000, 0.015, 0.12, 0.02) // shaker (70)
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
