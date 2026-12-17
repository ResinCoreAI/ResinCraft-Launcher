# ResinCraft Launcher: Funktionen

Ein moderner, freundlicher Minecraft-Launcher von **Puirkle**, für Windows, macOS und Linux. Keine Telemetrie, und kein ResinCraft-Konto nötig.

> NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

Die Version in Klammern ist die, mit der die jeweilige Funktion kam. Die neueste ist 2.2.0. Als **Beta** markierte Funktionen funktionieren, aber wie sie funktionieren, kann sich noch ändern.

## Spielen

- **Spielen (0.1.0):** ein Klick. Mit **Diesmal spielen als** ein anderes Konto nehmen, oder dieselbe Instanz zweimal mit zwei Konten starten (1.0.5). Spielen startet schneller, weil deine Anmeldung im Hintergrund frisch gehalten wird (2.1.0).
- **Instanzen (0.1.0):** getrennte Installationen pro Version oder Modpack, jede mit eigenen Mods, Welten, Java, Arbeitsspeicher und JVM-Argumenten.
- **Mod-Loader (0.1.0):** Fabric, Quilt, Forge und NeoForge, mit Auswahl der Loader-Version. Klassisches Forge für 1.7.10 bis 1.12.2 (1.1.2), Forge bis zurück zu Minecraft 1.2.5 und LiteLoader (1.2.0). Auch OptiFine (1.0.1) und Jar-Mods (1.2.0). **Legacy Fabric und Ornithe (2.2.0)** für 1.8.9 und andere alte Versionen.
- **Jede Minecraft-Version (0.1.0):** alle Releases und Snapshots, bis zurück zu den Classic-Alphas.
- **Live-Mods, Beta (2.2.0):** Mods hinzufügen, entfernen oder aktualisieren, während das Spiel läuft, sogar in einer geöffneten Welt (Fabric, Quilt, NeoForge und Forge ab 1.19). **Mods anwenden und neu beitreten (2.2.0):** Bei Änderungen, die einen Neustart brauchen, startet eine Karte das Spiel neu und bringt dich direkt zurück auf denselben Server oder in dieselbe Welt.
- **Mod-Store im Spiel (2.2.0):** Mods über dem laufenden Spiel durchstöbern und hinzufügen (Windows).
- **Mod-Einstellungen an einem Ort (2.2.0):** die Einstellungen deiner Mods auf der Instanzseite oder über dem Spiel ändern, mit Schaltern und Feldern statt Konfigurationsdateien. Änderungen zeigen an, ob sie sofort oder erst nach einem Neustart gelten.
- **Resin Boost (2.2.0):** Ein Klick fügt eine getestete Auswahl an Mods für Leistung, Optik, Extras, PvP oder SkyBlock hinzu. Mods, die nicht zu deiner Version oder deinem Loader passen oder sich mit deinen vorhandenen Mods beißen würden, bleiben weg.
- **Automatischer Arbeitsspeicher (2.2.0):** Jede Instanz bekommt so viel Arbeitsspeicher, wie ihre Mods und dein PC verlangen, mit sparsameren Einstellungen auf schwachen PCs.
- **Absturzhilfe (1.2.7):** Stürzt Minecraft ab, liest ResinCraft den Absturzbericht und die Logs. Es erklärt dir in einfachen Worten, was schiefgelaufen ist, und bietet eine Lösung mit einem Klick an. Lösungen: einen fehlenden Mod installieren, einen abgestürzten Mod ausschalten, das richtige Java wählen, dem Spiel mehr Arbeitsspeicher geben. Seit 2.2.0 findet die Absturzhilfe mehr Ursachen, kann ihre Lösungen rückgängig machen und deine Mods testen, um den abstürzenden zu finden. Ein **Absturzbildschirm** erscheint statt eines schwarzen Fensters (2.1.0).
- **Mit Freunden per Einladungscode spielen (1.5.0):** Öffne eine Welt im LAN, und ResinCraft gibt dir einen Code zum Teilen. Freunde treten über **Schnellbeitritt** bei, ohne Server und ohne Mod. Die Verbindung ist verschlüsselt und läuft direkt, wenn dein Router es zulässt, sonst über ResinCraft Relay. Offline-Spieler können zugelassen werden (Minecraft 26.1 oder neuer). Seit 2.2.0 ist die Verschlüsselung Post-Quanten-sicher, und Spieler, die einer Welt im Offline-Modus beitreten, behalten ihre Skins.
- **Schnellbeitritt (1.1.0):** deine letzten Server und Einzelspielerwelten (1.2.3); ein Klick, und du bist direkt drin.
- **Meine erste Welt (2.1.0):** Eine Erstinstallation bringt eine spielbereite Instanz mit.
- **Automatische Weltsicherungen (1.4.0):** Solange ein Spiel oder Server läuft, werden seine Welten alle 30 Minuten gesichert; pro Welt bleiben die neuesten 3 (Einstellungen → Automatische Sicherung).
- **Sicherung wiederherstellen (1.4.0):** eine Welt aus einer beliebigen Sicherung zurückholen, deiner eigenen oder einer automatischen, oder sie als Kopie zurückholen. Die ersetzte Welt wandert in den Papierkorb.
- **Spieleinstellungen synchronisieren (2.1.0):** Tastenbelegung, Grafik- und Toneinstellungen über deine Instanzen hinweg gleich halten, in Gruppen, die du wählst (2.1.1).
- **Multi-Core mit einem Klick (1.5.0):** **Multi-Core-Leistung → Einrichten** auf einer Instanz oder einem Server installiert die Mods, die zu ihrem Loader und ihrer Minecraft-Version passen, und lässt alles weg, was sich beißen würde. **Rückgängig** schickt sie in den Papierkorb.
- **ZGC (1.5.0):** weniger Ruckler, mit Java 21 oder neuer und 4 GB RAM oder mehr. Für alle Instanzen in den Einstellungen oder für eine einzelne unter **Java-Flags**.
- **RTX Remix (1.6.0):** Pathtracing-Beleuchtung unter Windows mit einer RTX-Grafikkarte; 6 bis 8 GB Arbeitsspeicher dafür werden automatisch eingestellt (2.2.0).
- **Horizon (1.5.0):** Horizon-Instanzen und -Server folgen dem neuesten Nightly-Build oder bleiben bei einem Build. Native Mods werden einmal gebaut und teilen Dateien mit dem Basis-Build, sodass ein Build Sekunden und ein paar hundert MB statt Gigabytes braucht.
- **Java (0.1.0):** findet installierte Java-Versionen und lädt Eclipse Temurin herunter, wenn keine passt. Jedes Spiel bekommt genau das Java, das seine Version braucht (1.6.1).
- **Abgestimmte Java-Flags (1.2.7):** Spiele starten mit den G1GC-Flags von ResinCraft für flüssigere Bilder (Einstellungen → Java, oder pro Instanz).
- **Version und Loader ändern (1.2.7):** Minecraft-Version oder Mod-Loader einer Instanz im Tab Einstellungen wechseln, wie in Prism. Der Versions-Chip auf der Instanzseite führt direkt dorthin.
- **Welten (0.1.0):** eine Welt umbenennen, sichern oder eine Welt aus einer ZIP-Datei importieren. Eine Welt direkt spielen (1.2.0). **Eine Welt in eine andere Instanz verschieben oder kopieren (1.5.0).**
- **Neu installieren (1.3.0):** die Spieldateien einer Instanz erneut herunterladen oder die Dateien eines Modpacks wieder so ablegen, wie das Pack sie hat. Über das Menü der Instanz oder **Einstellungen → Reparieren**. Welten bleiben.
- **Discord Rich Presence (1.2.3):** Packname, Version, Spielzeit, Einzelspieler oder Server. Buttons für Freunde (1.2.6): **View modpack** (Modpack ansehen) und **Get ResinCraft** (ResinCraft holen). Seit 2.2.0 zeigt sie das ResinCraft-Logo und den Namen der Welt und zählt als „spielt Minecraft“.
- **RAM-Anzeige (1.2.1):** wie viel Arbeitsspeicher der Launcher, jedes Spiel und jeder Server belegen (auf Wunsch auch auf der Startseite).

