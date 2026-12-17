# ResinCraft Launcher: fitur

Launcher Minecraft yang modern dan ramah buatan **Puirkle**, untuk Windows, macOS, dan Linux. Tanpa telemetri, dan tidak perlu akun ResinCraft.

> NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

Versi dalam tanda kurung adalah versi saat fitur itu hadir. Yang terbaru adalah 2.2.0. Fitur bertanda **beta** sudah berfungsi, tetapi cara kerjanya masih bisa berubah.

## Bermain

- **Main (0.1.0):** sekali klik. **Main kali ini sebagai** akun lain, atau jalankan instalasi yang sama dua kali dengan dua akun (1.0.5). Game lebih cepat dimulai, karena sesi masuk Anda terus diperbarui di latar belakang (2.1.0).
- **Instalasi (0.1.0):** instalasi terpisah untuk setiap versi atau modpack, masing-masing dengan mod, dunia, Java, memori, dan argumen JVM sendiri.
- **Pemuat mod (0.1.0):** Fabric, Quilt, Forge, dan NeoForge, dengan pemilih versi loader. Forge klasik untuk 1.7.10 sampai 1.12.2 (1.1.2), Forge sampai Minecraft 1.2.5 dan LiteLoader (1.2.0). OptiFine (1.0.1) dan jar mod (1.2.0) juga bisa. **Legacy Fabric dan Ornithe (2.2.0)** untuk 1.8.9 dan versi lama lainnya.
- **Semua versi Minecraft (0.1.0):** setiap rilis dan snapshot, sampai ke versi alpha klasik.
- **Mod langsung, beta (2.2.0):** tambah, hapus, atau perbarui mod saat game berjalan, bahkan di dalam dunia yang sedang terbuka (Fabric, Quilt, NeoForge, dan Forge 1.19 atau lebih baru). **Terapkan mod dan gabung lagi (2.2.0):** untuk perubahan yang perlu mulai ulang, sebuah kartu memulai ulang game dan langsung membawa Anda kembali ke server atau dunia yang sama.
- **Toko mod di dalam game (2.2.0):** jelajahi dan tambahkan mod langsung di atas game yang sedang berjalan (Windows).
- **Pengaturan mod di satu tempat (2.2.0):** ubah pengaturan mod Anda di halaman instalasi, atau di atas game, dengan sakelar dan kolom isian, bukan file konfigurasi. Setiap perubahan memberi tahu apakah langsung berlaku atau setelah mulai ulang.
- **Resin Boost (2.2.0):** sekali klik menambahkan kumpulan mod yang sudah diuji untuk performa, tampilan, fitur tambahan, PvP, atau SkyBlock. Mod yang tidak cocok dengan versi atau loader Anda, atau yang akan bentrok dengan mod yang sudah ada, tidak dimasukkan.
- **Memori otomatis (2.2.0):** setiap instalasi mendapat memori sesuai kebutuhan mod-nya dan PC Anda, dengan pengaturan lebih ringan di PC kelas bawah.
- **Perbaikan crash (1.2.7):** saat Minecraft crash, ResinCraft membaca laporan crash dan log. Ia menjelaskan masalahnya dengan bahasa sederhana dan menawarkan perbaikan sekali klik. Perbaikannya: memasang mod yang kurang, mematikan mod yang menyebabkan crash, memilih Java yang tepat, memberi game lebih banyak memori. Sejak 2.2.0 ia menemukan lebih banyak penyebab, bisa membatalkan perbaikannya, dan bisa menguji mod Anda untuk menemukan mod yang membuat crash. **Layar crash** muncul alih-alih jendela hitam (2.1.0).
- **Main bersama teman lewat kode undangan (1.5.0):** buka dunia ke LAN dan ResinCraft memberi Anda kode untuk dibagikan. Teman bergabung dari **Gabung cepat** tanpa server atau mod. Koneksinya terenkripsi, dan tersambung langsung jika router Anda mengizinkan, jika tidak lewat ResinCraft Relay. Pemain offline bisa diizinkan masuk (Minecraft 26.1 atau lebih baru). Sejak 2.2.0 enkripsinya pasca-kuantum, dan pemain yang bergabung ke dunia mode offline tetap memakai skin mereka.
- **Gabung cepat (1.1.0):** server terakhir Anda, dan dunia pemain tunggal (1.2.3), sekali klik untuk langsung masuk.
- **Dunia Pertamaku (2.1.0):** pemasangan pertama sudah dilengkapi instalasi yang siap dimainkan.
- **Cadangan dunia otomatis (1.4.0):** selama game atau server berjalan, dunianya dicadangkan setiap 30 menit, dan 3 cadangan terbaru per dunia disimpan (Pengaturan → Cadangan otomatis).
- **Pulihkan cadangan (1.4.0):** kembalikan dunia dari cadangan mana pun, buatan Anda sendiri atau otomatis, atau kembalikan sebagai salinan. Dunia yang digantikan dipindahkan ke Recycle Bin.
- **Sinkronkan pengaturan game (2.1.0):** samakan tombol, pengaturan video, dan suara di semua instalasi Anda, dalam grup yang Anda pilih (2.1.1).
- **Multi-core sekali klik (1.5.0):** **Performa multi-core → Siapkan** pada instalasi atau server memasang mod yang cocok dengan loader dan versi Minecraft-nya, dan melewati apa pun yang akan bentrok. **Urungkan** memindahkannya ke Recycle Bin.
- **ZGC (1.5.0):** lebih sedikit patah-patah, dengan Java 21 atau lebih baru dan RAM 4 GB atau lebih. Untuk semua instalasi di Pengaturan, atau untuk satu instalasi di **Flag Java**.
- **RTX Remix (1.6.0):** pencahayaan path tracing di Windows dengan kartu grafis RTX, dengan memori 6 sampai 8 GB yang diatur otomatis untuknya (2.2.0).
- **Horizon (1.5.0):** instalasi dan server Horizon mengikuti build nightly terbaru atau tetap di satu build. Mod native dibangun sekali dan berbagi file dengan build dasar, jadi satu build hanya butuh beberapa detik dan beberapa ratus MB, bukan gigabyte.
- **Java (0.1.0):** menemukan Java yang terpasang dan mengunduh Eclipse Temurin jika tidak ada yang cocok. Setiap game mendapat Java yang persis dibutuhkan versinya (1.6.1).
- **Flag Java racikan (1.2.7):** game dimulai dengan flag G1GC racikan ResinCraft agar frame lebih mulus (Pengaturan → Java, atau per instalasi).
- **Ganti versi dan loader (1.2.7):** ganti versi Minecraft atau pemuat mod sebuah instalasi dari tab Pengaturan-nya, seperti di Prism. Label versi di halaman instalasi juga membukanya.
- **Dunia (0.1.0):** ganti nama dunia, cadangkan, impor dunia dari file zip. Mainkan dunia secara langsung (1.2.0). **Pindahkan atau salin dunia ke instalasi lain (1.5.0).**
- **Instal ulang (1.3.0):** unduh lagi file game sebuah instalasi, atau kembalikan file modpack seperti aslinya di paket. Dari menu instalasi atau **Pengaturan → Perbaiki**. Dunia tetap aman.
- **Discord Rich Presence (1.2.3):** nama paket, versi, waktu bermain, pemain tunggal atau server. Tombol untuk teman (1.2.6): **View modpack** (lihat modpack) dan **Get ResinCraft** (dapatkan ResinCraft). Sejak 2.2.0 menampilkan logo ResinCraft dan nama dunia, serta terhitung sebagai bermain Minecraft.
- **Tampilan RAM (1.2.1):** berapa banyak memori yang dipakai launcher, tiap game, dan tiap server (bisa juga ditampilkan di Beranda).

