// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Mods Dev ({count})",
  "servers.admin.dev.mods.lead": "Los jars más nuevos de nuestros propios mods, subidos con release-dev-mod.bat. Los desarrolladores y los administradores del launcher reciben cada uno como una versión de ese mod, incluso antes de que esté en GitHub. Una versión nueva reemplaza a la anterior.",
  "servers.admin.dev.mods.none": "Todavía no hay mods Dev.",
  "servers.admin.dev.mods.files": {"one": "{count} archivo", "other": "{count} archivos"},
  "servers.admin.dev.mods.partly": "{ready} de {count} archivos subidos",
  "servers.admin.dev.mods.remove": "Quitar",
  "servers.admin.dev.mods.removeTitle": "Quitar el mod Dev",
  "servers.admin.dev.mods.removeConfirm": "¿Quitar la versión Dev de {name} {version}? Los jugadores conservan lo que instalaron.",
  "servers.admin.dev.mods.removed": "{name} quitado",
}

export default dict
