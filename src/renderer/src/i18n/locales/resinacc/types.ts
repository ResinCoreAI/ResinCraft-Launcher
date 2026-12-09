// Resin Accounts' strings for one language: every key of ../../en/resinacc.ts and the engine's resinAcc.* ones
// (en/engine.ts). Each language file here is spread into its locale (../<code>.ts).
import type { Key, Msg } from '../..'
import type ui from '../../en/resinacc'

export type ResinAccStrings = Record<keyof typeof ui | Extract<Key, `engine.resinAcc.${string}`>, Msg>
