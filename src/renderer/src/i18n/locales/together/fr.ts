// French. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': 'Réveil à la connexion',
  'together.wake.hint':
    'Tant que le serveur dort, les joueurs qui rejoignent {address} le démarrent. Ceux qui rejoignent depuis ResinCraft entrent dès qu’il est prêt ; les autres doivent réessayer dans une minute environ. Chaque démarrage utilise tes crédits FreeMcHosting.',
  'together.wake.credits': 'Tu as {credits} crédits.',
  'together.wake.off': 'Non',
  'together.wake.friends': 'Amis et whitelist',
  'together.wake.anyone': 'Tout le monde',
  'together.wake.set.off': 'Plus personne ne peut réveiller {address} en le rejoignant',
  'together.wake.set.friends': 'Tes amis et les joueurs de la whitelist peuvent maintenant réveiller {address} en le rejoignant',
  'together.wake.set.anyone': 'Tout le monde peut maintenant réveiller {address} en le rejoignant',

  'together.host.button': 'Héberger',
  'together.host.buttonHint': 'Héberge cette instance comme serveur, sur ce PC ou sur FreeMcHosting',
  'together.host.create': 'Créer et envoyer',
  'together.host.fmchHint':
    'Les mods et configurations de {name} sont envoyés une fois le serveur créé. Les mods qui ne tournent que dans la fenêtre du jeu sont laissés de côté.',
  'together.host.fmchNo':
    'FreeMcHosting ne peut faire tourner que des serveurs vanilla et Fabric créés à partir d’une instance. Héberge plutôt {name} sur ce PC.',
  'together.host.onPc': 'Sur ce PC',
  'together.host.uploaded': 'Les fichiers sont maintenant sur {name}',
  'together.host.failed': 'Impossible d’envoyer les fichiers sur {name} : {error}',
  'together.host.ready': '{name} est prêt',
  'together.host.openServer': 'Ouvrir le serveur',
  'together.host.sendTitle': 'Envoie l’instance à tes amis',
  'together.host.sendHint':
    'Envoie-la dans le chat : elle arrive dans leur bibliothèque avec les mêmes mods, pour qu’ils puissent rejoindre tout de suite.',
  'together.host.send': 'Envoyer {name}',
  'together.host.addressTitle': 'Donne-leur l’adresse',
  'together.host.addressFmch':
    'Choisis une adresse ResinCraft sur la page du serveur. Tes amis rejoignent avec elle, et la rejoindre démarre le serveur s’il dort.',
  'together.host.addressPc': 'Démarre le serveur : sa page affiche l’adresse avec laquelle tes amis rejoignent.',
  'together.sync.from': 'Créé à partir de',
  'together.sync.hint':
    'Synchroniser renvoie les mods et configurations de l’instance, et retire les mods qu’elle n’a plus. Redémarre le serveur pour les utiliser.',
  'together.sync.button': 'Synchroniser',
  'together.sync.done': '{name} est synchronisé avec son instance',
  'together.host.droppedHint': 'Ils ne tournent que dans la fenêtre du jeu. Tes amis les gardent dans l’instance que tu envoies.',

  'engine.fmch.wake.title': 'Démarrage de {address}',
  'engine.fmch.wake.knocking': 'Demande de démarrage au serveur…',
  'engine.fmch.wake.starting': 'Le serveur démarre… {secs} s',
  'engine.fmch.wake.said': 'Le serveur n’a pas démarré : {reason}',
  'engine.fmch.host.title': 'Hébergement de {name} sur FreeMcHosting',
  'engine.fmch.host.building': 'Préparation des fichiers du serveur…',
  'engine.fmch.software.title': 'Passage de {name} à {software} {version}',
  'engine.fmch.software.getting': 'Récupération de {software} {version}…',
  'engine.fmch.software.stopping': 'Arrêt du serveur…',
  'engine.fmch.software.starting': 'Démarrage du serveur…',
  'engine.fmch.software.unsupported': 'Le launcher ne peut pas installer {software} sur un serveur FreeMcHosting.',
  'engine.fmch.host.uploading': 'Envoi de {file}',
  'engine.fmch.host.tooBig': '{file} est trop gros pour être envoyé sur FreeMcHosting.',
  'engine.fmch.host.unsupported':
    'FreeMcHosting ne peut faire tourner que des serveurs vanilla et Fabric créés à partir d’une instance. Héberge plutôt cette instance {loader} sur ce PC.',
  'engine.fmch.wake.notStarted':
    'Le serveur n’a pas démarré. Son propriétaire ne te laisse peut-être pas le réveiller, ou n’a plus de crédits FreeMcHosting.'
}

export default dict
