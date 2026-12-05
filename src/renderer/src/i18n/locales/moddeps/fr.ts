// French. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance} : {mods} ajouté, car d’autres mods en ont besoin",
  'moddeps.notFound': "{instance} : {who} a besoin de {dep}, introuvable pour cette version de Minecraft et ce chargeur de mods",
  'engine.autodeps.title': "Ajout des mods dont d’autres mods ont besoin",
  'engine.autodeps.finding': "Recherche de {id} (requis par {by})"
}
export default dict
