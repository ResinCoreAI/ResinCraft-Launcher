// Turkish. Game libraries: keys and {placeholders} match ../../en/gamelib.ts and the engine's gamelib.* strings.
import type { GameLibStrings } from './types'

const dict: GameLibStrings = {
  'gamelib.title': "Oyun kitaplıkları",
  'gamelib.lead':
    "Kurulumları birden fazla sürücüde tut. Her oyun kitaplığı kurulumların tamamını (dünyalar, modlar, yapılandırmalar) tutar; Minecraft'ın ortak dosyaları ana kitaplıkta kalır. Bir kurulum eklerken oyun kitaplığını sen seçersin.",
  'gamelib.main': "Ana kitaplık",
  'gamelib.onDrive': "{label} ({drive})",
  'gamelib.onDriveNoLabel': "{drive} sürücüsü",
  'gamelib.number': "#{n}",
  'gamelib.default': "Varsayılan",
  'gamelib.notConnected': "Disk bağlı değil",
  'gamelib.missingHint': {
    one: "Bu diskte {count} kurulum var. Oynamak için diski tak; kurulum olduğu gibi geri gelir.",
    other: "Bu diskte {count} kurulum var. Oynamak için diski tak; kurulumlar olduğu gibi geri gelir."
  },
  'gamelib.space': "{total} içinde {free} boş",
  'gamelib.instances': { one: "{count} kurulum", other: "{count} kurulum" },
  'gamelib.uses': "kurulumlar {size} kullanıyor",
  'gamelib.free': "{free} boş",
  'gamelib.makeDefault': "Varsayılan yap",
  'gamelib.defaultSet': "Yeni kurulumlar artık şuraya gidecek: {name}",
  'gamelib.add': "Oyun kitaplığı ekle…",
  'gamelib.addHint': "Daha fazla kurulum tutmak için başka bir sürücüdeki bir klasörü ekle.",
  'gamelib.added': "{path} artık bir oyun kitaplığı",
  'gamelib.addTitle': "Oyun kitaplığı ekle",
  'gamelib.addSubtitle': 'Bir sürücü ya da herhangi bir klasör seç. Oraya koyduğun kurulumlar, içindeki "instances" klasöründe tutulur.',
  'gamelib.addConfirm': "Kitaplığı ekle",
  'gamelib.addOk': "Kullanılabilir: orada {free} boş.",
  'gamelib.existing': {
    one: "Burada zaten {count} ResinCraft kurulumu var: eklendikten sonra Kitaplık'ta görünür.",
    other: "Burada zaten {count} ResinCraft kurulumu var: eklendikten sonra Kitaplık'ta görünürler."
  },
  'gamelib.noOtherDrives': "Her sürücüde zaten bir oyun kitaplığı var. Bir tane daha eklemek için bir klasör yaz.",
  'gamelib.pickTitle': "Oyun kitaplığı için bir klasör seç",
  'gamelib.remove': "Kitaplığı kaldır",
  'gamelib.removed': "{path} artık bir oyun kitaplığı değil",
  'gamelib.removeTitle': "{name} kaldırılsın mı?",
  'gamelib.removeHint': "ResinCraft, kurulumlar için artık {path} konumunu kullanmaz. Klasördeki hiçbir şey silinmez.",
  'gamelib.removeStuck': {
    one: "İçinde hâlâ {count} kurulum var. Önce onu başka bir oyun kitaplığına taşı (Kurulum → Ayarlar → Başka bir oyun kitaplığına taşı), sonra bunu kaldır.",
    other: "İçinde hâlâ {count} kurulum var. Önce onları başka bir oyun kitaplığına taşı (Kurulum → Ayarlar → Başka bir oyun kitaplığına taşı), sonra bunu kaldır."
  },
  'gamelib.forget': "Kitaplığı unut",
  'gamelib.forgetHint': {
    one: "Diski bağlı değil ve içinde {count} kurulum vardı. Kitaplığı unutursan kurulum burada gizlenir; dosyaları diskte {path} içinde kalır ve o klasörü daha sonra yeniden eklersen geri gelir.",
    other: "Diski bağlı değil ve içinde {count} kurulum vardı. Kitaplığı unutursan kurulumlar burada gizlenir; dosyaları diskte {path} içinde kalır ve o klasörü daha sonra yeniden eklersen geri gelirler."
  },
  'gamelib.installTo': "Kurulacak yer",
  'gamelib.tooSmall': "Bunun için yaklaşık {need} gerekiyor, ancak o sürücüde yalnızca {free} boş.",
  'gamelib.choose.title': "Nereye kurulsun?",
  'gamelib.choose.titleNamed': "{name} nereye kurulsun?",
  'gamelib.choose.estimate': "Yaklaşık {size} yer kaplar.",
  'gamelib.choose.install': "Buraya kur",
  'gamelib.section': "Oyun kitaplığı",
  'gamelib.move.button': "Başka bir oyun kitaplığına taşı…",
  'gamelib.move.closeFirst': "Taşımak için oyunu kapat.",
  'gamelib.move.title': "Taşı: {name}",
  'gamelib.move.subtitle':
    "Önce kopyalanır ve kontrol edilir, sonra eski kopya silinir. İptal edersen ya da bir şey ters giderse, şu an olduğu yerde kalır.",
  'gamelib.move.confirm': "Taşı",
  'gamelib.move.done': "{name} artık şurada: {library}",
  'gamelib.card.diskMissing': "Disk bağlı değil",
  'gamelib.card.diskMissingToast': "{name}, bağlı olmayan bir diskte ({path}). Oynamak için diski tak.",

  'engine.gamelib.already': "{path} zaten bir oyun kitaplığı.",
  'engine.gamelib.alreadyThere': "{name} zaten o oyun kitaplığında.",
  'engine.gamelib.diskFull': "O kitaplığın sürücüsü dolu. Kurulum olduğu yerde kalıyor.",
  'engine.gamelib.inTheWay': "{path} zaten var. Önce onu taşı ya da yeniden adlandır.",
  'engine.gamelib.isHome': "Bu, başlatıcının kendi klasörü. Başka bir sürücüde bir klasör seç.",
  'engine.gamelib.isMain': "Bu zaten ana kitaplığın.",
  'engine.gamelib.libNotConnected': "{path} konumunun diski bağlı değil. Diski tak ya da başka bir oyun kitaplığı seç.",
  'engine.gamelib.mainStays': "Ana kitaplık kaldırılamaz. Bunun yerine nerede tutulduğunu değiştir.",
  'engine.gamelib.moveFailed': "Kurulum taşınamadı ({reason}). Olduğu yerde kalıyor.",
  'engine.gamelib.moving': "Bu kurulum başka bir oyun kitaplığına taşınıyor. Bitmesini bekle.",
  'engine.gamelib.nested': "Bu klasör başka bir oyun kitaplığının içinde ya da bir kitaplık içeriyor ({path}). Ayrı bir klasör seç.",
  'engine.gamelib.nestedMain': "Bu klasör ana kitaplığının ({path}) içinde ya da onu içeriyor. Ayrı bir klasör seç.",
  'engine.gamelib.noRecycleBin': "{name} çıkarılabilir bir diskte ve o diskte Geri Dönüşüm Kutusu yok: orada silmek kalıcı olur. Önce başka bir oyun kitaplığına taşı ya da klasörünü kendin sil.",
  'engine.gamelib.noSpace': "Taşıma için {need} gerekiyor, ancak o sürücüde yalnızca {free} boş.",
  'engine.gamelib.notConnected': "{name}, bağlı olmayan bir diskte ({path}). Oynamak için diski tak.",
  'engine.gamelib.notEmpty': "{path} içinde hâlâ {count} kurulum var. Önce onları başka bir oyun kitaplığına taşı.",
  'engine.gamelib.serversLeft': "{path} içinde hâlâ {count} sunucu var. Önce onları sil.",
  'engine.gamelib.notEmptyMissing': "{path} içinde {count} kurulum vardı ve diski bağlı değil. Taşımak için diski tak ya da kitaplığı unut.",
  'engine.gamelib.oneAtATime': "Başka bir kurulum taşınıyor. Bitmesini bekle.",
  'engine.gamelib.running': "Önce kapat: {name} hâlâ çalışıyor.",
  'engine.gamelib.task': "{name}, {path} konumuna taşınıyor",
  'engine.gamelib.unknown': "Bu oyun kitaplığı artık Ayarlar → Depolama içinde yok.",
  'engine.gamelib.verifyFailed': "{path} doğru kopyalanmadı. Kurulum olduğu yerde kalıyor.",
  'engine.storage.isLibrary': "{path} oyun kitaplıklarından biri. Onun dışında bir klasör seç."
}

export default dict
