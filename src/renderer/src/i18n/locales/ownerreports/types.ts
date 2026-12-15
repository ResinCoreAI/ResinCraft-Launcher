// Crash reports to an owner and locked files, for one language: every key of ../../en/ownerreports.ts and the engine's
// ownerReports.* and shareLocks.* strings (en/engine.ts). Each language file here is spread into its locale (../<code>.ts).
import type { Key, Msg } from '../..'
import type ui from '../../en/ownerreports'

export type OwnerReportsStrings = Record<keyof typeof ui | Extract<Key, `engine.ownerReports.${string}` | `engine.shareLocks.${string}`>, Msg>