## Inhalte und Entdecken

- **Quellen (0.1.0):** Mods, Modpacks, Ressourcenpakete und Shader von Modrinth, CurseForge, FTB, ATLauncher, Technic und GitHub-Releases (0.3.1), gefiltert nach Version und Loader der Instanz. Kostenpflichtige Plugins von BuiltByBit und anderen Seiten (1.6.0). Seit 2.2.0 zeigt Entdecken die Ergebnisse jeder Seite, sobald sie antwortet.
- **Clever installieren (0.3.0):** jede beliebige Version wählen, mehrere auf einmal installieren, benötigte Abhängigkeiten kommen automatisch dazu, und derselbe Mod von zwei Seiten wird erkannt. Seit 2.2.0 wählt ResinCraft die Version, die zu deinem Loader und deinen anderen Mods passt, bringt benötigte Mods mit, lässt Mods für einen anderen Loader weg und bietet ein Update des Fabric Loaders an, wenn ein Mod eines braucht. Mehrere Mods, Packs oder Shader ankreuzen und zusammen hinzufügen.
- **Schnellere Modpacks (2.2.0):** Modpacks installieren und aktualisieren sich schneller.
- **Updates (0.1.0):** Updates suchen und einspielen (einzeln oder alle); Modpack-Updates und Versionswechsel (1.1.0). **Alle aktualisieren** lädt bis zu vier gleichzeitig herunter (1.4.1).
- **Maps (1.5.0):** Entdecken hat die Art **Welten**: eine Map direkt in eine Instanz herunterladen. Auch Horizons eigenes Mod-Verzeichnis ist in Entdecken.
- **Mehr Filter (2.1.0):** filtern wie auf Modrinth und CurseForge, in einem Bereich **Mehr Filter**.
- **Modpack-Seiten (1.2.0)** mit Beschreibung, Galerie, Versionen, Changelogs und **den Mods, die im Pack stecken (1.2.5)**.
- **Eigene Projekte veröffentlichen (2.1.0):** **Entdecken → Meine Projekte** veröffentlicht deine Mods, Modpacks, Ressourcenpakete und Shader auf ResinCraft, wo jeder Spieler sie finden kann. Mehrere Dateien auf einmal hochladen, wobei Versionen und Loader aus jeder Datei gelesen werden (2.2.0). Der Tab **ResinCraft** listet die eigenen Mods von ResinCraft (2.2.0).
- **Server-Plugins auf ResinCraft (2.2.0):** Plugins für Paper, Spigot, Bukkit, Purpur, Folia, Velocity, BungeeCord und Waterfall veröffentlichen; Version und Plattformen werden aus dem Plugin gelesen. Entdecken hat die Art **Plugins** mit Plattformfilter, und **Installieren** fragt, welcher deiner Server es bekommt.
- **Server finden (1.4.0):** Entdecken → **Server** zeigt Server, die mit ResinCraft gehostet werden, und Server, die Spieler hinzugefügt haben. Suchen und filtern nach Kategorie, Region, Sprache, Modpack und Unterstützung für Bedrock oder Offline-Profile; liken und melden. Jeder Eintrag zeigt den ganzen Versionsbereich, den ein Server annimmt (1.5.0).
- **Mit einem Klick beitreten (1.4.0):** **Beitreten** wählt die passende Instanz oder fragt nach. **Installieren & beitreten** erstellt eine Instanz mit genau den Mods des Servers und tritt bei.
- **Eine Seite für jeden Server (1.4.1):** die vollständige Beschreibung und MOTD, alle Details, sein Client-Paket, Links und ein Feld für Whitelist-Anfragen.
- **Um die Whitelist bitten (1.4.0):** **Beitritt anfragen** schickt eine Anfrage, signiert mit deinem Minecraft-Konto. Dort steht dann **Waiting for the host** (warten auf den Host), **On the whitelist** (auf der Whitelist) oder **Ask again** (erneut fragen), und ResinCraft sagt dir Bescheid (und lässt die Taskleiste blinken), sobald der Host antwortet (1.4.1).
- **Manuelle Downloads (1.0.1):** CurseForge-Dateien, deren Autoren Launcher blockieren, werden aus deinem Downloads-Ordner oder anderen **Überwachte Ordner** übernommen (1.0.5, Einstellungen → Downloads).
- **Listen (0.4.0):** die Mods, Ressourcenpakete oder Shader als Liste exportieren und eine Liste in eine andere Instanz installieren.

