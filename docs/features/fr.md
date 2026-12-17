# ResinCraft Launcher : fonctionnalités

Un launcher Minecraft moderne et convivial, créé par **Puirkle**, pour Windows, macOS et Linux. Aucune télémétrie, et aucun compte ResinCraft nécessaire.

> NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

La version entre parenthèses est celle où chaque fonctionnalité est arrivée. La plus récente est la 2.2.0. Les fonctionnalités marquées **bêta** fonctionnent, mais leur fonctionnement peut encore changer.

## Jouer

- **Jouer (0.1.0) :** un clic. **Jouer cette fois en tant que** pour utiliser un autre compte, ou lancer la même instance deux fois avec deux comptes (1.0.5). Le jeu démarre plus vite, car votre connexion est gardée à jour en arrière-plan (2.1.0).
- **Instances (0.1.0) :** des installations séparées par version ou par modpack, chacune avec ses propres mods, mondes, Java, mémoire et arguments JVM.
- **Chargeurs de mods (0.1.0) :** Fabric, Quilt, Forge et NeoForge, avec choix de la version du chargeur. Forge classique pour 1.7.10 à 1.12.2 (1.1.2), Forge jusqu’à Minecraft 1.2.5 et LiteLoader (1.2.0). OptiFine (1.0.1) et les mods jar (1.2.0) aussi. **Legacy Fabric et Ornithe (2.2.0)** pour la 1.8.9 et d’autres anciennes versions.
- **Toutes les versions de Minecraft (0.1.0) :** chaque version et chaque snapshot, jusqu’aux alphas classiques.
- **Mods en direct, bêta (2.2.0) :** ajoutez, retirez ou mettez à jour des mods pendant que le jeu tourne, même dans un monde ouvert (Fabric, Quilt, NeoForge, et Forge 1.19 ou plus récent). **Appliquer les mods et revenir (2.2.0) :** pour les changements qui demandent un redémarrage, une carte relance le jeu et vous ramène directement sur le même serveur ou dans le même monde.
- **Boutique de mods en jeu (2.2.0) :** parcourez et ajoutez des mods par-dessus le jeu en cours (Windows).
- **Réglages des mods au même endroit (2.2.0) :** modifiez les réglages de vos mods sur la page de l’instance, ou par-dessus le jeu, avec des interrupteurs et des champs au lieu de fichiers de configuration. Chaque changement indique s’il s’applique tout de suite ou après un redémarrage.
- **Resin Boost (2.2.0) :** un clic ajoute une sélection testée de mods pour les performances, le visuel, les extras, le PvP ou SkyBlock. Les mods qui ne correspondent pas à votre version ou à votre chargeur, ou qui entreraient en conflit avec ce que vous avez, sont laissés de côté.
- **Mémoire automatique (2.2.0) :** chaque instance reçoit la mémoire que demandent ses mods et votre PC, avec des réglages plus légers sur les PC modestes.
- **Réparation des plantages (1.2.7) :** quand Minecraft plante, ResinCraft lit le rapport de plantage et les journaux. Il vous explique simplement ce qui s’est passé et propose une correction en un clic. Corrections : installer un mod manquant, désactiver un mod qui a planté, choisir le bon Java, donner plus de mémoire au jeu. Depuis la 2.2.0, il trouve plus de causes, peut annuler ses corrections et peut tester vos mods pour trouver celui qui plante. Un **écran de plantage** s’affiche au lieu d’une fenêtre noire (2.1.0).
- **Jouer avec des amis grâce à un code d’invitation (1.5.0) :** ouvrez un monde en LAN et ResinCraft vous donne un code à partager. Vos amis rejoignent depuis **Connexion rapide**, sans serveur ni mod. La connexion est chiffrée, et passe en direct quand votre routeur le permet, sinon par ResinCraft Relay. Les joueurs hors ligne peuvent être admis (Minecraft 26.1 ou plus récent). Depuis la 2.2.0, le chiffrement est post-quantique, et les joueurs qui rejoignent un monde en mode hors ligne gardent leurs skins.
- **Connexion rapide (1.1.0) :** vos serveurs récents, et vos mondes solo (1.2.3) ; un clic et vous y êtes.
- **Mon premier monde (2.1.0) :** une première installation arrive avec une instance prête à jouer.
- **Sauvegardes automatiques des mondes (1.4.0) :** pendant qu’un jeu ou un serveur tourne, ses mondes sont sauvegardés toutes les 30 minutes, en gardant les 3 plus récentes par monde (Paramètres → Sauvegarde auto).
- **Restaurer une sauvegarde (1.4.0) :** remettez un monde depuis n’importe quelle sauvegarde, la vôtre ou une automatique, ou récupérez-le sous forme de copie. Le monde remplacé part dans la Corbeille.
- **Synchroniser les réglages du jeu (2.1.0) :** gardez les mêmes touches, réglages vidéo et audio dans vos instances, par groupes de votre choix (2.1.1).
- **Multicœur en un clic (1.5.0) :** **Performances multicœur → Configurer** sur une instance ou un serveur installe les mods adaptés à son chargeur et à sa version de Minecraft, et ignore tout ce qui entrerait en conflit. **Annuler** les envoie dans la Corbeille.
- **ZGC (1.5.0) :** moins de saccades, avec Java 21 ou plus récent et 4 Go de RAM ou plus. Pour toutes les instances dans les Paramètres, ou pour une seule dans **Flags Java**.
- **RTX Remix (1.6.0) :** un éclairage en path tracing sous Windows avec une carte graphique RTX, avec 6 à 8 Go de mémoire réglés automatiquement pour lui (2.2.0).
- **Horizon (1.5.0) :** les instances et serveurs Horizon suivent le dernier build nightly ou restent sur un build. Les mods natifs sont compilés une fois et partagent leurs fichiers avec le build de base, si bien qu’un build prend quelques secondes et quelques centaines de Mo au lieu de plusieurs gigaoctets.
- **Java (0.1.0) :** trouve les Java installés et télécharge Eclipse Temurin si aucun ne convient. Chaque jeu reçoit exactement le Java dont sa version a besoin (1.6.1).
- **Flags Java optimisés (1.2.7) :** les jeux démarrent avec les flags G1GC de ResinCraft pour des images plus fluides (Paramètres → Java, ou par instance).
- **Changer de version et de chargeur (1.2.7) :** changez la version de Minecraft ou le chargeur de mods d’une instance depuis son onglet Paramètres, comme dans Prism. La pastille de version sur la page de l’instance y mène directement.
- **Mondes (0.1.0) :** renommez un monde, sauvegardez-le, importez un monde depuis un zip. Jouez directement à un monde (1.2.0). **Déplacer ou copier un monde vers une autre instance (1.5.0).**
- **Réinstaller (1.3.0) :** retéléchargez les fichiers du jeu d’une instance, ou remettez les fichiers d’un modpack tels que le pack les a. Depuis le menu de l’instance ou **Paramètres → Réparer**. Les mondes restent.
- **Discord Rich Presence (1.2.3) :** nom du pack, version, temps de jeu, solo ou serveur. Des boutons pour vos amis (1.2.6) : **View modpack** (voir le modpack) et **Get ResinCraft** (obtenir ResinCraft). Depuis la 2.2.0, il affiche le logo ResinCraft et le nom du monde, et compte comme « joue à Minecraft ».
- **Affichage de la RAM (1.2.1) :** la mémoire utilisée par le launcher, chaque jeu et chaque serveur (aussi sur l’Accueil, si vous voulez).

