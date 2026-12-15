// Turkish. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: diğer modların ihtiyaç duyduğu {mods} eklendi",
  'moddeps.notFound': "{instance}: {who} için {dep} gerekiyor, ancak bu Minecraft sürümü ve mod yükleyici için bulunamadı",
  'engine.autodeps.title': "Diğer modların ihtiyaç duyduğu modlar ekleniyor",
  'engine.autodeps.finding': "{id} aranıyor ({by} için gerekli)",
  'moddeps.alsoUpdated': "{instance}: {who} {range} istediği için {mod} da {from} → {to} güncellendi",
  'moddeps.loader.title': "Daha yeni bir {loader} gerekiyor",
  'moddeps.loader.body': "ResinCraft, {loader} sürümünü bu modların kabul ettiği en yeni sürüme güncelleyip ardından onları kurabilir. Yükleyici sürümünü daha sonra örnek ayarlarından değiştirebilirsin.",
  'moddeps.loader.update': "{loader} güncelle ve kur",
  'moddeps.loader.done': "{instance}: {loader} {version} sürümüne güncellendi",
  'moddeps.loader.failed': "{loader} güncellenemedi: {error}",
  'engine.fit.checking': "{name} için uygun sürüm kontrol ediliyor",
  'engine.fit.conflict': "Eklenmedi: {name} için {dep} {range} gerekiyor, bu örnekte {dep} {have} var ve hiçbir {dep} sürümü tüm modlara uymuyor",
  'engine.fit.needsJava': "{name} için Java {want} gerekiyor; Minecraft {mc} Java {have} ile çalışır",
  'engine.fit.needsLoader': "{name} için {loader} {want} gerekiyor; bu örnekte {have} var",
  'engine.fit.noLoader': "Minecraft {mc} için yeterince yeni bir {loader} sürümü yok",
  'engine.fit.refused': "Eklenmedi: {who} için {name} {range} gerekiyor ve bu Minecraft sürümü ve yükleyici için bu aralıkta bir {name} sürümü yok",
  'engine.fit.updating': "{who} için {name}, {version} sürümüne güncelleniyor"
}
export default dict
