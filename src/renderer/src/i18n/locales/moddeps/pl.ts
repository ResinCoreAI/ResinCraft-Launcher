// Polish. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: dodano {mods}, których potrzebują inne mody",
  'moddeps.notFound': "{instance}: {who} potrzebuje {dep}, ale nie znaleziono wersji dla tej wersji Minecrafta i tego loadera modów",
  'engine.autodeps.title': "Dodawanie modów potrzebnych innym modom",
  'engine.autodeps.finding': "Szukanie {id} (potrzebne dla {by})",
  'moddeps.alsoUpdated': "{instance}: zaktualizowano też {mod} {from} → {to}, bo {who} potrzebuje {range}",
  'moddeps.loader.title': "Potrzebny jest nowszy {loader}",
  'moddeps.loader.body': "ResinCraft może zaktualizować {loader} do najnowszej wersji, którą przyjmują te mody, a potem je zainstalować. Wersję loadera można później zmienić w ustawieniach instancji.",
  'moddeps.loader.update': "Zaktualizuj {loader} i zainstaluj",
  'moddeps.loader.done': "{instance}: {loader} zaktualizowany do {version}",
  'moddeps.loader.failed': "Nie udało się zaktualizować {loader}: {error}",
  'engine.fit.checking': "Sprawdzanie, która wersja {name} pasuje",
  'engine.fit.conflict': "Nie dodano: {name} potrzebuje {dep} {range}, ta instancja ma {dep} {have} i żadna wersja {dep} nie pasuje do wszystkich modów",
  'engine.fit.needsJava': "{name} potrzebuje Javy {want}; Minecraft {mc} działa na Javie {have}",
  'engine.fit.needsLoader': "{name} potrzebuje {loader} {want}; ta instancja ma {have}",
  'engine.fit.noLoader': "Żadna wersja {loader} dla Minecrafta {mc} nie jest wystarczająco nowa",
  'engine.fit.refused': "Nie dodano: {who} potrzebuje {name} {range}, a żadna wersja {name} dla tej wersji Minecrafta i tego loadera nie mieści się w tym zakresie",
  'engine.fit.updating': "Aktualizowanie {name} do {version} dla {who}"
}
export default dict
