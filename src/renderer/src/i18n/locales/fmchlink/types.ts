// FreeMcHosting through the relay: every key of ../../en/fmchlink.ts. Each language file here is spread into its locale
// (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/fmchlink'

/** Find servers (relay 2.1.9): English until translated (t() falls back to ../../en/fmchlink.ts). */
type Untranslated = Extract<keyof typeof ui, `servers.fmch.listing.${string}`>
export type FmchLinkStrings = Record<Exclude<keyof typeof ui, Untranslated>, Msg> & Partial<Record<Untranslated, Msg>>
