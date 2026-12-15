// Spanish. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: se añadió {mods}, que otros mods necesitan",
  'moddeps.notFound': "{instance}: {who} necesita {dep}, y no se encontró para esta versión de Minecraft y este cargador de mods",
  'engine.autodeps.title': "Añadiendo mods que otros mods necesitan",
  'engine.autodeps.finding': "Buscando {id} (lo necesita {by})",
  'moddeps.alsoUpdated': "{instance}: también se actualizó {mod} {from} → {to} porque {who} necesita {range}",
  'moddeps.loader.title': "Se necesita un {loader} más reciente",
  'moddeps.loader.body': "ResinCraft puede actualizar {loader} a la versión más reciente que aceptan estos mods y luego instalarlos. Puedes cambiar la versión del loader más tarde en los ajustes de la instancia.",
  'moddeps.loader.update': "Actualizar {loader} e instalar",
  'moddeps.loader.done': "{instance}: {loader} actualizado a {version}",
  'moddeps.loader.failed': "No se pudo actualizar {loader}: {error}",
  'engine.fit.checking': "Comprobando qué versión de {name} encaja",
  'engine.fit.conflict': "No se añadió: {name} necesita {dep} {range}, esta instancia tiene {dep} {have} y ninguna versión de {dep} sirve para todos los mods",
  'engine.fit.needsJava': "{name} necesita Java {want}; Minecraft {mc} funciona con Java {have}",
  'engine.fit.needsLoader': "{name} necesita {loader} {want}; esta instancia tiene {have}",
  'engine.fit.noLoader': "Ninguna versión de {loader} para Minecraft {mc} es lo bastante reciente",
  'engine.fit.refused': "No se añadió: {who} necesita {name} {range} y ninguna versión de {name} para esta versión de Minecraft y este loader está dentro de ese rango",
  'engine.fit.updating': "Actualizando {name} a {version} para {who}"
}
export default dict
