// Share links' strings for one language: every key of ../../en/sharelinks.ts. Each language file here is spread
// into its locale (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/sharelinks'

export type ShareLinksStrings = Record<keyof typeof ui, Msg>
