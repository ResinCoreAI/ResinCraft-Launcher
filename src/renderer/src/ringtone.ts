// The ResinCraft ringtone and message chime, played live with Web Audio (WebView2 can't play MIDI).
// The same notes are written to MIDI by resincraft-ringtone/make_ringtone.py: change both together.

/** [midi note, start, length], in steps. */
type Note = [number, number, number]

const EIGHTH = 30 / 96 // 96 BPM: one bar = 8 eighths = 2.5 s, the ring interval in VoiceCall
// Two bars in D major. Each playRing() plays the next bar, so ringing every 2.5 s loops the whole tune.
const BARS: { lead: Note[]; bass: Note[] }[] = [
  {
    lead: [[74, 0, 1], [69, 1, 1], [74, 2, 1], [78, 3, 2], [76, 5, 1]],
    bass: [[50, 0, 4], [45, 4, 3]],
  },
  {
    lead: [[71, 0, 1], [74, 1, 1], [78, 2, 1], [81, 3, 2], [78, 5, 1], [76, 6, 1]],
    bass: [[43, 0, 4], [45, 4, 3]],
  },
]
// A quick rising F#-A-D for a new message.
const CHIME: Note[] = [[78, 0, 1], [81, 1, 1], [86, 2, 3]]
const CHIME_STEP = 0.07

let audio: AudioContext | null = null
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12)

/** Bell-ish pluck: a sine plus a fast-fading third partial, ringing out a little past its length. */
function pluck(ctx: AudioContext, t: number, n: number, secs: number, gain: number) {
  const ring = secs + 0.35
  const out = ctx.createGain()
  out.gain.setValueAtTime(0, t)
  out.gain.linearRampToValueAtTime(gain, t + 0.008)
  out.gain.setTargetAtTime(0, t + 0.008, ring / 3)
  out.connect(ctx.destination)
  for (const [mul, level, fade] of [[1, 1, 0], [3, 0.25, 0.06]]) {
    const o = ctx.createOscillator()
    o.frequency.value = hz(n) * mul
    const g = ctx.createGain()
    g.gain.setValueAtTime(level, t)
    if (fade) g.gain.setTargetAtTime(0, t, fade)
    o.connect(g).connect(out)
    o.start(t)
    o.stop(t + ring + 0.05)
  }
}

function bass(ctx: AudioContext, t: number, n: number, secs: number, gain: number) {
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = 'triangle'
  o.frequency.value = hz(n)
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(gain, t + 0.02)
  g.gain.setTargetAtTime(0, t + 0.02, secs / 2.5)
  o.connect(g).connect(ctx.destination)
  o.start(t)
  o.stop(t + secs + 0.15)
}

function play(fn: (ctx: AudioContext, t0: number) => void) {
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume().catch(() => {})
    fn(audio, audio.currentTime + 0.02)
  } catch {}
}

let bar = 0
let lastRing = 0
/** A friend calling me: the next bar of the ringtone (VoiceCall plays it every 2.5 s while it rings). */
export function playRingtone(volume = 0.05) {
  // A new call (nothing rang for a while) starts from the first bar.
  if (performance.now() - lastRing > 4000) bar = 0
  lastRing = performance.now()
  const b = BARS[bar++ % BARS.length]
  play((ctx, t0) => {
    for (const [n, s, l] of b.lead) pluck(ctx, t0 + s * EIGHTH, n, l * EIGHTH, volume)
    for (const [n, s, l] of b.bass) bass(ctx, t0 + s * EIGHTH, n, l * EIGHTH, volume * 0.45)
  })
}

/** A new chat message. */
export function playChime(volume = 0.07) {
  play((ctx, t0) => {
    for (const [n, s, l] of CHIME) pluck(ctx, t0 + s * CHIME_STEP, n, l * CHIME_STEP, volume)
  })
}
