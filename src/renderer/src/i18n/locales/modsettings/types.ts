// Mod settings' strings for one language: every key of ../../en/modsettings.ts. Each language file here is spread
// into its locale (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/modsettings'

export type ModSettingsStrings = Record<keyof typeof ui, Msg>
