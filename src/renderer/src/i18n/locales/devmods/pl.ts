// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Mody Dev ({count})",
  "servers.admin.dev.mods.lead": "Najnowsze jary naszych własnych modów, wysłane przez release-dev-mod.bat. Deweloperzy i administratorzy launchera dostają każdy jako wersję tego moda, nawet zanim trafi na GitHub. Nowa wersja zastępuje starą.",
  "servers.admin.dev.mods.none": "Nie ma jeszcze modów Dev.",
  "servers.admin.dev.mods.files": {"one": "{count} plik", "few": "{count} pliki", "many": "{count} plików", "other": "{count} pliku"},
  "servers.admin.dev.mods.partly": "Wysłano {ready} z {count} plików",
  "servers.admin.dev.mods.remove": "Usuń",
  "servers.admin.dev.mods.removeTitle": "Usuń mod Dev",
  "servers.admin.dev.mods.removeConfirm": "Usunąć wersję Dev moda {name} {version}? Gracze zachowają to, co zainstalowali.",
  "servers.admin.dev.mods.removed": "Usunięto {name}",
}

export default dict
