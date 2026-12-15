// Server pages' strings for one language: every key of ../../en/sharepage.ts and the engine's sharePage.* strings
// (en/engine.ts). Each language file here is spread into its locale (../<code>.ts).
import type { Key, Msg } from '../..'
import type ui from '../../en/sharepage'

export type SharePageStrings = Record<keyof typeof ui | Extract<Key, `engine.sharePage.${string}`>, Msg>
