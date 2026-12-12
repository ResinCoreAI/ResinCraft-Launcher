// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Mods Dev ({count})",
  "servers.admin.dev.mods.lead": "Les jars les plus récents de nos propres mods, envoyés avec release-dev-mod.bat. Les développeurs et les administrateurs du launcher reçoivent chacun comme une version de ce mod, même avant sa sortie sur GitHub. Une nouvelle version remplace l’ancienne.",
  "servers.admin.dev.mods.none": "Aucun mod Dev pour l’instant.",
  "servers.admin.dev.mods.files": {"one": "{count} fichier", "other": "{count} fichiers"},
  "servers.admin.dev.mods.partly": "{ready} fichiers envoyés sur {count}",
  "servers.admin.dev.mods.remove": "Retirer",
  "servers.admin.dev.mods.removeTitle": "Retirer le mod Dev",
  "servers.admin.dev.mods.removeConfirm": "Retirer la version Dev de {name} {version} ? Les joueurs gardent ce qu’ils ont installé.",
  "servers.admin.dev.mods.removed": "{name} retiré",
}

export default dict
