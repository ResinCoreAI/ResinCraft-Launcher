// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "Pilih file yang akan diposting",
  "community.files.pickMany": "Pilih file",
  "community.files.pickManyHint": "Satu file atau lebih, masing-masing paling besar {max}. Versi, versi Minecraft, dan loader dibaca dari file.",
  "community.files.reading": "Membaca file…",
  "community.files.remove": "Hapus file ini",
  "community.files.note.plugin": "Ini tampak seperti plugin server (plugin.yml), bukan mod. Pemain tidak bisa menambahkannya ke instance.",
  "community.files.note.noInfo": "Tidak ada info versi di file ini. Isi sendiri.",
  "community.files.note.anyVersion": "File ini bilang bisa jalan di semua versi Minecraft. Pilih yang sudah kamu tes.",
  "community.files.note.trimmed": "File ini mencakup lebih dari {max} versi Minecraft, jadi {max} versi terbaru yang dipilih.",
  "community.files.mcAdd": "Tambah versi",
  "community.files.mcSearch": "Cari versi",
  "community.files.mcDone": "Selesai",
  "community.files.mcClear": "Kosongkan",
  "community.files.mcLine": "Semua {line}",
  "community.files.mcNone": "Belum ada yang dipilih",
  "community.files.mcRemove": "Hapus {version}",
  "community.files.sendMany": {"one": "Posting {count} file", "other": "Posting {count} file"},
  "community.files.addedMany": {"one": "{count} file ditambahkan", "other": "{count} file ditambahkan"},
  "community.files.tooMany": "Paling banyak {max} file sekaligus",
  "community.files.needs": "Setiap file perlu versi, versi Minecraft, dan loader",
  "community.files.sameVersion": "File dengan versi yang sama ditampilkan bersama.",
}

export default dict
