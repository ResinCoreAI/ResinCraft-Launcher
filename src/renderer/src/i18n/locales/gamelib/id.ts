// Indonesian. Game libraries: keys and {placeholders} match ../../en/gamelib.ts and the engine's gamelib.* strings.
import type { GameLibStrings } from './types'

const dict: GameLibStrings = {
  'gamelib.title': "Pustaka game",
  'gamelib.lead':
    "Simpan instalasi di lebih dari satu drive. Setiap pustaka game menyimpan instalasi utuh (dunia, mod, konfigurasi); file bersama Minecraft tetap di pustaka utama. Anda memilih pustaka game saat menambahkan instalasi.",
  'gamelib.main': "Pustaka utama",
  'gamelib.onDrive': "{label} ({drive})",
  'gamelib.onDriveNoLabel': "Drive {drive}",
  'gamelib.number': "#{n}",
  'gamelib.default': "Bawaan",
  'gamelib.notConnected': "Disk tidak terhubung",
  'gamelib.missingHint': {
    other: "Ada {count} instalasi di disk ini. Colokkan disk untuk memainkannya; semuanya kembali seperti semula."
  },
  'gamelib.space': "{free} kosong dari {total}",
  'gamelib.instances': { other: "{count} instalasi" },
  'gamelib.uses': "instalasi memakai {size}",
  'gamelib.free': "{free} kosong",
  'gamelib.makeDefault': "Jadikan bawaan",
  'gamelib.defaultSet': "Mulai sekarang instalasi baru masuk ke {name}",
  'gamelib.add': "Tambah pustaka game…",
  'gamelib.addHint': "Tambahkan folder di drive lain untuk menyimpan lebih banyak instalasi di sana.",
  'gamelib.added': "{path} sekarang menjadi pustaka game",
  'gamelib.addTitle': "Tambah pustaka game",
  'gamelib.addSubtitle': 'Pilih drive atau folder mana pun. Instalasi yang Anda taruh di sana disimpan di folder "instances" miliknya.',
  'gamelib.addConfirm': "Tambah pustaka",
  'gamelib.addOk': "Bisa dipakai: ada {free} kosong di sana.",
  'gamelib.existing': {
    other: "Di sana sudah ada {count} instalasi ResinCraft: semuanya muncul di Pustaka Anda setelah ditambahkan."
  },
  'gamelib.noOtherDrives': "Setiap drive sudah punya pustaka game. Ketik folder untuk menambahkan yang lain.",
  'gamelib.pickTitle': "Pilih folder untuk pustaka game",
  'gamelib.remove': "Hapus pustaka",
  'gamelib.removed': "{path} bukan lagi pustaka game",
  'gamelib.removeTitle': "Hapus {name}?",
  'gamelib.removeHint': "ResinCraft berhenti memakai {path} untuk instalasi. Tidak ada isi folder yang dihapus.",
  'gamelib.removeStuck': {
    other: "Masih ada {count} instalasi di sini. Pindahkan dulu ke pustaka game lain (Instalasi → Pengaturan → Pindahkan ke pustaka game lain), lalu hapus pustaka ini."
  },
  'gamelib.forget': "Lupakan pustaka",
  'gamelib.forgetHint': {
    other: "Disknya tidak terhubung, dan pustaka ini berisi {count} instalasi. Melupakan pustaka menyembunyikannya di sini; file-filenya tetap di disk di {path}, dan menambahkan folder itu lagi nanti akan memunculkannya kembali."
  },
  'gamelib.installTo': "Instal ke",
  'gamelib.tooSmall': "Ini butuh sekitar {need}, tetapi drive itu hanya punya {free} kosong.",
  'gamelib.choose.title': "Mau diinstal di mana?",
  'gamelib.choose.titleNamed': "Di mana {name} mau diinstal?",
  'gamelib.choose.estimate': "Butuh sekitar {size}.",
  'gamelib.choose.install': "Instal di sini",
  'gamelib.section': "Pustaka game",
  'gamelib.move.button': "Pindahkan ke pustaka game lain…",
  'gamelib.move.closeFirst': "Tutup game untuk memindahkannya.",
  'gamelib.move.title': "Pindahkan {name}",
  'gamelib.move.subtitle':
    "Instalasi disalin dan diperiksa dulu, lalu salinan lamanya dihapus. Jika Anda membatalkan, atau ada yang gagal, instalasi tetap di tempatnya sekarang.",
  'gamelib.move.confirm': "Pindahkan",
  'gamelib.move.done': "{name} sekarang ada di {library}",
  'gamelib.card.diskMissing': "Disk tidak terhubung",
  'gamelib.card.diskMissingToast': "{name} ada di disk yang tidak terhubung ({path}). Colokkan disk untuk bermain.",

  'engine.gamelib.already': "{path} sudah menjadi pustaka game.",
  'engine.gamelib.alreadyThere': "{name} sudah ada di pustaka game itu.",
  'engine.gamelib.diskFull': "Drive pustaka itu penuh. Instalasi tetap di tempat semula.",
  'engine.gamelib.inTheWay': "{path} sudah ada. Pindahkan atau ganti namanya dulu.",
  'engine.gamelib.isHome': "Itu folder milik launcher. Pilih folder di drive lain.",
  'engine.gamelib.isMain': "Itu sudah menjadi pustaka utama Anda.",
  'engine.gamelib.libNotConnected': "Disk {path} tidak terhubung. Colokkan, atau pilih pustaka game lain.",
  'engine.gamelib.mainStays': "Pustaka utama tidak bisa dihapus. Ubah saja tempat penyimpanannya.",
  'engine.gamelib.moveFailed': "Instalasi tidak dapat dipindahkan ({reason}). Instalasi tetap di tempat semula.",
  'engine.gamelib.moving': "Instalasi ini sedang dipindahkan ke pustaka game lain. Tunggu hingga selesai.",
  'engine.gamelib.nested': "Folder itu berada di dalam pustaka game lain, atau berisi pustaka game ({path}). Pilih folder tersendiri.",
  'engine.gamelib.nestedMain': "Folder itu berada di dalam pustaka utama Anda ({path}), atau berisi pustaka utama. Pilih folder tersendiri.",
  'engine.gamelib.noRecycleBin': "{name} ada di disk eksternal, yang tidak punya Recycle Bin: menghapusnya di sana tidak bisa dibatalkan. Pindahkan dulu ke pustaka game lain, atau hapus foldernya sendiri.",
  'engine.gamelib.noSpace': "Pemindahan membutuhkan {need}, tetapi drive itu hanya punya {free} kosong.",
  'engine.gamelib.notConnected': "{name} ada di disk yang tidak terhubung ({path}). Colokkan disk untuk bermain.",
  'engine.gamelib.notEmpty': "{path} masih berisi {count} instalasi. Pindahkan dulu ke pustaka game lain.",
  'engine.gamelib.serversLeft': "{path} masih punya {count} server. Hapus dulu.",
  'engine.gamelib.notEmptyMissing': "{path} berisi {count} instalasi, dan disknya tidak terhubung. Colokkan untuk memindahkannya, atau lupakan pustaka ini.",
  'engine.gamelib.oneAtATime': "Instalasi lain sedang dipindahkan. Tunggu hingga selesai.",
  'engine.gamelib.running': "Tutup {name} dulu: masih berjalan.",
  'engine.gamelib.task': "Memindahkan {name} ke {path}",
  'engine.gamelib.unknown': "Pustaka game itu sudah tidak ada di Pengaturan → Penyimpanan.",
  'engine.gamelib.verifyFailed': "{path} tidak tersalin dengan benar. Instalasi tetap di tempat semula.",
  'engine.storage.isLibrary': "{path} adalah salah satu pustaka game Anda. Pilih folder di luarnya."
}

export default dict