## Konten dan Jelajahi

- **Situs (0.1.0):** mod, modpack, paket sumber daya, dan shader dari Modrinth, CurseForge, FTB, ATLauncher, Technic, dan rilis GitHub (0.3.1), disaring sesuai versi dan loader instalasi. Plugin berbayar dari BuiltByBit dan situs lain (1.6.0). Sejak 2.2.0 Jelajahi menampilkan hasil tiap situs begitu situs itu menjawab.
- **Pemasangan pintar (0.3.0):** pilih versi mana saja, pasang beberapa sekaligus, dependensi wajib ditambahkan otomatis, dan mod yang sama dari dua situs akan terdeteksi. Sejak 2.2.0, ResinCraft memilih versi yang cocok dengan loader dan mod Anda yang lain, ikut memasang mod yang dibutuhkan, tidak memasukkan mod untuk loader lain, dan menawarkan pembaruan Fabric Loader saat sebuah mod membutuhkannya. Centang beberapa mod, paket, atau shader dan tambahkan sekaligus.
- **Modpack lebih cepat (2.2.0):** modpack dipasang dan diperbarui lebih cepat.
- **Pembaruan (0.1.0):** periksa dan terapkan pembaruan (satu atau semua); pembaruan modpack dan ganti versi (1.1.0). **Perbarui semua** mengunduh hingga empat sekaligus (1.4.1).
- **Peta (1.5.0):** Jelajahi punya jenis **Dunia**: unduh peta langsung ke sebuah instalasi. Registri mod milik Horizon juga ada di Jelajahi.
- **Filter lainnya (2.1.0):** saring seperti di Modrinth dan CurseForge, di panel **Filter lainnya**.
- **Halaman modpack (1.2.0)** dengan deskripsi, galeri, versi, catatan perubahan, dan **daftar mod di dalam paket (1.2.5)**.
- **Terbitkan proyek Anda sendiri (2.1.0):** **Jelajahi → Proyek saya** menerbitkan mod, modpack, paket sumber daya, dan shader Anda di ResinCraft, tempat semua pemain bisa menemukannya. Unggah beberapa file sekaligus, dengan versi dan loader dibaca dari tiap file (2.2.0). Tab **ResinCraft** menampilkan mod buatan ResinCraft sendiri (2.2.0).
- **Plugin server di ResinCraft (2.2.0):** terbitkan plugin Paper, Spigot, Bukkit, Purpur, Folia, Velocity, BungeeCord, dan Waterfall, dengan versi dan platformnya dibaca dari plugin itu. Jelajahi punya jenis **Plugin** dengan filter platform, dan **Pasang** menanyakan server mana yang akan mendapatkannya.
- **Cari server (1.4.0):** Jelajahi → **Server** menampilkan server yang di-host dengan ResinCraft dan server yang ditambahkan pemain. Cari dan saring menurut kategori, wilayah, bahasa, modpack, serta dukungan Bedrock atau profil offline; beri suka dan laporkan. Setiap entri menampilkan seluruh rentang versi yang diterima server (1.5.0).
- **Gabung sekali klik (1.4.0):** **Gabung** memilih instalasi yang cocok, atau bertanya. **Pasang & gabung** membuat instalasi dengan mod yang persis sama dengan server lalu bergabung.
- **Halaman untuk setiap server (1.4.1):** deskripsi lengkap dan MOTD, semua detail, paket kliennya, tautan, dan kotak permintaan whitelist.
- **Minta masuk whitelist (1.4.0):** **Minta gabung** mengirim permintaan yang ditandatangani dengan akun Minecraft Anda. Tombolnya menampilkan **Waiting for the host** (menunggu host), **On the whitelist** (sudah di whitelist), atau **Ask again** (minta lagi), dan ResinCraft memberi tahu Anda (serta membuat taskbar berkedip) saat host menjawab (1.4.1).
- **Unduhan manual (1.0.1):** file CurseForge yang pembuatnya memblokir launcher diambil dari folder Unduhan Anda atau **Folder yang dipantau** lainnya (1.0.5, Pengaturan → Unduhan).
- **Daftar (0.4.0):** ekspor mod, paket sumber daya, atau shader sebagai daftar, lalu pasang daftar itu ke instalasi lain.

