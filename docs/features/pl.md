# ResinCraft Launcher: funkcje

Nowoczesny, przyjazny launcher Minecrafta od **Puirkle**, dla Windowsa, macOS i Linuksa. Bez telemetrii i bez konta ResinCraft.

> NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

Wersja w nawiasie to ta, w której pojawiła się dana funkcja. Najnowsza to 2.2.0. Funkcje oznaczone jako **beta** działają, ale sposób ich działania może się jeszcze zmienić.

## Granie

- **Graj (0.1.0):** jedno kliknięcie. **Zagraj też jako** inne konto albo uruchom tę samą instancję dwa razy na dwóch kontach (1.0.5). Gra startuje szybciej, bo logowanie jest odświeżane w tle (2.1.0).
- **Instancje (0.1.0):** osobne instalacje dla każdej wersji lub modpacka, każda z własnymi modami, światami, Javą, pamięcią i argumentami JVM.
- **Loadery modów (0.1.0):** Fabric, Quilt, Forge i NeoForge, z wyborem wersji loadera. Klasyczny Forge dla wersji od 1.7.10 do 1.12.2 (1.1.2), Forge aż do Minecrafta 1.2.5 i LiteLoader (1.2.0). Do tego OptiFine (1.0.1) i jar mody (1.2.0). **Legacy Fabric i Ornithe (2.2.0)** dla 1.8.9 i innych starych wersji.
- **Każda wersja Minecrafta (0.1.0):** wszystkie wydania i snapshoty, aż po klasyczne wersje alfa.
- **Mody na żywo, beta (2.2.0):** dodawaj, usuwaj i aktualizuj mody, gdy gra działa, nawet w otwartym świecie (Fabric, Quilt, NeoForge i Forge 1.19 lub nowszy). **Zastosuj mody i wróć do gry (2.2.0):** przy zmianach, które wymagają restartu, karta uruchamia grę ponownie i wraca prosto na ten sam serwer lub do tego samego świata.
- **Sklep z modami w grze (2.2.0):** przeglądaj i dodawaj mody na nakładce nad działającą grą (Windows).
- **Ustawienia modów w jednym miejscu (2.2.0):** zmieniaj ustawienia swoich modów na stronie instancji albo nad grą, przełącznikami i polami zamiast plików konfiguracyjnych. Przy każdej zmianie widać, czy działa od razu, czy po restarcie.
- **Resin Boost (2.2.0):** jedno kliknięcie dodaje sprawdzony zestaw modów na wydajność, wygląd, dodatki, PvP lub SkyBlock. Mody, które nie pasują do twojej wersji lub loadera albo gryzłyby się z tym, co już masz, są pomijane.
- **Automatyczna pamięć (2.2.0):** każda instancja dostaje tyle pamięci, ile potrzebują jej mody i twój PC, a na słabszych komputerach lżejsze ustawienia.
- **Naprawiacz awarii (1.2.7):** gdy Minecraft się zawiesi, ResinCraft czyta raport awarii i logi. Mówi prostymi słowami, co poszło nie tak, i proponuje naprawę jednym kliknięciem. Naprawia: instaluje brakujący mod, wyłącza mod, który spowodował awarię, wybiera właściwą Javę, daje grze więcej pamięci. Od 2.2.0 znajduje więcej przyczyn, potrafi cofnąć swoje poprawki i może przetestować twoje mody, żeby znaleźć ten, który wysypuje grę. Zamiast czarnego okna pokazuje się **ekran awarii** (2.1.0).
- **Granie ze znajomymi przez kod zaproszenia (1.5.0):** otwórz świat w sieci LAN, a ResinCraft da ci kod do udostępnienia. Znajomi dołączają z **Szybkiego dołączania**, bez serwera i bez moda. Połączenie jest szyfrowane i idzie bezpośrednio, gdy router na to pozwala, a w przeciwnym razie przez ResinCraft Relay. Można wpuścić graczy offline (Minecraft 26.1 lub nowszy). Od 2.2.0 szyfrowanie jest postkwantowe, a gracze dołączający do świata w trybie offline zachowują swoje skiny.
- **Szybkie dołączanie (1.1.0):** twoje ostatnie serwery i światy jednoosobowe (1.2.3), jedno kliknięcie i już jesteś w grze.
- **Mój pierwszy świat (2.1.0):** pierwsza instalacja ma od razu gotową do gry instancję.
- **Automatyczne kopie światów (1.4.0):** gdy działa gra lub serwer, kopia jego światów powstaje co 30 minut, a zostają 3 najnowsze dla każdego świata (Ustawienia → Automatyczna kopia).
- **Przywracanie kopii (1.4.0):** przywróć świat z dowolnej kopii, twojej lub automatycznej, albo odzyskaj go jako kopię. Zastępowany świat trafia do Kosza.
- **Synchronizacja ustawień gry (2.1.0):** te same skróty klawiszowe, ustawienia grafiki i dźwięku we wszystkich instancjach, w wybranych przez ciebie grupach (2.1.1).
- **Wielordzeniowość jednym kliknięciem (1.5.0):** **Wydajność wielordzeniowa → Skonfiguruj** w instancji lub na serwerze instaluje mody pasujące do jego loadera i wersji Minecrafta, a pomija wszystko, co by się gryzło. **Cofnij** wysyła je do Kosza.
- **ZGC (1.5.0):** mniej przycięć, z Javą 21 lub nowszą i co najmniej 4 GB RAM. Dla wszystkich instancji w Ustawieniach albo dla jednej w **Flagi Javy**.
- **RTX Remix (1.6.0):** oświetlenie z path tracingiem na Windowsie z kartą graficzną RTX, z automatycznie ustawianymi 6–8 GB pamięci (2.2.0).
- **Horizon (1.5.0):** instancje i serwery Horizon śledzą najnowszy nightly build albo zostają na jednym buildzie. Natywne mody budują się raz i dzielą pliki z buildem bazowym, więc build zajmuje kilka sekund i kilkaset MB zamiast gigabajtów.
- **Java (0.1.0):** znajduje zainstalowane Javy i pobiera Eclipse Temurin, gdy żadna nie pasuje. Każda gra dostaje dokładnie tę Javę, której potrzebuje jej wersja (1.6.1).
- **Dopracowane flagi Javy (1.2.7):** gry startują z flagami G1GC od ResinCraft, dla płynniejszych klatek (Ustawienia → Java albo osobno dla instancji).
- **Zmiana wersji i loadera (1.2.7):** zmienisz wersję Minecrafta albo loader modów instancji w jej karcie Ustawienia, tak jak w Prism. Otwiera ją też etykieta wersji na stronie instancji.
- **Światy (0.1.0):** zmień nazwę świata, zrób kopię zapasową, zaimportuj świat z pliku zip. Zagraj w świat bezpośrednio (1.2.0). **Przenieś lub skopiuj świat do innej instancji (1.5.0).**
- **Ponowna instalacja (1.3.0):** pobierz ponownie pliki gry instancji albo przywróć pliki modpacka tak, jak ma je paczka. Z menu instancji lub w **Ustawienia → Naprawa**. Światy zostają.
- **Discord Rich Presence (1.2.3):** nazwa paczki, wersja, czas gry, gra jednoosobowa lub serwer. Przyciski dla znajomych (1.2.6): **View modpack** (zobacz modpack) i **Get ResinCraft** (pobierz ResinCraft). Od 2.2.0 pokazuje logo ResinCraft i nazwę świata oraz liczy się jako granie w Minecrafta.
- **Podgląd RAM (1.2.1):** ile pamięci zużywa launcher, każda gra i każdy serwer (opcjonalnie na ekranie Start).

