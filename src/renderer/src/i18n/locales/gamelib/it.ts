// Italian. Game libraries: keys and {placeholders} match ../../en/gamelib.ts and the engine's gamelib.* strings.
import type { GameLibStrings } from './types'

const dict: GameLibStrings = {
  'gamelib.title': "Librerie di gioco",
  'gamelib.lead':
    "Tieni le istanze su più di un'unità. Ogni libreria di gioco contiene istanze intere (mondi, mod, configurazioni); i file condivisi di Minecraft restano nella libreria principale. Scegli una libreria di gioco quando aggiungi un'istanza.",
  'gamelib.main': "Libreria principale",
  'gamelib.onDrive': "{label} ({drive})",
  'gamelib.onDriveNoLabel': "Unità {drive}",
  'gamelib.number': "#{n}",
  'gamelib.default': "Predefinita",
  'gamelib.notConnected': "Disco non collegato",
  'gamelib.missingHint': {
    one: "Su questo disco c'è {count} istanza. Collegalo per giocarci; tornerà com'era.",
    other: "Su questo disco ci sono {count} istanze. Collegalo per giocarci; torneranno com'erano."
  },
  'gamelib.space': "{free} liberi su {total}",
  'gamelib.instances': { one: "{count} istanza", other: "{count} istanze" },
  'gamelib.uses': "le istanze occupano {size}",
  'gamelib.free': "{free} liberi",
  'gamelib.makeDefault': "Rendi predefinita",
  'gamelib.defaultSet': "D'ora in poi le nuove istanze vanno in {name}",
  'gamelib.add': "Aggiungi una libreria di gioco…",
  'gamelib.addHint': "Aggiungi una cartella su un'altra unità per tenerci altre istanze.",
  'gamelib.added': "{path} ora è una libreria di gioco",
  'gamelib.addTitle': "Aggiungi una libreria di gioco",
  'gamelib.addSubtitle': "Scegli un'unità o una cartella qualsiasi. Le istanze che metti lì vengono tenute nella sua cartella \"instances\".",
  'gamelib.addConfirm': "Aggiungi libreria",
  'gamelib.addOk': "Va bene: lì ci sono {free} liberi.",
  'gamelib.existing': {
    one: "Contiene già {count} istanza di ResinCraft: comparirà nella tua libreria dopo l'aggiunta.",
    other: "Contiene già {count} istanze di ResinCraft: compariranno nella tua libreria dopo l'aggiunta."
  },
  'gamelib.noOtherDrives': "Ogni unità ha già una libreria di gioco. Scrivi una cartella per aggiungerne un'altra.",
  'gamelib.pickTitle': "Scegli una cartella per una libreria di gioco",
  'gamelib.remove': "Rimuovi libreria",
  'gamelib.removed': "{path} non è più una libreria di gioco",
  'gamelib.removeTitle': "Rimuovere {name}?",
  'gamelib.removeHint': "ResinCraft smette di usare {path} per le istanze. Nella cartella non viene eliminato nulla.",
  'gamelib.removeStuck': {
    one: "Contiene ancora {count} istanza. Prima spostala in un'altra libreria di gioco (Istanza → Impostazioni → Sposta in un'altra libreria di gioco), poi rimuovi questa.",
    other: "Contiene ancora {count} istanze. Prima spostale in un'altra libreria di gioco (Istanza → Impostazioni → Sposta in un'altra libreria di gioco), poi rimuovi questa."
  },
  'gamelib.forget': "Dimentica libreria",
  'gamelib.forgetHint': {
    one: "Il suo disco non è collegato e conteneva {count} istanza. Se dimentichi la libreria, qui viene nascosta; i suoi file restano sul disco in {path}, e se aggiungi di nuovo quella cartella in seguito torna com'era.",
    other: "Il suo disco non è collegato e conteneva {count} istanze. Se dimentichi la libreria, qui vengono nascoste; i loro file restano sul disco in {path}, e se aggiungi di nuovo quella cartella in seguito tornano com'erano."
  },
  'gamelib.installTo': "Installa in",
  'gamelib.tooSmall': "Servono circa {need}, ma quell'unità ha solo {free} liberi.",
  'gamelib.choose.title': "Dove la installiamo?",
  'gamelib.choose.titleNamed': "Dove installiamo {name}?",
  'gamelib.choose.estimate': "Occupa circa {size}.",
  'gamelib.choose.install': "Installa qui",
  'gamelib.section': "Libreria di gioco",
  'gamelib.move.button': "Sposta in un'altra libreria di gioco…",
  'gamelib.move.closeFirst': "Chiudi il gioco per spostarla.",
  'gamelib.move.title': "Sposta {name}",
  'gamelib.move.subtitle':
    "Prima viene copiata e controllata, poi la vecchia copia viene rimossa. Se annulli, o qualcosa va storto, resta dov'è ora.",
  'gamelib.move.confirm': "Sposta",
  'gamelib.move.done': "{name} ora è in {library}",
  'gamelib.card.diskMissing': "Disco non collegato",
  'gamelib.card.diskMissingToast': "{name} si trova su un disco non collegato ({path}). Collegalo per giocare.",

  'engine.gamelib.already': "{path} è già una libreria di gioco.",
  'engine.gamelib.alreadyThere': "{name} è già in quella libreria di gioco.",
  'engine.gamelib.diskFull': "L'unità di quella libreria è piena. L'istanza resta dov'era.",
  'engine.gamelib.inTheWay': "{path} esiste già. Spostala o rinominala prima.",
  'engine.gamelib.isHome': "Questa è la cartella del launcher. Scegli una cartella su un'altra unità.",
  'engine.gamelib.isMain': "Questa è già la tua libreria principale.",
  'engine.gamelib.libNotConnected': "Il disco di {path} non è collegato. Collegalo o scegli un'altra libreria di gioco.",
  'engine.gamelib.mainStays': "La libreria principale non si può rimuovere. Cambia invece dove si trova.",
  'engine.gamelib.moveFailed': "Impossibile spostare l'istanza ({reason}). Resta dov'era.",
  'engine.gamelib.moving': "Questa istanza è in fase di spostamento in un'altra libreria di gioco. Aspetta che finisca.",
  'engine.gamelib.nested': "Quella cartella si trova dentro un'altra libreria di gioco, o ne contiene una ({path}). Scegli una cartella a sé.",
  'engine.gamelib.nestedMain': "Quella cartella si trova dentro la tua libreria principale ({path}), o la contiene. Scegli una cartella a sé.",
  'engine.gamelib.noRecycleBin': "{name} si trova su un disco rimovibile, che non ha il Cestino: eliminarla lì sarebbe definitivo. Prima spostala in un'altra libreria di gioco, o elimina tu stesso la sua cartella.",
  'engine.gamelib.noSpace': "Lo spostamento richiede {need}, ma quell'unità ha solo {free} liberi.",
  'engine.gamelib.notConnected': "{name} si trova su un disco non collegato ({path}). Collegalo per giocare.",
  'engine.gamelib.notEmpty': "{path} contiene ancora {count} istanze. Prima spostale in un'altra libreria di gioco.",
  'engine.gamelib.serversLeft': "{path} ha ancora {count} server. Eliminali prima.",
  'engine.gamelib.notEmptyMissing': "{path} conteneva {count} istanze e il suo disco non è collegato. Collegalo per spostarle, o dimentica la libreria.",
  'engine.gamelib.oneAtATime': "È in corso lo spostamento di un'altra istanza. Aspetta che finisca.",
  'engine.gamelib.running': "Chiudi prima {name}: è ancora in esecuzione.",
  'engine.gamelib.task': "Spostamento di {name} in {path}",
  'engine.gamelib.unknown': "Quella libreria di gioco non è più in Impostazioni → Archiviazione.",
  'engine.gamelib.verifyFailed': "{path} non è stata copiata correttamente. L'istanza resta dov'era.",
  'engine.storage.isLibrary': "{path} è una delle tue librerie di gioco. Scegli una cartella fuori da essa."
}

export default dict
