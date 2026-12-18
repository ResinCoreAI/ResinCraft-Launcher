// The console-login strings for one language: every key of ../../en/consolelogins.ts. Each language file here is
// spread into its locale (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/consolelogins'

export type ConsoleloginsStrings = Record<keyof typeof ui, Msg>
