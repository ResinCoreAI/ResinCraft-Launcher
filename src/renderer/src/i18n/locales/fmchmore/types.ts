// FreeMcHosting strings that live in ../../en/servers.ts (the Servers page's FMCH server pages, add-ons, jobs and
// settings), translated for the beta that every player can turn on. Each language file here is spread into its
// locale (../<code>.ts). Partial: a key a file lacks falls back to English (servers.* keys do).
import type { Msg } from '../..'
import type servers from '../../en/servers'

type FmchKey = Extract<keyof typeof servers, `servers.fmch.${string}`>
export type FmchMoreStrings = Partial<Record<FmchKey, Msg>>
