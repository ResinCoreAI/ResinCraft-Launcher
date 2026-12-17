// Indonesian. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': 'Bangunkan saat masuk',
  'together.wake.hint':
    'Selama server tidur, pemain yang masuk lewat {address} akan menyalakannya. Pemain yang masuk dari ResinCraft langsung masuk begitu server siap; yang lain diminta masuk lagi sekitar semenit kemudian. Setiap kali menyala, kredit FreeMcHosting-mu terpakai.',
  'together.wake.credits': 'Kamu punya {credits} kredit.',
  'together.wake.off': 'Mati',
  'together.wake.friends': 'Teman dan whitelist',
  'together.wake.anyone': 'Siapa saja',
  'together.wake.set.off': 'Sekarang tidak ada yang bisa membangunkan {address} dengan masuk',
  'together.wake.set.friends': 'Sekarang temanmu dan pemain di whitelist bisa membangunkan {address} dengan masuk',
  'together.wake.set.anyone': 'Sekarang siapa saja bisa membangunkan {address} dengan masuk',

  'together.host.button': 'Jadi host',
  'together.host.buttonHint': 'Jadikan instance ini server, di PC ini atau di FreeMcHosting',
  'together.host.create': 'Buat dan unggah',
  'together.host.fmchHint':
    'Mod dan konfigurasi {name} diunggah setelah server dibuat. Mod yang hanya jalan di jendela game tidak ikut.',
  'together.host.fmchNo':
    'FreeMcHosting hanya bisa menjalankan server vanilla dan Fabric yang dibuat dari instance. Jadikan {name} server di PC ini saja.',
  'together.host.onPc': 'Di PC ini',
  'together.host.uploaded': 'File sudah ada di {name}',
  'together.host.failed': 'Gagal mengunggah file ke {name}: {error}',
  'together.host.ready': '{name} sudah siap',
  'together.host.openServer': 'Buka server',
  'together.host.sendTitle': 'Kirim instance ke teman',
  'together.host.sendHint':
    'Kirim lewat chat: instance masuk ke Pustaka mereka dengan mod yang sama, jadi mereka bisa langsung bergabung.',
  'together.host.send': 'Kirim {name}',
  'together.host.addressTitle': 'Beri mereka alamatnya',
  'together.host.addressFmch':
    'Pilih alamat ResinCraft di halaman server. Teman masuk dengan alamat itu, dan masuk ke sana menyalakan server saat sedang tidur.',
  'together.host.addressPc': 'Nyalakan server: halamannya menampilkan alamat yang dipakai teman untuk masuk.',
  'together.sync.from': 'Dibuat dari',
  'together.sync.hint':
    'Sinkronkan mengunggah ulang mod dan konfigurasi instance, dan membuang mod yang sudah tidak ada di sana. Mulai ulang server untuk memakainya.',
  'together.sync.button': 'Sinkronkan',
  'together.sync.done': '{name} sudah sinkron dengan instance-nya',
  'together.host.droppedHint': 'Mod ini hanya jalan di jendela game. Teman tetap mendapatkannya di instance yang kamu kirim.',

  'engine.fmch.wake.title': 'Menyalakan {address}',
  'engine.fmch.wake.knocking': 'Meminta server menyala…',
  'engine.fmch.wake.starting': 'Server sedang menyala… {secs} dtk',
  'engine.fmch.wake.said': 'Server tidak menyala: {reason}',
  'engine.fmch.host.title': 'Menjadikan {name} server di FreeMcHosting',
  'engine.fmch.host.building': 'Menyiapkan file server…',
  'engine.fmch.software.title': 'Mengganti {name} ke {software} {version}',
  'engine.fmch.software.getting': 'Mengambil {software} {version}…',
  'engine.fmch.software.stopping': 'Mematikan server…',
  'engine.fmch.software.starting': 'Menyalakan server…',
  'engine.fmch.software.unsupported': 'Launcher tidak bisa memasang {software} di server FreeMcHosting.',
  'engine.fmch.host.uploading': 'Mengunggah {file}',
  'engine.fmch.host.tooBig': '{file} terlalu besar untuk diunggah ke FreeMcHosting.',
  'engine.fmch.host.unsupported':
    'FreeMcHosting hanya bisa menjalankan server vanilla dan Fabric yang dibuat dari instance. Jadikan instance {loader} ini server di PC ini saja.',
  'engine.fmch.wake.notStarted':
    'Server tidak menyala. Mungkin pemiliknya tidak mengizinkanmu membangunkannya, atau kredit FreeMcHosting-nya habis.'
}

export default dict
