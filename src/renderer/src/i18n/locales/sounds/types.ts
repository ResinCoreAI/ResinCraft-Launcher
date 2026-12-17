// Sounds' strings for one language: every key of ../../en/sounds.ts (Settings → Sounds). Each language file here
// is spread into its locale (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/sounds'

export type SoundsStrings = Record<keyof typeof ui, Msg>
