// The crash fixer's strings for one language: every key of ../../en/crashfix.ts and the engine's crashfix.* ones
// (en/engine.ts). Each language file here is spread into its locale (../<code>.ts).
import type { Key, Msg } from '../..'
import type ui from '../../en/crashfix'

export type CrashfixStrings = Record<keyof typeof ui | Extract<Key, `engine.crashfix.${string}`>, Msg>
