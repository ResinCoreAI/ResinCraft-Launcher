// Streaming's strings for one language: every key of ../../en/streaming.ts. Each language file here is spread into its
// locale (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/streaming'

export type StreamingStrings = Record<keyof typeof ui, Msg>