## Teman, obrolan, dan panggilan

- **Teman dan obrolan (2.1.0):** tambahkan teman, mengobrol empat mata atau di obrolan grup dengan kode undangan, lengkap dengan status, profil, dan nama panggilan. Kirim gambar, file hingga 100 GB, dan pesan suara, dengan format teks dan pesan yang disematkan. Notifikasi Windows untuk pesan baru. Semuanya ada di satu **Kotak Masuk** bersama surat Anda.
- **Kirim ke obrolan (2.1.0):** bagikan instalasi, mod, paket, tangkapan layar, atau file di obrolan. Sejak 2.2.0, pilih persis mod, paket, shader, atau dunia mana yang dikirim, dan tautan mod di obrolan menjadi kartu dengan **Tambahkan semua ke instalasi**.
- **Panggilan suara (2.1.1):** telepon teman atau grup, dengan kamera dan **Go Live** untuk berbagi layar, yang dipilih di jendela launcher sendiri. Nada dering, bunyi pesan, dan **Tolak** (2.2.0).
- **Halaman teman (2.1.1):** obrolan yang disematkan, gambar grup, dan menyeret file ke obrolan.
- **Lihat apa yang dimainkan teman (2.1.2):** game terakhir mereka, dan sejak 2.2.0 apa yang sedang mereka mainkan, secara langsung: instalasi, versi, server atau pemain tunggal, dan sudah berapa lama. Pengaturan punya sakelar **Tampilkan server tempat saya bermain**.
- **Gabung ke teman tanpa kode (2.2.0):** selama seorang teman mengizinkan teman bergabung, **Gabung** muncul di sebelah game yang dia mainkan, di Gabung cepat, di obrolan, dan di kartu profilnya. Undangan dunia dan tautan server di obrolan menjadi kartu dengan **Gabung**.
- **Siapkan dan bergabung (2.2.0):** bandingkan mod Anda dengan dunia teman dan dapatkan salinan instalasi Anda yang siap pakai dalam sekali klik. Mod khusus klien tetap ada. Mod yang tidak ada di situs mana pun bisa diambil dari PC teman Anda, setelah dipindai.
- **Tautan undangan (2.2.0):** **Salin tautan** memberi halaman yang membuka ResinCraft, atau menawarkan unduhan kepada orang yang belum memilikinya.
- **Instalasi bersama (2.2.0):** bagikan instalasi dengan teman, dengan peran (pemilik, editor, pengamat, moderator, atau peran buatan Anda sendiri). Perubahan sampai ke semua orang dalam hitungan detik. Tautan berbagi dengan kartu **Gabung** di obrolan dan halaman di browser, halaman untuk server bersama Anda dengan berita dan daftar instalasi publik, laporan crash yang sampai ke pemilik, dan file yang dikunci.
- **Suara launcher (2.2.0):** matikan tiap suara, atau pakai file Anda sendiri.

