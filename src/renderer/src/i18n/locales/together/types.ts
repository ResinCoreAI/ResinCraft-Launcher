// Wake on join and Host this instance strings for one language: every key of ../../en/together.ts. Each language file
// here is spread into its locale (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/together'

export type TogetherStrings = Record<keyof typeof ui, Msg>