## Contenu et Découvrir

- **Sites (0.1.0) :** mods, modpacks, packs de ressources et shaders de Modrinth, CurseForge, FTB, ATLauncher, Technic et des releases GitHub (0.3.1), filtrés selon la version et le chargeur de l’instance. Des plugins payants de BuiltByBit et d’autres sites (1.6.0). Depuis la 2.2.0, Découvrir affiche les résultats de chaque site dès qu’il répond.
- **Installations malignes (0.3.0) :** choisissez n’importe quelle version, installez-en plusieurs à la fois, les dépendances nécessaires sont ajoutées automatiquement, et le même mod venant de deux sites est repéré. Depuis la 2.2.0, ResinCraft choisit la version adaptée à votre chargeur et à vos autres mods, ajoute les mods requis, écarte les mods faits pour un autre chargeur et propose une mise à jour de Fabric Loader quand un mod en a besoin. Cochez plusieurs mods, packs ou shaders et ajoutez-les ensemble.
- **Modpacks plus rapides (2.2.0) :** les modpacks s’installent et se mettent à jour plus vite.
- **Mises à jour (0.1.0) :** recherchez et appliquez les mises à jour (une ou toutes) ; mises à jour de modpacks et changement de version (1.1.0). **Tout mettre à jour** télécharge jusqu’à quatre mises à jour à la fois (1.4.1).
- **Maps (1.5.0) :** Découvrir propose un type **Mondes** : téléchargez une map directement dans une instance. Le registre de mods propre à Horizon est aussi dans Découvrir.
- **Plus de filtres (2.1.0) :** filtrez comme sur Modrinth et CurseForge, dans un panneau **Plus de filtres**.
- **Pages de modpack (1.2.0)** avec description, galerie, versions, journaux des modifications et **les mods que contient le pack (1.2.5)**.
- **Publiez vos propres projets (2.1.0) :** **Découvrir → Mes projets** publie vos mods, modpacks, packs de ressources et shaders sur ResinCraft, où tous les joueurs peuvent les trouver. Envoyez plusieurs fichiers à la fois, avec les versions et les chargeurs lus dans chaque fichier (2.2.0). L’onglet **ResinCraft** liste les mods de ResinCraft lui-même (2.2.0).
- **Plugins de serveur sur ResinCraft (2.2.0) :** publiez des plugins Paper, Spigot, Bukkit, Purpur, Folia, Velocity, BungeeCord et Waterfall, avec leur version et leurs plateformes lues dans le plugin. Découvrir propose un type **Plugins** avec un filtre de plateforme, et **Installer** demande lequel de vos serveurs le reçoit.
- **Trouver des serveurs (1.4.0) :** Découvrir → **Serveurs** liste les serveurs hébergés avec ResinCraft et ceux ajoutés par des joueurs. Recherchez et filtrez par catégorie, région, langue, modpack, prise en charge de Bedrock ou des profils hors ligne ; aimez et signalez. Chaque fiche affiche toute la plage de versions qu’un serveur accepte (1.5.0).
- **Rejoindre en un clic (1.4.0) :** **Rejoindre** choisit l’instance qui convient, ou vous demande. **Installer et rejoindre** crée une instance avec exactement les mods du serveur et le rejoint.
- **Une page pour chaque serveur (1.4.1) :** la description complète et le MOTD, tous les détails, son pack client, des liens et un champ pour demander la whitelist.
- **Demander la whitelist (1.4.0) :** **Demander à rejoindre** envoie une demande signée avec votre compte Minecraft. Le bouton affiche **Waiting for the host** (en attente de l’hôte), **On the whitelist** (sur la whitelist) ou **Ask again** (redemander), et ResinCraft vous prévient (et fait clignoter la barre des tâches) quand l’hôte répond (1.4.1).
- **Téléchargements manuels (1.0.1) :** les fichiers CurseForge dont les auteurs bloquent les launchers sont récupérés dans votre dossier Téléchargements ou dans d’autres **Dossiers surveillés** (1.0.5, Paramètres → Téléchargements).
- **Listes (0.4.0) :** exportez les mods, packs de ressources ou shaders sous forme de liste, et installez une liste dans une autre instance.