## Streaming dan klip

- **Obrolan dan notifikasi untuk streamer (2.2.0):** obrolan Twitch, YouTube, dan TikTok LIVE (beta) di atas game, dengan notifikasi untuk follow, langganan, gift, raid, dan lainnya, serta halaman untuk OBS. **Tampilkan di stream** menentukan apakah OBS melihat obrolan atau hanya Anda. Obrolan Twitch cukup dengan nama channel; **Masuk dengan Twitch** menambahkan poin channel, hype train, polling, prediksi, donasi amal, dan shoutout. Setiap jenis notifikasi punya sakelarnya sendiri, per platform.
- **Ekstensi Anda sendiri (2.2.0):** event stream dikirim ke program Anda sendiri, yang juga boleh menjalankan perintah di game jika Anda izinkan (mati secara default). Resin Stream Actions dan contoh ekstensi menunjukkan caranya.
- **Klip, beta (2.2.0):** satu tombol pintas (F8) menyimpan 15 sampai 120 detik terakhir permainan Anda sebagai MP4, hanya dengan suara game. Klip bisa tersimpan sendiri saat kill, mati, dan pencapaian. Halaman **Klip** memutar, memotong, dan mengganti nama klip. Windows.

## Menjalankan server

- **Jenis server (0.1.0):** Vanilla, Paper, Purpur, Folia, Spigot, Fabric, Quilt, Forge, dan NeoForge; Leaf, Arclight (mod dan plugin sekaligus), dan Bedrock Dedicated Server sejak 0.3.1. Pufferfish, CraftBukkit, Sponge, Mohist, Glowstone, Cuberite, dan proxy sejak 1.5.0, masing-masing dijalankan dengan flag yang tepat.
- **Dari modpack atau instalasi (0.1.0):** buat server dari Modrinth, CurseForge (paket server resmi jika ada), atau FTB, atau dari salah satu instalasi Anda.
- **Berbagi dengan teman:**
  - ResinCraft Relay (`<name>.rscraft.resincore.tech`, 0.3.0)
  - **Automatic** (otomatis) untuk server baru (1.3.2): router Anda dulu, lalu ResinCraft Relay, lalu playit.gg
  - router Anda (UPnP, 0.2.0)
  - playit.gg (0.2.0)
  - domain Anda sendiri, dengan otomatisasi DNS Cloudflare (0.2.0), diverifikasi dengan record TXT (**Menunggu verifikasi**, **Terverifikasi**, 1.3.1)
  - bore (0.2.0)
- **Kelola (0.1.0):** konsol, editor properti, pengelola plugin dan mod dengan pembaruan (0.3.0), whitelist, op dan ban, ikon server (1.2.5), cadangan. Pasang mod ke server Anda langsung dari Jelajahi (2.1.1), dan plugin dari ResinCraft (2.2.0).
- **Kendali jarak jauh (1.3.0):** jalankan server Anda dari browser mana saja atau dari ponsel dengan konsol web di `console.rscraft.resincore.tech`, masuk dengan akun Minecraft yang sama, selama ResinCraft terbuka atau ada di system tray (Pengaturan → Kendali jarak jauh). Konsol ini bisa melakukan semua yang bisa dilakukan pengelola server. Pengelola file, pengaturan Java, dan plugin dari tautan mana pun memerlukan sakelar kedua, **Izinkan kendali penuh**. Tombol **Konsol web** di halaman Servers (1.3.1).
- **Pemain Bedrock bisa bergabung (0.3.1)** ke server Java (Geyser + Floodgate).
- **Pemain wajib memakai paket saya (2.2.0):** menjaga pemain tetap memakai paket klien server Anda: saat bergabung, instalasi paket itu dipasang atau diperbarui dulu, dan daftar server menyebutkannya.
- **Pemain VR (2.2.0):** sakelar **Pemain VR**, juga di pembuat server: server mod mendapat Resin VR atau Vivecraft, server plugin mendapat Vivecraft Spigot Extension.
- **Permintaan whitelist (1.2.7):** pemain meminta untuk bergabung, lalu Anda menerima atau menolaknya di tab Players.
  - **Halaman web:** di alamat server Anda sendiri atau domain Anda yang terverifikasi (1.3.2, dengan ResinCraft Relay).
  - **Bot Discord Anda sendiri:** pemain mengetik `/whitelist`.
  - **Daftar server (1.4.0):** pemain yang memakai ResinCraft meminta dari Jelajahi → Server.
  - **Jawaban Anda:** menerima memasukkan mereka ke whitelist; bot memberi tahu mereka lewat pesan langsung.
  - **Perlindungan:** pemain yang di-ban otomatis ditolak; **Reject and block** (tolak dan blokir) mencegah seseorang meminta lagi, dengan daftar **Blocked** (diblokir) dan **Unblock** (buka blokir) untuk setiap pemain (1.4.1).
