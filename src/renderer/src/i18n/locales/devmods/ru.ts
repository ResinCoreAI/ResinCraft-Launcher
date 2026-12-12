// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Dev-моды ({count})",
  "servers.admin.dev.mods.lead": "Самые новые jar наших собственных модов, загруженные через release-dev-mod.bat. Разработчики и администраторы лаунчера получают каждый как версию этого мода, даже до выхода на GitHub. Новая версия заменяет старую.",
  "servers.admin.dev.mods.none": "Dev-модов пока нет.",
  "servers.admin.dev.mods.files": {"one": "{count} файл", "few": "{count} файла", "many": "{count} файлов", "other": "{count} файла"},
  "servers.admin.dev.mods.partly": "Загружено {ready} из {count} файлов",
  "servers.admin.dev.mods.remove": "Удалить",
  "servers.admin.dev.mods.removeTitle": "Удалить Dev-мод",
  "servers.admin.dev.mods.removeConfirm": "Удалить сборку Dev для {name} {version}? У игроков останется то, что они установили.",
  "servers.admin.dev.mods.removed": "{name} удалён",
}

export default dict
