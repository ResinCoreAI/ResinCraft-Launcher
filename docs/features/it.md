# ResinCraft Launcher: funzionalità

Un launcher di Minecraft moderno e semplice da usare, creato da **Puirkle**, per Windows, macOS e Linux. Nessuna telemetria, e nessun account ResinCraft necessario.

> NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

La versione tra parentesi è quella in cui è arrivata ogni funzionalità. La più recente è la 2.2.0. Le funzionalità segnate come **beta** funzionano, ma il modo in cui funzionano può ancora cambiare.

## Giocare

- **Gioca (0.1.0):** un clic. Con **Gioca questa volta come** usi un altro account, oppure avvii la stessa istanza due volte con due account (1.0.5). Il gioco parte prima, perché il tuo accesso viene tenuto aggiornato in background (2.1.0).
- **Istanze (0.1.0):** installazioni separate per versione o modpack, ognuna con mod, mondi, Java, memoria e argomenti JVM propri.
- **Mod loader (0.1.0):** Fabric, Quilt, Forge e NeoForge, con la scelta della versione del loader. Forge classico per le versioni dalla 1.7.10 alla 1.12.2 (1.1.2), Forge fino a Minecraft 1.2.5 e LiteLoader (1.2.0). Anche OptiFine (1.0.1) e le jar mod (1.2.0). **Legacy Fabric e Ornithe (2.2.0)** per la 1.8.9 e altre versioni vecchie.
- **Qualsiasi versione di Minecraft (0.1.0):** tutte le release e gli snapshot, fino alle vecchie alpha classic.
- **Mod dal vivo, beta (2.2.0):** aggiungi, rimuovi o aggiorna le mod mentre il gioco è in esecuzione, anche dentro un mondo aperto (Fabric, Quilt, NeoForge e Forge 1.19 o successivo). **Applica le mod e rientra (2.2.0):** per le modifiche che richiedono un riavvio, una scheda riavvia il gioco e ti riporta subito nello stesso server o mondo.
- **Negozio di mod nel gioco (2.2.0):** sfoglia e aggiungi mod sopra il gioco in esecuzione (Windows).
- **Impostazioni delle mod in un unico posto (2.2.0):** cambia le impostazioni delle tue mod nella pagina dell’istanza, o sopra il gioco, con interruttori e campi invece dei file di configurazione. Ogni modifica dice se vale subito o dopo un riavvio.
- **Resin Boost (2.2.0):** un clic aggiunge un insieme collaudato di mod per prestazioni, grafica, extra, PvP o SkyBlock. Le mod che non vanno bene per la tua versione o il tuo loader, o che andrebbero in conflitto con quelle che hai, vengono lasciate fuori.
- **Memoria automatica (2.2.0):** ogni istanza riceve la memoria che chiedono le sue mod e il tuo PC, con impostazioni più leggere sui PC meno potenti.
- **Risolvi crash (1.2.7):** quando Minecraft va in crash, ResinCraft legge il crash report e i log. Ti spiega con parole semplici cosa è andato storto e ti propone una soluzione con un clic. Soluzioni: installare una mod mancante, disattivare una mod che ha mandato in crash il gioco, scegliere il Java giusto, dare più memoria al gioco. Dalla 2.2.0 trova più cause, può annullare le sue soluzioni e può provare le tue mod per trovare quella che causa il crash. Al posto di una finestra nera compare una **schermata di crash** (2.1.0).
- **Gioca con gli amici con un codice invito (1.5.0):** apri un mondo in LAN e ResinCraft ti dà un codice da condividere. Gli amici entrano da **Accesso rapido** senza server né mod. La connessione è cifrata, e va diretta quando il router lo permette, altrimenti passa da ResinCraft Relay. Si possono far entrare i giocatori offline (Minecraft 26.1 o successivo). Dalla 2.2.0 la cifratura è post-quantistica, e chi entra in un mondo in modalità offline mantiene la sua skin.
- **Accesso rapido (1.1.0):** i tuoi server più recenti, e i mondi in giocatore singolo (1.2.3); un clic e sei subito dentro.
- **Il mio primo mondo (2.1.0):** la prima installazione arriva con un’istanza pronta per giocare.
- **Backup automatici dei mondi (1.4.0):** mentre un gioco o un server è in esecuzione, i suoi mondi vengono salvati ogni 30 minuti, tenendo i 3 backup più recenti per mondo (Impostazioni → Backup automatico).
- **Ripristina un backup (1.4.0):** rimetti un mondo da qualsiasi backup, tuo o automatico, oppure riportalo indietro come copia. Il mondo sostituito finisce nel Cestino.
- **Sincronizza le impostazioni di gioco (2.1.0):** mantieni uguali comandi, impostazioni video e audio tra le tue istanze, nei gruppi che scegli (2.1.1).
- **Multi-core con un clic (1.5.0):** **Prestazioni multi-core → Configura** su un’istanza o un server installa le mod adatte al suo loader e alla sua versione di Minecraft, e salta tutto ciò che andrebbe in conflitto. **Annulla** le manda nel Cestino.
- **ZGC (1.5.0):** meno scatti, con Java 21 o successivo e 4 GB di RAM o più. Per tutte le istanze nelle Impostazioni, o per una sola in **Flag Java**.
- **RTX Remix (1.6.0):** illuminazione in path tracing su Windows con una scheda grafica RTX, con 6-8 GB di memoria impostati in automatico (2.2.0).
- **Horizon (1.5.0):** le istanze e i server Horizon seguono la build nightly più recente o restano su una build. Le mod native vengono compilate una volta e condividono i file con la build di base, così una build richiede pochi secondi e qualche centinaio di MB invece di gigabyte.
- **Java (0.1.0):** trova i Java installati e scarica Eclipse Temurin se nessuno va bene. Ogni gioco riceve esattamente il Java che serve alla sua versione (1.6.1).
- **Flag Java ottimizzati (1.2.7):** i giochi partono con i flag G1GC di ResinCraft per frame più fluidi (Impostazioni → Java, o per singola istanza).
- **Cambia versione e loader (1.2.7):** cambia la versione di Minecraft o il mod loader di un’istanza dalla sua scheda Impostazioni, come in Prism. Il chip della versione nella pagina dell’istanza ti porta lì.
- **Mondi (0.1.0):** rinomina un mondo, fanne un backup, importa un mondo da uno zip. Gioca direttamente in un mondo (1.2.0). **Sposta o copia un mondo in un’altra istanza (1.5.0).**
- **Reinstalla (1.3.0):** scarica di nuovo i file del gioco di un’istanza, o rimetti i file di un modpack come li ha il pack. Dal menu dell’istanza o da **Impostazioni → Ripara**. I mondi restano.
- **Discord Rich Presence (1.2.3):** nome del pack, versione, tempo di gioco, giocatore singolo o server. Pulsanti per gli amici (1.2.6): **View modpack** (vedi il modpack) e **Get ResinCraft** (scarica ResinCraft). Dalla 2.2.0 mostra il logo di ResinCraft e il nome del mondo, e risulta come «Sta giocando a Minecraft».
- **Uso della RAM (1.2.1):** quanta memoria usano il launcher, ogni gioco e ogni server (anche nella Home, se vuoi).

