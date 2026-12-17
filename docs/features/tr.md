# ResinCraft Launcher: özellikler

**Puirkle** imzalı, Windows, macOS ve Linux için modern ve kullanışlı bir Minecraft başlatıcısı. Telemetri yok, ResinCraft hesabı da gerekmiyor.

> NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

Parantez içindeki sürüm, her özelliğin geldiği sürümdür. En yenisi 2.2.0. **Beta** olarak işaretlenen özellikler çalışır, ama nasıl çalıştıkları hâlâ değişebilir.

## Oyun

- **Oyna (0.1.0):** tek tık. **Bu sefer şu hesapla oyna** ile başka bir hesapla oyna ya da aynı kurulumu iki hesapla iki kez çalıştır (1.0.5). Girişin arka planda taze tutulduğu için oyun daha çabuk başlar (2.1.0).
- **Kurulumlar (0.1.0):** her sürüm veya mod paketi için ayrı kurulumlar; her birinin kendi modları, dünyaları, Java'sı, belleği ve JVM argümanları var.
- **Mod yükleyiciler (0.1.0):** Fabric, Quilt, Forge ve NeoForge, yükleyici sürümü seçimiyle birlikte. 1.7.10 ile 1.12.2 arası için klasik Forge (1.1.2), Minecraft 1.2.5'e kadar Forge ve LiteLoader (1.2.0). OptiFine (1.0.1) ve jar modları (1.2.0) da var. 1.8.9 ve diğer eski sürümler için **Legacy Fabric ve Ornithe (2.2.0)**.
- **Her Minecraft sürümü (0.1.0):** tüm sürümler ve snapshot'lar, klasik alfa sürümlerine kadar.
- **Canlı modlar, beta (2.2.0):** oyun çalışırken, açık bir dünyanın içindeyken bile mod ekle, kaldır veya güncelle (Fabric, Quilt, NeoForge ve Forge 1.19 veya üstü). **Modları uygula ve yeniden katıl (2.2.0):** yeniden başlatma gerektiren değişikliklerde bir kart oyunu yeniden başlatır ve seni doğrudan aynı sunucuya veya dünyaya geri götürür.
- **Oyun içi mod mağazası (2.2.0):** çalışan oyunun üzerinde modlara göz at ve ekle (Windows).
- **Mod ayarları tek yerde (2.2.0):** modlarının ayarlarını kurulum sayfasında ya da oyunun üzerinde, yapılandırma dosyaları yerine anahtarlar ve alanlarla değiştir. Değişiklikler hemen mi yoksa yeniden başlatmadan sonra mı uygulanacağını söyler.
- **Resin Boost (2.2.0):** tek tıkla hız, görünüm, ekstralar, PvP veya SkyBlock için denenmiş bir mod seti ekler. Sürümüne veya yükleyicine uymayan ya da mevcut modlarınla çakışacak modlar dışarıda bırakılır.
- **Otomatik bellek (2.2.0):** her kurulum, modlarının ve bilgisayarının gerektirdiği belleği alır; düşük donanımlı bilgisayarlarda daha hafif ayarlarla.
- **Çökme düzeltici (1.2.7):** Minecraft çöktüğünde ResinCraft çökme raporunu ve günlükleri okur. Neyin ters gittiğini sade bir dille anlatır ve tek tıkla düzeltme önerir. Düzeltmeler: eksik bir modu yükler, çökmeye yol açan modu kapatır, doğru Java'yı seçer, oyuna daha fazla bellek verir. 2.2.0'dan beri daha fazla neden bulur, düzeltmelerini geri alabilir ve çökmeye yol açan modu bulmak için modlarını test edebilir. Siyah bir pencere yerine bir **çökme ekranı** görünür (2.1.0).
- **Davet koduyla arkadaşlarınla oyna (1.5.0):** bir dünyayı LAN'a aç, ResinCraft sana paylaşacağın bir kod verir. Arkadaşların sunucu veya mod olmadan **Hızlı katıl**'dan katılır. Bağlantı şifrelidir; modemin izin verirse doğrudan, vermezse ResinCraft Relay üzerinden gider. Çevrimdışı oyuncular da içeri alınabilir (Minecraft 26.1 veya üstü). 2.2.0'dan beri şifreleme kuantum sonrası (post-quantum) ve çevrimdışı moddaki bir dünyaya katılan oyuncular görünümlerini korur.
- **Hızlı katıl (1.1.0):** son sunucuların ve tek oyunculu dünyaların (1.2.3), tek tıkla doğrudan oyuna gir.
- **İlk Dünyam (2.1.0):** başlatıcıyı ilk kez yüklediğinde oynamaya hazır bir kurulum da gelir.
- **Otomatik dünya yedekleri (1.4.0):** bir oyun veya sunucu çalışırken dünyaları her 30 dakikada bir yedeklenir ve her dünya için en yeni 3 yedek tutulur (Ayarlar → Otomatik yedek).
- **Yedekten geri yükle (1.4.0):** bir dünyayı kendi ya da otomatik herhangi bir yedekten geri getir ya da kopya olarak geri al. Yerine geçilen dünya Geri Dönüşüm Kutusu'na gider.
- **Oyun ayarlarını eşitle (2.1.0):** tuş atamalarını, görüntü ve ses ayarlarını kurulumların arasında, seçtiğin gruplarda (2.1.1) aynı tut.
- **Tek tıkla çok çekirdek (1.5.0):** bir kurulumda veya sunucuda **Çok çekirdekli performans → Kur**, yükleyicisine ve Minecraft sürümüne uyan modları yükler ve çakışacak her şeyi atlar. **Geri al** onları Geri Dönüşüm Kutusu'na gönderir.
- **ZGC (1.5.0):** daha az takılma; Java 21 veya üstü ve 4 GB veya daha fazla RAM ile. Ayarlar'da tüm kurulumlar için ya da **Java bayrakları** altında tek bir kurulum için.
- **RTX Remix (1.6.0):** RTX ekran kartıyla Windows'ta path tracing ışıklandırma; bunun için 6 ile 8 GB bellek kendiliğinden ayarlanır (2.2.0).
- **Horizon (1.5.0):** Horizon kurulumları ve sunucuları en yeni nightly derlemeyi izler ya da tek bir derlemede kalır. Yerel (native) modlar bir kez derlenir ve dosyalarını temel derlemeyle paylaşır; böylece bir derleme gigabaytlar yerine birkaç saniye ve birkaç yüz MB tutar.
- **Java (0.1.0):** yüklü Java'ları bulur ve hiçbiri uymazsa Eclipse Temurin'i indirir. Her oyun, sürümünün gerektirdiği Java'yı tam olarak alır (1.6.1).
- **Ayarlanmış Java bayrakları (1.2.7):** oyunlar daha akıcı kareler için ResinCraft'ın G1GC bayraklarıyla başlar (Ayarlar → Java ya da kurulum başına).
- **Sürümü ve yükleyiciyi değiştir (1.2.7):** bir kurulumun Minecraft sürümünü veya mod yükleyicisini, Prism'deki gibi Ayarlar sekmesinden değiştir. Kurulum sayfasındaki sürüm etiketi de burayı açar.
- **Dünyalar (0.1.0):** bir dünyanın adını değiştir, yedekle, zip dosyasından dünya içe aktar. Bir dünyayı doğrudan oyna (1.2.0). **Bir dünyayı başka bir kuruluma taşı veya kopyala (1.5.0).**
- **Yeniden kur (1.3.0):** bir kurulumun oyun dosyalarını yeniden indir ya da mod paketinin kendi dosyalarını paketteki haline geri getir. Kurulumun menüsünden veya **Ayarlar → Onar**'dan. Dünyalar kalır.
- **Discord Rich Presence (1.2.3):** paket adı, sürüm, oyun süresi, tek oyunculu ya da sunucu. Arkadaşların için butonlar (1.2.6): **View modpack** (mod paketini gör) ve **Get ResinCraft** (ResinCraft'ı edin). 2.2.0'dan beri ResinCraft logosunu ve dünyanın adını gösterir ve Minecraft oynuyor olarak sayılır.
- **RAM göstergesi (1.2.1):** başlatıcının, her oyunun ve her sunucunun ne kadar bellek kullandığı (istersen Ana sayfada da).

## İçerik ve Keşfet

- **Siteler (0.1.0):** Modrinth, CurseForge, FTB, ATLauncher, Technic ve GitHub sürümlerinden (0.3.1) modlar, mod paketleri, kaynak paketleri ve gölgelendiriciler; kurulumun sürümüne ve yükleyicisine göre süzülür. BuiltByBit ve diğer sitelerden ücretli eklentiler (1.6.0). 2.2.0'dan beri Keşfet, her sitenin sonuçlarını o site cevap verir vermez gösterir.
- **Akıllı yükleme (0.3.0):** istediğin sürümü seç, birkaçını aynı anda yükle; gerekli bağımlılıklar kendiliğinden eklenir, iki farklı siteden gelen aynı mod yakalanır. 2.2.0'dan beri ResinCraft yükleyicine ve diğer modlarına uyan sürümü seçer, gerekli modları da getirir, başka bir yükleyici için yapılmış modları dışarıda bırakır ve bir mod gerektirdiğinde Fabric Loader güncellemesi önerir. Birkaç modu, paketi veya gölgelendiriciyi işaretleyip birlikte ekle.
- **Daha hızlı mod paketleri (2.2.0):** mod paketleri daha hızlı yüklenir ve güncellenir.
- **Güncellemeler (0.1.0):** güncellemeleri denetle ve uygula (tek tek veya hepsini); mod paketi güncellemeleri ve sürüm değiştirme (1.1.0). **Tümünü güncelle** aynı anda en fazla dördünü indirir (1.4.1).
- **Haritalar (1.5.0):** Keşfet'te bir **Dünyalar** türü var: bir haritayı doğrudan bir kuruluma indir. Horizon'un kendi mod kayıt defteri de Keşfet'te.
- **Daha fazla filtre (2.1.0):** Modrinth ve CurseForge'daki gibi filtrele, bir **Daha fazla filtre** panelinde.
- **Mod paketi sayfaları (1.2.0)** açıklama, galeri, sürümler, değişiklik notları ve **paketin içindeki modlar (1.2.5)** ile.
- **Kendi projelerini paylaş (2.1.0):** **Keşfet → Projelerim** modlarını, mod paketlerini, kaynak paketlerini ve gölgelendiricilerini ResinCraft'ta yayımlar; orada her oyuncu onları bulabilir. Birkaç dosyayı aynı anda yükle; sürümler ve yükleyiciler her dosyadan okunur (2.2.0). **ResinCraft** sekmesi ResinCraft'ın kendi modlarını listeler (2.2.0).
- **ResinCraft'ta sunucu eklentileri (2.2.0):** Paper, Spigot, Bukkit, Purpur, Folia, Velocity, BungeeCord ve Waterfall eklentilerini paylaş; sürümleri ve platformları eklentiden okunur. Keşfet'te platform filtreli bir **Eklentiler** türü var ve **Yükle**, eklentinin hangi sunucuna kurulacağını sorar.
- **Sunucu bul (1.4.0):** Keşfet → **Sunucular**, ResinCraft ile barındırılan sunucuları ve oyuncuların eklediği sunucuları listeler. Ara; kategoriye, bölgeye, dile, mod paketine, Bedrock veya çevrimdışı profil desteğine göre süz; beğen ve bildir. Her kayıt, bir sunucunun kabul ettiği sürüm aralığının tamamını gösterir (1.5.0).
- **Tek tıkla katıl (1.4.0):** **Katıl** uyan kurulumu seçer ya da sorar. **Kur ve katıl** tam olarak sunucunun modlarıyla bir kurulum oluşturur ve katılır.
- **Her sunucu için bir sayfa (1.4.1):** tam açıklama ve MOTD, her ayrıntı, istemci paketi, bağlantılar ve bir beyaz liste isteği kutusu.
- **Beyaz listeye girmek için iste (1.4.0):** **Katılma isteği gönder**, Minecraft hesabınla imzalanmış bir istek gönderir. **Sunucu sahibi bekleniyor**, **Beyaz listedesin** ya da **Yeniden iste** gösterir ve sunucu sahibi cevap verdiğinde ResinCraft sana haber verir (ve görev çubuğunu yanıp söndürür) (1.4.1).
- **Elle indirmeler (1.0.1):** yazarı başlatıcıları engelleyen CurseForge dosyaları, İndirilenler klasöründen veya diğer **İzlenen klasörler**den alınır (1.0.5, Ayarlar → İndirmeler).
- **Listeler (0.4.0):** modları, kaynak paketlerini veya gölgelendiricileri liste olarak dışa aktar, bir listeyi başka bir kuruluma yükle.

## Arkadaşlar, sohbet ve aramalar

- **Arkadaşlar ve sohbet (2.1.0):** arkadaş ekle, birebir ya da davet kodlu grup sohbetlerinde konuş; durumlar, profiller ve takma adlarla. Resim, 100 GB'a kadar dosya ve sesli mesaj gönder; biçimlendirme ve sabitlenmiş mesajlarla. Yeni mesajlar için Windows bildirimleri. Her şey postalarınla birlikte tek bir **Gelen kutusu**'nda.
- **Sohbete gönder (2.1.0):** bir kurulumu, modları, paketleri, ekran görüntülerini veya dosyaları bir sohbette paylaş. 2.2.0'dan beri tam olarak hangi modları, paketleri, gölgelendiricileri veya dünyaları göndereceğini seç; sohbetteki mod bağlantıları **Tümünü bir kuruluma ekle** butonlu kartlara dönüşür.
- **Sesli aramalar (2.1.1):** bir arkadaşını veya bir grubu ara; kameralar ve ekranını paylaşmak için **Yayına Geç**, başlatıcının kendi penceresinde seçilir. Bir zil sesi, bir mesaj sesi ve **Reddet** (2.2.0).
- **Arkadaşlar sayfası (2.1.1):** sabitlenmiş sohbetler, grup resimleri ve dosyaları bir sohbetin üzerine sürükleme.
- **Arkadaşlarının ne oynadığını gör (2.1.2):** son oyunları, 2.2.0'dan beri de şu an ne oynadıkları, canlı olarak: kurulum, sürümler, sunucu ya da tek oyunculu ve ne kadar süredir. Ayarlar'da bir **Bulunduğum sunucuyu göster** anahtarı var.
- **Kod olmadan bir arkadaşına katıl (2.2.0):** bir arkadaşın arkadaşlarının katılmasına izin verdiği sürece **Katıl**, oynadığı oyunun yanında durur: Hızlı katıl'da, sohbette ve profil kartında. Sohbetteki dünya davetleri ve sunucu bağlantıları **Katıl** butonlu kartlara dönüşür.
- **Hazırla ve katıl (2.2.0):** modlarını bir arkadaşının dünyasıyla karşılaştır ve tek tıkla kurulumunun hazır bir kopyasını al. Yalnızca istemci modları kalır. Hiçbir sitede olmayan bir mod, bir taramadan sonra arkadaşının bilgisayarından gelebilir.
- **Davet bağlantıları (2.2.0):** **Bağlantıyı kopyala**, ResinCraft'ı açan ya da ResinCraft'ı olmayan birine indirmeyi öneren bir sayfa verir.
- **Paylaşılan kurulumlar (2.2.0):** bir kurulumu arkadaşlarınla rollerle paylaş (sahip, düzenleyici, izleyici, moderatör ya da kendi rolün). Değişiklikler saniyeler içinde herkese ulaşır. Sohbette **Katıl** kartı ve tarayıcıda bir sayfası olan paylaşım bağlantıları, paylaşılan sunucun için haberli ve herkese açık kurulum listeli bir sayfa, sahibine ulaşan çökme raporları ve kilitli dosyalar.
- **Başlatıcı sesleri (2.2.0):** her sesi ayrı ayrı kapat ya da kendi dosyanı kullan.

## Yayın ve klipler

- **Yayıncı sohbeti ve bildirimleri (2.2.0):** oyunun üzerinde Twitch, YouTube ve TikTok LIVE (beta) sohbeti; takipler, abonelikler, hediyeler, baskınlar (raid) ve daha fazlası için bildirimler ve OBS için bir sayfa. **Yayında göster**, sohbeti OBS'nin mi yoksa yalnızca senin mi göreceğine karar verir. Twitch sohbeti yalnızca kanal adıyla çalışır; **Twitch ile giriş yap** kanal puanlarını, hype train'leri, anketleri, tahminleri, bağış kampanyalarını ve shoutout'ları ekler. Her bildirim türünün platform başına kendi anahtarı var.
- **Kendi uzantıların (2.2.0):** yayın olayları kendi programlarına gider; izin verirsen bu programlar oyunda komut da çalıştırabilir (varsayılan olarak kapalı). Resin Stream Actions ve örnek uzantılar nasıl yapılacağını gösterir.
- **Klipler, beta (2.2.0):** bir kısayol tuşu (F8), oyununun son 15 ile 120 saniyesini yalnızca oyunun sesiyle MP4 olarak kaydeder. Klipler öldürmelerde, ölümlerde ve ilerlemelerde kendiliğinden kaydedilebilir. **Klipler** sayfası onları oynatır, kırpar ve yeniden adlandırır. Windows.

## Sunucu barındırma

- **Sunucu türleri (0.1.0):** Vanilla, Paper, Purpur, Folia, Spigot, Fabric, Quilt, Forge ve NeoForge; Leaf, Arclight (mod ve eklentiler bir arada) ve Bedrock Dedicated Server 0.3.1'den beri. Pufferfish, CraftBukkit, Sponge, Mohist, Glowstone, Cuberite ve proxy'ler 1.5.0'dan beri; her biri kendine uygun bayraklarla başlatılır.
- **Bir mod paketinden veya kurulumdan (0.1.0):** Modrinth, CurseForge (varsa resmi sunucu paketiyle) veya FTB'den ya da kendi kurulumlarından birinden sunucu oluştur.
- **Arkadaşlarınla paylaşma:**
  - ResinCraft Relay (`<name>.rscraft.resincore.tech`, 0.3.0)
  - yeni sunucular için **Otomatik** (1.3.2): önce modemin, sonra ResinCraft Relay, sonra playit.gg
  - modemin (UPnP, 0.2.0)
  - playit.gg (0.2.0)
  - Cloudflare DNS otomasyonuyla (0.2.0) kendi alan adın, bir TXT kaydıyla doğrulanır (**Doğrulama bekleniyor**, **Doğrulandı**, 1.3.1)
  - bore (0.2.0)
- **Yönet (0.1.0):** konsol, özellik düzenleyici, güncellemeli eklenti ve mod yöneticisi (0.3.0), beyaz liste, op'lar ve yasaklar, sunucu simgesi (1.2.5), yedekler. Modları doğrudan Keşfet'ten sunucularına yükle (2.1.1), eklentileri de ResinCraft'tan (2.2.0).
- **Uzaktan kontrol (1.3.0):** ResinCraft açıkken ya da sistem tepsisindeyken, sunucularını herhangi bir tarayıcıdan veya telefonundan `console.rscraft.resincore.tech` adresindeki web konsoluyla, aynı Minecraft hesabıyla giriş yaparak yönet (Ayarlar → Uzaktan kontrol). Sunucu yöneticisinin yaptığı her şeyi yapabilir. Dosya yöneticisi, Java ayarları ve herhangi bir bağlantıdan eklentiler için ikinci bir anahtar gerekir: **Tam kontrole izin ver**. Sunucular sayfasında bir **Web konsolu** butonu (1.3.1).
- **Bedrock oyuncuları katılabilir (0.3.1)** Java sunucularına (Geyser + Floodgate).
- **Oyuncular paketimi kullanmalı (2.2.0):** oyuncuları sunucunun istemci paketinde tutar: katılmadan önce paketin kurulumu yüklenir veya güncellenir ve sunucu listesi de bunu belirtir.
- **VR oyuncuları (2.2.0):** sunucu oluşturucuda da bulunan bir **VR oyuncuları** anahtarı: mod sunucuları Resin VR veya Vivecraft, eklenti sunucuları Vivecraft Spigot Extension alır.
- **Beyaz liste istekleri (1.2.7):** oyuncular katılmak için istek gönderir, sen de Oyuncular sekmesinde kabul eder ya da reddedersin.
  - **Web sayfası:** sunucunun kendi adresinde ya da doğrulanmış alan adında (1.3.2, ResinCraft Relay ile).
  - **Kendi Discord botun:** oyuncular `/whitelist` yazar.
  - **Sunucu listesi (1.4.0):** ResinCraft kullanan oyuncular Keşfet → Sunucular'dan istek gönderir.
  - **Senin cevabın:** kabul edersen beyaz listeye eklenirler; bot bunu onlara özel mesajla bildirir.
  - **Koruma:** yasaklı oyuncular reddedilir; **Reddet ve engelle** birinin tekrar istek göndermesini önler; bir **Engellenen** listesi ve her oyuncu için **Engeli kaldır** var (1.4.1).
- **Sunucunu listele (1.4.0):** Ayarlar → **Sunucu listesi**, sunucunu bir açıklama, etiketler, bölge ve dille Keşfet → Sunucular'a koyar. Başka bir yerde çalıştırdığın sunucular **Sunucu gönder** ile eklenebilir.
- **İstemci paketleri (1.4.0):** oyuncuların katılmak için ihtiyaç duyduklarını yayımla. 1.4.1'den beri: sunucunun mod paketi (kendi sitesinden kurulur), diğer her mod Modrinth veya CurseForge'dan ve kendi dosyaların doğrudan bilgisayarından; kaynak paketleri ve gölgelendiriciler de birlikte; eklenti ve vanilla sunucuları da.
- **Arkadaşların yardım etsin (1.4.1):** Ayarlar → Uzaktan kontrol → **Sunucularını kullanabilen kişiler**: bir Minecraft hesabına tüm sunucuların ya da seçtiklerin için **İzleyici**, **Operatör** veya **Yönetici** erişimi ver. Dosyalar, Java ayarları ve sunucu oluşturma ya da silme sende kalır.
- **Diğer bilgisayarların (1.4.1):** Sunucular sekmesindeki bilgisayar menüsü, uzaktan kontrolü açık olan diğer bilgisayarlarındaki sunucuları açar: başlat, durdur, oyuncuları, eklentileri ve ayarları yönet, orada sunucu oluştur veya içe aktar.
- **Resmi sunucu paketi yok mu? (1.2.11):** ResinCraft sunucuyu paketin kendi mod listesinden kurar, sunucu oluşturulurken bunu söyler ve bir **ResinCraft tarafından oluşturuldu** rozeti gösterir.
- **Yalnızca istemci modları, sadece çökertirlerse kapatılır (1.2.8):** istemci modları sunucu sorunsuz başladığı sürece sunucuda kalır. Bir başlatma, bir mod oyun istemcisine uzandığı için çökerse o mod kapatılır (`.jar.disabled`) ve sunucu kendiliğinden yeniden başlar. Başka bir modun ihtiyaç duyduğu mod açık kalır.
- **Kendin indirmen gereken dosyalar (1.2.9):** yazarlarının yalnızca kendi sitelerinden indirilmesine izin verdiği dosyalar, sunucunun **Konsol** sekmesinde listelenir. ResinCraft her başlatmadan önce onları İndirilenler klasöründe ve aynı paketin kurulumlarında arar ve yerlerine koyar.
- **Paket boyutuna göre bellek (1.2.9):** yeni bir modlu sunucu 80 moddan itibaren 6 GB, 150 moddan itibaren 8 GB alır (en fazla bilgisayarının RAM'inin yarısı).
- **Daha hızlı güncellemeler (1.4.1):** **Tümünü güncelle** aynı anda en fazla dört eklenti veya modu indirir ve hepsini birlikte yerine koyar; sunucu çalışıyorsa bir sonraki yeniden başlatmaya sıraya alır.
- **Sunucular için çok çekirdek (1.5.0):** kurulumlardaki aynı **Kur**. Paper sunucuları istenirse Folia'ya geçebilir: önce dünya yedeklenir ve **Geri dön** eski yazılıma döndürür.
- **Hile önleme (1.4.0):** tek bir anahtar, eklenti sunucularına Grim hile önleyicisini kurar.
- **X-ray önleme (1.3.0):** Paper, Purpur, Folia ve Leaf sunucuları cevherleri x-ray modlarından ve doku paketlerinden gizleyebilir (Ayarlar → X-ray önleme).
- **Şu an çevrimiçi (1.2.7):** sunucundaki oyuncular, birkaç saniyede bir canlı olarak denetlenir.
- **Yeniden başlat ve daha fazla menüsü (1.2.7):** Durdur'un yanında Yeniden başlat; adresi kopyala, klasörü aç, yedekle, ayarlar ve sil seçenekleri olan bir menü.
- **Dünyayı yeniden oluştur (1.4.0):** bir sunucuyu yeni bir dünyayla baştan başlat; eskisi Geri Dönüşüm Kutusu'na gider.
- **Yeniden kur (1.3.0):** bir sunucunun yazılımını yeniden kur ya da mod paketi dosyalarını geri getir. Dünya ve ayarlar kalır.
- **Anında silme ve oluşturma (1.3.0):** silinen bir sunucu hemen kaybolur; oluşturulmakta olan bir sunucu, ilerlemesiyle birlikte hemen listede görünür.
- **Java bayrakları (0.2.0):** ResinCraft'ın ayarlanmış bayrakları ya da mod paketinin kendi bayrakları (`user_jvm_args.txt`, başlatma betikleri, 1.2.7).
- **ResinCraft Panel (Panel 1.0.0):** sunucuları bir Linux makinesinde, kendi kurulumuyla çalıştır ve yönet.

## FreeMcHosting sunucuları (beta)

Bilgisayarın kapalıyken de çevrimiçi kalan ücretsiz Minecraft sunucuları. Onları **Ayarlar → FreeMcHosting**'den aç, sonra Sunucular sayfasında FreeMcHosting hesabını bağla.

- **Tek bir Sunucular listesi (2.2.0):** FreeMcHosting sunucuları bilgisayarındakilerin yanında durur. **Yeni sunucu** nerede çalışacağını sorar ve her sunucunun kendi sayfası var.
- **ResinCraft üzerinden bağla (2.2.0):** hesabını tarayıcıda bir kez bağla; sayfa seni ResinCraft'a geri getirir. Hesap oluştur, kredi bakiyeni tam olarak gör ve kredi kazan.
- **Onları çalıştır (2.2.0):** başlat, durdur, yeniden başlat ve zorla kapat; sunucunun günlüğü ve komutlarıyla konsol; özellikler, dosyalar, oyuncular ve EULA, hepsi başlatıcıda.
- **Modlar ve eklentiler (2.2.0):** onları bilgisayarındaki sunucularla aynı tarayıcıdan yükle ve yeniden kaldır. FreeMcHosting bir sunucunun hangi yazılımı çalıştırdığını söylemediğinde yazılımı ve sürümü sen seç.
- **Bir ResinCraft adresi (2.2.0):** oyuncular `<name>.rscraft.resincore.tech` adresine katılır ve doğrudan FreeMcHosting sunucuna gider.

## ResinCraft Relay: Mağaza ve adlar

- **Mağaza (1.5.0):** kenar çubuğundaki bir **Mağaza** sayfası relay ek hizmetlerini ve paketlerini satar; her biri tek bir Microsoft hesabı için. Birkaçını **Sepet**'e koy ve birlikte öde. Yıllık, 10 ayla aynı fiyattır.
- **Ödeme yolları (1.5.0):** bir kez kartla veya PromptPay ile (varsayılan, **Yenile** ile yenilenir), kartla otomatik yenileme (iptal edene kadar abonelik) ya da 1 kişi için bir TrueMoney angpao. Kart bilgileri doğrudan Stripe'a gider.
- **Resin Credit (2.1.0):** Mağaza için bir cüzdan. Bir arkadaşına adıyla hediye olarak kredi veya Mağaza ürünü gönder ve Mağaza geçmişini gör.
- **Promosyon ve hediye kodları (1.5.0):** promosyon kodları fiyattan düşer; hediye kodları bir hesaba satın alım ekler. Aynı sayfadan değiştir, iptal et veya yenile.
- **Sunucu önceliği (1.5.0):** bir ek hizmet sona erdiğinde her şey 3 gün daha çalışmaya devam eder. Ondan sonra **Sunucu önceliği** listenin (**Sunucular** sekmesinde, hesap başına bir tane) en üstündeki adlar ResinCraft Relay'i korur; geri kalanlar silinmez, yenileyene kadar duraklatılır.
- **Relay adları (1.5.0):** hesaplarınla ayrılmış her relay adını gör ve daha fazlasını iste. **Git**, bir adı kullanan sunucuyu, başka bir bilgisayarında olsa bile açar. Bir sunucuyu silmek adını serbest bırakır.
- **Gelen kutusu (2.1.0):** ResinCraft'tan haberler ve postalar, **ResinCraft Destek** talepleri ve katılabileceğin çekilişler (2.2.0). **ResinCraft Status** her şeyin çalışıp çalışmadığını gösterir.

## Kurulumlar

- **Çoğalt (0.1.0), dışa aktar** (Modrinth `.mrpack` veya CurseForge `.zip`, 1.0.5; ResinCraft `.resinpack`, 2.2.0) ve **kendi mod paketine dönüştür (1.1.0)**.
- **Başka bir kurulumdan kopyala (1.2.5):** dünyalar, gölgelendirici paketleri, kaynak paketleri ve oyun ayarları; modlar ve ayarları (config klasörü) 1.2.6'dan beri.
- **Düzenle:** gruplar (0.2.0), kendi sıran (0.3.1, sürükleyip diz), simgeler ve afişler (0.3.0) ve renkler (0.1.0). Kurulumlar yükleyicilerinin logosunu taşır (2.0.0).
- **Oyun kütüphaneleri (2.2.0):** kurulumları Steam'deki gibi başka disklerdeki klasörlerde tut: Ayarlar → Depolama, bir **Kurulacak yer** seçici ve kurulumları bunlar arasında taşıma. Takılı olmayan bir disk **Disk bağlı değil** olarak görünür.
- **Birden fazla seç (1.1.0):** birçok kurulumu aynı anda taşı, sil, çoğalt veya güncelle.
- **Sekmeler (0.1.0):** İçerik, Dünyalar, Sunucular, Ekran görüntüleri, Notlar, Dosyalar (yerleşik dosya yöneticisi ve düzenleyici, 0.2.0), Günlükler ve Ayarlar.
- **Anında açma/kapatma (1.2.7):** bir modu açmak veya kapatmak anında olur; yeniden adlandırma arka planda yapılır.
- **Anında silme ve oluşturma (1.3.0):** silinen bir kurulum hemen kaybolur ve arka planda Geri Dönüşüm Kutusu'na gider. Yüklenmekte olan bir mod paketi, ilerlemesi kartında görünerek hemen Kitaplık'ta belirir.
- **Komutlar ve ortam (1.2.0):** oyun başlamadan önce ve kapandıktan sonra çalışacak komutlar, ayrıca ortam değişkenleri.

## Hesaplar ve güvenlik

- **Microsoft ile giriş (0.1.0)**, oturum anahtarları şifreli saklanır. Tek oyunculu ve LAN için **çevrimdışı profiller (0.1.0)**. Java Edition'ı olmayan Microsoft hesapları için **Bedrock profilleri (1.0.0)**.
- **Resin Accounts (2.2.0):** Minecraft'ı olmayan oyuncular için. Boşta olan herhangi bir adı seç, çevrimdışı bir profil gibi çevrimdışı oyna ve e-postan ile iki adımlı doğrulamayla giriş yap.
- **Görünümler, pelerinler ve isim değiştirme (0.1.0).** Bir görünüm kitaplığı, oyuncu adından görünümler ve çevrimiçi arama (1.0.3); 3B görünüm görüntüleyici (1.1.0).
- **Kendi pelerinlerin (2.2.0):** pelerin tasarımcısında ya da bir resimden (HD de olur) bir pelerin tasarla, giy ve elitranda göster. **Resin Cosmetics** ile oyuncular onu oyunda görür (Fabric, Quilt, Forge ve NeoForge, 1.8.9 ile 26.4 arası). Pelerinler bildirilebilir.
- **Virüslü modlara karşı koruma (2.1.2):** bir mod paketi, bir mod veya bir bağlantıdan dosya yükledikten sonra modları (ve içlerindeki kütüphaneler) arka planda taranır. Her başlatma da denetlenir: zararlı yazılım içeren bir kurulum başlamaz. Ayarlar → Koruma her kurulumu tarar, bu bilgisayarı fractureiser için denetler ve karantinaya alınan dosyaları listeler. 2.2.0'dan beri tarama daha az yanlış alarm verir ve daha hızlıdır. Modları okur ve tam bir antivirüs değildir, o yüzden Windows Güvenliği'ni açık tut.
- **Güvenli Mod (2.2.0):** oyunları önce daha derin bir mod taramasıyla bir sanal alanda (sandbox) çalıştır (deneysel, varsayılan olarak kapalı, Windows).
- **İçinde sır yok (2.2.0):** başlatıcıda CurseForge anahtarı veya başka gizli bilgi yoktur; bunlar ResinCraft Relay'de kalır.

## Kontrolcüler ve VR

- **Kontrolcüler (1.6.0):** başlatıcıyı bir kontrolcüyle kullan. **Büyük ekran modu (2.0.0):** başlatıcı tam ekran, TV için yapılmış; tam kontrolcü desteği ve ekran klavyesiyle.
- **Resin Controller (2.1.2):** ResinCraft'ın kendi kontrolcü modu; **Kontrolcüyle oyna** onu bir kuruluma ekler. 2.2.0'dan beri ek kütüphane gerektirmez ve takılı kontrolcüler kendiliğinden bulunur.
- **VR'da oyna (2.2.0):** bir kurulumda **VR modu** Resin VR ekler; kurulum başına tek bir VR modu. Vivecraft gerektiren modlar onunla çalışır.

## Başka bir başlatıcıdan geçiş

- **İçe aktar (1.0.5):** Prism Launcher, MultiMC, Modrinth uygulaması, CurseForge uygulaması, ATLauncher, GDLauncher ve resmi Minecraft Launcher'dan kurulumları modları, dünyaları, paketleri ve ayarlarıyla birlikte, her sürücüden (2.1.0) içe aktar. Sunucular da içe aktarılabilir.
- **Başka bir bilgisayara taşı (1.1.1):** Ayarlar → Başka bir bilgisayara taşı her şeyi tek bir `.resincraft` dosyasına kaydeder; onu yeni bilgisayarda aç.

## Bedrock Edition (Windows)

- **Bedrock sayfası (0.3.1):** Minecraft for Windows ve Minecraft Preview'u yükle (1.0.0), güncelle ve onar (1.2.0), başlat ve kaldır (1.2.3) (önce dünyalar yedeklenir).

## Uygulama

- **Windows (0.1.0), macOS** (Apple Silicon ve Intel) **ve Linux** (x64 ve ARM64: AppImage, `.deb`, 1.2.0; `.tar.gz`, 1.2.4). 2.2.0'dan beri: **Windows on ARM**, Fedora ve openSUSE için bir **`.rpm`** ve Flatpak, AUR, COPR ve winget paketleri.
- **Yeni bir görünüm (2.0.0):** daha sade bir başlık, resim ağırlıklı bir Ana sayfa ve resim öncelikli kurulum kartları; 2.2.0'da bu web sitesindekine benzer bir başlıkla düz, koyu bir tasarım ve ilk açılışta bir karşılama ekranı olarak yeniden tasarlandı. **Klasik düzen (2.1.0)** 1.6'nın kenar çubuğunu korur. Bir **Arayüz boyutu** ayarı (2.1.0) ve kendi başına kayan bir Ayarlar menüsü (2.2.0).
- **Temalar:** Koyu, Açık ve Sistem (0.1.0); Obsidyen, Derin Arduvaz, Kiraz, Nether ve End (1.3.0). **Tema oluştur (1.3.0):** kendi teman; her renk için **İnce ayar** (renk seçiciler) ve uygulamanın bölümleri için CSS (1.3.2). Aralık'ta kar ve 20 ile 31 Aralık arasında bir Noel teması (2.1.1).
- **Temaları paylaş (1.3.2):** resmi ve CSS'iyle birlikte bir `.rctheme` dosyası olarak **Dışa aktar**; **Tema içe aktar** ya da dosyaya çift tıkla (1.4.0).
- **Özel CSS (1.3.0):** istediğin temanın üstüne kendi CSS'in, şu anki renklerden başlayarak; renkleri, uygulamanın bölümlerini ve hazır örnekleri anlatan yerleşik bir rehberle.
- Bir de gizli bir sürpriz var (1.3.0). Konami kodunu dene.
- **16 dil (0.1.0):** English, Deutsch, Español, Français, Bahasa Indonesia, Italiano, 日本語, 한국어, Polski, Português (Brasil), Русский, ไทย, Türkçe, Tiếng Việt, 简体中文, 繁體中文.
- **Güncellemeler (0.3.0):** otomatik olarak denetlenir. Başlık çubuğunda bir **Güncelle** butonu (1.2.7). Kararlı veya Beta güncellemeler; seçtiğin kanal değişmeden kalır (2.1.0). 2.2.0'dan beri eski başlatıcı geç kapansa bile güncelleme tamamlanır.
  - Oyunlar veya sunucular çalışırken **Kapat ve güncelle** (1.2.7).
  - Arka planda **Sessiz güncelle** (1.2.7).
- **Sistem tepsisinde çalışmaya devam et (1.2.7):** pencereyi kapatınca sunucular, Discord botu, uzaktan kontrol ve indirmeler çalışmaya devam eder. 2.2.0'dan beri varsayılan olarak açık; tepsi menüsünde son oyunlarınla.
- **Windows yükleyicileri:** `.exe` (0.1.0), yönetilen kurulumlar için bir `.msi` (1.2.10) ve **ResinCraft Setup (1.3.0)**: her zaman en yeni sürümü yükleyen, bağlantısı hiç değişmeyen küçük bir yükleyici.
- **Depolama yöneticisi (1.1.0):** kurulumları başka bir sürücüde tut. Oraya **Kurulumları taşı** ya da **Taşımadan kullan** (1.4.1).
- **ResinCraft'ı yeniden kur (1.3.0):** Ayarlar → Güncellemeler, uygulamayı onarmak için onu kendi üstüne yeniden kurar. Kurulumlar, hesaplar ve ayarlar kalır.
- Ayarlar'da **Ayarları sıfırla** ve **ResinCraft'ı kaldır (1.4.0)**.
- **Daha hafif ve daha kararlı (1.5.0):** başlatıcı ve sunucular daha az RAM kullanır, sunucular daha hızlı başlar. İndirmeler, kopan bir bağlantının durduğu yerden devam eder; sağlama toplamı yanlış olan bir dosya 3 denemeden sonra durur. 2.0.0'dan beri başlatıcı öndeyken yaklaşık 40 ile 70 MB kullanır.
- **HTTPS pencere (1.5.0):** başlatıcı penceresi, kartla ödemelerin gerektirdiği HTTPS'i kullanır. Ayarlar, gruplar ve gizlenen güncellemeler ilk açılışta aktarılır.
