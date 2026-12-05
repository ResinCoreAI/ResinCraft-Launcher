// Russian. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: добавлено {mods} — это нужно другим модам",
  'moddeps.notFound': "{instance}: {who} требует {dep}, но для этой версии Minecraft и этого загрузчика модов он не найден",
  'engine.autodeps.title': "Добавление модов, нужных другим модам",
  'engine.autodeps.finding': "Поиск {id} (нужен для {by})"
}
export default dict