## Contenuti e Scopri

- **Siti (0.1.0):** mod, modpack, pacchetti di risorse e shader da Modrinth, CurseForge, FTB, ATLauncher, Technic e dalle release di GitHub (0.3.1), filtrati per versione e loader dell’istanza. Plugin a pagamento da BuiltByBit e altri siti (1.6.0). Dalla 2.2.0 Scopri mostra i risultati di ogni sito appena risponde.
- **Installazioni intelligenti (0.3.0):** scegli qualsiasi versione, installa più cose insieme, le dipendenze richieste vengono aggiunte da sole e la stessa mod presa da due siti viene riconosciuta. Dalla 2.2.0 ResinCraft sceglie la versione adatta al tuo loader e alle tue altre mod, porta con sé le mod richieste, lascia fuori le mod fatte per un altro loader e propone un aggiornamento di Fabric Loader quando una mod ne ha bisogno. Seleziona più mod, pack o shader e aggiungili insieme.
- **Modpack più veloci (2.2.0):** i modpack si installano e si aggiornano più in fretta.
- **Aggiornamenti (0.1.0):** cerca e applica gli aggiornamenti (uno o tutti); aggiornamenti dei modpack e cambio di versione (1.1.0). **Aggiorna tutto** scarica fino a quattro aggiornamenti alla volta (1.4.1).
- **Mappe (1.5.0):** Scopri ha il tipo **Mondi**: scarica una mappa direttamente in un’istanza. Anche il registro di mod di Horizon è in Scopri.
- **Altri filtri (2.1.0):** filtra come su Modrinth e CurseForge, in un pannello **Altri filtri**.
- **Pagine dei modpack (1.2.0)** con descrizione, galleria, versioni, changelog e **le mod contenute nel pack (1.2.5)**.
- **Pubblica i tuoi progetti (2.1.0):** **Scopri → I miei progetti** pubblica le tue mod, i tuoi modpack, pacchetti di risorse e shader su ResinCraft, dove ogni giocatore può trovarli. Carica più file insieme, con versioni e loader letti da ogni file (2.2.0). La scheda **ResinCraft** elenca le mod di ResinCraft stesso (2.2.0).
- **Plugin per server su ResinCraft (2.2.0):** pubblica plugin per Paper, Spigot, Bukkit, Purpur, Folia, Velocity, BungeeCord e Waterfall, con versione e piattaforme lette dal plugin. Scopri ha il tipo **Plugin** con un filtro per piattaforma, e **Installa** chiede in quale dei tuoi server metterlo.
- **Trova server (1.4.0):** Scopri → **Server** elenca i server ospitati con ResinCraft e quelli aggiunti dai giocatori. Cerca e filtra per categoria, regione, lingua, modpack, supporto per Bedrock o per i profili offline; metti mi piace e segnala. Ogni voce mostra l’intero intervallo di versioni che un server accetta (1.5.0).
- **Entra con un clic (1.4.0):** **Entra** sceglie l’istanza adatta, oppure te lo chiede. **Installa ed entra** crea un’istanza con esattamente le mod del server ed entra.
- **Una pagina per ogni server (1.4.1):** la descrizione completa e il MOTD, tutti i dettagli, il suo pack client, i link e una casella per chiedere la whitelist.
- **Chiedi la whitelist (1.4.0):** **Chiedi di entrare** invia una richiesta firmata con il tuo account Minecraft. Mostra **Waiting for the host** (in attesa dell’host), **On the whitelist** (in whitelist) o **Ask again** (chiedi di nuovo), e ResinCraft ti avvisa (e fa lampeggiare la barra delle applicazioni) quando l’host risponde (1.4.1).
- **Download manuali (1.0.1):** i file di CurseForge i cui autori bloccano i launcher vengono presi dalla tua cartella Download o da altre **Cartelle controllate** (1.0.5, Impostazioni → Download).
- **Elenchi (0.4.0):** esporta mod, pacchetti di risorse o shader come elenco e installa un elenco in un’altra istanza.

