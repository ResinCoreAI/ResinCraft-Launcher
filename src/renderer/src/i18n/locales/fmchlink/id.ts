// Indonesian. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "FreeMcHosting belum tersedia di ResinCraft Relay.",
  "servers.fmch.signInRelay": "Masuk dengan akun Microsoft atau Akun Resin di Akun untuk memakai FreeMcHosting.",
  "servers.fmch.linkWaiting": "Setujui penautan di halaman FreeMcHosting di browsermu. Jendela ini akan diperbarui sendiri setelah selesai.",
  "servers.fmch.error.pending": "Menunggu kamu menyetujui penautan di FreeMcHosting.",
  "servers.fmch.error.linkExpired": "Penautan terlalu lama atau sudah kedaluwarsa. Tutup ini lalu coba lagi.",
  "servers.fmch.error.linkCancelled": "Penautan dibatalkan di FreeMcHosting.",
  "servers.fmch.error.unavailable": "FreeMcHosting belum tersedia di ResinCraft Relay.",
  "servers.fmch.error.needsAccount": "Masuk dengan akun Microsoft atau Akun Resin untuk memakai FreeMcHosting.",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "Pemain menautkan akun FreeMcHosting mereka di launcher dan mengendalikan server FreeMcHosting lewat relay, yang menyimpan token FreeMcHosting mereka dan kunci mitra.",
  "servers.admin.fmch.notSetUp": "Penautan nonaktif: isi {keys} di [fmch] pada relay.toml.",
  "servers.admin.fmch.noPartner": "Membuat akun untuk pemain Microsoft nonaktif sampai [fmch] api_key dan api_base diisi.",
  "servers.admin.fmch.callback": "FreeMcHosting mengembalikan browser pemain ke {url}.",
  "servers.admin.fmch.linked": "Akun tertaut",
  "servers.admin.fmch.calls": "Panggilan ke FreeMcHosting hari ini (UTC)",
  "servers.admin.fmch.errors": "Error terbaru",
  "servers.admin.fmch.players": "Pemain tertaut",
  "servers.admin.fmch.col.fmch": "Akun FMCH",
  "servers.admin.fmch.col.linked": "Ditautkan",
  "servers.admin.fmch.col.last": "Terakhir dipakai",
  "servers.admin.fmch.unlink": "Lepas tautan",
  "servers.admin.fmch.unlinkTitle": "Lepas tautan {name}?",
  "servers.admin.fmch.unlinkBody": "Akun FreeMcHosting {account} miliknya dilepas: relay mencabut dan melupakan tokennya. Ia bisa menautkannya lagi di launcher.",
  "servers.admin.fmch.unlinked": "Tautan {name} dilepas",
  "servers.admin.fmch.empty": "Belum ada yang menautkan FreeMcHosting.",
  "servers.admin.fmch.noErrors": "Tidak ada error.",
}
export default dict
