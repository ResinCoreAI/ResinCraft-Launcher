// Posting several files at once: every key of ../../en/commfiles.ts. Each language file here is spread into its locale
// (../<code>.ts).
import type { Msg } from '../..'
import type ui from '../../en/commfiles'

export type CommFilesStrings = Record<keyof typeof ui, Msg>
