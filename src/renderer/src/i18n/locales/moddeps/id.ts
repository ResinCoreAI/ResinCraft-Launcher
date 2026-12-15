// Indonesian. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: menambahkan {mods}, yang dibutuhkan mod lain",
  'moddeps.notFound': "{instance}: {who} membutuhkan {dep}, dan tidak ditemukan untuk versi Minecraft dan mod loader ini",
  'engine.autodeps.title': "Menambahkan mod yang dibutuhkan mod lain",
  'engine.autodeps.finding': "Mencari {id} (dibutuhkan oleh {by})",
  'moddeps.alsoUpdated': "{instance}: {mod} juga diperbarui {from} → {to} karena {who} butuh {range}",
  'moddeps.loader.title': "{loader} yang lebih baru diperlukan",
  'moddeps.loader.body': "ResinCraft dapat memperbarui {loader} ke versi terbaru yang diterima mod-mod ini, lalu memasangnya. Versi loader bisa diubah nanti di pengaturan instance.",
  'moddeps.loader.update': "Perbarui {loader} dan pasang",
  'moddeps.loader.done': "{instance}: {loader} diperbarui ke {version}",
  'moddeps.loader.failed': "Tidak bisa memperbarui {loader}: {error}",
  'engine.fit.checking': "Memeriksa versi {name} yang cocok",
  'engine.fit.conflict': "Tidak ditambahkan: {name} butuh {dep} {range}, instance ini punya {dep} {have}, dan tidak ada versi {dep} yang cocok untuk semua mod",
  'engine.fit.needsJava': "{name} butuh Java {want}; Minecraft {mc} berjalan di Java {have}",
  'engine.fit.needsLoader': "{name} butuh {loader} {want}; instance ini punya {have}",
  'engine.fit.noLoader': "Tidak ada versi {loader} untuk Minecraft {mc} yang cukup baru",
  'engine.fit.refused': "Tidak ditambahkan: {who} butuh {name} {range}, dan tidak ada versi {name} untuk versi Minecraft dan loader ini yang masuk rentang itu",
  'engine.fit.updating': "Memperbarui {name} ke {version} untuk {who}"
}
export default dict