## Freunde, Chat und Anrufe

- **Freunde und Chat (2.1.0):** Freunde hinzufügen, im Einzelchat oder in Gruppenchats mit Einladungscodes schreiben, mit Status, Profilen und Spitznamen. Bilder, Dateien bis 100 GB und Sprachnachrichten senden, mit Formatierung und angehefteten Nachrichten. Windows-Benachrichtigungen für neue Nachrichten. Alles liegt in einem **Posteingang** zusammen mit deiner Post.
- **An einen Chat senden (2.1.0):** eine Instanz, Mods, Packs, Screenshots oder Dateien in einem Chat teilen. Seit 2.2.0 genau auswählen, welche Mods, Packs, Shader oder Welten du sendest, und Mod-Links im Chat werden zu Karten mit **Alle zu einer Instanz hinzufügen**.
- **Sprachanrufe (2.1.1):** einen Freund oder eine Gruppe anrufen, mit Kameras und **Go Live**, um deinen Bildschirm zu teilen, ausgewählt im eigenen Fenster des Launchers. Ein Klingelton, ein Nachrichtenton und **Ablehnen** (2.2.0).
- **Freundesseite (2.1.1):** angeheftete Chats, Gruppenbilder und Dateien per Ziehen auf einen Chat.
- **Sehen, was deine Freunde spielen (2.1.2):** ihr letztes Spiel und seit 2.2.0 live, was sie gerade spielen: die Instanz, die Versionen, den Server oder Einzelspieler und wie lange. In den Einstellungen gibt es den Schalter **Den Server zeigen, auf dem ich bin**.
- **Einem Freund ohne Code beitreten (2.2.0):** Solange ein Freund Freunde beitreten lässt, steht **Beitreten** neben dem Spiel, das er spielt: im Schnellbeitritt, im Chat und auf seiner Profilkarte. Welteinladungen und Serverlinks im Chat werden zu Karten mit **Beitreten**.
- **Vorbereiten und beitreten (2.2.0):** deine Mods mit der Welt eines Freundes vergleichen und mit einem Klick eine fertige Kopie deiner Instanz bekommen. Reine Client-Mods bleiben. Einen Mod, den keine Seite hat, gibt es nach einem Scan vom PC deines Freundes.
- **Einladungslinks (2.2.0):** **Link kopieren** gibt dir eine Seite, die ResinCraft öffnet oder jemandem ohne ResinCraft den Download anbietet.
- **Geteilte Instanzen (2.2.0):** eine Instanz mit Freunden teilen, mit Rollen (Besitzer, Editor, Zuschauer, Moderator oder eigene). Änderungen erreichen alle innerhalb von Sekunden. Teilen-Links mit einer Karte **Beitreten** im Chat und einer Seite im Browser, eine Seite für deinen geteilten Server mit News und einer öffentlichen Instanzliste, Absturzberichte, die beim Besitzer ankommen, und gesperrte Dateien.
- **Launcher-Sounds (2.2.0):** jeden Sound einzeln ausschalten oder eine eigene Datei verwenden.

