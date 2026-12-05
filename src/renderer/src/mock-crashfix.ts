// The preview's crash fixer: fixes that can be undone, a check of the last run, and the mod test (bisect) played out
// against a pretend culprit, so the "Minecraft crashed" window can be tried without the engine.
import type { BisectAction, BisectState, CrashFix, GameCrashEvent } from '@shared/types'

const delay = <T>(v: T, ms = 500) => new Promise<T>((r) => setTimeout(() => r(v), ms))
let nextUndo = 1
const text = (key: string, english: string, params?: Record<string, unknown>) => ({ key, text: english, params })

/** A pretend mod test over 40 mods, with mod 27 as the cause. */
interface Test {
  suspects: number[]
  testing: number[]
  step: number
  done: boolean
  confirmed: boolean
  culprit?: number
}
const tests = new Map<string, Test>()
const ALL = 40
const name = (i: number) => (i === 27 ? 'Fancy HUD' : `Mod ${i + 1}`)

function view(t: Test): BisectState {
  const on = t.done ? ALL - (t.culprit === undefined ? 0 : 1) : ALL - t.suspects.length + t.testing.length
  return {
    step: t.step,
    steps: t.step + Math.ceil(Math.log2(Math.max(1, t.suspects.length))),
    suspects: t.suspects.length,
    on,
    off: ALL - on,
    done: t.done,
    culprit: t.culprit === undefined ? undefined : name(t.culprit),
    culpritFile: t.culprit === undefined ? undefined : 'fancyhud-2.1.0.jar'
  }
}

function round(t: Test) {
  if (t.suspects.length === 1 && !t.confirmed) return void (t.testing = [...t.suspects])
  if (t.suspects.length <= 1) return void ((t.done = true), (t.culprit = t.suspects[0]), (t.testing = []))
  t.testing = t.suspects.slice(0, Math.ceil(t.suspects.length / 2))
}

export const crashfix = {
  /** The pretend round crashed when the culprit is on: what the preview's Play would show. */
  crashesNow: (id: string) => {
    const t = tests.get(id)
    return !!t && !t.done && t.testing.includes(27)
  },
  state: (id: string) => {
    const t = tests.get(id)
    return t && !t.done ? view(t) : undefined
  },
  async fix(_id: string, f: CrashFix): Promise<{ undo: number | null }> {
    return delay({ undo: f.kind === 'reverify' || f.kind === 'natives' ? null : nextUndo++ }, f.kind === 'reverify' ? 1500 : 600)
  },
  async undo(): Promise<void> {
    return delay(undefined, 400)
  },
  async check(id: string): Promise<GameCrashEvent> {
    return delay({
      instanceId: id,
      runId: '',
      problems: [
        {
          title: text('crashfix.mixin', "{who} couldn't change Minecraft's code (a mixin failed)", { who: 'Better Clouds' }),
          detail: text('crashfix.mixinHint', 'Usually {who} is made for another Minecraft version, or another mod changes the same code. Turning it off lets the game start; look for an update of it.', { who: 'Better Clouds' }),
          fix: { kind: 'disableMod', file: 'better-clouds-1.3.jar' }
        },
        {
          title: text('crashfix.config', 'The settings file {file} is broken', { file: 'jei-client.toml' }),
          detail: text('crashfix.configHint', "The game can't read it (often after a crash or power cut while it was being saved). Moving it aside lets the game make a fresh one with default settings."),
          fix: { kind: 'resetFile', path: 'config/jei/jei-client.toml' }
        }
      ],
      canBisect: true
    })
  },
  async bisect(id: string, action: BisectAction): Promise<BisectState | null> {
    let t = tests.get(id)
    if (action === 'state') return t ? view(t) : null
    if (action === 'stop' || action === 'finish') return void tests.delete(id), delay(null)
    if (action === 'start') {
      t = { suspects: [...Array(ALL).keys()], testing: [], step: 0, done: false, confirmed: true }
      round(t)
      tests.set(id, t)
      return delay(view(t))
    }
    if (!t) throw new Error('No mod test is running')
    if (!t.done) {
      const crashed = action === 'crashed'
      t.suspects = crashed ? t.testing : t.suspects.filter((s) => !t!.testing.includes(s))
      t.step++
      t.confirmed = crashed
      if (!t.suspects.length) t.done = true
      else round(t)
    }
    return delay(view(t))
  }
}