## Amis, chat et appels

- **Amis et chat (2.1.0) :** ajoutez des amis, discutez en privé ou dans des chats de groupe avec des codes d’invitation, avec statuts, profils et surnoms. Envoyez des images, des fichiers jusqu’à 100 Go et des messages vocaux, avec mise en forme et messages épinglés. Des notifications Windows pour les nouveaux messages. Tout est réuni dans une seule **Boîte de réception** avec votre courrier.
- **Envoyer dans le chat (2.1.0) :** partagez une instance, des mods, des packs, des captures ou des fichiers dans un chat. Depuis la 2.2.0, choisissez exactement quels mods, packs, shaders ou mondes envoyer, et les liens de mods dans le chat deviennent des cartes avec **Tout ajouter à une instance**.
- **Appels vocaux (2.1.1) :** appelez un ami ou un groupe, avec caméras et **Go Live** pour partager votre écran, choisi dans la fenêtre même du launcher. Une sonnerie, un son de message et **Refuser** (2.2.0).
- **Page Amis (2.1.1) :** chats épinglés, images de groupe, et glisser des fichiers sur un chat.
- **Voir à quoi jouent vos amis (2.1.2) :** leur dernier jeu et, depuis la 2.2.0, ce à quoi ils jouent en ce moment, en direct : l’instance, les versions, le serveur ou le solo, et depuis combien de temps. Les Paramètres ont un interrupteur **Afficher le serveur où je suis**.
- **Rejoindre un ami sans code (2.2.0) :** tant qu’un ami laisse ses amis le rejoindre, **Rejoindre** apparaît à côté du jeu auquel il joue, dans Connexion rapide, dans le chat et sur sa carte de profil. Les invitations à un monde et les liens de serveur dans le chat deviennent des cartes avec **Rejoindre**.
- **Préparer et rejoindre (2.2.0) :** comparez vos mods avec le monde d’un ami et obtenez une copie prête de votre instance en un clic. Les mods côté client restent. Un mod qu’aucun site ne propose peut venir du PC de votre ami, après une analyse.
- **Liens d’invitation (2.2.0) :** **Copier le lien** donne une page qui ouvre ResinCraft, ou propose le téléchargement à qui ne l’a pas.
- **Instances partagées (2.2.0) :** partagez une instance avec vos amis, avec des rôles (propriétaire, éditeur, lecteur, modérateur ou le vôtre). Les changements arrivent chez tout le monde en quelques secondes. Des liens de partage avec une carte **Rejoindre** dans le chat et une page dans le navigateur, une page pour votre serveur partagé avec des actualités et une liste publique des instances, des rapports de plantage qui arrivent au propriétaire, et des fichiers verrouillés.
- **Sons du launcher (2.2.0) :** coupez chaque son, ou utilisez votre propre fichier.