## Streaming und Clips

- **Streamer-Chat und Alerts (2.2.0):** Chat von Twitch, YouTube und TikTok LIVE (Beta) über dem Spiel, mit Alerts für Follows, Abos, Geschenke, Raids und mehr, und eine Seite für OBS. **Im Stream zeigen** legt fest, ob OBS den Chat sieht oder nur du. Twitch-Chat funktioniert schon mit dem Kanalnamen; **Mit Twitch anmelden** bringt Kanalpunkte, Hype Trains, Umfragen, Vorhersagen, Spendenaktionen und Shoutouts dazu. Jede Art von Alert hat ihren eigenen Schalter, pro Plattform.
- **Deine eigenen Erweiterungen (2.2.0):** Stream-Ereignisse gehen an deine eigenen Programme, die auch Befehle im Spiel ausführen dürfen, wenn du es erlaubst (standardmäßig aus). Resin Stream Actions und Beispiel-Erweiterungen zeigen, wie es geht.
- **Clips, Beta (2.2.0):** Ein Hotkey (F8) speichert die letzten 15 bis 120 Sekunden deines Spiels als MP4, nur mit dem Ton des Spiels. Clips können sich bei Kills, Toden und Fortschritten von selbst speichern. Die Seite **Clips** spielt sie ab, kürzt sie und benennt sie um. Windows.

## Server hosten

- **Servertypen (0.1.0):** Vanilla, Paper, Purpur, Folia, Spigot, Fabric, Quilt, Forge und NeoForge; seit 0.3.1 auch Leaf, Arclight (Mods und Plugins zusammen) und Bedrock Dedicated Server. Seit 1.5.0 Pufferfish, CraftBukkit, Sponge, Mohist, Glowstone, Cuberite und Proxys, jeweils mit den passenden Flags gestartet.
- **Aus einem Modpack oder einer Instanz (0.1.0):** einen Server aus Modrinth, CurseForge (offizielles Server-Pack, falls es eins gibt) oder FTB erstellen, oder aus einer deiner Instanzen.
- **Mit Freunden teilen:**
  - ResinCraft Relay (`<name>.rscraft.resincore.tech`, 0.3.0)
  - **Automatic** (automatisch) für neue Server (1.3.2): zuerst dein Router, dann ResinCraft Relay, dann playit.gg
  - dein Router (UPnP, 0.2.0)
  - playit.gg (0.2.0)
  - deine eigene Domain, mit automatischem Cloudflare-DNS (0.2.0), bestätigt über einen TXT-Eintrag (**Verifizierung ausstehend**, **Verifiziert**, 1.3.1)
  - bore (0.2.0)
