// The sticker strings for one language: every key of ../../en/stickers.ts. Each language file here is spread into its
// locale (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/stickers'

export type StickersStrings = Record<keyof typeof ui, Msg>
