// The "Prepare and join" strings for one language: every key of ../../en/joinmods.ts and the engine's joinMods.*
// ones (en/engine.ts). Each language file here is spread into its locale (../<code>.ts).
import type { Key, Msg } from '../..'
import type ui from '../../en/joinmods'

export type JoinmodsStrings = Record<keyof typeof ui | Extract<Key, `engine.joinMods.${string}`>, Msg>