- **Verwalten (0.1.0):** Konsole, Properties-Editor, Plugin- und Mod-Verwaltung mit Updates (0.3.0), Whitelist, Ops und Bans, Server-Icon (1.2.5), Backups. Mods direkt aus Entdecken auf deine Server installieren (2.1.1), und Plugins von ResinCraft (2.2.0).
- **Fernsteuerung (1.3.0):** Steuere deine Server aus jedem Browser oder vom Handy mit der Web-Konsole unter `console.rscraft.resincore.tech`, angemeldet mit demselben Minecraft-Konto, solange ResinCraft offen ist oder im Infobereich läuft (Einstellungen → Fernsteuerung). Sie kann alles, was die Serververwaltung kann. Dateimanager, Java-Einstellungen und Plugins von beliebigen Links brauchen einen zweiten Schalter, **Volle Kontrolle erlauben**. Ein **Web-Konsole**-Button auf der Seite Servers (1.3.1).
- **Bedrock-Spieler können beitreten (0.3.1)**, auch auf Java-Servern (Geyser + Floodgate).
- **Spieler müssen mein Pack nutzen (2.2.0):** hält die Spieler beim Client-Paket deines Servers: Beim Beitreten wird zuerst die Instanz des Packs installiert oder aktualisiert, und die Serverliste weist darauf hin.
- **VR-Spieler (2.2.0):** ein Schalter **VR-Spieler**, auch beim Erstellen eines Servers: Mod-Server bekommen Resin VR oder Vivecraft, Plugin-Server die Vivecraft Spigot Extension.
- **Whitelist-Anfragen (1.2.7):** Spieler fragen, ob sie beitreten dürfen, und du nimmst sie im Tab Players an oder lehnst sie ab.
  - **Webseite:** unter der eigenen Adresse deines Servers oder deiner verifizierten Domain (1.3.2, mit ResinCraft Relay).
  - **Dein eigener Discord-Bot:** Spieler tippen `/whitelist`.
  - **Die Serverliste (1.4.0):** Spieler mit ResinCraft fragen über Entdecken → Server.
  - **Deine Antwort:** Accept (annehmen) setzt sie auf die Whitelist; der Bot sagt es ihnen per Direktnachricht.
  - **Schutz:** Gebannte Spieler werden abgelehnt; **Reject and block** (ablehnen und blockieren) verhindert, dass jemand erneut fragt, mit einer Liste **Blocked** (blockiert) und **Unblock** (entsperren) für jeden Spieler (1.4.1).
- **Deinen Server eintragen (1.4.0):** Settings → **Serverliste** bringt ihn in Entdecken → Server, mit Beschreibung, Tags, Region und Sprache. Server, die du woanders betreibst, kannst du mit **Server einreichen** hinzufügen.
- **Client-Pakete (1.4.0):** veröffentliche, was Spieler zum Beitreten brauchen. Seit 1.4.1: das Modpack des Servers (von seiner eigenen Seite installiert), jeden weiteren Mod von Modrinth oder CurseForge und deine eigenen Dateien direkt von deinem PC; Ressourcenpakete und Shader gleich mit; auch für Plugin- und Vanilla-Server.
- **Freunde helfen lassen (1.4.1):** Einstellungen → Fernsteuerung → **People who can use your servers** (Leute, die deine Server nutzen dürfen): Gib einem Minecraft-Konto **Viewer** (Zuschauer), **Operator** oder **Manager** (Verwalter) als Zugriff, für alle deine Server oder die, die du auswählst. Dateien, Java-Einstellungen und das Erstellen oder Löschen von Servern bleiben deine Sache.
- **Deine anderen PCs (1.4.1):** Das PC-Menü im Tab Servers öffnet die Server auf deinen anderen PCs, auf denen die Fernsteuerung an ist: starten, stoppen, Spieler, Plugins und Einstellungen verwalten und dort Server erstellen oder importieren.
- **Kein offizielles Server-Pack? (1.2.11):** ResinCraft baut den Server aus der Modliste des Packs, sagt dir das beim Erstellen und zeigt das Abzeichen **Built by ResinCraft** (von ResinCraft gebaut).
- **Reine Client-Mods werden nur ausgeschaltet, wenn sie abstürzen (1.2.8):** Client-Mods bleiben auf dem Server, solange er normal startet. Stürzt ein Start ab, weil ein Mod nach dem Spiel-Client gegriffen hat, wird dieser Mod ausgeschaltet (`.jar.disabled`) und der Server startet von selbst neu. Ein Mod, den ein anderer Mod braucht, bleibt an.
- **Dateien zum selbst Herunterladen (1.2.9):** Dateien, deren Autoren Downloads nur von ihrer Website erlauben, stehen im Tab **Console** (Konsole) des Servers. Vor jedem Start sucht ResinCraft sie in deinem Downloads-Ordner und in deinen Instanzen desselben Packs und legt sie an ihren Platz.
- **Arbeitsspeicher nach Packgröße (1.2.9):** Ein neuer Server mit Mods bekommt ab 80 Mods 6 GB und ab 150 Mods 8 GB (höchstens die Hälfte des Arbeitsspeichers deines PCs).
- **Schnellere Updates (1.4.1):** **Alle aktualisieren** lädt bis zu vier Plugins oder Mods gleichzeitig herunter und spielt sie zusammen ein, oder merkt sie für den nächsten Neustart vor, während der Server läuft.
- **Multi-Core für Server (1.5.0):** dasselbe **Einrichten** wie bei Instanzen. Paper-Server können auf Wunsch zu Folia wechseln: Die Welt wird vorher gesichert, und **Zurück** kehrt zur alten Software zurück.
- **Anti-cheat (1.4.0):** Ein Schalter installiert den Anti-Cheat Grim auf Plugin-Servern.
- **Anti-xray (1.3.0):** Paper-, Purpur-, Folia- und Leaf-Server können Erze vor X-Ray-Mods und Texturpaketen verstecken (Settings → Anti-xray).
- **Gerade online (1.2.7):** die Spieler auf deinem Server, alle paar Sekunden live geprüft.
- **Neu starten und Mehr-Menü (1.2.7):** Neu starten neben Stop; ein Menü mit Adresse kopieren, Ordner öffnen, sichern, Einstellungen und Löschen.
- **Welt neu erstellen (1.4.0):** einen Server mit einer neuen Welt neu beginnen; die alte wandert in den Papierkorb.
- **Neu installieren (1.3.0):** die Software eines Servers neu installieren oder seine Modpack-Dateien wieder ablegen. Welt und Einstellungen bleiben.
- **Sofort löschen und erstellen (1.3.0):** Ein gelöschter Server verschwindet sofort; ein Server, der gerade erstellt wird, erscheint direkt in der Liste, mit seinem Fortschritt.
- **Java-Flags (0.2.0):** die abgestimmten Flags von ResinCraft oder die eigenen des Modpacks (`user_jvm_args.txt`, Startskripte, 1.2.7).
- **ResinCraft Panel (Panel 1.0.0):** Server auf einem Linux-Rechner betreiben und verwalten, mit eigener Installation.

