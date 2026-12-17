// FreeMcHosting through the relay: every key of ../../en/fmchlink.ts. Each language file here is spread into its locale
// (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/fmchlink'

export type FmchLinkStrings = Record<keyof typeof ui, Msg>
