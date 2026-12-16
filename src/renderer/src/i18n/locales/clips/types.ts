// Clips' strings for one language: every key of ../../en/clips.ts and the engine's clips.* ones
// (en/engine.ts). Each language file here is spread into its locale
// (../<code>.ts).
import type { Key, Msg } from '../..'
import type ui from '../../en/clips'

export type ClipsStrings = Record<keyof typeof ui | Extract<Key, `engine.clips.${string}`>, Msg>