## Amici, chat e chiamate

- **Amici e chat (2.1.0):** aggiungi amici, chatta a tu per tu o in chat di gruppo con codici invito, con stati, profili e soprannomi. Invia immagini, file fino a 100 GB e messaggi vocali, con formattazione e messaggi fissati. Notifiche di Windows per i nuovi messaggi. Tutto si trova in un’unica **Posta in arrivo** insieme alla tua posta.
- **Invia in chat (2.1.0):** condividi un’istanza, mod, pack, screenshot o file in una chat. Dalla 2.2.0 scegli esattamente quali mod, pack, shader o mondi inviare, e i link alle mod in chat diventano schede con **Aggiungi tutto a un’istanza**.
- **Chiamate vocali (2.1.1):** chiama un amico o un gruppo, con videocamere e **Go Live** per condividere lo schermo, scelto nella finestra del launcher stesso. Una suoneria, un suono per i messaggi e **Rifiuta** (2.2.0).
- **Pagina degli amici (2.1.1):** chat fissate, immagini di gruppo e file trascinati su una chat.
- **Guarda a cosa giocano i tuoi amici (2.1.2):** il loro ultimo gioco e, dalla 2.2.0, a cosa stanno giocando in questo momento, in tempo reale: l’istanza, le versioni, il server o il giocatore singolo, e da quanto tempo. Nelle Impostazioni c’è l’interruttore **Mostra il server in cui sono**.
- **Entra da un amico senza codice (2.2.0):** finché un amico lascia entrare gli amici, **Entra** compare accanto al gioco a cui sta giocando, in Accesso rapido, nella chat e sulla sua scheda profilo. Gli inviti ai mondi e i link ai server in chat diventano schede con **Entra**.
- **Prepara ed entra (2.2.0):** confronta le tue mod con il mondo di un amico e ottieni con un clic una copia pronta della tua istanza. Le mod solo client restano. Una mod che nessun sito ha può arrivare dal PC del tuo amico, dopo una scansione.
- **Link di invito (2.2.0):** **Copia link** dà una pagina che apre ResinCraft, o propone il download a chi non ce l’ha.
- **Istanze condivise (2.2.0):** condividi un’istanza con gli amici, con dei ruoli (proprietario, editor, spettatore, moderatore o uno tuo). Le modifiche arrivano a tutti in pochi secondi. Link di condivisione con una scheda **Entra** in chat e una pagina nel browser, una pagina per il tuo server condiviso con notizie e un elenco pubblico delle istanze, crash report che arrivano al proprietario e file bloccati.
- **Suoni del launcher (2.2.0):** disattiva ogni suono, o usa un tuo file.

