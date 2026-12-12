// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "Elige los archivos que publicar",
  "community.files.pickMany": "Elegir archivos",
  "community.files.pickManyHint": "Uno o más archivos, de {max} como máximo cada uno. Su versión, versiones de Minecraft y loaders se leen de los archivos.",
  "community.files.reading": "Leyendo el archivo…",
  "community.files.remove": "Quitar este archivo",
  "community.files.note.plugin": "Parece un plugin de servidor (plugin.yml), no un mod. Los jugadores no pueden añadirlo a una instancia.",
  "community.files.note.noInfo": "No se encontró nada sobre versiones en este archivo. Rellénalas tú.",
  "community.files.note.anyVersion": "El archivo dice que funciona en cualquier versión de Minecraft. Elige las que probaste.",
  "community.files.note.trimmed": "Abarca más de {max} versiones de Minecraft, así que se eligieron las {max} más nuevas.",
  "community.files.mcAdd": "Añadir versiones",
  "community.files.mcSearch": "Buscar versiones",
  "community.files.mcDone": "Listo",
  "community.files.mcClear": "Vaciar",
  "community.files.mcLine": "Todas las {line}",
  "community.files.mcNone": "Ninguna elegida aún",
  "community.files.mcRemove": "Quitar {version}",
  "community.files.sendMany": {"one": "Publicar {count} archivo", "other": "Publicar {count} archivos"},
  "community.files.addedMany": {"one": "{count} archivo añadido", "other": "{count} archivos añadidos"},
  "community.files.tooMany": "Como máximo {max} archivos a la vez",
  "community.files.needs": "Cada archivo necesita una versión, versiones de Minecraft y loaders",
  "community.files.sameVersion": "Los archivos con la misma versión se muestran juntos.",
}

export default dict