- **Daftarkan server Anda (1.4.0):** Settings → **Daftar server** memasukkannya ke Jelajahi → Server dengan deskripsi, tag, wilayah, dan bahasa. Server yang Anda jalankan di tempat lain bisa ditambahkan dengan **Kirim server**.
- **Paket klien (1.4.0):** terbitkan apa yang dibutuhkan pemain untuk bergabung. Sejak 1.4.1: modpack server (dipasang dari situsnya sendiri), setiap mod lain dari Modrinth atau CurseForge, dan file Anda sendiri langsung dari PC Anda; paket sumber daya dan shader ikut serta; server plugin dan vanilla juga bisa.
- **Biarkan teman membantu (1.4.1):** Pengaturan → Kendali jarak jauh → **People who can use your servers** (orang yang bisa memakai server Anda): beri akun Minecraft akses **Viewer** (penonton), **Operator**, atau **Manager** (pengelola), untuk semua server Anda atau yang Anda pilih. File, pengaturan Java, serta membuat atau menghapus server tetap urusan Anda.
- **PC Anda yang lain (1.4.1):** menu PC di tab Servers membuka server di PC Anda yang lain yang kendali jarak jauhnya menyala: mulai, hentikan, kelola pemain, plugin, dan pengaturan, serta buat atau impor server di sana.
- **Tidak ada paket server resmi? (1.2.11):** ResinCraft membangun server dari daftar mod paket itu sendiri, memberi tahu Anda saat server dibuat, dan menampilkan lencana **Built by ResinCraft** (dibangun oleh ResinCraft).
- **Mod khusus klien hanya dimatikan saat crash (1.2.8):** mod klien tetap ada di server selama server bisa mulai dengan baik. Jika server crash saat mulai karena sebuah mod mencoba memakai klien game, mod itu dimatikan (`.jar.disabled`) dan server mulai ulang sendiri. Mod yang dibutuhkan mod lain tetap menyala.
- **File yang perlu diunduh sendiri (1.2.9):** file yang pembuatnya hanya mengizinkan unduhan dari situs web mereka dicantumkan di tab **Console** (konsol) server. Sebelum setiap mulai, ResinCraft mencarinya di folder Unduhan Anda dan di instalasi Anda dari paket yang sama, lalu menaruhnya di tempatnya.
- **Memori sesuai ukuran paket (1.2.9):** server modded baru mendapat 6 GB mulai dari 80 mod dan 8 GB mulai dari 150 mod (paling banyak setengah RAM PC Anda).
- **Pembaruan lebih cepat (1.4.1):** **Perbarui semua** mengunduh hingga empat plugin atau mod sekaligus dan memasangnya bersamaan, atau mengantrekannya untuk mulai ulang berikutnya selama server berjalan.
- **Multi-core untuk server (1.5.0):** **Siapkan** yang sama seperti pada instalasi. Server Paper bisa pindah ke Folia jika Anda mau: dunia dicadangkan lebih dulu, dan **Kembali** mengembalikan software lama.
- **Anti-cheat (1.4.0):** satu sakelar memasang anti-cheat Grim di server plugin.
- **Anti-xray (1.3.0):** server Paper, Purpur, Folia, dan Leaf bisa menyembunyikan bijih dari mod dan texture pack x-ray (Settings → Anti-xray).
- **Sedang online (1.2.7):** pemain di server Anda, diperiksa langsung setiap beberapa detik.
- **Mulai ulang dan menu lainnya (1.2.7):** Mulai ulang di sebelah Stop; menu berisi salin alamat, buka folder, cadangkan, pengaturan, dan hapus.
- **Buat ulang dunia (1.4.0):** mulai ulang server dengan dunia baru; dunia lama dipindahkan ke Recycle Bin.
- **Instal ulang (1.3.0):** pasang ulang software server, atau kembalikan file modpack-nya. Dunia dan pengaturan tetap ada.
- **Hapus dan buat instan (1.3.0):** server yang dihapus langsung hilang; server yang sedang dibuat langsung muncul di daftar, dengan progresnya.
- **Flag Java (0.2.0):** flag racikan ResinCraft, atau milik modpack itu sendiri (`user_jvm_args.txt`, skrip mulai, 1.2.7).
- **ResinCraft Panel (Panel 1.0.0):** jalankan dan kelola server di mesin Linux, dengan instalasinya sendiri.