## Zawartość i Odkrywaj

- **Serwisy (0.1.0):** mody, modpacki, paczki zasobów i shadery z Modrinth, CurseForge, FTB, ATLauncher, Technic i wydań na GitHub (0.3.1), filtrowane pod wersję i loader instancji. Płatne pluginy z BuiltByBit i innych serwisów (1.6.0). Od 2.2.0 Odkrywaj pokazuje wyniki każdego serwisu, gdy tylko ten odpowie.
- **Sprytna instalacja (0.3.0):** wybierz dowolną wersję, zainstaluj kilka naraz, wymagane zależności dodają się same, a ten sam mod z dwóch serwisów zostaje wychwycony. Od 2.2.0 ResinCraft wybiera wersję pasującą do twojego loadera i pozostałych modów, dociąga wymagane mody, pomija mody zrobione pod inny loader i proponuje aktualizację Fabric Loadera, gdy mod jej potrzebuje. Zaznacz kilka modów, paczek lub shaderów i dodaj je razem.
- **Szybsze modpacki (2.2.0):** modpacki instalują się i aktualizują szybciej.
- **Aktualizacje (0.1.0):** sprawdzanie i instalowanie aktualizacji (jednej lub wszystkich); aktualizacje modpacków i zmiana wersji (1.1.0). **Aktualizuj wszystko** pobiera do czterech naraz (1.4.1).
- **Mapy (1.5.0):** Odkrywaj ma rodzaj **Światy**: pobierz mapę prosto do instancji. Własny rejestr modów Horizon też jest w Odkrywaj.
- **Więcej filtrów (2.1.0):** filtruj jak na Modrinth i CurseForge, w panelu **Więcej filtrów**.
- **Strony modpacków (1.2.0)** z opisem, galerią, wersjami, listami zmian i **modami, które zawiera paczka (1.2.5)**.
- **Publikuj własne projekty (2.1.0):** **Odkrywaj → Moje projekty** publikuje twoje mody, modpacki, paczki zasobów i shadery w ResinCraft, gdzie każdy gracz może je znaleźć. Wysyłaj kilka plików naraz, a wersje i loadery są odczytywane z każdego pliku (2.2.0). Karta **ResinCraft** pokazuje własne mody ResinCraft (2.2.0).
- **Pluginy serwerowe w ResinCraft (2.2.0):** publikuj pluginy Paper, Spigot, Bukkit, Purpur, Folia, Velocity, BungeeCord i Waterfall, z wersją i platformami odczytanymi z pluginu. Odkrywaj ma rodzaj **Pluginy** z filtrem platformy, a **Zainstaluj** pyta, na który z twoich serwerów.
- **Szukanie serwerów (1.4.0):** Odkrywaj → **Serwery** pokazuje serwery hostowane z ResinCraft i serwery dodane przez graczy. Szukaj i filtruj według kategorii, regionu, języka, modpacka, obsługi Bedrock lub profili offline; polub i zgłoś. Każdy wpis pokazuje pełny zakres wersji, które serwer przyjmuje (1.5.0).
- **Dołączanie jednym kliknięciem (1.4.0):** **Dołącz** wybiera pasującą instancję albo pyta. **Zainstaluj i dołącz** tworzy instancję z dokładnie tymi modami, które ma serwer, i dołącza.
- **Strona każdego serwera (1.4.1):** pełny opis i MOTD, wszystkie szczegóły, jego paczka klienta, linki i pole na prośbę o whitelistę.
- **Prośba o whitelistę (1.4.0):** **Poproś o dołączenie** wysyła prośbę podpisaną twoim kontem Minecraft. Pokazuje **Czekanie na hosta**, **Na whiteliście** lub **Poproś ponownie**, a ResinCraft daje ci znać (i miga paskiem zadań), gdy gospodarz odpowie (1.4.1).
- **Ręczne pobieranie (1.0.1):** pliki z CurseForge, których autorzy blokują launchery, są wyłapywane z folderu Pobrane lub innych **Obserwowanych folderów** (1.0.5, Ustawienia → Pobieranie).
- **Listy (0.4.0):** wyeksportuj mody, paczki zasobów lub shadery jako listę i zainstaluj listę w innej instancji.

