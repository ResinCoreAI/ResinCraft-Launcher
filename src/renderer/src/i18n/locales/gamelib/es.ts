// Spanish. Game libraries: keys and {placeholders} match ../../en/gamelib.ts and the engine's gamelib.* strings.
import type { GameLibStrings } from './types'

const dict: GameLibStrings = {
  'gamelib.title': "Bibliotecas de juegos",
  'gamelib.lead':
    "Guarda instancias en más de una unidad. Cada biblioteca de juegos contiene instancias completas (mundos, mods, configuraciones); los archivos compartidos de Minecraft se quedan en la biblioteca principal. Eliges una biblioteca de juegos al añadir una instancia.",
  'gamelib.main': "Biblioteca principal",
  'gamelib.onDrive': "{label} ({drive})",
  'gamelib.onDriveNoLabel': "Unidad {drive}",
  'gamelib.number': "#{n}",
  'gamelib.default': "Predeterminada",
  'gamelib.notConnected': "Disco no conectado",
  'gamelib.missingHint': {
    one: "Hay {count} instancia en este disco. Conéctalo para jugarla; vuelve tal como estaba.",
    other: "Hay {count} instancias en este disco. Conéctalo para jugarlas; vuelven tal como estaban."
  },
  'gamelib.space': "{free} libres de {total}",
  'gamelib.instances': { one: "{count} instancia", other: "{count} instancias" },
  'gamelib.uses': "las instancias ocupan {size}",
  'gamelib.free': "{free} libres",
  'gamelib.makeDefault': "Hacer predeterminada",
  'gamelib.defaultSet': "A partir de ahora, las instancias nuevas van a {name}",
  'gamelib.add': "Añadir una biblioteca de juegos…",
  'gamelib.addHint': "Añade una carpeta en otra unidad para guardar más instancias allí.",
  'gamelib.added': "{path} ahora es una biblioteca de juegos",
  'gamelib.addTitle': "Añadir una biblioteca de juegos",
  'gamelib.addSubtitle': 'Elige una unidad o cualquier carpeta. Las instancias que pongas allí se guardan en su carpeta "instances".',
  'gamelib.addConfirm': "Añadir biblioteca",
  'gamelib.addOk': "Se puede usar: hay {free} libres allí.",
  'gamelib.existing': {
    one: "Ya tiene {count} instancia de ResinCraft: aparecerá en tu biblioteca al añadirla.",
    other: "Ya tiene {count} instancias de ResinCraft: aparecerán en tu biblioteca al añadirla."
  },
  'gamelib.noOtherDrives': "Todas las unidades ya tienen una biblioteca de juegos. Escribe una carpeta para añadir otra.",
  'gamelib.pickTitle': "Elige una carpeta para una biblioteca de juegos",
  'gamelib.remove': "Quitar biblioteca",
  'gamelib.removed': "{path} ya no es una biblioteca de juegos",
  'gamelib.removeTitle': "¿Quitar {name}?",
  'gamelib.removeHint': "ResinCraft deja de usar {path} para las instancias. No se borra nada de la carpeta.",
  'gamelib.removeStuck': {
    one: "Aún tiene {count} instancia. Muévela primero a otra biblioteca de juegos (Instancia → Ajustes → Mover a otra biblioteca de juegos) y luego quita esta.",
    other: "Aún tiene {count} instancias. Muévelas primero a otra biblioteca de juegos (Instancia → Ajustes → Mover a otra biblioteca de juegos) y luego quita esta."
  },
  'gamelib.forget': "Olvidar biblioteca",
  'gamelib.forgetHint': {
    one: "Su disco no está conectado y tenía {count} instancia. Si olvidas la biblioteca, se oculta aquí; sus archivos se quedan en el disco, en {path}, y si vuelves a añadir esa carpeta más adelante, regresa.",
    other: "Su disco no está conectado y tenía {count} instancias. Si olvidas la biblioteca, se ocultan aquí; sus archivos se quedan en el disco, en {path}, y si vuelves a añadir esa carpeta más adelante, regresan."
  },
  'gamelib.installTo': "Instalar en",
  'gamelib.tooSmall': "Esto necesita unos {need}, pero esa unidad solo tiene {free} libres.",
  'gamelib.choose.title': "¿Dónde la instalamos?",
  'gamelib.choose.titleNamed': "¿Dónde instalamos {name}?",
  'gamelib.choose.estimate': "Ocupa unos {size}.",
  'gamelib.choose.install': "Instalar aquí",
  'gamelib.section': "Biblioteca de juegos",
  'gamelib.move.button': "Mover a otra biblioteca de juegos…",
  'gamelib.move.closeFirst': "Cierra el juego para moverla.",
  'gamelib.move.title': "Mover {name}",
  'gamelib.move.subtitle':
    "Primero se copia y se comprueba, y luego se borra la copia antigua. Si cancelas o algo sale mal, se queda donde está ahora.",
  'gamelib.move.confirm': "Mover",
  'gamelib.move.done': "{name} ahora está en {library}",
  'gamelib.card.diskMissing': "Disco no conectado",
  'gamelib.card.diskMissingToast': "{name} está en un disco que no está conectado ({path}). Conéctalo para jugar.",

  'engine.gamelib.already': "{path} ya es una biblioteca de juegos.",
  'engine.gamelib.alreadyThere': "{name} ya está en esa biblioteca de juegos.",
  'engine.gamelib.diskFull': "La unidad de esa biblioteca está llena. La instancia se queda donde estaba.",
  'engine.gamelib.inTheWay': "{path} ya existe. Muévela o renómbrala primero.",
  'engine.gamelib.isHome': "Esa es la carpeta propia del launcher. Elige una carpeta en otra unidad.",
  'engine.gamelib.isMain': "Esa ya es tu biblioteca principal.",
  'engine.gamelib.libNotConnected': "El disco de {path} no está conectado. Conéctalo o elige otra biblioteca de juegos.",
  'engine.gamelib.mainStays': "La biblioteca principal no se puede quitar. Cambia mejor dónde se guarda.",
  'engine.gamelib.moveFailed': "No se pudo mover la instancia ({reason}). Se queda donde estaba.",
  'engine.gamelib.moving': "Esta instancia se está moviendo a otra biblioteca de juegos. Espera a que termine.",
  'engine.gamelib.nested': "Esa carpeta está dentro de otra biblioteca de juegos o contiene una ({path}). Elige una carpeta independiente.",
  'engine.gamelib.nestedMain': "Esa carpeta está dentro de tu biblioteca principal ({path}) o la contiene. Elige una carpeta independiente.",
  'engine.gamelib.noRecycleBin': "{name} está en un disco extraíble, que no tiene Papelera de reciclaje: borrarla ahí sería definitivo. Muévela primero a otra biblioteca de juegos o borra su carpeta tú mismo.",
  'engine.gamelib.noSpace': "Mover necesita {need}, pero esa unidad solo tiene {free} libres.",
  'engine.gamelib.notConnected': "{name} está en un disco que no está conectado ({path}). Conéctalo para jugar.",
  'engine.gamelib.notEmpty': "{path} aún tiene {count} instancias. Muévelas primero a otra biblioteca de juegos.",
  'engine.gamelib.serversLeft': "{path} todavía tiene {count} servidores. Bórralos primero.",
  'engine.gamelib.notEmptyMissing': "{path} tenía {count} instancias y su disco no está conectado. Conéctalo para moverlas u olvida la biblioteca.",
  'engine.gamelib.oneAtATime': "Se está moviendo otra instancia. Espera a que termine.",
  'engine.gamelib.running': "Cierra {name} primero: sigue en ejecución.",
  'engine.gamelib.task': "Moviendo {name} a {path}",
  'engine.gamelib.unknown': "Esa biblioteca de juegos ya no está en Ajustes → Almacenamiento.",
  'engine.gamelib.verifyFailed': "{path} no se copió bien. La instancia se queda donde estaba.",
  'engine.storage.isLibrary': "{path} es una de tus bibliotecas de juegos. Elige una carpeta fuera de ella."
}

export default dict
