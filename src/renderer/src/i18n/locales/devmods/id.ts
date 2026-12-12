// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Mod Dev ({count})",
  "servers.admin.dev.mods.lead": "Jar terbaru dari mod kami sendiri, diunggah dengan release-dev-mod.bat. Developer dan admin launcher mendapat masing-masing sebagai versi mod tersebut, bahkan sebelum ada di GitHub. Versi baru menggantikan yang lama.",
  "servers.admin.dev.mods.none": "Belum ada mod Dev.",
  "servers.admin.dev.mods.files": {"one": "{count} file", "other": "{count} file"},
  "servers.admin.dev.mods.partly": "{ready} dari {count} file terunggah",
  "servers.admin.dev.mods.remove": "Hapus",
  "servers.admin.dev.mods.removeTitle": "Hapus mod Dev",
  "servers.admin.dev.mods.removeConfirm": "Hapus build Dev {name} {version}? Pemain tetap menyimpan yang sudah mereka pasang.",
  "servers.admin.dev.mods.removed": "{name} dihapus",
}

export default dict
