// Italian. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: aggiunto {mods}, che serve ad altre mod",
  'moddeps.notFound': "{instance}: {who} richiede {dep}, che non è stata trovata per questa versione di Minecraft e questo mod loader",
  'engine.autodeps.title': "Aggiunta delle mod richieste da altre mod",
  'engine.autodeps.finding': "Ricerca di {id} (richiesta da {by})",
  'moddeps.alsoUpdated': "{instance}: aggiornato anche {mod} {from} → {to} perché {who} richiede {range}",
  'moddeps.loader.title': "Serve un {loader} più recente",
  'moddeps.loader.body': "ResinCraft può aggiornare {loader} alla versione più recente accettata da queste mod e poi installarle. Puoi cambiare la versione del loader più tardi nelle impostazioni dell’istanza.",
  'moddeps.loader.update': "Aggiorna {loader} e installa",
  'moddeps.loader.done': "{instance}: {loader} aggiornato a {version}",
  'moddeps.loader.failed': "Impossibile aggiornare {loader}: {error}",
  'engine.fit.checking': "Controllo quale versione di {name} va bene",
  'engine.fit.conflict': "Non aggiunta: {name} richiede {dep} {range}, questa istanza ha {dep} {have} e nessuna versione di {dep} va bene per tutte le mod",
  'engine.fit.needsJava': "{name} richiede Java {want}; Minecraft {mc} usa Java {have}",
  'engine.fit.needsLoader': "{name} richiede {loader} {want}; questa istanza ha {have}",
  'engine.fit.noLoader': "Nessuna versione di {loader} per Minecraft {mc} è abbastanza recente",
  'engine.fit.refused': "Non aggiunta: {who} richiede {name} {range} e nessuna versione di {name} per questa versione di Minecraft e questo loader rientra nell’intervallo",
  'engine.fit.updating': "Aggiornamento di {name} a {version} per {who}"
}
export default dict
