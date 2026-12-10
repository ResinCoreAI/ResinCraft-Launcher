// Safety Mode's strings for one language: every key of ../../en/safety.ts and the engine's safety.* ones (and
// scan.badFile) from en/engine.ts. Each language file here is spread into its locale (../<code>.ts).
import type { Key, Msg } from '../..'
import type ui from '../../en/safety'

export type SafetyStrings = Record<keyof typeof ui | Extract<Key, `engine.safety.${string}`> | 'engine.scan.badFile', Msg>
