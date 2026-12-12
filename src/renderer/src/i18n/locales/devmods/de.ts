// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Dev-Mods ({count})",
  "servers.admin.dev.mods.lead": "Die neuesten Jars unserer eigenen Mods, hochgeladen mit release-dev-mod.bat. Entwickler und Launcher-Admins bekommen jede als Version dieser Mod, auch bevor sie auf GitHub ist. Eine neue Version ersetzt die alte.",
  "servers.admin.dev.mods.none": "Noch keine Dev-Mods.",
  "servers.admin.dev.mods.files": {"one": "{count} Datei", "other": "{count} Dateien"},
  "servers.admin.dev.mods.partly": "{ready} von {count} Dateien hochgeladen",
  "servers.admin.dev.mods.remove": "Entfernen",
  "servers.admin.dev.mods.removeTitle": "Dev-Mod entfernen",
  "servers.admin.dev.mods.removeConfirm": "Den Dev-Build von {name} {version} entfernen? Spieler behalten, was sie installiert haben.",
  "servers.admin.dev.mods.removed": "{name} entfernt",
}

export default dict
