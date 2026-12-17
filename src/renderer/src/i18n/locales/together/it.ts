// Italian. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': 'Sveglia all’ingresso',
  'together.wake.hint':
    'Mentre il server dorme, i giocatori che entrano tramite {address} lo avviano. Chi entra da ResinCraft accede appena è pronto; agli altri viene chiesto di rientrare tra un minuto circa. Ogni avvio usa i tuoi crediti FreeMcHosting.',
  'together.wake.credits': 'Hai {credits} crediti.',
  'together.wake.off': 'No',
  'together.wake.friends': 'Amici e whitelist',
  'together.wake.anyone': 'Chiunque',
  'together.wake.set.off': 'Ora nessuno può svegliare {address} entrando',
  'together.wake.set.friends': 'Ora i tuoi amici e i giocatori nella whitelist possono svegliare {address} entrando',
  'together.wake.set.anyone': 'Ora chiunque può svegliare {address} entrando',

  'together.host.button': 'Ospita',
  'together.host.buttonHint': 'Ospita questa istanza come server, su questo PC o su FreeMcHosting',
  'together.host.create': 'Crea e carica',
  'together.host.fmchHint':
    'Le mod e le configurazioni di {name} vengono caricate appena il server è creato. Le mod che funzionano solo nella finestra del gioco restano fuori.',
  'together.host.fmchNo':
    'FreeMcHosting può far girare solo server vanilla e Fabric creati da un’istanza. Ospita {name} su questo PC.',
  'together.host.onPc': 'Su questo PC',
  'together.host.uploaded': 'Ora i file sono su {name}',
  'together.host.failed': 'Impossibile caricare i file su {name}: {error}',
  'together.host.ready': '{name} è pronto',
  'together.host.openServer': 'Apri il server',
  'together.host.sendTitle': 'Manda l’istanza agli amici',
  'together.host.sendHint':
    'Mandala in chat: arriva nella loro libreria con le stesse mod, così possono entrare subito.',
  'together.host.send': 'Manda {name}',
  'together.host.addressTitle': 'Dagli l’indirizzo',
  'together.host.addressFmch':
    'Scegli un indirizzo ResinCraft nella pagina del server. Gli amici entrano con quello, ed entrare avvia il server se sta dormendo.',
  'together.host.addressPc': 'Avvia il server: la sua pagina mostra l’indirizzo con cui entrano gli amici.',
  'together.sync.from': 'Creato da',
  'together.sync.hint':
    'Sincronizza ricarica le mod e le configurazioni dell’istanza e toglie le mod che non ha più. Riavvia il server per usarle.',
  'together.sync.button': 'Sincronizza',
  'together.sync.done': '{name} è sincronizzato con la sua istanza',
  'together.host.droppedHint': 'Funzionano solo nella finestra del gioco. Gli amici le tengono nell’istanza che mandi.',

  'engine.fmch.wake.title': 'Avvio di {address}',
  'engine.fmch.wake.knocking': 'Chiedo al server di avviarsi…',
  'engine.fmch.wake.starting': 'Il server si sta avviando… {secs} s',
  'engine.fmch.wake.said': 'Il server non si è avviato: {reason}',
  'engine.fmch.host.title': 'Hosting di {name} su FreeMcHosting',
  'engine.fmch.host.building': 'Preparazione dei file del server…',
  'engine.fmch.software.title': 'Passaggio di {name} a {software} {version}',
  'engine.fmch.software.getting': 'Download di {software} {version}…',
  'engine.fmch.software.stopping': 'Arresto del server…',
  'engine.fmch.software.starting': 'Avvio del server…',
  'engine.fmch.software.unsupported': 'Il launcher non può mettere {software} su un server FreeMcHosting.',
  'engine.fmch.host.uploading': 'Caricamento di {file}',
  'engine.fmch.host.tooBig': '{file} è troppo grande da caricare su FreeMcHosting.',
  'engine.fmch.host.unsupported':
    'FreeMcHosting può far girare solo server vanilla e Fabric creati da un’istanza. Ospita questa istanza {loader} su questo PC.',
  'engine.fmch.wake.notStarted':
    'Il server non si è avviato. Forse il proprietario non ti permette di svegliarlo, oppure ha finito i crediti FreeMcHosting.'
}

export default dict