## Streaming e clip

- **Chat e avvisi per streamer (2.2.0):** la chat di Twitch, YouTube e TikTok LIVE (beta) sopra il gioco, con avvisi per follow, abbonamenti, regali, raid e altro, e una pagina per OBS. **Mostra in live** decide se OBS vede la chat o se la vedi solo tu. La chat di Twitch funziona con il solo nome del canale; **Accedi con Twitch** aggiunge punti canale, hype train, sondaggi, previsioni, raccolte benefiche e shoutout. Ogni tipo di avviso ha il suo interruttore, per piattaforma.
- **Le tue estensioni (2.2.0):** gli eventi della live arrivano ai tuoi programmi, che possono anche eseguire comandi nel gioco se lo permetti (disattivato per impostazione predefinita). Resin Stream Actions e le estensioni di esempio mostrano come fare.
- **Clip, beta (2.2.0):** un tasto rapido (F8) salva gli ultimi 15-120 secondi della tua partita come MP4, solo con l’audio del gioco. Le clip possono salvarsi da sole a ogni uccisione, morte e progresso. La pagina **Clip** le riproduce, le taglia e le rinomina. Windows.

## Ospitare server

- **Tipi di server (0.1.0):** Vanilla, Paper, Purpur, Folia, Spigot, Fabric, Quilt, Forge e NeoForge; Leaf, Arclight (mod e plugin insieme) e Bedrock Dedicated Server dalla 0.3.1. Pufferfish, CraftBukkit, Sponge, Mohist, Glowstone, Cuberite e i proxy dalla 1.5.0, ognuno avviato con i flag giusti.
- **Da un modpack o da un’istanza (0.1.0):** crea un server da Modrinth, CurseForge (con il server pack ufficiale, se c’è) o FTB, oppure da una delle tue istanze.
- **Condividi con gli amici:**
  - ResinCraft Relay (`<name>.rscraft.resincore.tech`, 0.3.0)
  - **Automatic** (automatico) per i nuovi server (1.3.2): prima il tuo router, poi ResinCraft Relay, poi playit.gg
  - il tuo router (UPnP, 0.2.0)
  - playit.gg (0.2.0)
  - il tuo dominio, con DNS Cloudflare automatico (0.2.0), verificato con un record TXT (**In attesa di verifica**, **Verificato**, 1.3.1)
  - bore (0.2.0)
- **Gestione (0.1.0):** console, editor delle proprietà, gestione di plugin e mod con aggiornamenti (0.3.0), whitelist, op e ban, icona del server (1.2.5), backup. Installa mod sui tuoi server direttamente da Scopri (2.1.1), e plugin da ResinCraft (2.2.0).
- **Controllo remoto (1.3.0):** gestisci i tuoi server da qualsiasi browser o dal telefono con la console web su `console.rscraft.resincore.tech`, con lo stesso account Minecraft, mentre ResinCraft è aperto o nell’area di notifica (Impostazioni → Controllo remoto). Può fare tutto quello che fa la gestione server. Il file manager, le impostazioni di Java e i plugin da qualsiasi link richiedono un secondo interruttore, **Consenti il controllo completo**. Un pulsante **Console web** nella pagina Servers (1.3.1).
- **I giocatori Bedrock possono entrare (0.3.1)** nei server Java (Geyser + Floodgate).
- **I giocatori devono usare il mio pack (2.2.0):** tiene i giocatori sul pack client del tuo server: entrando, l’istanza del pack viene prima installata o aggiornata, e l’elenco dei server lo indica.
- **Giocatori VR (2.2.0):** un interruttore **Giocatori VR**, anche nella creazione del server: i server con mod ricevono Resin VR o Vivecraft, i server con plugin il Vivecraft Spigot Extension.
- **Richieste di whitelist (1.2.7):** i giocatori chiedono di entrare e tu li accetti o li rifiuti nella scheda Players.
  - **Pagina web:** all’indirizzo del tuo server o sul tuo dominio verificato (1.3.2, con ResinCraft Relay).
  - **Il tuo bot Discord:** i giocatori scrivono `/whitelist`.
  - **L’elenco dei server (1.4.0):** i giocatori con ResinCraft chiedono da Scopri → Server.
  - **La tua risposta:** Accept (accetta) li mette in whitelist; il bot glielo dice con un messaggio diretto.
  - **Protezione:** i giocatori bannati vengono rifiutati; **Reject and block** (rifiuta e blocca) impedisce a qualcuno di chiedere di nuovo, con un elenco **Blocked** (bloccati) e **Unblock** (sblocca) per ogni giocatore (1.4.1).