## Streaming et clips

- **Chat et alertes pour streamers (2.2.0) :** le chat Twitch, YouTube et TikTok LIVE (bêta) par-dessus le jeu, avec des alertes pour les follows, abonnements, cadeaux, raids et plus encore, et une page pour OBS. **Afficher dans le stream** décide si OBS voit le chat ou si vous seul le voyez. Le chat Twitch fonctionne avec le seul nom de la chaîne ; **Se connecter avec Twitch** ajoute les points de chaîne, les hype trains, les sondages, les prédictions, les dons caritatifs et les shoutouts. Chaque type d’alerte a son propre interrupteur, par plateforme.
- **Vos propres extensions (2.2.0) :** les événements du stream partent vers vos propres programmes, qui peuvent aussi lancer des commandes dans le jeu si vous l’autorisez (désactivé par défaut). Resin Stream Actions et des extensions d’exemple montrent comment faire.
- **Clips, bêta (2.2.0) :** un raccourci (F8) enregistre les 15 à 120 dernières secondes de votre partie en MP4, avec seulement le son du jeu. Les clips peuvent s’enregistrer tout seuls lors des éliminations, des morts et des progrès. La page **Clips** les lit, les coupe et les renomme. Windows.

## Héberger des serveurs

- **Types de serveur (0.1.0) :** Vanilla, Paper, Purpur, Folia, Spigot, Fabric, Quilt, Forge et NeoForge ; Leaf, Arclight (mods et plugins ensemble) et Bedrock Dedicated Server depuis 0.3.1. Pufferfish, CraftBukkit, Sponge, Mohist, Glowstone, Cuberite et les proxys depuis 1.5.0, chacun démarré avec les bons flags.
- **Depuis un modpack ou une instance (0.1.0) :** créez un serveur depuis Modrinth, CurseForge (le server pack officiel s’il existe) ou FTB, ou depuis l’une de vos instances.
- **Partager avec vos amis :**
  - ResinCraft Relay (`<name>.rscraft.resincore.tech`, 0.3.0)
  - **Automatic** (automatique) pour les nouveaux serveurs (1.3.2) : d’abord votre routeur, puis ResinCraft Relay, puis playit.gg
  - votre box ou routeur (UPnP, 0.2.0)
  - playit.gg (0.2.0)
  - votre propre domaine, avec DNS Cloudflare automatisé (0.2.0), vérifié par un enregistrement TXT (**Vérification en attente**, **Vérifié**, 1.3.1)
  - bore (0.2.0)
- **Gestion (0.1.0) :** console, éditeur de propriétés, gestionnaire de plugins et de mods avec mises à jour (0.3.0), whitelist, ops et bannissements, icône du serveur (1.2.5), sauvegardes. Installez des mods sur vos serveurs directement depuis Découvrir (2.1.1), et des plugins depuis ResinCraft (2.2.0).
- **Contrôle à distance (1.3.0) :** pilotez vos serveurs depuis n’importe quel navigateur ou votre téléphone avec la console web sur `console.rscraft.resincore.tech`, connecté avec le même compte Minecraft, tant que ResinCraft est ouvert ou dans la zone de notification (Paramètres → Contrôle à distance). Elle peut faire tout ce que fait le gestionnaire de serveurs. Le gestionnaire de fichiers, les réglages Java et les plugins depuis n’importe quel lien demandent un second interrupteur, **Autoriser le contrôle total**. Un bouton **Console web** sur la page Servers (1.3.1).
- **Les joueurs Bedrock peuvent rejoindre (0.3.1)** les serveurs Java (Geyser + Floodgate).
- **Les joueurs doivent utiliser mon pack (2.2.0) :** garde les joueurs sur le pack client de votre serveur : en rejoignant, l’instance du pack est d’abord installée ou mise à jour, et la liste des serveurs l’indique.
- **Joueurs VR (2.2.0) :** un interrupteur **Joueurs VR**, aussi dans l’assistant de création de serveur : les serveurs moddés reçoivent Resin VR ou Vivecraft, les serveurs à plugins le Vivecraft Spigot Extension.
- **Demandes de whitelist (1.2.7) :** les joueurs demandent à rejoindre, et vous les acceptez ou les refusez dans l’onglet Players.
  - **Page web :** à l’adresse propre de votre serveur ou sur votre domaine vérifié (1.3.2, avec ResinCraft Relay).
  - **Votre propre bot Discord :** les joueurs tapent `/whitelist`.
  - **La liste des serveurs (1.4.0) :** les joueurs qui ont ResinCraft demandent depuis Découvrir → Serveurs.
  - **Votre réponse :** Accept (accepter) les ajoute à la whitelist ; le bot les prévient par message privé.
  - **Protection :** les joueurs bannis sont refusés ; **Reject and block** (refuser et bloquer) empêche quelqu’un de redemander, avec une liste **Blocked** (bloqués) et **Unblock** (débloquer) pour chaque joueur (1.4.1).
