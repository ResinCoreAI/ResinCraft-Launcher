// French. Game libraries: keys and {placeholders} match ../../en/gamelib.ts and the engine's gamelib.* strings.
import type { GameLibStrings } from './types'

const dict: GameLibStrings = {
  'gamelib.title': "Bibliothèques de jeux",
  'gamelib.lead':
    "Conservez des instances sur plusieurs disques. Chaque bibliothèque de jeux contient des instances complètes (mondes, mods, configurations) ; les fichiers partagés de Minecraft restent dans la bibliothèque principale. Vous choisissez une bibliothèque de jeux quand vous ajoutez une instance.",
  'gamelib.main': "Bibliothèque principale",
  'gamelib.onDrive': "{label} ({drive})",
  'gamelib.onDriveNoLabel': "Disque {drive}",
  'gamelib.number': "#{n}",
  'gamelib.default': "Par défaut",
  'gamelib.notConnected': "Disque non connecté",
  'gamelib.missingHint': {
    one: "{count} instance se trouve sur ce disque. Branchez-le pour la lancer ; elle revient telle qu’elle était.",
    other: "{count} instances se trouvent sur ce disque. Branchez-le pour les lancer ; elles reviennent telles qu’elles étaient."
  },
  'gamelib.space': "{free} libres sur {total}",
  'gamelib.instances': { one: "{count} instance", other: "{count} instances" },
  'gamelib.uses': "les instances occupent {size}",
  'gamelib.free': "{free} libres",
  'gamelib.makeDefault': "Définir par défaut",
  'gamelib.defaultSet': "Les nouvelles instances iront désormais dans {name}",
  'gamelib.add': "Ajouter une bibliothèque de jeux…",
  'gamelib.addHint': "Ajoutez un dossier sur un autre disque pour y conserver plus d’instances.",
  'gamelib.added': "{path} est maintenant une bibliothèque de jeux",
  'gamelib.addTitle': "Ajouter une bibliothèque de jeux",
  'gamelib.addSubtitle': "Choisissez un disque ou n’importe quel dossier. Les instances que vous y placez sont conservées dans son dossier « instances ».",
  'gamelib.addConfirm': "Ajouter la bibliothèque",
  'gamelib.addOk': "C’est bon : {free} libres à cet endroit.",
  'gamelib.existing': {
    one: "Il contient déjà {count} instance ResinCraft : elle apparaîtra dans votre bibliothèque une fois le dossier ajouté.",
    other: "Il contient déjà {count} instances ResinCraft : elles apparaîtront dans votre bibliothèque une fois le dossier ajouté."
  },
  'gamelib.noOtherDrives': "Chaque disque a déjà une bibliothèque de jeux. Saisissez un dossier pour en ajouter une autre.",
  'gamelib.pickTitle': "Choisir un dossier pour une bibliothèque de jeux",
  'gamelib.remove': "Retirer la bibliothèque",
  'gamelib.removed': "{path} n’est plus une bibliothèque de jeux",
  'gamelib.removeTitle': "Retirer {name} ?",
  'gamelib.removeHint': "ResinCraft n’utilise plus {path} pour les instances. Rien n’est supprimé dans le dossier.",
  'gamelib.removeStuck': {
    one: "Elle contient encore {count} instance. Déplacez-la d’abord vers une autre bibliothèque de jeux (Instance → Paramètres → Déplacer vers une autre bibliothèque de jeux), puis retirez celle-ci.",
    other: "Elle contient encore {count} instances. Déplacez-les d’abord vers une autre bibliothèque de jeux (Instance → Paramètres → Déplacer vers une autre bibliothèque de jeux), puis retirez celle-ci."
  },
  'gamelib.forget': "Oublier la bibliothèque",
  'gamelib.forgetHint': {
    one: "Son disque n’est pas connecté, et elle contenait {count} instance. Oublier la bibliothèque la masque ici ; ses fichiers restent sur le disque dans {path}, et ajouter de nouveau ce dossier plus tard la fait revenir.",
    other: "Son disque n’est pas connecté, et elle contenait {count} instances. Oublier la bibliothèque les masque ici ; leurs fichiers restent sur le disque dans {path}, et ajouter de nouveau ce dossier plus tard les fait revenir."
  },
  'gamelib.installTo': "Installer dans",
  'gamelib.tooSmall': "Il faut environ {need}, mais ce disque n’a que {free} libres.",
  'gamelib.choose.title': "Où l’installer ?",
  'gamelib.choose.titleNamed': "Où installer {name} ?",
  'gamelib.choose.estimate': "Elle occupe environ {size}.",
  'gamelib.choose.install': "Installer ici",
  'gamelib.section': "Bibliothèque de jeux",
  'gamelib.move.button': "Déplacer vers une autre bibliothèque de jeux…",
  'gamelib.move.closeFirst': "Fermez le jeu pour la déplacer.",
  'gamelib.move.title': "Déplacer {name}",
  'gamelib.move.subtitle':
    "Elle est d’abord copiée et vérifiée, puis l’ancienne copie est supprimée. Si vous annulez ou si quelque chose se passe mal, elle reste là où elle est.",
  'gamelib.move.confirm': "Déplacer",
  'gamelib.move.done': "{name} est maintenant dans {library}",
  'gamelib.card.diskMissing': "Disque non connecté",
  'gamelib.card.diskMissingToast': "{name} se trouve sur un disque qui n’est pas connecté ({path}). Branchez-le pour jouer.",

  'engine.gamelib.already': "{path} est déjà une bibliothèque de jeux.",
  'engine.gamelib.alreadyThere': "{name} est déjà dans cette bibliothèque de jeux.",
  'engine.gamelib.diskFull': "Le disque de cette bibliothèque est plein. L’instance reste là où elle était.",
  'engine.gamelib.inTheWay': "{path} existe déjà. Déplacez-le ou renommez-le d’abord.",
  'engine.gamelib.isHome': "C’est le dossier propre du lanceur. Choisissez un dossier sur un autre disque.",
  'engine.gamelib.isMain': "C’est déjà votre bibliothèque principale.",
  'engine.gamelib.libNotConnected': "Le disque de {path} n’est pas connecté. Branchez-le ou choisissez une autre bibliothèque de jeux.",
  'engine.gamelib.mainStays': "La bibliothèque principale ne peut pas être retirée. Changez plutôt son emplacement.",
  'engine.gamelib.moveFailed': "Impossible de déplacer l’instance ({reason}). Elle reste là où elle était.",
  'engine.gamelib.moving': "Cette instance est en cours de déplacement vers une autre bibliothèque de jeux. Attendez que ce soit terminé.",
  'engine.gamelib.nested': "Ce dossier se trouve dans une autre bibliothèque de jeux, ou en contient une ({path}). Choisissez un dossier à part.",
  'engine.gamelib.nestedMain': "Ce dossier se trouve dans votre bibliothèque principale ({path}), ou la contient. Choisissez un dossier à part.",
  'engine.gamelib.noRecycleBin': "{name} se trouve sur un disque amovible, qui n’a pas de Corbeille : la supprimer à cet endroit serait définitif. Déplacez-la d’abord vers une autre bibliothèque de jeux, ou supprimez son dossier vous-même.",
  'engine.gamelib.noSpace': "Le déplacement nécessite {need}, mais ce disque n’a que {free} libres.",
  'engine.gamelib.notConnected': "{name} se trouve sur un disque qui n’est pas connecté ({path}). Branchez-le pour jouer.",
  'engine.gamelib.notEmpty': "{path} contient encore {count} instances. Déplacez-les d’abord vers une autre bibliothèque de jeux.",
  'engine.gamelib.serversLeft': "{path} contient encore {count} serveurs. Supprimez-les d'abord.",
  'engine.gamelib.notEmptyMissing': "{path} contenait {count} instances, et son disque n’est pas connecté. Branchez-le pour les déplacer, ou oubliez la bibliothèque.",
  'engine.gamelib.oneAtATime': "Une autre instance est en cours de déplacement. Attendez que ce soit terminé.",
  'engine.gamelib.running': "Fermez d’abord {name} : elle est toujours en cours d’exécution.",
  'engine.gamelib.task': "Déplacement de {name} vers {path}",
  'engine.gamelib.unknown': "Cette bibliothèque de jeux n’est plus dans Paramètres → Stockage.",
  'engine.gamelib.verifyFailed': "{path} n’a pas été copié correctement. L’instance reste là où elle était.",
  'engine.storage.isLibrary': "{path} est l’une de vos bibliothèques de jeux. Choisissez un dossier en dehors."
}

export default dict
