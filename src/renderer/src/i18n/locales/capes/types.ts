// Custom capes' strings for one language: every key of ../../en/capes.ts. Each language file here is spread into its
// locale (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/capes'

export type CapesStrings = Record<keyof typeof ui, Msg>
