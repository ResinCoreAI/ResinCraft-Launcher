// The friend-joining strings for one language: every key of ../../en/friendjoin.ts. Each language file here is spread
// into its locale (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/friendjoin'

export type FriendjoinStrings = Record<keyof typeof ui, Msg>
