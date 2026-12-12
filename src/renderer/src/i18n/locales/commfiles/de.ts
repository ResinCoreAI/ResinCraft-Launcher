// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "Dateien zum Posten wählen",
  "community.files.pickMany": "Dateien wählen",
  "community.files.pickManyHint": "Eine oder mehrere Dateien, je höchstens {max}. Version, Minecraft-Versionen und Loader werden aus den Dateien gelesen.",
  "community.files.reading": "Datei wird gelesen…",
  "community.files.remove": "Diese Datei entfernen",
  "community.files.note.plugin": "Das sieht nach einem Server-Plugin (plugin.yml) aus, nicht nach einer Mod. Spieler können es keiner Instanz hinzufügen.",
  "community.files.note.noInfo": "In dieser Datei wurde nichts zu Versionen gefunden. Bitte selbst ausfüllen.",
  "community.files.note.anyVersion": "Die Datei sagt, dass sie mit jeder Minecraft-Version läuft. Wähle die, die du getestet hast.",
  "community.files.note.trimmed": "Sie deckt mehr als {max} Minecraft-Versionen ab, daher wurden die neuesten {max} gewählt.",
  "community.files.mcAdd": "Versionen hinzufügen",
  "community.files.mcSearch": "Versionen suchen",
  "community.files.mcDone": "Fertig",
  "community.files.mcClear": "Leeren",
  "community.files.mcLine": "Alle {line}",
  "community.files.mcNone": "Noch keine gewählt",
  "community.files.mcRemove": "{version} entfernen",
  "community.files.sendMany": {"one": "{count} Datei posten", "other": "{count} Dateien posten"},
  "community.files.addedMany": {"one": "{count} Datei hinzugefügt", "other": "{count} Dateien hinzugefügt"},
  "community.files.tooMany": "Höchstens {max} Dateien auf einmal",
  "community.files.needs": "Jede Datei braucht eine Version, Minecraft-Versionen und Loader",
  "community.files.sameVersion": "Dateien mit derselben Version werden zusammen gezeigt.",
}

export default dict