## Znajomi, czat i rozmowy

- **Znajomi i czat (2.1.0):** dodawaj znajomych, rozmawiaj jeden na jeden albo na czatach grupowych z kodami zaproszeń, ze statusami, profilami i pseudonimami. Wysyłaj obrazki, pliki do 100 GB i wiadomości głosowe, z formatowaniem i przypiętymi wiadomościami. Powiadomienia Windows o nowych wiadomościach. Wszystko jest w jednej **Skrzynce odbiorczej** razem z twoją pocztą.
- **Wyślij na czat (2.1.0):** udostępnij na czacie instancję, mody, paczki, zrzuty ekranu lub pliki. Od 2.2.0 wybierasz dokładnie, które mody, paczki, shadery lub światy wysłać, a linki do modów na czacie zmieniają się w karty z przyciskiem **Dodaj wszystkie do instancji**.
- **Rozmowy głosowe (2.1.1):** dzwoń do znajomego lub grupy, z kamerami i przyciskiem **Transmituj na żywo**, który udostępnia ekran wybrany we własnym oknie launchera. Dzwonek, dźwięk wiadomości i **Odrzuć** (2.2.0).
- **Strona znajomych (2.1.1):** przypięte czaty, obrazki grup i przeciąganie plików na czat.
- **Zobacz, w co grają znajomi (2.1.2):** ich ostatnia gra, a od 2.2.0 to, w co grają teraz, na żywo: instancja, wersje, serwer lub gra jednoosobowa i od jak dawna. W Ustawieniach jest przełącznik **Pokazuj serwer, na którym gram**.
- **Dołącz do znajomego bez kodu (2.2.0):** gdy znajomy pozwala znajomym dołączać, przycisk **Dołącz** jest obok gry, w którą gra, w Szybkim dołączaniu, na czacie i na jego karcie profilu. Zaproszenia do świata i linki do serwerów na czacie zmieniają się w karty z przyciskiem **Dołącz**.
- **Przygotuj i dołącz (2.2.0):** porównaj swoje mody ze światem znajomego i jednym kliknięciem dostań gotową kopię swojej instancji. Mody tylko dla klienta zostają. Mod, którego nie ma w żadnym serwisie, może przyjść z PC znajomego, po skanowaniu.
- **Linki z zaproszeniem (2.2.0):** **Kopiuj link** daje stronę, która otwiera ResinCraft albo proponuje pobranie komuś, kto go nie ma.
- **Wspólne instancje (2.2.0):** udostępnij instancję znajomym, z rolami (właściciel, edytor, widz, moderator albo twoja własna). Zmiany docierają do wszystkich w ciągu kilku sekund. Linki z kartą **Dołącz** na czacie i stroną w przeglądarce, strona twojego wspólnego serwera z aktualnościami i publiczną listą instancji, raporty awarii trafiające do właściciela i zablokowane pliki.
- **Dźwięki launchera (2.2.0):** wyłącz każdy dźwięk osobno albo użyj własnego pliku.

