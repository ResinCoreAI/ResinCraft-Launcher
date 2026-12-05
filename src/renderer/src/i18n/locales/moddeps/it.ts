// Italian. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: aggiunto {mods}, che serve ad altre mod",
  'moddeps.notFound': "{instance}: {who} richiede {dep}, che non è stata trovata per questa versione di Minecraft e questo mod loader",
  'engine.autodeps.title': "Aggiunta delle mod richieste da altre mod",
  'engine.autodeps.finding': "Ricerca di {id} (richiesta da {by})"
}
export default dict
