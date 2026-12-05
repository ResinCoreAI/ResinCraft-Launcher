// Spanish. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: se añadió {mods}, que otros mods necesitan",
  'moddeps.notFound': "{instance}: {who} necesita {dep}, y no se encontró para esta versión de Minecraft y este cargador de mods",
  'engine.autodeps.title': "Añadiendo mods que otros mods necesitan",
  'engine.autodeps.finding': "Buscando {id} (lo necesita {by})"
}
export default dict