## Streaming i klipy

- **Czat i alerty dla streamerów (2.2.0):** czat z Twitch, YouTube i TikTok LIVE (beta) nad grą, z alertami o obserwacjach, subskrypcjach, prezentach, raidach i nie tylko, oraz strona dla OBS. **Pokazuj na streamie** decyduje, czy czat widzi OBS, czy tylko ty. Czat Twitcha działa z samą nazwą kanału; **Zaloguj się przez Twitcha** dodaje punkty kanału, hype traine, ankiety, przewidywania, akcje charytatywne i shoutouty. Każdy rodzaj alertu ma własny przełącznik, osobno dla każdej platformy.
- **Twoje własne rozszerzenia (2.2.0):** wydarzenia ze streamu trafiają do twoich własnych programów, które mogą też uruchamiać polecenia w grze, jeśli na to pozwolisz (domyślnie wyłączone). Resin Stream Actions i przykładowe rozszerzenia pokazują, jak to zrobić.
- **Klipy, beta (2.2.0):** skrót klawiszowy (F8) zapisuje ostatnie 15–120 sekund gry jako MP4, tylko z dźwiękiem gry. Klipy mogą zapisywać się same przy zabójstwach, śmierciach i postępach. Strona **Klipy** je odtwarza, przycina i zmienia im nazwy. Windows.

## Hostowanie serwerów

- **Typy serwerów (0.1.0):** Vanilla, Paper, Purpur, Folia, Spigot, Fabric, Quilt, Forge i NeoForge; Leaf, Arclight (mody i pluginy razem) oraz Bedrock Dedicated Server od 0.3.1. Pufferfish, CraftBukkit, Sponge, Mohist, Glowstone, Cuberite i proxy od 1.5.0, każdy uruchamiany z właściwymi dla niego flagami.
- **Z modpacka lub instancji (0.1.0):** utwórz serwer z Modrinth, CurseForge (z oficjalną paczką serwerową, jeśli istnieje) lub FTB albo z jednej ze swoich instancji.
- **Granie ze znajomymi:**
  - ResinCraft Relay (`<name>.rscraft.resincore.tech`, 0.3.0)
  - **Automatycznie** dla nowych serwerów (1.3.2): najpierw twój router, potem ResinCraft Relay, potem playit.gg
  - twój router (UPnP, 0.2.0)
  - playit.gg (0.2.0)
  - twoja własna domena, z automatyzacją DNS w Cloudflare (0.2.0), weryfikowana rekordem TXT (**Oczekuje na weryfikację**, **Zweryfikowano**, 1.3.1)
  - bore (0.2.0)
- **Zarządzanie (0.1.0):** konsola, edytor właściwości, menedżer pluginów i modów z aktualizacjami (0.3.0), whitelista, operatorzy i bany, ikona serwera (1.2.5), kopie zapasowe. Instaluj mody na swoich serwerach prosto z Odkrywaj (2.1.1), a pluginy z ResinCraft (2.2.0).
- **Zdalne sterowanie (1.3.0):** steruj serwerami z dowolnej przeglądarki lub telefonu przez konsolę webową pod `console.rscraft.resincore.tech`, zalogowany tym samym kontem Minecraft, gdy ResinCraft jest otwarty lub w zasobniku systemowym (Ustawienia → Zdalne sterowanie). Potrafi wszystko, co menedżer serwerów. Menedżer plików, ustawienia Javy i pluginy z dowolnego linku wymagają drugiego przełącznika, **Zezwól na pełną kontrolę**. Przycisk **Konsola webowa** na stronie Serwery (1.3.1).
- **Gracze Bedrock mogą dołączać (0.3.1)** na serwery Java (Geyser + Floodgate).
- **Gracze muszą używać mojej paczki (2.2.0):** trzyma graczy przy paczce klienta twojego serwera: dołączenie najpierw instaluje lub aktualizuje instancję paczki, a lista serwerów o tym informuje.
- **Gracze VR (2.2.0):** przełącznik **Gracze VR**, także w kreatorze serwera: serwery z modami dostają Resin VR lub Vivecraft, serwery z pluginami Vivecraft Spigot Extension.
- **Prośby o whitelistę (1.2.7):** gracze proszą o dołączenie, a ty akceptujesz lub odrzucasz ich w karcie Gracze.
  - **Strona WWW:** pod własnym adresem twojego serwera albo twoją zweryfikowaną domeną (1.3.2, z ResinCraft Relay).
  - **Twój własny bot Discord:** gracze wpisują `/whitelist`.
  - **Lista serwerów (1.4.0):** gracze z ResinCraft proszą z Odkrywaj → Serwery.
  - **Twoja odpowiedź:** akceptacja dodaje ich do whitelisty; bot daje im znać w wiadomości prywatnej.
  - **Ochrona:** zbanowani gracze są odrzucani; **Odrzuć i zablokuj** sprawia, że ktoś nie może poprosić ponownie, z listą **Zablokowani** i przyciskiem **Odblokuj** przy każdym graczu (1.4.1).
