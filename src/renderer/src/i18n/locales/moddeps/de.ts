// German. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: {mods} hinzugefügt, die andere Mods brauchen",
  'moddeps.notFound': "{instance}: {who} braucht {dep}, das für diese Minecraft-Version und diesen Mod-Loader nicht gefunden wurde",
  'engine.autodeps.title': "Mods hinzufügen, die andere Mods brauchen",
  'engine.autodeps.finding': "Suche {id} (gebraucht von {by})",
  'moddeps.alsoUpdated': "{instance}: auch {mod} {from} → {to} aktualisiert, weil {who} {range} braucht",
  'moddeps.loader.title': "Ein neuerer {loader} wird gebraucht",
  'moddeps.loader.body': "ResinCraft kann {loader} auf die neueste Version aktualisieren, die diese Mods annehmen, und sie dann installieren. Die Loader-Version lässt sich später in den Instanz-Einstellungen ändern.",
  'moddeps.loader.update': "{loader} aktualisieren und installieren",
  'moddeps.loader.done': "{instance}: {loader} auf {version} aktualisiert",
  'moddeps.loader.failed': "{loader} konnte nicht aktualisiert werden: {error}",
  'engine.fit.checking': "Prüfe, welche Version von {name} passt",
  'engine.fit.conflict': "Nicht hinzugefügt: {name} braucht {dep} {range}, diese Instanz hat {dep} {have}, und keine Version von {dep} passt zu allen Mods",
  'engine.fit.needsJava': "{name} braucht Java {want}; Minecraft {mc} läuft mit Java {have}",
  'engine.fit.needsLoader': "{name} braucht {loader} {want}; diese Instanz hat {have}",
  'engine.fit.noLoader': "Keine Version von {loader} für Minecraft {mc} ist neu genug",
  'engine.fit.refused': "Nicht hinzugefügt: {who} braucht {name} {range}, und keine Version von {name} für diese Minecraft-Version und diesen Loader liegt darin",
  'engine.fit.updating': "Aktualisiere {name} auf {version} für {who}"
}
export default dict
