// Italian. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': 'Impostazioni delle mod',
  'modSettings.modsTab': 'Mod',
  'modSettings.loading': 'Ricerca dei file di configurazione…',
  'modSettings.search': 'Cerca mod',
  'modSettings.searchSettings': 'Cerca impostazioni',
  'modSettings.files': { one: '{count} file', other: '{count} file' },
  'modSettings.off': 'Disattivata',
  'modSettings.other': 'Altri file di configurazione',
  'modSettings.noMods': 'Nessuna mod corrisponde a “{query}”.',
  'modSettings.none.title': 'Ancora nessun file di configurazione',
  'modSettings.none.body': 'Le mod creano i propri file di configurazione la prima volta che il gioco si avvia con loro. Gioca una volta, poi torna qui.',
  'modSettings.pick': 'Scegli una mod per vederne le impostazioni.',

  'modSettings.appliesNow': 'Effetto immediato',
  'modSettings.appliesNow.hint': 'Questa mod ricarica le impostazioni mentre il gioco è in esecuzione, quindi una modifica funziona appena salvi.',
  'modSettings.appliesRestart': 'Effetto al riavvio',
  'modSettings.appliesRestart.hint': 'Il gioco legge queste impostazioni all’avvio. Salva, poi riavvia il gioco per usarle.',
  'modSettings.restart': 'Riavvia il gioco',
  'modSettings.restart.hint': 'Salva le modifiche, riavvia il gioco e ti riporta nel tuo mondo o sul tuo server.',

  'modSettings.view.form': 'Impostazioni',
  'modSettings.view.raw': 'Testo semplice',
  'modSettings.file': 'File di configurazione',
  'modSettings.revert': 'Annulla modifiche',
  'modSettings.saved': '{name} salvato',
  'modSettings.savedRestart': '{name} salvato. Le modifiche si applicano al riavvio del gioco.',
  'modSettings.general': 'Generale',
  'modSettings.noForm': 'Questo file non ha impostazioni che il modulo può mostrare. Modificalo come testo semplice.',
  'modSettings.parseError': 'Impossibile leggere questo file come {format}, quindi si apre come testo semplice: {error}',
  'modSettings.rawOnly': 'Modifica come testo semplice',
  'modSettings.noMatch': 'Nessuna impostazione corrisponde a “{query}”.',
  'modSettings.list.add': 'Aggiungi',
  'modSettings.list.remove': 'Rimuovi {item}',
  'modSettings.list.empty': 'La lista è vuota.',
  'modSettings.number.invalid': 'Inserisci un numero',
  'modSettings.number.range': 'Da {min} a {max}',
  'modSettings.number.min': 'Almeno {min}',
  'modSettings.number.max': 'Al massimo {max}',

  'modSettings.disk.changed': 'Questo file è cambiato sul disco mentre lo modificavi (forse l’ha salvato il gioco).',
  'modSettings.disk.reload': 'Carica la nuova versione',
  'modSettings.disk.keep': 'Mantieni le mie modifiche',
  'modSettings.disk.reloaded': '{name} è cambiato sul disco ed è stato ricaricato.',
  'modSettings.tooLarge': 'Questo file è troppo grande per modificarlo qui ({size}). Aprilo invece nella scheda File.',
  'modSettings.binary': 'Questo file non è testo, quindi non può essere modificato qui.',
  'modSettings.missing': 'Questo file non c’è più. Forse la mod l’ha spostato o eliminato.'
}

export default dict
