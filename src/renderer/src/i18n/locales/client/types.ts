// ResinCraft Client strings for one language: every key of ../../en/client.ts. Each language file
// here is spread into its locale (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/client'

export type ClientStrings = Record<keyof typeof ui, Msg>
