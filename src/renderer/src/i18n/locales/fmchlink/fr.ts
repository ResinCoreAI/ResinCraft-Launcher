// French. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "FreeMcHosting n'est pas encore disponible sur ResinCraft Relay.",
  "servers.fmch.signInRelay": "Connecte-toi avec un compte Microsoft ou un Compte Resin dans Comptes pour utiliser FreeMcHosting.",
  "servers.fmch.linkWaiting": "Approuve la liaison sur la page de FreeMcHosting dans ton navigateur. Cette fenêtre se met à jour toute seule une fois que c'est fait.",
  "servers.fmch.error.pending": "En attente de ton approbation de la liaison sur FreeMcHosting.",
  "servers.fmch.error.linkExpired": "La liaison a pris trop de temps ou a expiré. Ferme ceci et réessaie.",
  "servers.fmch.error.linkCancelled": "La liaison a été annulée sur FreeMcHosting.",
  "servers.fmch.error.unavailable": "FreeMcHosting n'est pas encore disponible sur ResinCraft Relay.",
  "servers.fmch.error.needsAccount": "Connecte-toi avec un compte Microsoft ou un Compte Resin pour utiliser FreeMcHosting.",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "Les joueurs lient leur compte FreeMcHosting dans le launcher et contrôlent leurs serveurs FreeMcHosting via le relay, qui garde leurs jetons FreeMcHosting et la clé partenaire.",
  "servers.admin.fmch.notSetUp": "La liaison est désactivée : renseigne {keys} dans [fmch] de relay.toml.",
  "servers.admin.fmch.noPartner": "La création de comptes pour les joueurs Microsoft est désactivée tant que [fmch] api_key et api_base ne sont pas renseignés.",
  "servers.admin.fmch.callback": "FreeMcHosting renvoie le navigateur des joueurs vers {url}.",
  "servers.admin.fmch.linked": "Comptes liés",
  "servers.admin.fmch.calls": "Appels à FreeMcHosting aujourd'hui (UTC)",
  "servers.admin.fmch.errors": "Erreurs récentes",
  "servers.admin.fmch.players": "Joueurs liés",
  "servers.admin.fmch.col.fmch": "Compte FMCH",
  "servers.admin.fmch.col.linked": "Lié",
  "servers.admin.fmch.col.last": "Dernière utilisation",
  "servers.admin.fmch.unlink": "Délier",
  "servers.admin.fmch.unlinkTitle": "Délier {name} ?",
  "servers.admin.fmch.unlinkBody": "Son compte FreeMcHosting {account} est délié : le relay révoque et oublie son jeton. Il pourra le lier à nouveau dans le launcher.",
  "servers.admin.fmch.unlinked": "{name} délié",
  "servers.admin.fmch.empty": "Personne n'a encore lié FreeMcHosting.",
  "servers.admin.fmch.noErrors": "Aucune erreur.",
}
export default dict