- **Umieść swój serwer na liście (1.4.0):** Ustawienia → **Lista serwerów** umieszcza go w Odkrywaj → Serwery z opisem, tagami, regionem i językiem. Serwery działające gdzie indziej można dodać przez **Zgłoś serwer**.
- **Paczki klienta (1.4.0):** opublikuj to, czego gracze potrzebują, by dołączyć. Od 1.4.1: modpack serwera (instalowany z jego własnego serwisu), każdy inny mod z Modrinth lub CurseForge i twoje własne pliki prosto z twojego PC; do tego paczki zasobów i shadery; także serwery z pluginami i vanilla.
- **Pomoc znajomych (1.4.1):** Ustawienia → Zdalne sterowanie → **Osoby, które mogą używać twoich serwerów**: daj kontu Minecraft dostęp **Obserwator**, **Operator** lub **Menedżer**, do wszystkich twoich serwerów albo do wybranych. Pliki, ustawienia Javy oraz tworzenie i usuwanie serwerów zostają tylko twoje.
- **Twoje inne komputery (1.4.1):** menu komputera w karcie Serwery otwiera serwery na twoich innych komputerach z włączonym zdalnym sterowaniem: uruchamiaj, zatrzymuj, zarządzaj graczami, pluginami i ustawieniami, a także twórz lub importuj tam serwery.
- **Brak oficjalnej paczki serwerowej? (1.2.11):** ResinCraft buduje serwer z listy modów samej paczki, mówi o tym przy tworzeniu serwera i pokazuje plakietkę **Zbudowany przez ResinCraft**.
- **Mody tylko dla klienta wyłączane dopiero, gdy wysypią serwer (1.2.8):** mody klienckie zostają na serwerze, dopóki ten startuje bez problemu. Jeśli start się wysypie, bo mod sięgnął po klienta gry, ten mod zostaje wyłączony (`.jar.disabled`), a serwer sam startuje ponownie. Mod, którego potrzebuje inny mod, zostaje włączony.
- **Pliki do samodzielnego pobrania (1.2.9):** pliki, których autorzy pozwalają pobierać je tylko ze swojej strony, są wypisane w karcie **Konsola** serwera. Przed każdym startem ResinCraft szuka ich w folderze Pobrane i w twoich instancjach tej samej paczki, a potem umieszcza je na miejscu.
- **Pamięć według rozmiaru paczki (1.2.9):** nowy serwer z modami dostaje 6 GB od 80 modów i 8 GB od 150 (najwyżej połowę RAM-u twojego PC).
- **Szybsze aktualizacje (1.4.1):** **Zaktualizuj wszystko** pobiera do czterech pluginów lub modów naraz i wstawia je razem albo, gdy serwer działa, ustawia je w kolejce na następny restart.
- **Wielordzeniowość dla serwerów (1.5.0):** to samo **Skonfiguruj** co w instancjach. Serwery Paper mogą opcjonalnie przejść na Folię: najpierw robiona jest kopia świata, a **Wróć** przywraca stare oprogramowanie.
- **Anti-cheat (1.4.0)** (ochrona przed oszustwami): jeden przełącznik instaluje anti-cheat Grim na serwerach z pluginami.
- **Anti-xray (1.3.0)** (ochrona przed x-rayem): serwery Paper, Purpur, Folia i Leaf mogą ukrywać rudy przed modami i paczkami tekstur typu x-ray (Ustawienia → Anti-xray).
- **Teraz online (1.2.7):** gracze na twoim serwerze, sprawdzani na żywo co kilka sekund.
- **Restart i menu „więcej” (1.2.7):** Restart obok Stop; menu z kopiowaniem adresu, otwieraniem folderu, kopią zapasową, ustawieniami i usuwaniem.
- **Wygeneruj świat od nowa (1.4.0):** zacznij serwer od nowa z nowym światem; stary trafia do Kosza.
- **Ponowna instalacja (1.3.0):** zainstaluj ponownie oprogramowanie serwera albo przywróć pliki jego modpacka. Świat i ustawienia zostają.
- **Błyskawiczne usuwanie i tworzenie (1.3.0):** usunięty serwer znika od razu; tworzony serwer od razu pojawia się na liście, z postępem.
- **Flagi Javy (0.2.0):** dopracowane flagi ResinCraft albo flagi samego modpacka (`user_jvm_args.txt`, skrypty startowe, 1.2.7).
- **ResinCraft Panel (Panel 1.0.0):** uruchamiaj serwery i zarządzaj nimi na maszynie z Linuksem, z osobną instalacją.

