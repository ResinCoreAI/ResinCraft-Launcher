// Dev mods on the Admin page: every key of ../../en/devmods.ts. Each language file here is spread into its locale
// (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/devmods'

export type DevModsStrings = Record<keyof typeof ui, Msg>