## FreeMcHosting-Server (Beta)

Kostenlose Minecraft-Server, die online bleiben, während dein PC aus ist. Schalte sie unter **Einstellungen → FreeMcHosting** ein und verknüpfe dann dein FreeMcHosting-Konto auf der Seite Servers.

- **Eine Serverliste (2.2.0):** FreeMcHosting-Server stehen neben denen auf deinem PC. **Neuer Server** fragt, wo er laufen soll, und jeder Server hat seine eigene Seite.
- **Über ResinCraft verknüpfen (2.2.0):** Dein Konto einmal im Browser verknüpfen; die Seite bringt dich zurück zu ResinCraft. Ein Konto erstellen, dein genaues Credit-Guthaben sehen und Credits verdienen.
- **Server betreiben (2.2.0):** starten, stoppen, neu starten und hart beenden; die Konsole mit Log und Befehlen des Servers; Properties, Dateien, Spieler und die EULA, alles im Launcher.
- **Mods und Plugins (2.2.0):** aus demselben Browser installieren wie bei Servern auf deinem PC, und wieder entfernen. Software und Version selbst wählen, wenn FreeMcHosting nicht sagt, was ein Server nutzt.
- **Eine ResinCraft-Adresse (2.2.0):** Spieler treten `<name>.rscraft.resincore.tech` bei und landen direkt auf deinem FreeMcHosting-Server.

## ResinCraft Relay: Shop und Namen

- **Shop (1.5.0):** Eine Seite **Shop** in der Seitenleiste verkauft Relay-Add-ons und -Pakete, jeweils für ein Microsoft-Konto. Lege mehrere in den **Warenkorb** und bezahle zusammen. Jährlich kostet so viel wie 10 Monate.
- **Zahlungsarten (1.5.0):** einmalig per Karte oder PromptPay (Standard, verlängert mit **Verlängern**), automatische Verlängerung per Karte (ein Abo, bis du kündigst) oder ein TrueMoney-Angpao für 1 Person. Kartendaten gehen direkt an Stripe.
- **Resin Credit (2.1.0):** eine Geldbörse für den Shop. Guthaben oder Shop-Artikel per Name als Geschenk an einen Freund schicken und deinen Shop-Verlauf sehen.
- **Aktions- und Geschenkcodes (1.5.0):** Aktionscodes senken den Preis; Geschenkcodes fügen einem Konto einen Kauf hinzu. Ändern, kündigen oder verlängern auf derselben Seite.
- **Serverpriorität (1.5.0):** Wenn ein Add-on endet, läuft 3 Tage lang alles weiter. Danach behalten die Namen oben in deiner Liste **Serverpriorität** (im Tab **Servers**, eine pro Konto) ResinCraft Relay; der Rest wird pausiert, nicht gelöscht, bis du verlängerst.
- **Relay-Namen (1.5.0):** alle Relay-Namen sehen, die mit deinen Konten reserviert sind, und weitere anfragen. **Gehe zu** öffnet den Server, der einen Namen nutzt, auch auf einem anderen deiner PCs. Wird ein Server gelöscht, wird sein Name frei.
- **Posteingang (2.1.0):** News und Post von ResinCraft, Tickets an den **ResinCraft Support** und Gewinnspiele, an denen du teilnehmen kannst (2.2.0). **ResinCraft Status** zeigt, ob alles läuft.

## Instanzen

