// Polish. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "FreeMcHosting nie jest jeszcze dostępny w ResinCraft Relay.",
  "servers.fmch.signInRelay": "Zaloguj się kontem Microsoft lub Kontem Resin w Kontach, aby korzystać z FreeMcHosting.",
  "servers.fmch.linkWaiting": "Zatwierdź połączenie na stronie FreeMcHosting w przeglądarce. To okno odświeży się samo, gdy skończysz.",
  "servers.fmch.error.pending": "Czekam, aż zatwierdzisz połączenie na FreeMcHosting.",
  "servers.fmch.error.linkExpired": "Połączenie trwało za długo albo wygasło. Zamknij to i spróbuj ponownie.",
  "servers.fmch.error.linkCancelled": "Połączenie zostało anulowane na FreeMcHosting.",
  "servers.fmch.error.unavailable": "FreeMcHosting nie jest jeszcze dostępny w ResinCraft Relay.",
  "servers.fmch.error.needsAccount": "Zaloguj się kontem Microsoft lub Kontem Resin, aby korzystać z FreeMcHosting.",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "Gracze łączą swoje konto FreeMcHosting w launcherze i zarządzają serwerami FreeMcHosting przez relay, który przechowuje ich tokeny FreeMcHosting i klucz partnera.",
  "servers.admin.fmch.notSetUp": "Łączenie jest wyłączone: ustaw {keys} w [fmch] w relay.toml.",
  "servers.admin.fmch.noPartner": "Tworzenie kont dla graczy Microsoft jest wyłączone, dopóki nie ustawisz [fmch] api_key i api_base.",
  "servers.admin.fmch.callback": "FreeMcHosting odsyła przeglądarkę gracza na {url}.",
  "servers.admin.fmch.linked": "Połączone konta",
  "servers.admin.fmch.calls": "Wywołania FreeMcHosting dziś (UTC)",
  "servers.admin.fmch.errors": "Ostatnie błędy",
  "servers.admin.fmch.players": "Połączeni gracze",
  "servers.admin.fmch.col.fmch": "Konto FMCH",
  "servers.admin.fmch.col.linked": "Połączono",
  "servers.admin.fmch.col.last": "Ostatnio użyte",
  "servers.admin.fmch.unlink": "Odłącz",
  "servers.admin.fmch.unlinkTitle": "Odłączyć {name}?",
  "servers.admin.fmch.unlinkBody": "Jego konto FreeMcHosting {account} zostanie odłączone: relay unieważni i zapomni jego token. Może połączyć je ponownie w launcherze.",
  "servers.admin.fmch.unlinked": "Odłączono {name}",
  "servers.admin.fmch.empty": "Nikt jeszcze nie połączył FreeMcHosting.",
  "servers.admin.fmch.noErrors": "Brak błędów.",
}
export default dict
