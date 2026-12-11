// French. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': 'Réglages des mods',
  'modSettings.modsTab': 'Mods',
  'modSettings.loading': 'Recherche des fichiers de configuration…',
  'modSettings.search': 'Rechercher des mods',
  'modSettings.searchSettings': 'Rechercher un réglage',
  'modSettings.files': { one: '{count} fichier', other: '{count} fichiers' },
  'modSettings.off': 'Désactivé',
  'modSettings.other': 'Autres fichiers de configuration',
  'modSettings.noMods': 'Aucun mod ne correspond à « {query} ».',
  'modSettings.none.title': 'Pas encore de fichiers de configuration',
  'modSettings.none.body': 'Les mods créent leurs fichiers de configuration la première fois que le jeu démarre avec eux. Jouez une fois, puis revenez ici.',
  'modSettings.pick': 'Choisissez un mod pour voir ses réglages.',

  'modSettings.appliesNow': 'Effet immédiat',
  'modSettings.appliesNow.hint': 'Ce mod recharge ses réglages pendant que le jeu tourne : une modification prend effet dès que vous enregistrez.',
  'modSettings.appliesRestart': 'Effet au redémarrage',
  'modSettings.appliesRestart.hint': 'Le jeu lit ces réglages au démarrage. Enregistrez, puis redémarrez le jeu pour les utiliser.',
  'modSettings.restart': 'Redémarrer le jeu',
  'modSettings.restart.hint': 'Enregistre vos modifications, redémarre le jeu et vous ramène dans votre monde ou sur votre serveur.',

  'modSettings.view.form': 'Réglages',
  'modSettings.view.raw': 'Texte brut',
  'modSettings.file': 'Fichier de configuration',
  'modSettings.revert': 'Annuler les modifications',
  'modSettings.saved': '{name} enregistré',
  'modSettings.savedRestart': '{name} enregistré. Les changements s’appliqueront au redémarrage du jeu.',
  'modSettings.general': 'Général',
  'modSettings.noForm': 'Ce fichier n’a aucun réglage que le formulaire peut afficher. Modifiez-le en texte brut.',
  'modSettings.parseError': 'Impossible de lire ce fichier en tant que {format}, il s’ouvre donc en texte brut : {error}',
  'modSettings.rawOnly': 'Modifier en texte brut',
  'modSettings.noMatch': 'Aucun réglage ne correspond à « {query} ».',
  'modSettings.list.add': 'Ajouter',
  'modSettings.list.remove': 'Retirer {item}',
  'modSettings.list.empty': 'La liste est vide.',
  'modSettings.number.invalid': 'Saisissez un nombre',
  'modSettings.number.range': 'De {min} à {max}',
  'modSettings.number.min': 'Au moins {min}',
  'modSettings.number.max': 'Au plus {max}',

  'modSettings.disk.changed': 'Ce fichier a changé sur le disque pendant que vous le modifiiez (le jeu l’a peut-être enregistré).',
  'modSettings.disk.reload': 'Charger la nouvelle version',
  'modSettings.disk.keep': 'Garder mes modifications',
  'modSettings.disk.reloaded': '{name} a changé sur le disque et a été rechargé.',
  'modSettings.tooLarge': 'Ce fichier est trop volumineux pour être modifié ici ({size}). Ouvrez-le plutôt dans l’onglet Fichiers.',
  'modSettings.binary': 'Ce fichier n’est pas du texte : il ne peut pas être modifié ici.',
  'modSettings.missing': 'Ce fichier a disparu. Le mod l’a peut-être déplacé ou supprimé.'
}

export default dict