- **Duplizieren (0.1.0), exportieren** (Modrinth `.mrpack` oder CurseForge `.zip`, 1.0.5; ResinCraft `.resinpack`, 2.2.0) und **zu deinem eigenen Modpack machen (1.1.0)**.
- **Aus anderer Instanz kopieren (1.2.5):** Welten, Shaderpacks, Ressourcenpakete und Spieleinstellungen; seit 1.2.6 auch Mods und ihre Einstellungen (config-Ordner).
- **Ordnen:** Gruppen (0.2.0), eigene Reihenfolge (0.3.1, per Ziehen anordnen), Symbole und Banner (0.3.0) und Farben (0.1.0). Instanzen tragen das Logo ihres Loaders (2.0.0).
- **Spielbibliotheken (2.2.0):** Instanzen in Ordnern auf anderen Laufwerken aufbewahren, wie bei Steam: Einstellungen → Speicher, eine Auswahl **Installieren in** und Instanzen zwischen ihnen verschieben. Ein Laufwerk, das nicht angeschlossen ist, erscheint als **Datenträger nicht angeschlossen**.
- **Mehrere auswählen (1.1.0):** viele Instanzen auf einmal verschieben, löschen, duplizieren oder aktualisieren.
- **Tabs (0.1.0):** Inhalte, Welten, Server, Screenshots, Notizen, Dateien (eingebauter Dateimanager und Editor, 0.2.0), Logs und Einstellungen.
- **Sofortige Schalter (1.2.7):** Einen Mod ein- oder auszuschalten geht sofort; das Umbenennen passiert im Hintergrund.
- **Sofort löschen und erstellen (1.3.0):** Eine gelöschte Instanz verschwindet sofort und wandert im Hintergrund in den Papierkorb. Ein Modpack, das gerade installiert wird, erscheint direkt in der Bibliothek, mit dem Fortschritt auf seiner Karte.
- **Befehle und Umgebung (1.2.0):** Befehle, die vor dem Start und nach dem Schließen des Spiels laufen, sowie Umgebungsvariablen.

## Konten und Sicherheit

- **Microsoft-Anmeldung (0.1.0)**, mit verschlüsselt gespeicherten Tokens. **Offline-Profile (0.1.0)** für Einzelspieler und LAN. **Bedrock-Profile (1.0.0)** für Microsoft-Konten ohne Java Edition.
- **Resin Accounts (2.2.0):** für Spieler ohne Minecraft. Einen beliebigen freien Namen wählen, offline spielen wie mit einem Offline-Profil, und mit deiner E-Mail-Adresse und Zwei-Faktor-Authentifizierung anmelden.
- **Skins, Umhänge und Namensänderung (0.1.0).** Eine Skin-Bibliothek, Skins über einen Spielernamen und eine Online-Suche (1.0.3); eine 3D-Skin-Ansicht (1.1.0).
- **Deine eigenen Umhänge (2.2.0):** einen Umhang im Umhang-Designer oder aus einem Bild entwerfen (auch in HD), ihn tragen und auf deinen Elytren zeigen. Mit **Resin Cosmetics** sehen ihn andere Spieler im Spiel (Fabric, Quilt, Forge und NeoForge, 1.8.9 bis 26.4). Umhänge können gemeldet werden.
- **Schutz vor Mods mit Viren (2.1.2):** Nachdem du ein Modpack, einen Mod oder eine Datei über einen Link installiert hast, werden die Mods (und die Bibliotheken darin) im Hintergrund gescannt. Auch jeder Start wird geprüft: Eine Instanz mit Malware startet nicht. Einstellungen → Schutz scannt jede Instanz, prüft diesen PC auf fractureiser und listet Dateien in Quarantäne. Seit 2.2.0 gibt der Scan weniger Fehlalarme und ist schneller. Er liest Mods und ist kein vollständiges Antivirenprogramm, also lass die Windows-Sicherheit an.
- **Sicherheitsmodus (2.2.0):** Spiele in einer Sandbox ausführen, vorher mit einem gründlicheren Mod-Scan (experimentell, standardmäßig aus, Windows).
- **Keine Geheimnisse an Bord (2.2.0):** Der Launcher enthält keinen CurseForge-Schlüssel und keine anderen Geheimnisse; sie bleiben auf ResinCraft Relay.

## Controller und VR

- **Controller (1.6.0):** den Launcher mit einem Controller bedienen. **Big-Screen-Modus (2.0.0):** der Launcher im Vollbild, gemacht für einen Fernseher, mit voller Controller-Unterstützung und Bildschirmtastatur.
- **Resin Controller (2.1.2):** der eigene Controller-Mod von ResinCraft; **Mit Controller spielen** fügt ihn einer Instanz hinzu. Seit 2.2.0 braucht er keine zusätzlichen Bibliotheken, und angeschlossene Controller werden von selbst erkannt.
- **In VR spielen (2.2.0):** **VR-Modus** auf einer Instanz fügt Resin VR hinzu, ein VR-Mod pro Instanz. Mods, die Vivecraft brauchen, laufen damit.

## Von einem anderen Launcher umziehen

- **Import (1.0.5):** Instanzen aus Prism Launcher, MultiMC, der Modrinth App, der CurseForge-App, ATLauncher, GDLauncher und dem offiziellen Minecraft Launcher, samt Mods, Welten, Packs und Einstellungen, von jedem Laufwerk (2.1.0). Auch Server lassen sich importieren.
- **Auf einen anderen PC umziehen (1.1.1):** Einstellungen → Auf einen anderen PC umziehen speichert alles in einer `.resincraft`-Datei; öffne sie auf dem neuen PC.

