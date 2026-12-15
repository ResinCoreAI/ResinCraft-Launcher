// Russian. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: добавлено {mods} — это нужно другим модам",
  'moddeps.notFound': "{instance}: {who} требует {dep}, но для этой версии Minecraft и этого загрузчика модов он не найден",
  'engine.autodeps.title': "Добавление модов, нужных другим модам",
  'engine.autodeps.finding': "Поиск {id} (нужен для {by})",
  'moddeps.alsoUpdated': "{instance}: также обновлён {mod} {from} → {to}, потому что {who} нужен {range}",
  'moddeps.loader.title': "Нужен более новый {loader}",
  'moddeps.loader.body': "ResinCraft может обновить {loader} до новейшей версии, которую принимают эти моды, и затем установить их. Версию загрузчика можно позже изменить в настройках сборки.",
  'moddeps.loader.update': "Обновить {loader} и установить",
  'moddeps.loader.done': "{instance}: {loader} обновлён до {version}",
  'moddeps.loader.failed': "Не удалось обновить {loader}: {error}",
  'engine.fit.checking': "Проверка, какая версия {name} подходит",
  'engine.fit.conflict': "Не добавлено: {name} нужен {dep} {range}, в этой сборке {dep} {have}, и ни одна версия {dep} не подходит всем модам",
  'engine.fit.needsJava': "{name} нужна Java {want}; Minecraft {mc} работает на Java {have}",
  'engine.fit.needsLoader': "{name} нужен {loader} {want}; в этой сборке {have}",
  'engine.fit.noLoader': "Нет достаточно новой версии {loader} для Minecraft {mc}",
  'engine.fit.refused': "Не добавлено: {who} нужен {name} {range}, и ни одна версия {name} для этой версии Minecraft и загрузчика не входит в этот диапазон",
  'engine.fit.updating': "Обновление {name} до {version} для {who}"
}
export default dict