## Serwery FreeMcHosting (beta)

Darmowe serwery Minecraft, które działają, nawet gdy twój PC jest wyłączony. Włącz je w **Ustawienia → FreeMcHosting**, a potem połącz swoje konto FreeMcHosting na stronie Serwery.

- **Jedna lista serwerów (2.2.0):** serwery FreeMcHosting są obok tych na twoim PC. **Nowy serwer** pyta, gdzie ma działać, a każdy serwer ma własną stronę.
- **Łączenie przez ResinCraft (2.2.0):** połącz konto raz w przeglądarce; strona przeniesie cię z powrotem do ResinCraft. Załóż konto, sprawdź dokładne saldo kredytów i zdobywaj kredyty.
- **Prowadzenie serwerów (2.2.0):** uruchom, zatrzymaj, zrestartuj i zabij proces; konsola z logiem serwera i poleceniami; właściwości, pliki, gracze i EULA, wszystko w launcherze.
- **Mody i pluginy (2.2.0):** instaluj je z tej samej przeglądarki co na serwery na twoim PC i usuwaj je z powrotem. Wybierz oprogramowanie i wersję, gdy FreeMcHosting nie podaje, na czym działa serwer.
- **Adres ResinCraft (2.2.0):** gracze łączą się z `<name>.rscraft.resincore.tech` i trafiają prosto na twój serwer FreeMcHosting.

## ResinCraft Relay: sklep i nazwy

- **Sklep (1.5.0):** strona **Sklep** na pasku bocznym sprzedaje dodatki i pakiety relaya, każdy dla jednego konta Microsoft. Włóż kilka do **Koszyka** i zapłać za wszystko razem. Rok kosztuje tyle co 10 miesięcy.
- **Sposoby płatności (1.5.0):** jednorazowo kartą lub przez PromptPay (domyślnie, przedłużane przyciskiem **Odnów**), automatyczne odnawianie kartą (subskrypcja do czasu anulowania) albo angpao TrueMoney dla 1 osoby. Dane karty trafiają prosto do Stripe.
- **Resin Credit (2.1.0):** portfel do Sklepu. Wyślij kredyty lub produkty ze Sklepu znajomemu w prezencie, po nazwie, i przeglądaj historię zakupów w Sklepie.
- **Kody promocyjne i podarunkowe (1.5.0):** kody promocyjne obniżają cenę; kody podarunkowe dodają zakup do konta. Zmieniaj, anuluj lub odnawiaj z tej samej strony.
- **Priorytet serwerów (1.5.0):** gdy dodatek wygaśnie, wszystko działa dalej przez 3 dni. Potem nazwy na górze twojej listy **Priorytet serwerów** (w karcie **Serwery**, jedna na konto) zachowują ResinCraft Relay; reszta jest wstrzymana, a nie usunięta, dopóki nie odnowisz.
- **Nazwy relaya (1.5.0):** zobacz wszystkie nazwy relaya zarezerwowane na twoich kontach i poproś o więcej. **Przejdź** otwiera serwer, który używa danej nazwy, nawet na innym twoim komputerze. Usunięcie serwera zwalnia jego nazwę.
- **Skrzynka odbiorcza (2.1.0):** aktualności i poczta od ResinCraft, zgłoszenia do **Pomoc ResinCraft** i konkursy z nagrodami, do których możesz dołączyć (2.2.0). **ResinCraft Status** pokazuje, czy wszystko działa.

## Instancje