- **Metti in elenco il tuo server (1.4.0):** Settings → **Elenco server** lo inserisce in Scopri → Server con descrizione, tag, regione e lingua. I server che fai girare altrove si possono aggiungere con **Invia un server**.
- **Pack client (1.4.0):** pubblica quello che serve ai giocatori per entrare. Dalla 1.4.1: il modpack del server (installato dal suo sito), ogni altra mod da Modrinth o CurseForge e i tuoi file direttamente dal tuo PC; insieme ai pacchetti di risorse e agli shader; anche per i server con plugin e vanilla.
- **Fatti aiutare dagli amici (1.4.1):** Impostazioni → Controllo remoto → **People who can use your servers** (persone che possono usare i tuoi server): dai a un account Minecraft l’accesso **Viewer** (osservatore), **Operator** (operatore) o **Manager** (gestore), a tutti i tuoi server o a quelli che scegli. I file, le impostazioni di Java e la creazione o l’eliminazione dei server restano tuoi.
- **I tuoi altri PC (1.4.1):** il menu dei PC nella scheda Servers apre i server sugli altri tuoi PC con il controllo remoto attivo: avvia, ferma, gestisci giocatori, plugin e impostazioni, e crea o importa server lì.
- **Nessun server pack ufficiale? (1.2.11):** ResinCraft costruisce il server dall’elenco di mod del pack, te lo dice quando il server viene creato e mostra il badge **Built by ResinCraft** (creato da ResinCraft).
- **Mod solo client disattivate solo se vanno in crash (1.2.8):** le mod client restano sul server finché si avvia senza problemi. Se un avvio va in crash perché una mod ha cercato il client del gioco, quella mod viene disattivata (`.jar.disabled`) e il server si riavvia da solo. Una mod che serve a un’altra mod resta attiva.
- **File da scaricare tu (1.2.9):** i file i cui autori permettono il download solo dal loro sito sono elencati nella scheda **Console** del server. Prima di ogni avvio, ResinCraft li cerca nella tua cartella Download e nelle tue istanze dello stesso pack, e li mette al loro posto.
- **Memoria in base alla dimensione del pack (1.2.9):** un nuovo server con mod riceve 6 GB da 80 mod in su e 8 GB da 150 in su (al massimo metà della RAM del tuo PC).
- **Aggiornamenti più veloci (1.4.1):** **Aggiorna tutto** scarica fino a quattro plugin o mod alla volta e li installa insieme, oppure li mette in coda per il prossimo riavvio mentre il server è in esecuzione.
- **Multi-core per i server (1.5.0):** lo stesso **Configura** delle istanze. I server Paper possono passare a Folia, se vuoi: prima viene fatto un backup del mondo, e **Torna indietro** ripristina il software precedente.
- **Anti-cheat (1.4.0):** un solo interruttore installa l’anticheat Grim sui server con plugin.
- **Anti-xray (1.3.0):** i server Paper, Purpur, Folia e Leaf possono nascondere i minerali alle mod e ai pacchetti di texture x-ray (Settings → Anti-xray).
- **Online ora (1.2.7):** i giocatori sul tuo server, controllati dal vivo ogni pochi secondi.
- **Riavvia e menu altro (1.2.7):** Riavvia accanto a Stop; un menu con copia indirizzo, apri cartella, backup, impostazioni ed elimina.
- **Rigenera il mondo (1.4.0):** fai ripartire un server con un mondo nuovo; quello vecchio finisce nel Cestino.
- **Reinstalla (1.3.0):** reinstalla il software di un server, o rimetti i file del suo modpack. Il mondo e le impostazioni restano.
- **Eliminazione e creazione istantanee (1.3.0):** un server eliminato sparisce subito; un server in fase di creazione compare subito nell’elenco, con il suo avanzamento.
- **Flag Java (0.2.0):** i flag ottimizzati di ResinCraft o quelli del modpack (`user_jvm_args.txt`, script di avvio, 1.2.7).
- **ResinCraft Panel (Panel 1.0.0):** avvia e gestisci server su una macchina Linux, con una sua installazione.