## Bedrock Edition (Windows)

- **Bedrock-Seite (0.3.1):** Minecraft für Windows und Minecraft Preview installieren (1.0.0), aktualisieren und reparieren (1.2.0), starten und deinstallieren (1.2.3) (die Welten werden vorher gesichert).

## Die App

- **Windows (0.1.0), macOS** (Apple Silicon und Intel) **und Linux** (x64 und ARM64: AppImage, `.deb`, 1.2.0; `.tar.gz`, 1.2.4). Seit 2.2.0: **Windows on ARM**, ein **`.rpm`** für Fedora und openSUSE sowie Pakete für Flatpak, AUR, COPR und winget.
- **Ein neuer Look (2.0.0):** eine aufgeräumtere Kopfleiste, eine bildbetonte Startseite und Instanzkarten mit dem Bild im Vordergrund, in 2.2.0 erneut überarbeitet als flaches, dunkles Design mit einer Kopfleiste wie auf dieser Website und einer Begrüßung beim ersten Start. **Klassisches Layout (2.1.0)** behält die Seitenleiste von 1.6. Eine Einstellung **Oberflächengröße** (2.1.0) und ein Einstellungsmenü, das eigenständig scrollt (2.2.0).
- **Designs:** Dunkel, Hell und System (0.1.0); Obsidian, Tiefenschiefer, Kirsche, Nether und Das Ende (1.3.0). **Theme erstellen (1.3.0):** dein eigenes Design, mit **Feinabstimmung** für jede Farbe (Farbwähler) und CSS für Teile der App (1.3.2). Schnee im Dezember und ein Weihnachtsdesign vom 20. bis 31. Dezember (2.1.1).
- **Designs teilen (1.3.2):** **Exportieren** als `.rctheme`-Datei, mit Bild und CSS; **Theme importieren** oder die Datei doppelklicken (1.4.0).
- **Eigenes CSS (1.3.0):** dein eigenes CSS über jedem Design, ausgehend von den aktuellen Farben, mit eingebauter Anleitung zu den Farben, den Teilen der App und fertigen Beispielen.
- Und eine versteckte Überraschung (1.3.0). Probier den Konami-Code.
- **16 Sprachen (0.1.0):** English, Deutsch, Español, Français, Bahasa Indonesia, Italiano, 日本語, 한국어, Polski, Português (Brasil), Русский, ไทย, Türkçe, Tiếng Việt, 简体中文, 繁體中文.
- **Updates (0.3.0):** werden automatisch gesucht. Ein **Update**-Button in der Titelleiste (1.2.7). Stabile oder Beta-Updates, und dein Kanal bleibt, wie er ist (2.1.0). Seit 2.2.0 wird ein Update auch dann fertig, wenn sich der alte Launcher nur langsam schließt.
  - **Schließen und aktualisieren**, wenn Spiele oder Server laufen (1.2.7).
  - **Still aktualisieren** im Hintergrund (1.2.7).
- **Im Infobereich weiterlaufen (1.2.7):** Wenn du das Fenster schließt, laufen Server, der Discord-Bot, die Fernsteuerung und Downloads weiter. Seit 2.2.0 standardmäßig an, mit deinen letzten Spielen im Menü des Infobereichs.
- **Windows-Installer:** die `.exe` (0.1.0), eine `.msi` für verwaltete Installationen (1.2.10) und **ResinCraft Setup (1.3.0)**: ein kleiner Installer, der immer die neueste Version installiert, unter einem Link, der sich nie ändert.
- **Speicherverwaltung (1.1.0):** Instanzen auf einem anderen Laufwerk aufbewahren. **Instanzen verschieben** dorthin oder **Ohne Verschieben verwenden** (1.4.1).
- **ResinCraft neu installieren (1.3.0):** Unter Einstellungen → Updates installiert sich die App über sich selbst neu, um sie zu reparieren. Instanzen, Konten und Einstellungen bleiben.
- **Einstellungen zurücksetzen** und **ResinCraft deinstallieren (1.4.0)** in den Einstellungen.
- **Leichter und stabiler (1.5.0):** Launcher und Server brauchen weniger RAM, und Server starten schneller. Downloads machen dort weiter, wo eine abgebrochene Verbindung aufgehört hat, und eine Datei mit falscher Prüfsumme bricht nach 3 Versuchen ab. Seit 2.0.0 braucht der Launcher im Vordergrund etwa 40 bis 70 MB.
- **HTTPS-Fenster (1.5.0):** Das Launcher-Fenster nutzt HTTPS, was Kartenzahlungen brauchen. Einstellungen, Gruppen und ausgeblendete Updates werden beim ersten Start übernommen.
