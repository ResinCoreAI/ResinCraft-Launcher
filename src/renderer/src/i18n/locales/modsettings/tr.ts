// Turkish. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': 'Mod ayarları',
  'modSettings.modsTab': 'Modlar',
  'modSettings.loading': 'Yapılandırma dosyaları aranıyor…',
  'modSettings.search': 'Mod ara',
  'modSettings.searchSettings': 'Ayar ara',
  'modSettings.files': { one: '{count} dosya', other: '{count} dosya' },
  'modSettings.off': 'Kapalı',
  'modSettings.other': 'Diğer yapılandırma dosyaları',
  'modSettings.noMods': '“{query}” ile eşleşen mod yok.',
  'modSettings.none.title': 'Henüz yapılandırma dosyası yok',
  'modSettings.none.body': 'Modlar, oyun onlarla ilk kez açıldığında yapılandırma dosyalarını oluşturur. Bir kez oyna, sonra buraya geri dön.',
  'modSettings.pick': 'Ayarlarını görmek için bir mod seç.',

  'modSettings.appliesNow': 'Hemen geçerli',
  'modSettings.appliesNow.hint': 'Bu mod, oyun çalışırken ayarlarını yeniden yükler; yani değişiklik kaydettiğin anda işe yarar.',
  'modSettings.appliesRestart': 'Yeniden başlatınca geçerli',
  'modSettings.appliesRestart.hint': 'Oyun bu ayarları açılırken okur. Kaydet, sonra kullanmak için oyunu yeniden başlat.',
  'modSettings.restart': 'Oyunu yeniden başlat',
  'modSettings.restart.hint': 'Değişikliklerini kaydeder, oyunu yeniden başlatır ve seni dünyana ya da sunucuna geri götürür.',

  'modSettings.view.form': 'Ayarlar',
  'modSettings.view.raw': 'Düz metin',
  'modSettings.file': 'Yapılandırma dosyası',
  'modSettings.revert': 'Değişiklikleri geri al',
  'modSettings.saved': '{name} kaydedildi',
  'modSettings.savedRestart': '{name} kaydedildi. Oyun yeniden başlayınca geçerli olur.',
  'modSettings.general': 'Genel',
  'modSettings.noForm': 'Bu dosyada formun gösterebileceği ayar yok. Düz metin olarak düzenle.',
  'modSettings.parseError': 'Bu dosya {format} olarak okunamadı, bu yüzden düz metin olarak açılıyor: {error}',
  'modSettings.rawOnly': 'Düz metin olarak düzenle',
  'modSettings.noMatch': '“{query}” ile eşleşen ayar yok.',
  'modSettings.list.add': 'Ekle',
  'modSettings.list.remove': 'Kaldır: {item}',
  'modSettings.list.empty': 'Liste boş.',
  'modSettings.number.invalid': 'Bir sayı gir',
  'modSettings.number.range': '{min} ile {max} arası',
  'modSettings.number.min': 'En az {min}',
  'modSettings.number.max': 'En fazla {max}',

  'modSettings.disk.changed': 'Sen düzenlerken bu dosya diskte değişti (oyun kaydetmiş olabilir).',
  'modSettings.disk.reload': 'Yeni sürümü yükle',
  'modSettings.disk.keep': 'Değişikliklerimi koru',
  'modSettings.disk.reloaded': '{name} diskte değişti ve yeniden yüklendi.',
  'modSettings.tooLarge': 'Bu dosya burada düzenlemek için fazla büyük ({size}). Bunun yerine Dosyalar sekmesinde aç.',
  'modSettings.binary': 'Bu dosya metin değil, bu yüzden burada düzenlenemez.',
  'modSettings.missing': 'Bu dosya artık yok. Mod onu taşımış ya da silmiş olabilir.'
}

export default dict