- **Duplikowanie (0.1.0), eksport** (Modrinth `.mrpack` lub CurseForge `.zip`, 1.0.5; ResinCraft `.resinpack`, 2.2.0) i **tworzenie własnego modpacka (1.1.0)**.
- **Kopiuj z innej instancji (1.2.5):** światy, paczki shaderów, paczki zasobów i ustawienia gry; mody i ich ustawienia (folder config) od 1.2.6.
- **Porządek:** grupy (0.2.0), własna kolejność (0.3.1, przeciągnij, by ułożyć), ikony i banery (0.3.0) oraz kolory (0.1.0). Instancje noszą logo swojego loadera (2.0.0).
- **Biblioteki gier (2.2.0):** trzymaj instancje w folderach na innych dyskach, jak w Steamie: Ustawienia → Pamięć, wybór **Zainstaluj w** i przenoszenie instancji między nimi. Niepodłączony dysk jest oznaczony jako **Dysk niepodłączony**.
- **Zaznaczanie kilku naraz (1.1.0):** przenoś, usuwaj, duplikuj lub aktualizuj wiele instancji jednocześnie.
- **Karty (0.1.0):** Zawartość, Światy, Serwery, Zrzuty ekranu, Notatki, Pliki (wbudowany menedżer i edytor plików, 0.2.0), Logi i Ustawienia.
- **Błyskawiczne przełączniki (1.2.7):** włączenie lub wyłączenie moda działa od razu; zmiana nazwy pliku dzieje się w tle.
- **Błyskawiczne usuwanie i tworzenie (1.3.0):** usunięta instancja znika od razu i w tle trafia do Kosza. Instalowany modpack od razu pojawia się w Bibliotece, z postępem na karcie.
- **Polecenia i środowisko (1.2.0):** polecenia uruchamiane przed startem i po zamknięciu gry oraz zmienne środowiskowe.

## Konta i bezpieczeństwo

- **Logowanie przez Microsoft (0.1.0)**, z tokenami przechowywanymi w formie zaszyfrowanej. **Profile offline (0.1.0)** do gry jednoosobowej i w sieci LAN. **Profile Bedrock (1.0.0)** dla kont Microsoft bez Java Edition.
- **Resin Accounts (2.2.0):** dla graczy bez Minecrafta. Wybierz dowolną wolną nazwę, graj offline jak na profilu offline i loguj się e-mailem z uwierzytelnianiem dwuskładnikowym.
- **Skiny, peleryny i zmiana nicku (0.1.0).** Biblioteka skinów, skiny według nicku gracza i wyszukiwanie online (1.0.3); podgląd skina 3D (1.1.0).
- **Własne peleryny (2.2.0):** zaprojektuj pelerynę w kreatorze peleryn albo z obrazka (także HD), noś ją i pokazuj na elytrze. Z **Resin Cosmetics** gracze widzą ją w grze (Fabric, Quilt, Forge i NeoForge, od 1.8.9 do 26.4). Peleryny można zgłaszać.
- **Ochrona przed modami z wirusami (2.1.2):** po zainstalowaniu modpacka, moda lub pliku z linku jego mody (i biblioteki w nich) są skanowane w tle. Każde uruchomienie też jest sprawdzane: instancja ze złośliwym oprogramowaniem nie wystartuje. Ustawienia → Ochrona skanuje każdą instancję, sprawdza ten PC pod kątem fractureisera i pokazuje pliki w kwarantannie. Od 2.2.0 skan daje mniej fałszywych alarmów i jest szybszy. Czyta mody i nie jest pełnym antywirusem, więc nie wyłączaj Zabezpieczeń Windows.
- **Tryb bezpieczny (2.2.0):** uruchamiaj gry w piaskownicy, z dokładniejszym skanem modów przed startem (eksperymentalny, domyślnie wyłączony, Windows).
- **Żadnych sekretów w środku (2.2.0):** launcher nie zawiera klucza CurseForge ani innych sekretów; zostają na ResinCraft Relay.

## Kontrolery i VR

- **Kontrolery (1.6.0):** obsługuj launcher kontrolerem. **Tryb dużego ekranu (2.0.0):** launcher na pełnym ekranie, zrobiony z myślą o telewizorze, z pełną obsługą kontrolera i klawiaturą ekranową.
- **Resin Controller (2.1.2):** własny mod ResinCraft do kontrolerów; **Graj na kontrolerze** dodaje go do instancji. Od 2.2.0 nie potrzebuje dodatkowych bibliotek, a podłączone kontrolery są wykrywane same.
- **Graj w VR (2.2.0):** **Tryb VR** w instancji dodaje Resin VR, jeden mod VR na instancję. Mody, które wymagają Vivecrafta, działają z nim.

## Przenosiny z innego launchera

- **Import (1.0.5):** instancje z Prism Launcher, MultiMC, aplikacji Modrinth, aplikacji CurseForge, ATLauncher, GDLauncher i oficjalnego Minecraft Launchera, razem z ich modami, światami, paczkami i ustawieniami, z każdego dysku (2.1.0). Serwery też da się zaimportować.
- **Przenieś na inny komputer (1.1.1):** Ustawienia → Przenieś na inny komputer zapisuje wszystko w jednym pliku `.resincraft`; otwórz go na nowym komputerze.