## Server FreeMcHosting (beta)

Server Minecraft gratis yang tetap online saat PC Anda mati. Nyalakan di **Pengaturan → FreeMcHosting**, lalu tautkan akun FreeMcHosting Anda di halaman Servers.

- **Satu daftar server (2.2.0):** server FreeMcHosting ada di sebelah server di PC Anda. **Server baru** menanyakan di mana server akan berjalan, dan setiap server punya halamannya sendiri.
- **Tautkan lewat ResinCraft (2.2.0):** tautkan akun Anda sekali di browser; halamannya membawa Anda kembali ke ResinCraft. Buat akun, lihat saldo kredit Anda secara persis, dan dapatkan kredit.
- **Jalankan server (2.2.0):** mulai, hentikan, mulai ulang, dan matikan paksa; konsol dengan log dan perintah server; properti, file, pemain, dan EULA, semuanya di launcher.
- **Mod dan plugin (2.2.0):** pasang dari browser yang sama seperti untuk server di PC Anda, dan hapus lagi. Pilih software dan versinya saat FreeMcHosting tidak menyebutkan apa yang dijalankan server.
- **Alamat ResinCraft (2.2.0):** pemain bergabung ke `<name>.rscraft.resincore.tech` dan langsung masuk ke server FreeMcHosting Anda.

## ResinCraft Relay: Toko dan nama

- **Toko (1.5.0):** halaman **Toko** di bilah samping menjual add-on dan paket relay, masing-masing untuk satu akun Microsoft. Masukkan beberapa ke **Keranjang** dan bayar sekaligus. Paket tahunan seharga 10 bulan.
- **Cara bayar (1.5.0):** sekali bayar dengan kartu atau PromptPay (bawaan, diperpanjang dengan **Perpanjang**), perpanjangan otomatis dengan kartu (langganan sampai Anda membatalkannya), atau angpao TrueMoney untuk 1 orang. Data kartu langsung dikirim ke Stripe.
- **Resin Credit (2.1.0):** dompet untuk Toko. Kirim kredit atau item Toko ke teman sebagai hadiah, berdasarkan nama, dan lihat riwayat Toko Anda.
- **Kode promo dan kode hadiah (1.5.0):** kode promo memberi potongan harga; kode hadiah menambahkan pembelian ke sebuah akun. Ubah, batalkan, atau perpanjang dari halaman yang sama.
- **Prioritas server (1.5.0):** saat add-on berakhir, semuanya tetap berjalan selama 3 hari. Setelah itu nama-nama teratas di daftar **Prioritas server** Anda (di tab **Servers**, satu per akun) tetap mendapat ResinCraft Relay; sisanya dijeda, tidak dihapus, sampai Anda memperpanjang.
- **Nama relay (1.5.0):** lihat semua nama relay yang dipesan dengan akun Anda dan minta lebih banyak. **Buka** membuka server yang memakai sebuah nama, bahkan di PC Anda yang lain. Menghapus server akan melepas namanya.
- **Kotak Masuk (2.1.0):** berita dan surat dari ResinCraft, tiket **ResinCraft Support**, dan giveaway yang bisa Anda ikuti (2.2.0). **ResinCraft Status** menunjukkan apakah semuanya berjalan.

## Instalasi

