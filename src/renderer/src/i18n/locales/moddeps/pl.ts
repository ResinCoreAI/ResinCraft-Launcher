// Polish. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: dodano {mods}, których potrzebują inne mody",
  'moddeps.notFound': "{instance}: {who} potrzebuje {dep}, ale nie znaleziono wersji dla tej wersji Minecrafta i tego loadera modów",
  'engine.autodeps.title': "Dodawanie modów potrzebnych innym modom",
  'engine.autodeps.finding': "Szukanie {id} (potrzebne dla {by})"
}
export default dict
