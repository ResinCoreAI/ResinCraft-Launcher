// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "Scegli i file da pubblicare",
  "community.files.pickMany": "Scegli file",
  "community.files.pickManyHint": "Uno o più file, al massimo {max} ciascuno. Versione, versioni di Minecraft e loader vengono letti dai file.",
  "community.files.reading": "Lettura del file…",
  "community.files.remove": "Rimuovi questo file",
  "community.files.note.plugin": "Sembra un plugin per server (plugin.yml), non una mod. I giocatori non possono aggiungerlo a un'istanza.",
  "community.files.note.noInfo": "In questo file non c'è niente sulle versioni. Compilale tu.",
  "community.files.note.anyVersion": "Il file dice che funziona con qualsiasi versione di Minecraft. Scegli quelle che hai provato.",
  "community.files.note.trimmed": "Copre più di {max} versioni di Minecraft, quindi sono state scelte le {max} più recenti.",
  "community.files.mcAdd": "Aggiungi versioni",
  "community.files.mcSearch": "Cerca versioni",
  "community.files.mcDone": "Fatto",
  "community.files.mcClear": "Svuota",
  "community.files.mcLine": "Tutte le {line}",
  "community.files.mcNone": "Nessuna scelta",
  "community.files.mcRemove": "Rimuovi {version}",
  "community.files.sendMany": {"one": "Pubblica {count} file", "other": "Pubblica {count} file"},
  "community.files.addedMany": {"one": "{count} file aggiunto", "other": "{count} file aggiunti"},
  "community.files.tooMany": "Al massimo {max} file per volta",
  "community.files.needs": "Ogni file ha bisogno di una versione, versioni di Minecraft e loader",
  "community.files.sameVersion": "I file con la stessa versione sono mostrati insieme.",
}

export default dict