- **Référencer votre serveur (1.4.0) :** Settings → **Liste des serveurs** l’ajoute à Découvrir → Serveurs avec une description, des tags, une région et une langue. Les serveurs que vous faites tourner ailleurs peuvent être ajoutés avec **Proposer un serveur**.
- **Packs client (1.4.0) :** publiez ce dont les joueurs ont besoin pour rejoindre. Depuis 1.4.1 : le modpack du serveur (installé depuis son propre site), chaque autre mod depuis Modrinth ou CurseForge, et vos propres fichiers directement depuis votre PC ; les packs de ressources et les shaders avec ; les serveurs à plugins et vanilla aussi.
- **Laisser vos amis aider (1.4.1) :** Paramètres → Contrôle à distance → **People who can use your servers** (personnes qui peuvent utiliser vos serveurs) : donnez à un compte Minecraft un accès **Viewer** (observateur), **Operator** (opérateur) ou **Manager** (gestionnaire), sur tous vos serveurs ou ceux que vous choisissez. Les fichiers, les réglages Java, et la création ou la suppression de serveurs restent à vous.
- **Vos autres PC (1.4.1) :** le menu des PC de l’onglet Servers ouvre les serveurs de vos autres PC où le contrôle à distance est activé : démarrer, arrêter, gérer les joueurs, les plugins et les réglages, et y créer ou importer des serveurs.
- **Pas de server pack officiel ? (1.2.11) :** ResinCraft construit le serveur à partir de la liste de mods du pack, vous le signale à la création du serveur et affiche un badge **Built by ResinCraft** (construit par ResinCraft).
- **Mods côté client désactivés seulement s’ils plantent (1.2.8) :** les mods client restent sur le serveur tant qu’il démarre correctement. Si un démarrage plante parce qu’un mod a voulu accéder au client du jeu, ce mod est désactivé (`.jar.disabled`) et le serveur redémarre tout seul. Un mod dont un autre mod a besoin reste actif.
- **Fichiers à télécharger vous-même (1.2.9) :** les fichiers dont les auteurs n’autorisent le téléchargement que depuis leur site sont listés dans l’onglet **Console** du serveur. Avant chaque démarrage, ResinCraft les cherche dans votre dossier Téléchargements et dans vos instances du même pack, et les met en place.
- **Mémoire selon la taille du pack (1.2.9) :** un nouveau serveur moddé reçoit 6 Go à partir de 80 mods et 8 Go à partir de 150 (au plus la moitié de la RAM de votre PC).
- **Mises à jour plus rapides (1.4.1) :** **Tout mettre à jour** télécharge jusqu’à quatre plugins ou mods à la fois et les installe ensemble, ou les met en attente pour le prochain redémarrage si le serveur tourne.
- **Multicœur pour les serveurs (1.5.0) :** le même **Configurer** que pour les instances. Les serveurs Paper peuvent passer à Folia si vous le souhaitez : le monde est sauvegardé d’abord, et **Revenir** remet l’ancien logiciel.
- **Anti-cheat (1.4.0) :** un seul interrupteur installe l’anti-triche Grim sur les serveurs à plugins.
- **Anti-xray (1.3.0) :** les serveurs Paper, Purpur, Folia et Leaf peuvent cacher les minerais aux mods et packs de textures de rayons X (Settings → Anti-xray).
- **En ligne maintenant (1.2.7) :** les joueurs sur votre serveur, vérifiés en direct toutes les quelques secondes.
- **Redémarrer et menu « plus » (1.2.7) :** Redémarrer à côté de Stop ; un menu avec copier l’adresse, ouvrir le dossier, sauvegarder, paramètres et supprimer.
- **Régénérer le monde (1.4.0) :** recommencez un serveur avec un nouveau monde ; l’ancien part dans la Corbeille.
- **Réinstaller (1.3.0) :** réinstallez le logiciel d’un serveur, ou remettez les fichiers de son modpack. Le monde et les réglages restent.
- **Suppression et création instantanées (1.3.0) :** un serveur supprimé disparaît aussitôt ; un serveur en cours de création apparaît tout de suite dans la liste, avec sa progression.
- **Flags Java (0.2.0) :** les flags optimisés de ResinCraft, ou ceux du modpack (`user_jvm_args.txt`, scripts de démarrage, 1.2.7).
- **ResinCraft Panel (Panel 1.0.0) :** faites tourner et gérez des serveurs sur une machine Linux, avec sa propre installation.

