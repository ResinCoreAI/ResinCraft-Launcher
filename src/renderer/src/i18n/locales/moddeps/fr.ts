// French. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance} : {mods} ajouté, car d’autres mods en ont besoin",
  'moddeps.notFound': "{instance} : {who} a besoin de {dep}, introuvable pour cette version de Minecraft et ce chargeur de mods",
  'engine.autodeps.title': "Ajout des mods dont d’autres mods ont besoin",
  'engine.autodeps.finding': "Recherche de {id} (requis par {by})",
  'moddeps.alsoUpdated': "{instance} : {mod} aussi mis à jour {from} → {to}, car {who} demande {range}",
  'moddeps.loader.title': "Un {loader} plus récent est nécessaire",
  'moddeps.loader.body': "ResinCraft peut mettre {loader} à jour vers la version la plus récente que ces mods acceptent, puis les installer. Vous pourrez changer la version du loader plus tard dans les réglages de l’instance.",
  'moddeps.loader.update': "Mettre {loader} à jour et installer",
  'moddeps.loader.done': "{instance} : {loader} mis à jour en {version}",
  'moddeps.loader.failed': "Impossible de mettre {loader} à jour : {error}",
  'engine.fit.checking': "Recherche de la version de {name} qui convient",
  'engine.fit.conflict': "Non ajouté : {name} demande {dep} {range}, cette instance a {dep} {have}, et aucune version de {dep} ne convient à tous les mods",
  'engine.fit.needsJava': "{name} demande Java {want} ; Minecraft {mc} tourne sous Java {have}",
  'engine.fit.needsLoader': "{name} demande {loader} {want} ; cette instance a {have}",
  'engine.fit.noLoader': "Aucune version de {loader} pour Minecraft {mc} n’est assez récente",
  'engine.fit.refused': "Non ajouté : {who} demande {name} {range}, et aucune version de {name} pour cette version de Minecraft et ce loader n’y correspond",
  'engine.fit.updating': "Mise à jour de {name} en {version} pour {who}"
}
export default dict
