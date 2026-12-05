// The ResinCraft ringtone and message chime, played live with Web Audio (WebView2 can't play MIDI). Bright and
// upbeat: detuned saws through a plucky filter, a pumping bass and an echo.
// The same notes are written to MIDI by resincraft-ringtone/make_ringtone.py: change both together.

/** [midi note, start, length], in steps. */
type Note = [number, number, number]

const STEP = 15 / 144 // a sixteenth at 144 BPM; 24 of them = 2.5 s, the ring interval in VoiceCall
// Two phrases in F major. Each playRing() plays the next one, so ringing every 2.5 s loops the whole tune.
// Both jump up F-A-C and bounce; A leaps to a high F and falls to C, B leaps to G and lands on F.
const OPEN: Note[] = [[77, 0, 1], [81, 1, 1], [84, 2, 2], [81, 4, 1], [84, 5, 1]]
const PHRASES: { lead: Note[]; bass: Note[] }[] = [
  {
    lead: [...OPEN, [89, 6, 3], [88, 10, 1], [86, 11, 1], [84, 12, 3]],
    bass: [[53, 0, 1], [53, 2, 1], [53, 4, 1], [53, 6, 1], [53, 8, 1], [48, 10, 1], [48, 12, 1], [48, 14, 1]],
  },
  {
    lead: [...OPEN, [91, 6, 3], [89, 10, 1], [88, 11, 1], [89, 12, 4]],
    bass: [[53, 0, 1], [53, 2, 1], [53, 4, 1], [46, 6, 1], [46, 8, 1], [48, 10, 1], [53, 12, 1], [53, 14, 1]],
  },
]
// A quick C-F-C pop for a new message.
const CHIME: Note[] = [[84, 0, 1], [89, 1, 1], [96, 2, 2]]
const CHIME_STEP = 0.06
const LEAD_GAIN = 0.04
const BASS_GAIN = 0.025

const hz = (n: number) => 440 * 2 ** ((n - 69) / 12)

// One output for every sound: straight to the speakers, plus a dotted-eighth echo with feedback.
let bus: { ctx: AudioContext; out: GainNode } | null = null
function getBus() {
  if (bus) return bus
  const ctx = new AudioContext()
  const out = ctx.createGain()
  out.connect(ctx.destination)
  const delay = ctx.createDelay(1)
  delay.delayTime.value = 3 * STEP
  const dark = ctx.createBiquadFilter()
  dark.type = 'lowpass'
  dark.frequency.value = 3000
  const feedback = ctx.createGain()
  feedback.gain.value = 0.3
  const wet = ctx.createGain()
  wet.gain.value = 0.25
  out.connect(delay)
  delay.connect(dark)
  dark.connect(feedback).connect(delay)
  dark.connect(wet).connect(ctx.destination)
  return (bus = { ctx, out })
}

/** Two saws 8 cents apart plus a sine an octave up, through a lowpass that snaps from 6 kHz down to 1.2 kHz. */
function lead(ctx: AudioContext, out: AudioNode, t: number, n: number, secs: number) {
  const f = hz(n)
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.Q.value = 2
  filter.frequency.setValueAtTime(6000, t)
  filter.frequency.setTargetAtTime(1200, t, 0.12)
  const amp = ctx.createGain()
  amp.gain.setValueAtTime(0, t)
  amp.gain.linearRampToValueAtTime(LEAD_GAIN, t + 0.005)
  amp.gain.setTargetAtTime(LEAD_GAIN * 0.6, t + 0.005, 0.05)
  amp.gain.setTargetAtTime(0, t + secs, 0.06)
  filter.connect(amp).connect(out)
  const voices: [OscillatorType, number, number, number][] = [
    ['sawtooth', 1, -8, 0.5],
    ['sawtooth', 1, 8, 0.5],
    ['sine', 2, 0, 0.35],
  ]
  for (const [type, mul, cents, level] of voices) {
    const o = ctx.createOscillator()
    o.type = type
    o.frequency.value = f * mul
    o.detune.value = cents
    const g = ctx.createGain()
    g.gain.value = level
    o.connect(g).connect(filter)
    o.start(t)
    o.stop(t + secs + 0.4)
  }
}

function bass(ctx: AudioContext, out: AudioNode, t: number, n: number, secs: number) {
  const o = ctx.createOscillator()
  o.type = 'square'
  o.frequency.value = hz(n)
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 900
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(BASS_GAIN, t + 0.005)
  g.gain.setTargetAtTime(0, t + 0.005, secs / 2)
  o.connect(filter).connect(g).connect(out)
  o.start(t)
  o.stop(t + secs + 0.15)
}

function play(fn: (ctx: AudioContext, out: AudioNode, t0: number) => void) {
  try {
    const { ctx, out } = getBus()
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    fn(ctx, out, ctx.currentTime + 0.02)
  } catch {}
}

let phrase = 0
let lastRing = 0
/** A friend calling me: the next phrase of the ringtone (VoiceCall plays it every 2.5 s while it rings). */
export function playRingtone() {
  // A new call (nothing rang for a while) starts from the first phrase.
  if (performance.now() - lastRing > 4000) phrase = 0
  lastRing = performance.now()
  const p = PHRASES[phrase++ % PHRASES.length]
  play((ctx, out, t0) => {
    for (const [n, s, l] of p.lead) lead(ctx, out, t0 + s * STEP, n, l * STEP)
    for (const [n, s, l] of p.bass) bass(ctx, out, t0 + s * STEP, n, l * STEP)
  })
}

/** A new chat message. */
export function playChime() {
  play((ctx, out, t0) => {
    for (const [n, s, l] of CHIME) lead(ctx, out, t0 + s * CHIME_STEP, n, l * CHIME_STEP)
  })
}
