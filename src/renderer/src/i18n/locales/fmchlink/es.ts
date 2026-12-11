// Spanish. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "FreeMcHosting aún no está disponible en ResinCraft Relay.",
  "servers.fmch.signInRelay": "Inicia sesión con una cuenta de Microsoft o una Cuenta Resin en Cuentas para usar FreeMcHosting.",
  "servers.fmch.linkWaiting": "Aprueba la vinculación en la página de FreeMcHosting en tu navegador. Esta ventana se actualiza sola cuando termines.",
  "servers.fmch.error.pending": "Esperando a que apruebes la vinculación en FreeMcHosting.",
  "servers.fmch.error.linkExpired": "La vinculación tardó demasiado o caducó. Cierra esto e inténtalo de nuevo.",
  "servers.fmch.error.linkCancelled": "La vinculación se canceló en FreeMcHosting.",
  "servers.fmch.error.unavailable": "FreeMcHosting aún no está disponible en ResinCraft Relay.",
  "servers.fmch.error.needsAccount": "Inicia sesión con una cuenta de Microsoft o una Cuenta Resin para usar FreeMcHosting.",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "Los jugadores vinculan su cuenta de FreeMcHosting en el launcher y controlan sus servidores de FreeMcHosting a través del relay, que guarda sus tokens de FreeMcHosting y la clave de socio.",
  "servers.admin.fmch.notSetUp": "La vinculación está desactivada: define {keys} en [fmch] de relay.toml.",
  "servers.admin.fmch.noPartner": "Crear cuentas para jugadores de Microsoft está desactivado hasta que se definan [fmch] api_key y api_base.",
  "servers.admin.fmch.callback": "FreeMcHosting devuelve el navegador de los jugadores a {url}.",
  "servers.admin.fmch.linked": "Cuentas vinculadas",
  "servers.admin.fmch.calls": "Llamadas a FreeMcHosting hoy (UTC)",
  "servers.admin.fmch.errors": "Errores recientes",
  "servers.admin.fmch.players": "Jugadores vinculados",
  "servers.admin.fmch.col.fmch": "Cuenta de FMCH",
  "servers.admin.fmch.col.linked": "Vinculada",
  "servers.admin.fmch.col.last": "Último uso",
  "servers.admin.fmch.unlink": "Desvincular",
  "servers.admin.fmch.unlinkTitle": "¿Desvincular a {name}?",
  "servers.admin.fmch.unlinkBody": "Su cuenta de FreeMcHosting {account} se desvincula: el relay revoca y olvida su token. Puede volver a vincularla en el launcher.",
  "servers.admin.fmch.unlinked": "{name} desvinculado",
  "servers.admin.fmch.empty": "Nadie ha vinculado FreeMcHosting todavía.",
  "servers.admin.fmch.noErrors": "Sin errores.",
}
export default dict
