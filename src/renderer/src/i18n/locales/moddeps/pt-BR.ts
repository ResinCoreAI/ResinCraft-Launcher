// Portuguese (Brazil). Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: {mods} adicionado, pois outros mods precisam dele",
  'moddeps.notFound': "{instance}: {who} precisa de {dep}, que não foi encontrado para esta versão do Minecraft e este carregador de mods",
  'engine.autodeps.title': "Adicionando mods de que outros mods precisam",
  'engine.autodeps.finding': "Procurando {id} (necessário para {by})",
  'moddeps.alsoUpdated': "{instance}: {mod} também foi atualizado {from} → {to} porque {who} precisa de {range}",
  'moddeps.loader.title': "É preciso um {loader} mais novo",
  'moddeps.loader.body': "O ResinCraft pode atualizar o {loader} para a versão mais nova que esses mods aceitam e depois instalá-los. Você pode mudar a versão do loader depois nas configurações da instância.",
  'moddeps.loader.update': "Atualizar {loader} e instalar",
  'moddeps.loader.done': "{instance}: {loader} atualizado para {version}",
  'moddeps.loader.failed': "Não foi possível atualizar o {loader}: {error}",
  'engine.fit.checking': "Verificando qual versão de {name} serve",
  'engine.fit.conflict': "Não adicionado: {name} precisa de {dep} {range}, esta instância tem {dep} {have} e nenhuma versão de {dep} serve para todos os mods",
  'engine.fit.needsJava': "{name} precisa do Java {want}; o Minecraft {mc} roda no Java {have}",
  'engine.fit.needsLoader': "{name} precisa do {loader} {want}; esta instância tem {have}",
  'engine.fit.noLoader': "Nenhuma versão do {loader} para o Minecraft {mc} é nova o bastante",
  'engine.fit.refused': "Não adicionado: {who} precisa de {name} {range} e nenhuma versão de {name} para esta versão do Minecraft e este loader está nesse intervalo",
  'engine.fit.updating': "Atualizando {name} para {version} para {who}"
}
export default dict
