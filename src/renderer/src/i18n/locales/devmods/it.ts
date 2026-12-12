// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Mod Dev ({count})",
  "servers.admin.dev.mods.lead": "I jar più recenti delle nostre mod, caricati con release-dev-mod.bat. Sviluppatori e amministratori del launcher ricevono ciascuno come versione di quella mod, anche prima che sia su GitHub. Una nuova versione sostituisce la vecchia.",
  "servers.admin.dev.mods.none": "Ancora nessuna mod Dev.",
  "servers.admin.dev.mods.files": {"one": "{count} file", "other": "{count} file"},
  "servers.admin.dev.mods.partly": "{ready} di {count} file caricati",
  "servers.admin.dev.mods.remove": "Rimuovi",
  "servers.admin.dev.mods.removeTitle": "Rimuovi la mod Dev",
  "servers.admin.dev.mods.removeConfirm": "Rimuovere la build Dev di {name} {version}? I giocatori tengono ciò che hanno installato.",
  "servers.admin.dev.mods.removed": "{name} rimossa",
}

export default dict