## Server FreeMcHosting (beta)

Server Minecraft gratuiti che restano online mentre il tuo PC è spento. Attivali in **Impostazioni → FreeMcHosting**, poi collega il tuo account FreeMcHosting nella pagina Servers.

- **Un solo elenco di server (2.2.0):** i server FreeMcHosting stanno accanto a quelli sul tuo PC. **Nuovo server** chiede dove girerà, e ogni server ha la sua pagina.
- **Collega tramite ResinCraft (2.2.0):** collega il tuo account una volta nel browser; la pagina ti riporta a ResinCraft. Crea un account, vedi il saldo esatto dei tuoi crediti e guadagna crediti.
- **Gestiscili (2.2.0):** avvia, ferma, riavvia e termina forzatamente; la console con il log e i comandi del server; proprietà, file, giocatori e la EULA, tutto nel launcher.
- **Mod e plugin (2.2.0):** installali dallo stesso browser dei server sul tuo PC, e rimuovili di nuovo. Scegli software e versione quando FreeMcHosting non dice quale usa un server.
- **Un indirizzo ResinCraft (2.2.0):** i giocatori entrano in `<name>.rscraft.resincore.tech` e arrivano direttamente al tuo server FreeMcHosting.

## ResinCraft Relay: Negozio e nomi

- **Negozio (1.5.0):** una pagina **Negozio** nella barra laterale vende componenti aggiuntivi e pacchetti per il relay, ognuno per un account Microsoft. Mettine più di uno nel **Carrello** e paga tutto insieme. L’annuale costa come 10 mesi.
- **Modi di pagamento (1.5.0):** una volta con carta o PromptPay (l’opzione predefinita, rinnovata con **Rinnova**), rinnovo automatico con carta (un abbonamento finché non lo annulli), o un angpao TrueMoney per 1 persona. I dati della carta vanno direttamente a Stripe.
- **Resin Credit (2.1.0):** un portafoglio per il Negozio. Regala credito o articoli del Negozio a un amico, indicando il suo nome, e consulta la cronologia del Negozio.
- **Codici promozionali e codici regalo (1.5.0):** i codici promozionali fanno risparmiare; i codici regalo aggiungono un acquisto a un account. Modifica, annulla o rinnova dalla stessa pagina.
- **Priorità dei server (1.5.0):** quando un componente aggiuntivo scade, tutto continua a funzionare per 3 giorni. Dopo, i nomi in cima al tuo elenco **Priorità dei server** (nella scheda **Servers**, uno per account) mantengono ResinCraft Relay; gli altri vengono messi in pausa, non eliminati, finché non rinnovi.
- **Nomi del relay (1.5.0):** vedi tutti i nomi del relay riservati con i tuoi account e chiedine altri. **Vai a** apre il server che usa un nome, anche su un altro tuo PC. Eliminare un server libera il suo nome.
- **Posta in arrivo (2.1.0):** notizie e posta da ResinCraft, ticket di **ResinCraft Support** e giveaway a cui puoi partecipare (2.2.0). **ResinCraft Status** mostra se è tutto attivo.

## Istanze

