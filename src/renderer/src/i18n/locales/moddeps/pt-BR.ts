// Portuguese (Brazil). Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: {mods} adicionado, pois outros mods precisam dele",
  'moddeps.notFound': "{instance}: {who} precisa de {dep}, que não foi encontrado para esta versão do Minecraft e este carregador de mods",
  'engine.autodeps.title': "Adicionando mods de que outros mods precisam",
  'engine.autodeps.finding': "Procurando {id} (necessário para {by})"
}
export default dict
