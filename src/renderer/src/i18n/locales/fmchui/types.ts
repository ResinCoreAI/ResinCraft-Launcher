// FreeMcHosting in the Servers page: every key of ../../en/fmchui.ts. Each language file here is spread into its locale
// (../<code>.ts). Partial: a key a file lacks falls back to English (every key here is servers.*, see NewKey).
import type { Msg } from '../..'
import type ui from '../../en/fmchui'

export type FmchUiStrings = Partial<Record<keyof typeof ui, Msg>>