- **Duplica (0.1.0), esporta** (Modrinth `.mrpack` o CurseForge `.zip`, 1.0.5; ResinCraft `.resinpack`, 2.2.0) e **trasformala nel tuo modpack (1.1.0)**.
- **Copia da un’altra istanza (1.2.5):** mondi, shader pack, pacchetti di risorse e impostazioni di gioco; le mod e le loro impostazioni (cartella config) dalla 1.2.6.
- **Organizza:** gruppi (0.2.0), il tuo ordine (0.3.1, trascina per riordinare), icone e banner (0.3.0), e colori (0.1.0). Le istanze mostrano il logo del loro loader (2.0.0).
- **Librerie di gioco (2.2.0):** tieni le istanze in cartelle su altri dischi, come su Steam: Impostazioni → Archiviazione, un selettore **Installa in** e lo spostamento delle istanze da una all’altra. Un disco non collegato compare come **Disco non collegato**.
- **Selezione multipla (1.1.0):** sposta, elimina, duplica o aggiorna molte istanze insieme.
- **Schede (0.1.0):** Contenuti, Mondi, Server, Screenshot, Note, File (file manager ed editor integrati, 0.2.0), Log e Impostazioni.
- **Interruttori istantanei (1.2.7):** attivare o disattivare una mod è istantaneo; la rinomina avviene in background.
- **Eliminazione e creazione istantanee (1.3.0):** un’istanza eliminata sparisce subito e finisce nel Cestino in background. Un modpack in fase di installazione compare subito nella Libreria, con l’avanzamento sulla sua scheda.
- **Comandi e ambiente (1.2.0):** comandi da eseguire prima dell’avvio e dopo la chiusura del gioco, e variabili d’ambiente.

## Account e sicurezza

- **Accesso con Microsoft (0.1.0)**, con i token salvati cifrati. **Profili offline (0.1.0)** per giocatore singolo e LAN. **Profili Bedrock (1.0.0)** per gli account Microsoft senza Java Edition.
- **Resin Accounts (2.2.0):** per i giocatori senza Minecraft. Scegli un nome libero qualsiasi, gioca offline come con un profilo offline e accedi con la tua email e l’autenticazione a due fattori.
- **Skin, mantelli e cambio nome (0.1.0).** Una libreria di skin, skin da un nome giocatore e ricerca online (1.0.3); un visualizzatore di skin in 3D (1.1.0).
- **I tuoi mantelli (2.2.0):** disegna un mantello nell’editor di mantelli o da un’immagine (anche in HD), indossalo e mostralo sulle tue elitre. Con **Resin Cosmetics** gli altri giocatori lo vedono nel gioco (Fabric, Quilt, Forge e NeoForge, dalla 1.8.9 alla 26.4). I mantelli si possono segnalare.
- **Protezione dalle mod con virus (2.1.2):** dopo che installi un modpack, una mod o un file da un link, le sue mod (e le librerie al loro interno) vengono analizzate in background. Anche ogni avvio viene controllato: un’istanza con malware non parte. Impostazioni → Protezione analizza tutte le istanze, controlla se su questo PC c’è fractureiser ed elenca i file in quarantena. Dalla 2.2.0 l’analisi dà meno falsi allarmi ed è più veloce. Legge le mod e non è un antivirus completo, quindi tieni attiva Sicurezza di Windows.
- **Modalità sicura (2.2.0):** avvia i giochi in una sandbox, con prima un’analisi più approfondita delle mod (sperimentale, disattivata per impostazione predefinita, Windows).
- **Nessun segreto all’interno (2.2.0):** il launcher non contiene chiavi CurseForge né altri segreti; restano su ResinCraft Relay.

## Controller e VR

- **Controller (1.6.0):** usa il launcher con un controller. **Modalità grande schermo (2.0.0):** il launcher a schermo intero, pensato per la TV, con supporto completo al controller e una tastiera su schermo.
- **Resin Controller (2.1.2):** la mod per controller di ResinCraft; **Gioca con un controller** la aggiunge a un’istanza. Dalla 2.2.0 non le servono librerie aggiuntive, e i controller collegati vengono rilevati da soli.
- **Gioca in VR (2.2.0):** **Modalità VR** su un’istanza aggiunge Resin VR, una mod VR per istanza. Le mod che richiedono Vivecraft funzionano con essa.

## Trasferirsi da un altro launcher

- **Importa (1.0.5):** istanze da Prism Launcher, MultiMC, Modrinth App, app di CurseForge, ATLauncher, GDLauncher e dal Minecraft Launcher ufficiale, con le loro mod, mondi, pack e impostazioni, da tutte le unità (2.1.0). Si possono importare anche i server.
- **Passa a un altro PC (1.1.1):** Impostazioni → Passa a un altro PC salva tutto in un unico file `.resincraft`; aprilo sul nuovo PC.

## Bedrock Edition (Windows)

