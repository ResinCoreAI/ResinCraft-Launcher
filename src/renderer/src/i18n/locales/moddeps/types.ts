// The required-mods strings for one language: every key of ../../en/moddeps.ts and the engine's autodeps.* and fit.*
// ones (en/engine.ts). Each language file here is spread into its locale (../<code>.ts).
import type { Key, Msg } from '../..'
import type ui from '../../en/moddeps'

export type ModdepsStrings = Record<keyof typeof ui | Extract<Key, `engine.autodeps.${string}` | `engine.fit.${string}`>, Msg>