## Serveurs FreeMcHosting (bêta)

Des serveurs Minecraft gratuits qui restent en ligne pendant que votre PC est éteint. Activez-les dans **Paramètres → FreeMcHosting**, puis associez votre compte FreeMcHosting sur la page Servers.

- **Une seule liste de serveurs (2.2.0) :** les serveurs FreeMcHosting se trouvent à côté de ceux de votre PC. **Nouveau serveur** demande où il tournera, et chaque serveur a sa propre page.
- **Associer via ResinCraft (2.2.0) :** associez votre compte une seule fois dans le navigateur ; la page vous ramène à ResinCraft. Créez un compte, consultez votre solde de crédits exact et gagnez des crédits.
- **Les faire tourner (2.2.0) :** démarrer, arrêter, redémarrer et forcer l’arrêt ; la console avec le journal et les commandes du serveur ; propriétés, fichiers, joueurs et EULA, le tout dans le launcher.
- **Mods et plugins (2.2.0) :** installez-les depuis le même navigateur que pour les serveurs de votre PC, et retirez-les ensuite. Choisissez le logiciel et la version quand FreeMcHosting n’indique pas ce qu’utilise un serveur.
- **Une adresse ResinCraft (2.2.0) :** les joueurs rejoignent `<name>.rscraft.resincore.tech` et arrivent directement sur votre serveur FreeMcHosting.

## ResinCraft Relay : Boutique et noms

- **Boutique (1.5.0) :** une page **Boutique** dans la barre latérale vend des options et des packs pour le relay, chacun pour un compte Microsoft. Mettez-en plusieurs dans le **Panier** et payez en une fois. L’abonnement annuel coûte le prix de 10 mois.
- **Moyens de paiement (1.5.0) :** une fois par carte ou PromptPay (par défaut, renouvelé avec **Renouveler**), renouvellement automatique par carte (un abonnement jusqu’à ce que vous l’annuliez), ou un angpao TrueMoney pour 1 personne. Les données de carte vont directement à Stripe.
- **Resin Credit (2.1.0) :** un portefeuille pour la Boutique. Offrez du crédit ou des articles de la Boutique à un ami, par son nom, et consultez votre historique de la Boutique.
- **Codes promo et codes cadeaux (1.5.0) :** les codes promo font baisser le prix ; les codes cadeaux ajoutent un achat à un compte. Modifiez, annulez ou renouvelez depuis la même page.
- **Priorité des serveurs (1.5.0) :** quand une option expire, tout continue de fonctionner pendant 3 jours. Ensuite, les noms en haut de votre liste **Priorité des serveurs** (dans l’onglet **Servers**, une par compte) gardent ResinCraft Relay ; les autres sont mis en pause, pas supprimés, jusqu’au renouvellement.
- **Noms de relay (1.5.0) :** voyez tous les noms de relay réservés avec vos comptes et demandez-en d’autres. **Aller à** ouvre le serveur qui utilise un nom, même sur un autre de vos PC. Supprimer un serveur libère son nom.
- **Boîte de réception (2.1.0) :** actualités et courrier de ResinCraft, tickets **ResinCraft Support**, et concours auxquels vous pouvez participer (2.2.0). **ResinCraft Status** indique si tout fonctionne.

## Instances

