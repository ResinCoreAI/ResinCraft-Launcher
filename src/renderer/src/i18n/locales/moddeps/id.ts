// Indonesian. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: menambahkan {mods}, yang dibutuhkan mod lain",
  'moddeps.notFound': "{instance}: {who} membutuhkan {dep}, dan tidak ditemukan untuk versi Minecraft dan mod loader ini",
  'engine.autodeps.title': "Menambahkan mod yang dibutuhkan mod lain",
  'engine.autodeps.finding': "Mencari {id} (dibutuhkan oleh {by})"
}
export default dict
