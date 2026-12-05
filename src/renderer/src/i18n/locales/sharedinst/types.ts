// Shared instances' strings for one language: every key of ../../en/sharedinst.ts and the engine's sharedInst.* ones
// (en/engine.ts). Each language file here is spread into its locale (../<code>.ts).
import type { Key, Msg } from '../..'
import type ui from '../../en/sharedinst'

export type SharedInstStrings = Record<keyof typeof ui | Extract<Key, `engine.sharedInst.${string}`>, Msg>
