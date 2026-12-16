// TikTok actions' strings for one language: every key of ../../en/tiktok.ts. Each language file here is spread into
// its locale (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/tiktok'

export type TikTokStrings = Record<keyof typeof ui, Msg>
