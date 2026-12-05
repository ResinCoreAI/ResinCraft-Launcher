// German. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: {mods} hinzugefügt, die andere Mods brauchen",
  'moddeps.notFound': "{instance}: {who} braucht {dep}, das für diese Minecraft-Version und diesen Mod-Loader nicht gefunden wurde",
  'engine.autodeps.title': "Mods hinzufügen, die andere Mods brauchen",
  'engine.autodeps.finding': "Suche {id} (gebraucht von {by})"
}
export default dict