## Bedrock Edition (Windows)

- **Strona Bedrock (0.3.1):** instaluj (1.0.0), aktualizuj i naprawiaj (1.2.0), uruchamiaj i odinstalowuj (1.2.3) Minecraft for Windows i Minecraft Preview (najpierw robiona jest kopia zapasowa światów).

## Aplikacja

- **Windows (0.1.0), macOS** (Apple Silicon i Intel) **i Linux** (x64 i ARM64: AppImage, `.deb`, 1.2.0; `.tar.gz`, 1.2.4). Od 2.2.0: **Windows on ARM**, **`.rpm`** dla Fedory i openSUSE oraz pakiety Flatpak, AUR, COPR i winget.
- **Nowy wygląd (2.0.0):** czystszy nagłówek, ekran Start oparty na obrazach i karty instancji z obrazem na pierwszym planie, zaprojektowane ponownie w 2.2.0 jako płaski ciemny wygląd z nagłówkiem jak na tej stronie i powitaniem przy pierwszym uruchomieniu. **Klasyczny układ (2.1.0)** zachowuje pasek boczny z 1.6. Ustawienie **Rozmiar interfejsu** (2.1.0) i menu Ustawień, które przewija się niezależnie (2.2.0).
- **Motywy:** Ciemny, Jasny i Systemowy (0.1.0); Obsydian, Łupek, Wiśnia, Nether i Kres (1.3.0). **Utwórz motyw (1.3.0):** twój własny motyw, z opcją **Dostrajanie** dla dowolnego koloru (próbniki kolorów) i CSS dla części aplikacji (1.3.2). Śnieg w grudniu i świąteczny motyw od 20 do 31 grudnia (2.1.1).
- **Udostępnianie motywów (1.3.2):** **Eksportuj** plik `.rctheme` z jego obrazkiem i CSS; **Importuj motyw** albo kliknij plik dwukrotnie (1.4.0).
- **Własny CSS (1.3.0):** twój własny CSS na dowolnym motywie, zaczynając od obecnych kolorów, z wbudowanym przewodnikiem po kolorach, częściach aplikacji i gotowych przykładach.
- I ukryta niespodzianka (1.3.0). Spróbuj kodu Konami.
- **16 języków (0.1.0):** English, Deutsch, Español, Français, Bahasa Indonesia, Italiano, 日本語, 한국어, Polski, Português (Brasil), Русский, ไทย, Türkçe, Tiếng Việt, 简体中文, 繁體中文.
- **Aktualizacje (0.3.0):** sprawdzane automatycznie. Przycisk **Aktualizuj** na pasku tytułu (1.2.7). Aktualizacje Stabilne lub Beta, a twój kanał się nie zmienia (2.1.0). Od 2.2.0 aktualizacja kończy się nawet wtedy, gdy stary launcher długo się zamyka.
  - **Zamknij i zaktualizuj**, gdy działają gry lub serwery (1.2.7).
  - **Aktualizuj po cichu** w tle (1.2.7).
- **Działaj w zasobniku systemowym (1.2.7):** po zamknięciu okna serwery, bot Discord, zdalne sterowanie i pobieranie dalej działają. Od 2.2.0 domyślnie włączone, z ostatnimi grami w menu zasobnika.
- **Instalatory dla Windowsa:** plik `.exe` (0.1.0), `.msi` do instalacji zarządzanych (1.2.10) i **ResinCraft Setup (1.3.0)**: mały instalator, który zawsze instaluje najnowszą wersję, pod linkiem, który się nie zmienia.
- **Menedżer miejsca na dysku (1.1.0):** trzymaj instancje na innym dysku. **Przenieś instancje** tam albo **Użyj bez przenoszenia** (1.4.1).
- **Ponowna instalacja ResinCraft (1.3.0):** Ustawienia → Aktualizacje instaluje aplikację ponownie na sobie, żeby ją naprawić. Instancje, konta i ustawienia zostają.
- **Przywróć ustawienia** i **Odinstaluj ResinCraft (1.4.0)** w Ustawieniach.
- **Lżej i stabilniej (1.5.0):** launcher i serwery zużywają mniej RAM-u, a serwery startują szybciej. Pobieranie wznawia się tam, gdzie przerwało je zerwane połączenie, a plik ze złą sumą kontrolną zatrzymuje się po 3 próbach. Od 2.0.0 launcher zużywa około 40–70 MB, gdy jest na wierzchu.
- **Okno HTTPS (1.5.0):** okno launchera używa HTTPS, którego wymagają płatności kartą. Ustawienia, grupy i ukryte aktualizacje są przenoszone przy pierwszym uruchomieniu.
