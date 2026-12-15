// Game libraries' strings for one language: every key of ../../en/gamelib.ts and the engine's gamelib.* strings (and
// storage.isLibrary) from en/engine.ts. Each language file here is spread into its locale (../<code>.ts).
import type { Key, Msg } from '../..'
import type ui from '../../en/gamelib'

export type GameLibStrings = Record<keyof typeof ui | Extract<Key, `engine.gamelib.${string}`> | 'engine.storage.isLibrary', Msg>
