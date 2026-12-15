// A FreeMcHosting server's tools: every key of ../../en/fmchtools.ts. Each language file here is spread into its locale
// (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/fmchtools'

export type FmchToolsStrings = Record<keyof typeof ui, Msg>
