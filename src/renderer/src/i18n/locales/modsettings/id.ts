// Indonesian. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': 'Pengaturan mod',
  'modSettings.modsTab': 'Mod',
  'modSettings.loading': 'Mencari file konfigurasi…',
  'modSettings.search': 'Cari mod',
  'modSettings.searchSettings': 'Cari pengaturan',
  'modSettings.files': { other: '{count} file' },
  'modSettings.off': 'Nonaktif',
  'modSettings.other': 'File konfigurasi lainnya',
  'modSettings.noMods': 'Tidak ada mod yang cocok dengan “{query}”.',
  'modSettings.none.title': 'Belum ada file konfigurasi',
  'modSettings.none.body': 'Mod membuat file konfigurasinya saat game pertama kali dijalankan dengan mod tersebut. Mainkan sekali, lalu kembali ke sini.',
  'modSettings.pick': 'Pilih mod untuk melihat pengaturannya.',

  'modSettings.appliesNow': 'Langsung berlaku',
  'modSettings.appliesNow.hint': 'Mod ini memuat ulang pengaturannya selagi game berjalan, jadi perubahan langsung berlaku begitu Anda menyimpan.',
  'modSettings.appliesRestart': 'Berlaku setelah mulai ulang',
  'modSettings.appliesRestart.hint': 'Game membaca pengaturan ini saat dimulai. Simpan, lalu mulai ulang game untuk menggunakannya.',
  'modSettings.restart': 'Mulai ulang game',
  'modSettings.restart.hint': 'Menyimpan perubahan Anda, lalu memulai ulang game dan membawa Anda kembali ke dunia atau server Anda.',

  'modSettings.view.form': 'Pengaturan',
  'modSettings.view.raw': 'Teks mentah',
  'modSettings.file': 'File konfigurasi',
  'modSettings.revert': 'Urungkan perubahan',
  'modSettings.saved': '{name} disimpan',
  'modSettings.savedRestart': '{name} disimpan. Perubahan berlaku saat game dimulai ulang.',
  'modSettings.general': 'Umum',
  'modSettings.noForm': 'File ini tidak punya pengaturan yang bisa ditampilkan formulir. Edit sebagai teks mentah.',
  'modSettings.parseError': 'File ini tidak dapat dibaca sebagai {format}, jadi dibuka sebagai teks mentah: {error}',
  'modSettings.rawOnly': 'Edit sebagai teks mentah',
  'modSettings.noMatch': 'Tidak ada pengaturan yang cocok dengan “{query}”.',
  'modSettings.list.add': 'Tambah',
  'modSettings.list.remove': 'Hapus {item}',
  'modSettings.list.empty': 'Daftar ini kosong.',
  'modSettings.number.invalid': 'Masukkan angka',
  'modSettings.number.range': 'Dari {min} sampai {max}',
  'modSettings.number.min': 'Minimal {min}',
  'modSettings.number.max': 'Maksimal {max}',

  'modSettings.disk.changed': 'File ini berubah di disk saat Anda mengeditnya (mungkin game menyimpannya).',
  'modSettings.disk.reload': 'Muat versi baru',
  'modSettings.disk.keep': 'Pertahankan perubahan saya',
  'modSettings.disk.reloaded': '{name} berubah di disk dan sudah dimuat ulang.',
  'modSettings.tooLarge': 'File ini terlalu besar untuk diedit di sini ({size}). Buka di tab File saja.',
  'modSettings.binary': 'File ini bukan teks, jadi tidak dapat diedit di sini.',
  'modSettings.missing': 'File ini sudah tidak ada. Mungkin mod-nya memindahkan atau menghapusnya.'
}

export default dict