- **Dupliquer (0.1.0), exporter** (Modrinth `.mrpack` ou CurseForge `.zip`, 1.0.5 ; ResinCraft `.resinpack`, 2.2.0) et **en faire votre propre modpack (1.1.0)**.
- **Copier depuis une autre instance (1.2.5) :** mondes, shaders, packs de ressources et réglages du jeu ; les mods et leurs réglages (dossier config) depuis 1.2.6.
- **Organisation :** groupes (0.2.0), votre propre ordre (0.3.1, glisser pour ranger), icônes et bannières (0.3.0), et couleurs (0.1.0). Les instances portent le logo de leur chargeur (2.0.0).
- **Bibliothèques de jeux (2.2.0) :** gardez des instances dans des dossiers sur d’autres disques, comme avec Steam : Paramètres → Stockage, un sélecteur **Installer dans**, et le déplacement d’instances de l’une à l’autre. Un disque débranché s’affiche comme **Disque non connecté**.
- **Sélection multiple (1.1.0) :** déplacez, supprimez, dupliquez ou mettez à jour plusieurs instances à la fois.
- **Onglets (0.1.0) :** Contenu, Mondes, Serveurs, Captures, Notes, Fichiers (gestionnaire et éditeur de fichiers intégré, 0.2.0), Journaux et Paramètres.
- **Interrupteurs instantanés (1.2.7) :** activer ou désactiver un mod est instantané ; le renommage se fait en arrière-plan.
- **Suppression et création instantanées (1.3.0) :** une instance supprimée disparaît aussitôt et part dans la Corbeille en arrière-plan. Un modpack en cours d’installation apparaît tout de suite dans la Bibliothèque, avec sa progression sur sa carte.
- **Commandes et environnement (1.2.0) :** des commandes à lancer avant le démarrage et après la fermeture du jeu, et des variables d’environnement.

## Comptes et sécurité

- **Connexion Microsoft (0.1.0)**, avec des jetons stockés chiffrés. **Profils hors ligne (0.1.0)** pour le solo et le LAN. **Profils Bedrock (1.0.0)** pour les comptes Microsoft sans Java Edition.
- **Resin Accounts (2.2.0) :** pour les joueurs sans Minecraft. Choisissez n’importe quel nom libre, jouez hors ligne comme avec un profil hors ligne, et connectez-vous avec votre e-mail et une authentification à deux facteurs.
- **Skins, capes et changement de pseudo (0.1.0).** Une bibliothèque de skins, des skins à partir d’un nom de joueur et une recherche en ligne (1.0.3) ; un visualiseur de skin en 3D (1.1.0).
- **Vos propres capes (2.2.0) :** dessinez une cape dans l’éditeur de cape ou à partir d’une image (HD aussi), portez-la et affichez-la sur vos élytres. Avec **Resin Cosmetics**, les autres joueurs la voient en jeu (Fabric, Quilt, Forge et NeoForge, de 1.8.9 à 26.4). Les capes peuvent être signalées.
- **Protection contre les mods vérolés (2.1.2) :** après l’installation d’un modpack, d’un mod ou d’un fichier depuis un lien, ses mods (et les bibliothèques qu’ils contiennent) sont analysés en arrière-plan. Chaque lancement est aussi vérifié : une instance contenant un malware ne démarre pas. Paramètres → Protection analyse toutes les instances, vérifie la présence de fractureiser sur ce PC et liste les fichiers en quarantaine. Depuis la 2.2.0, l’analyse donne moins de fausses alertes et va plus vite. Elle lit les mods et n’est pas un antivirus complet, alors gardez la Sécurité Windows activée.
- **Mode sécurisé (2.2.0) :** lancez les jeux dans un bac à sable, avec une analyse plus poussée des mods avant (expérimental, désactivé par défaut, Windows).
- **Aucun secret à l’intérieur (2.2.0) :** le launcher ne contient ni clé CurseForge ni autre secret ; ils restent sur ResinCraft Relay.

## Manettes et VR

- **Manettes (1.6.0) :** utilisez le launcher avec une manette. **Mode grand écran (2.0.0) :** le launcher en plein écran, pensé pour une télé, avec une prise en charge complète de la manette et un clavier à l’écran.
- **Resin Controller (2.1.2) :** le mod manette de ResinCraft ; **Jouer à la manette** l’ajoute à une instance. Depuis la 2.2.0, il n’a besoin d’aucune bibliothèque supplémentaire, et les manettes branchées sont détectées toutes seules.
- **Jouer en VR (2.2.0) :** **Mode VR** sur une instance ajoute Resin VR, un mod VR par instance. Les mods qui ont besoin de Vivecraft fonctionnent avec.

## Venir d’un autre launcher

- **Importer (1.0.5) :** des instances depuis Prism Launcher, MultiMC, la Modrinth App, l’app CurseForge, ATLauncher, GDLauncher et le Minecraft Launcher officiel, avec leurs mods, mondes, packs et réglages, depuis tous les disques (2.1.0). Les serveurs peuvent aussi être importés.
- **Passer à un autre PC (1.1.1) :** Paramètres → Passer à un autre PC enregistre tout dans un seul fichier `.resincraft` ; ouvrez-le sur le nouveau PC.

