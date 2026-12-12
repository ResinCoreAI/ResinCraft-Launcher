// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "Choisir les fichiers à publier",
  "community.files.pickMany": "Choisir des fichiers",
  "community.files.pickManyHint": "Un ou plusieurs fichiers, {max} au plus chacun. Leur version, leurs versions de Minecraft et leurs loaders sont lus dans les fichiers.",
  "community.files.reading": "Lecture du fichier…",
  "community.files.remove": "Retirer ce fichier",
  "community.files.note.plugin": "Ça ressemble à un plugin de serveur (plugin.yml), pas à un mod. Les joueurs ne peuvent pas l'ajouter à une instance.",
  "community.files.note.noInfo": "Rien sur les versions n'a été trouvé dans ce fichier. Remplis-les toi-même.",
  "community.files.note.anyVersion": "Le fichier dit qu'il marche sur toutes les versions de Minecraft. Choisis celles que tu as testées.",
  "community.files.note.trimmed": "Il couvre plus de {max} versions de Minecraft, donc les {max} plus récentes ont été choisies.",
  "community.files.mcAdd": "Ajouter des versions",
  "community.files.mcSearch": "Chercher des versions",
  "community.files.mcDone": "OK",
  "community.files.mcClear": "Vider",
  "community.files.mcLine": "Toutes les {line}",
  "community.files.mcNone": "Aucune choisie",
  "community.files.mcRemove": "Retirer {version}",
  "community.files.sendMany": {"one": "Publier {count} fichier", "other": "Publier {count} fichiers"},
  "community.files.addedMany": {"one": "{count} fichier ajouté", "other": "{count} fichiers ajoutés"},
  "community.files.tooMany": "{max} fichiers au plus à la fois",
  "community.files.needs": "Chaque fichier a besoin d'une version, de versions de Minecraft et de loaders",
  "community.files.sameVersion": "Les fichiers de même version sont affichés ensemble.",
}

export default dict