- **Pagina Bedrock (0.3.1):** installa (1.0.0), aggiorna e ripara (1.2.0), avvia e disinstalla (1.2.3) Minecraft per Windows e Minecraft Preview (prima viene fatto un backup dei mondi).

## L’app

- **Windows (0.1.0), macOS** (Apple Silicon e Intel) **e Linux** (x64 e ARM64: AppImage, `.deb`, 1.2.0; `.tar.gz`, 1.2.4). Dalla 2.2.0: **Windows on ARM**, un **`.rpm`** per Fedora e openSUSE, e pacchetti Flatpak, AUR, COPR e winget.
- **Un nuovo aspetto (2.0.0):** un’intestazione più pulita, una Home guidata dalle immagini e schede delle istanze con l’immagine in primo piano, ridisegnato di nuovo nella 2.2.0 con uno stile scuro e piatto, un’intestazione come quella di questo sito e un benvenuto al primo avvio. **Layout classico (2.1.0)** mantiene la barra laterale della 1.6. Un’impostazione **dimensione dell’interfaccia** (2.1.0), e un menu delle Impostazioni che scorre per conto suo (2.2.0).
- **Temi:** Scuro, Chiaro e Sistema (0.1.0); Ossidiana, Ardesia abissale, Ciliegio, Nether e L’End (1.3.0). **Crea tema (1.3.0):** il tuo tema, con **Regolazione fine** per qualsiasi colore (selettori di colore) e CSS per parti dell’app (1.3.2). Neve a dicembre e un tema natalizio dal 20 al 31 dicembre (2.1.1).
- **Condividi i temi (1.3.2):** **Esporta** un file `.rctheme`, con la sua immagine e il suo CSS; **Importa tema**, oppure fai doppio clic sul file (1.4.0).
- **CSS personalizzato (1.3.0):** il tuo CSS sopra qualsiasi tema, partendo dai colori attuali, con una guida integrata ai colori, alle parti dell’app e a esempi pronti.
- E una sorpresa nascosta (1.3.0). Prova il codice Konami.
- **16 lingue (0.1.0):** English, Deutsch, Español, Français, Bahasa Indonesia, Italiano, 日本語, 한국어, Polski, Português (Brasil), Русский, ไทย, Türkçe, Tiếng Việt, 简体中文, 繁體中文.
- **Aggiornamenti (0.3.0):** controllati in automatico. Un pulsante **Aggiorna** nella barra del titolo (1.2.7). Aggiornamenti stabili o beta, e il tuo canale resta quello scelto (2.1.0). Dalla 2.2.0 un aggiornamento si completa anche quando il vecchio launcher è lento a chiudersi.
  - **Chiudili e aggiorna**, quando ci sono giochi o server in esecuzione (1.2.7).
  - **Aggiorna in silenzio** in background (1.2.7).
- **Resta nell’area di notifica (1.2.7):** chiudendo la finestra, server, bot Discord, controllo remoto e download continuano a funzionare. Attivo per impostazione predefinita dalla 2.2.0, con i tuoi giochi recenti nel menu dell’area di notifica.
- **Installer per Windows:** il `.exe` (0.1.0), un `.msi` per le installazioni gestite (1.2.10) e **ResinCraft Setup (1.3.0)**: un piccolo installer che installa sempre la versione più recente, da un link che non cambia mai.
- **Gestione archiviazione (1.1.0):** tieni le istanze su un altro disco. **Sposta istanze** lì, oppure **Usa senza spostare** (1.4.1).
- **Reinstalla ResinCraft (1.3.0):** Impostazioni → Aggiornamenti reinstalla l’app sopra sé stessa, per ripararla. Istanze, account e impostazioni restano.
- **Ripristina le impostazioni** e **Disinstalla ResinCraft (1.4.0)** nelle Impostazioni.
- **Più leggero e stabile (1.5.0):** il launcher e i server usano meno RAM e i server si avviano più in fretta. I download riprendono da dove una connessione caduta si era fermata, e un file con un checksum errato si ferma dopo 3 tentativi. Dalla 2.0.0 il launcher usa circa 40-70 MB quando è in primo piano.
- **Finestra HTTPS (1.5.0):** la finestra del launcher usa HTTPS, che serve per i pagamenti con carta. Impostazioni, gruppi e aggiornamenti nascosti vengono trasferiti al primo avvio.