## Bedrock Edition (Windows)

- **Page Bedrock (0.3.1) :** installez (1.0.0), mettez à jour et réparez (1.2.0), lancez et désinstallez (1.2.3) Minecraft pour Windows et Minecraft Preview (les mondes sont sauvegardés avant).

## L’application

- **Windows (0.1.0), macOS** (Apple Silicon et Intel) **et Linux** (x64 et ARM64 : AppImage, `.deb`, 1.2.0 ; `.tar.gz`, 1.2.4). Depuis la 2.2.0 : **Windows on ARM**, un **`.rpm`** pour Fedora et openSUSE, et des paquets Flatpak, AUR, COPR et winget.
- **Un nouveau look (2.0.0) :** un en-tête plus épuré, un Accueil centré sur les images et des cartes d’instance où l’image passe en premier, repensé encore en 2.2.0 avec un design sombre et plat, un en-tête comme celui de ce site et un accueil au premier lancement. **Disposition classique (2.1.0)** garde la barre latérale de la 1.6. Un réglage de **taille de l’interface** (2.1.0), et un menu des Paramètres qui défile indépendamment (2.2.0).
- **Thèmes :** Sombre, Clair et Système (0.1.0) ; Obsidienne, Ardoise des abîmes, Cerisier, Nether et L’End (1.3.0). **Créer un thème (1.3.0) :** votre propre thème, avec des **Réglages fins** pour chaque couleur (sélecteurs de couleur) et du CSS pour des parties de l’application (1.3.2). De la neige en décembre et un thème de Noël du 20 au 31 décembre (2.1.1).
- **Partager des thèmes (1.3.2) :** **Exporter** un fichier `.rctheme`, avec son image et son CSS ; **Importer un thème**, ou double-cliquez sur le fichier (1.4.0).
- **CSS personnalisé (1.3.0) :** votre propre CSS par-dessus n’importe quel thème, en partant des couleurs actuelles, avec un guide intégré des couleurs, des parties de l’application et des exemples prêts à l’emploi.
- Et une surprise cachée (1.3.0). Essayez le code Konami.
- **16 langues (0.1.0) :** English, Deutsch, Español, Français, Bahasa Indonesia, Italiano, 日本語, 한국어, Polski, Português (Brasil), Русский, ไทย, Türkçe, Tiếng Việt, 简体中文, 繁體中文.
- **Mises à jour (0.3.0) :** recherchées automatiquement. Un bouton **Mettre à jour** dans la barre de titre (1.2.7). Mises à jour stables ou bêta, et votre canal reste le même (2.1.0). Depuis la 2.2.0, une mise à jour se termine même quand l’ancien launcher est lent à se fermer.
  - **Les fermer et mettre à jour**, quand des jeux ou des serveurs tournent (1.2.7).
  - **Mettre à jour en silence** en arrière-plan (1.2.7).
- **Rester dans la zone de notification (1.2.7) :** fermer la fenêtre laisse tourner les serveurs, le bot Discord, le contrôle à distance et les téléchargements. Activé par défaut depuis la 2.2.0, avec vos jeux récents dans le menu de la zone de notification.
- **Installateurs Windows :** le `.exe` (0.1.0), un `.msi` pour les installations gérées (1.2.10), et **ResinCraft Setup (1.3.0)** : un petit installateur qui installe toujours la dernière version, via un lien qui ne change jamais.
- **Gestionnaire de stockage (1.1.0) :** gardez les instances sur un autre disque. **Déplacer les instances** là-bas, ou **Utiliser sans déplacer** (1.4.1).
- **Réinstaller ResinCraft (1.3.0) :** Paramètres → Mises à jour réinstalle l’application par-dessus elle-même, pour la réparer. Les instances, comptes et réglages restent.
- **Réinitialiser les paramètres** et **Désinstaller ResinCraft (1.4.0)** dans les Paramètres.
- **Plus léger et plus stable (1.5.0) :** le launcher et les serveurs utilisent moins de RAM et les serveurs démarrent plus vite. Les téléchargements reprennent là où une connexion coupée s’est arrêtée, et un fichier à la somme de contrôle incorrecte s’arrête après 3 essais. Depuis la 2.0.0, le launcher utilise environ 40 à 70 Mo au premier plan.
- **Fenêtre HTTPS (1.5.0) :** la fenêtre du launcher utilise HTTPS, nécessaire aux paiements par carte. Les paramètres, les groupes et les mises à jour masquées sont repris au premier démarrage.