- **Duplikat (0.1.0), ekspor** (Modrinth `.mrpack` atau CurseForge `.zip`, 1.0.5; ResinCraft `.resinpack`, 2.2.0) dan **jadikan modpack Anda sendiri (1.1.0)**.
- **Salin dari instance lain (1.2.5):** dunia, shader pack, resource pack, dan pengaturan game; mod beserta pengaturannya (folder config) sejak 1.2.6.
- **Atur:** grup (0.2.0), urutan Anda sendiri (0.3.1, seret untuk menyusun), ikon dan banner (0.3.0), dan warna (0.1.0). Instalasi memakai logo loader-nya (2.0.0).
- **Pustaka game (2.2.0):** simpan instalasi di folder pada disk lain, seperti di Steam: Pengaturan → Penyimpanan, pemilih **Instal ke**, dan pemindahan instalasi antar-pustaka. Disk yang tidak tercolok tampil sebagai **Disk tidak terhubung**.
- **Pilih beberapa (1.1.0):** pindahkan, hapus, duplikat, atau perbarui banyak instalasi sekaligus.
- **Tab (0.1.0):** Konten, Dunia, Server, Tangkapan layar, Catatan, File (pengelola dan editor file bawaan, 0.2.0), Log, dan Pengaturan.
- **Sakelar instan (1.2.7):** menyalakan atau mematikan mod langsung terjadi; penggantian nama file berjalan di latar belakang.
- **Hapus dan buat instan (1.3.0):** instalasi yang dihapus langsung hilang dan dipindahkan ke Recycle Bin di latar belakang. Modpack yang sedang dipasang langsung muncul di Pustaka, dengan progresnya di kartu.
- **Perintah dan lingkungan (1.2.0):** perintah yang dijalankan sebelum game dimulai dan setelah game ditutup, serta variabel lingkungan.

## Akun dan keamanan

- **Masuk dengan Microsoft (0.1.0)**, dengan token yang disimpan terenkripsi. **Profil offline (0.1.0)** untuk pemain tunggal dan LAN. **Profil Bedrock (1.0.0)** untuk akun Microsoft tanpa Java Edition.
- **Resin Accounts (2.2.0):** untuk pemain tanpa Minecraft. Pilih nama apa pun yang masih kosong, main offline seperti dengan profil offline, dan masuk dengan email serta autentikasi dua faktor.
- **Skin, jubah, dan ganti nama (0.1.0).** Pustaka skin, skin dari nama pemain, dan pencarian online (1.0.3); penampil skin 3D (1.1.0).
- **Jubah buatan Anda sendiri (2.2.0):** rancang jubah di perancang jubah atau dari gambar (HD juga bisa), pakai, dan tampilkan di elytra Anda. Dengan **Resin Cosmetics**, pemain lain melihatnya di dalam game (Fabric, Quilt, Forge, dan NeoForge, 1.8.9 sampai 26.4). Jubah bisa dilaporkan.
- **Perlindungan dari mod bervirus (2.1.2):** setelah Anda memasang modpack, mod, atau file dari tautan, mod-nya (dan pustaka di dalamnya) dipindai di latar belakang. Setiap peluncuran juga diperiksa: instalasi yang berisi malware tidak akan dimulai. Pengaturan → Perlindungan memindai setiap instalasi, memeriksa PC ini dari fractureiser, dan menampilkan file yang dikarantina. Sejak 2.2.0 pemindaian lebih jarang memberi alarm palsu dan lebih cepat. Pemindai ini membaca mod dan bukan antivirus lengkap, jadi biarkan Keamanan Windows tetap menyala.
- **Mode Aman (2.2.0):** jalankan game di dalam sandbox, dengan pemindaian mod yang lebih mendalam lebih dulu (eksperimental, mati secara default, Windows).
- **Tanpa rahasia di dalamnya (2.2.0):** launcher tidak menyimpan kunci CurseForge atau rahasia lain; semuanya tetap di ResinCraft Relay.

## Kontroler dan VR

- **Kontroler (1.6.0):** gunakan launcher dengan kontroler. **Mode layar besar (2.0.0):** launcher layar penuh, dibuat untuk TV, dengan dukungan kontroler penuh dan keyboard di layar.
- **Resin Controller (2.1.2):** mod kontroler buatan ResinCraft sendiri; **Main dengan kontroler** menambahkannya ke instalasi. Sejak 2.2.0 mod ini tidak butuh pustaka tambahan, dan kontroler yang dicolokkan terdeteksi dengan sendirinya.
- **Main dalam VR (2.2.0):** **Mode VR** pada instalasi menambahkan Resin VR, satu mod VR per instalasi. Mod yang membutuhkan Vivecraft tetap bisa dimainkan dengannya.

## Pindah dari launcher lain

- **Impor (1.0.5):** instalasi dari Prism Launcher, MultiMC, aplikasi Modrinth, aplikasi CurseForge, ATLauncher, GDLauncher, dan Minecraft Launcher resmi, lengkap dengan mod, dunia, paket, dan pengaturannya, dari semua drive (2.1.0). Server juga bisa diimpor.
- **Pindah ke PC lain (1.1.1):** Pengaturan → Pindah ke PC lain menyimpan semuanya ke satu file `.resincraft`; buka file itu di PC baru.

