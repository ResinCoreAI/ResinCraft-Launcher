// Italian. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "FreeMcHosting non è ancora disponibile su ResinCraft Relay.",
  "servers.fmch.signInRelay": "Accedi con un account Microsoft o un Account Resin in Account per usare FreeMcHosting.",
  "servers.fmch.linkWaiting": "Approva il collegamento nella pagina di FreeMcHosting nel browser. Questa finestra si aggiorna da sola quando hai finito.",
  "servers.fmch.error.pending": "In attesa che tu approvi il collegamento su FreeMcHosting.",
  "servers.fmch.error.linkExpired": "Il collegamento ha richiesto troppo tempo o è scaduto. Chiudi e riprova.",
  "servers.fmch.error.linkCancelled": "Il collegamento è stato annullato su FreeMcHosting.",
  "servers.fmch.error.unavailable": "FreeMcHosting non è ancora disponibile su ResinCraft Relay.",
  "servers.fmch.error.needsAccount": "Accedi con un account Microsoft o un Account Resin per usare FreeMcHosting.",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "I giocatori collegano il proprio account FreeMcHosting nel launcher e gestiscono i loro server FreeMcHosting tramite il relay, che custodisce i loro token FreeMcHosting e la chiave partner.",
  "servers.admin.fmch.notSetUp": "Il collegamento è disattivato: imposta {keys} in [fmch] di relay.toml.",
  "servers.admin.fmch.noPartner": "La creazione di account per i giocatori Microsoft è disattivata finché non imposti [fmch] api_key e api_base.",
  "servers.admin.fmch.callback": "FreeMcHosting rimanda il browser dei giocatori a {url}.",
  "servers.admin.fmch.linked": "Account collegati",
  "servers.admin.fmch.calls": "Chiamate a FreeMcHosting oggi (UTC)",
  "servers.admin.fmch.errors": "Errori recenti",
  "servers.admin.fmch.players": "Giocatori collegati",
  "servers.admin.fmch.col.fmch": "Account FMCH",
  "servers.admin.fmch.col.linked": "Collegato",
  "servers.admin.fmch.col.last": "Ultimo uso",
  "servers.admin.fmch.unlink": "Scollega",
  "servers.admin.fmch.unlinkTitle": "Scollegare {name}?",
  "servers.admin.fmch.unlinkBody": "Il suo account FreeMcHosting {account} viene scollegato: il relay revoca e dimentica il suo token. Potrà ricollegarlo nel launcher.",
  "servers.admin.fmch.unlinked": "{name} scollegato",
  "servers.admin.fmch.empty": "Nessuno ha ancora collegato FreeMcHosting.",
  "servers.admin.fmch.noErrors": "Nessun errore.",
}
export default dict
