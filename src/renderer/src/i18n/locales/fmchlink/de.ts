// German. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "FreeMcHosting ist auf ResinCraft Relay noch nicht verfügbar.",
  "servers.fmch.signInRelay": "Melde dich unter Konten mit einem Microsoft-Konto oder einem Resin-Konto an, um FreeMcHosting zu nutzen.",
  "servers.fmch.linkWaiting": "Bestätige die Verknüpfung auf der Seite von FreeMcHosting in deinem Browser. Dieses Fenster aktualisiert sich von selbst, sobald du fertig bist.",
  "servers.fmch.error.pending": "Warte darauf, dass du die Verknüpfung auf FreeMcHosting bestätigst.",
  "servers.fmch.error.linkExpired": "Die Verknüpfung hat zu lange gedauert oder ist abgelaufen. Schließe dies und versuch es erneut.",
  "servers.fmch.error.linkCancelled": "Die Verknüpfung wurde auf FreeMcHosting abgebrochen.",
  "servers.fmch.error.unavailable": "FreeMcHosting ist auf ResinCraft Relay noch nicht verfügbar.",
  "servers.fmch.error.needsAccount": "Melde dich mit einem Microsoft-Konto oder einem Resin-Konto an, um FreeMcHosting zu nutzen.",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "Spieler verknüpfen ihr FreeMcHosting-Konto im Launcher und steuern ihre FreeMcHosting-Server über das Relay, das ihre FreeMcHosting-Tokens und den Partner-Schlüssel verwahrt.",
  "servers.admin.fmch.notSetUp": "Verknüpfen ist aus: Trage {keys} unter [fmch] in relay.toml ein.",
  "servers.admin.fmch.noPartner": "Konten für Microsoft-Spieler anlegen ist aus, bis [fmch] api_key und api_base gesetzt sind.",
  "servers.admin.fmch.callback": "FreeMcHosting schickt den Browser der Spieler zurück an {url}.",
  "servers.admin.fmch.linked": "Verknüpfte Konten",
  "servers.admin.fmch.calls": "Aufrufe an FreeMcHosting heute (UTC)",
  "servers.admin.fmch.errors": "Letzte Fehler",
  "servers.admin.fmch.players": "Verknüpfte Spieler",
  "servers.admin.fmch.col.fmch": "FMCH-Konto",
  "servers.admin.fmch.col.linked": "Verknüpft",
  "servers.admin.fmch.col.last": "Zuletzt genutzt",
  "servers.admin.fmch.unlink": "Trennen",
  "servers.admin.fmch.unlinkTitle": "{name} trennen?",
  "servers.admin.fmch.unlinkBody": "Das FreeMcHosting-Konto {account} wird getrennt: Das Relay widerruft sein Token und vergisst es. Im Launcher lässt es sich wieder verknüpfen.",
  "servers.admin.fmch.unlinked": "{name} getrennt",
  "servers.admin.fmch.empty": "Noch niemand hat FreeMcHosting verknüpft.",
  "servers.admin.fmch.noErrors": "Keine Fehler.",
}
export default dict