## Bedrock Edition (Windows)

- **Halaman Bedrock (0.3.1):** pasang (1.0.0), perbarui dan perbaiki (1.2.0), jalankan dan copot (1.2.3) Minecraft for Windows dan Minecraft Preview (dunia dicadangkan lebih dulu).

## Aplikasi

- **Windows (0.1.0), macOS** (Apple Silicon dan Intel) **dan Linux** (x64 dan ARM64: AppImage, `.deb`, 1.2.0; `.tar.gz`, 1.2.4). Sejak 2.2.0: **Windows on ARM**, sebuah **`.rpm`** untuk Fedora dan openSUSE, serta paket Flatpak, AUR, COPR, dan winget.
- **Tampilan baru (2.0.0):** header yang lebih rapi, Beranda yang menonjolkan gambar, dan kartu instalasi dengan gambar di depan, didesain ulang lagi di 2.2.0 dengan desain gelap yang datar, header seperti di situs web ini, dan sambutan saat pertama kali dibuka. **Tata letak klasik (2.1.0)** mempertahankan bilah samping 1.6. Pengaturan **ukuran antarmuka** (2.1.0), dan menu Pengaturan yang bisa digulir sendiri (2.2.0).
- **Tema:** Gelap, Terang, dan Sistem (0.1.0); Obsidian, Deepslate, Ceri, Nether, dan The End (1.3.0). **Buat tema (1.3.0):** tema Anda sendiri, dengan **Atur detail** untuk warna apa pun (pemilih warna) dan CSS untuk bagian-bagian aplikasi (1.3.2). Salju di bulan Desember dan tema Natal dari 20 sampai 31 Desember (2.1.1).
- **Bagikan tema (1.3.2):** **Ekspor** file `.rctheme`, lengkap dengan gambar dan CSS-nya; **Impor tema**, atau klik dua kali file-nya (1.4.0).
- **CSS kustom (1.3.0):** CSS Anda sendiri di atas tema apa pun, dimulai dari warna saat ini, dengan panduan bawaan tentang warna, bagian-bagian aplikasi, dan contoh siap pakai.
- Dan ada kejutan tersembunyi (1.3.0). Coba kode Konami.
- **16 bahasa (0.1.0):** English, Deutsch, Español, Français, Bahasa Indonesia, Italiano, 日本語, 한국어, Polski, Português (Brasil), Русский, ไทย, Türkçe, Tiếng Việt, 简体中文, 繁體中文.
- **Pembaruan (0.3.0):** diperiksa otomatis. Tombol **Perbarui** di bilah judul (1.2.7). Pembaruan Stabil atau Beta, dan kanal Anda tetap seperti yang dipilih (2.1.0). Sejak 2.2.0 pembaruan tetap selesai meskipun launcher lama lambat menutup.
  - **Tutup dan perbarui**, saat ada game atau server yang berjalan (1.2.7).
  - **Perbarui diam-diam** di latar belakang (1.2.7).
- **Tetap berjalan di system tray (1.2.7):** menutup jendela tetap membuat server, bot Discord, kendali jarak jauh, dan unduhan berjalan. Menyala secara default sejak 2.2.0, dengan game terakhir Anda di menu tray.
- **Penginstal Windows:** `.exe` (0.1.0), `.msi` untuk instalasi terkelola (1.2.10), dan **ResinCraft Setup (1.3.0)**: penginstal kecil yang selalu memasang versi terbaru, di tautan yang tidak pernah berubah.
- **Pengelola penyimpanan (1.1.0):** simpan instalasi di drive lain. **Pindahkan instalasi** ke sana, atau **Gunakan tanpa memindahkan** (1.4.1).
- **Instal ulang ResinCraft (1.3.0):** Pengaturan → Pembaruan memasang ulang aplikasi di atas dirinya sendiri untuk memperbaikinya. Instalasi, akun, dan pengaturan tetap ada.
- **Atur ulang pengaturan** dan **Copot ResinCraft (1.4.0)** di Pengaturan.
- **Lebih ringan dan stabil (1.5.0):** launcher dan server memakai lebih sedikit RAM dan server mulai lebih cepat. Unduhan berlanjut dari titik koneksi terputus, dan file dengan checksum yang salah berhenti setelah 3 kali percobaan. Sejak 2.0.0 launcher memakai sekitar 40 sampai 70 MB saat berada di depan.
- **Jendela HTTPS (1.5.0):** jendela launcher memakai HTTPS, yang dibutuhkan untuk pembayaran kartu. Pengaturan, grup, dan pembaruan yang disembunyikan ikut dipindahkan saat pertama kali dijalankan.
