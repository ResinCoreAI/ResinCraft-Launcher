// FreeMcHosting in the Servers page: every key of ../../en/fmchui.ts. Each language file here is spread into its locale
// (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/fmchui'

export type FmchUiStrings = Record<keyof typeof ui, Msg>
