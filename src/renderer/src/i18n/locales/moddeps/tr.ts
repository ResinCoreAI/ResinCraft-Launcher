// Turkish. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: diğer modların ihtiyaç duyduğu {mods} eklendi",
  'moddeps.notFound': "{instance}: {who} için {dep} gerekiyor, ancak bu Minecraft sürümü ve mod yükleyici için bulunamadı",
  'engine.autodeps.title': "Diğer modların ihtiyaç duyduğu modlar ekleniyor",
  'engine.autodeps.finding': "{id} aranıyor ({by} için gerekli)"
}
export default dict
