# ResinCraft Launcher: funciones

Un launcher de Minecraft moderno y fácil de usar, creado por **Puirkle**, para Windows, macOS y Linux. Sin telemetría y sin necesidad de una cuenta de ResinCraft.

> NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

La versión entre paréntesis es aquella en la que llegó cada función. La más reciente es la 2.2.0. Las funciones marcadas como **beta** funcionan, pero su forma de funcionar todavía puede cambiar.

## Jugar

- **Jugar (0.1.0):** un clic. Con **Jugar esta vez como** usas otra cuenta, o abres la misma instancia dos veces con dos cuentas (1.0.5). El juego arranca antes, porque tu sesión se mantiene al día en segundo plano (2.1.0).
- **Instancias (0.1.0):** instalaciones separadas por versión o modpack, cada una con sus propios mods, mundos, Java, memoria y argumentos de JVM.
- **Cargadores de mods (0.1.0):** Fabric, Quilt, Forge y NeoForge, con selector de versión del cargador. Forge clásico para 1.7.10 a 1.12.2 (1.1.2), Forge hasta Minecraft 1.2.5 y LiteLoader (1.2.0). También OptiFine (1.0.1) y mods de jar (1.2.0). **Legacy Fabric y Ornithe (2.2.0)** para la 1.8.9 y otras versiones antiguas.
- **Cualquier versión de Minecraft (0.1.0):** todas las versiones y snapshots, hasta las alfas clásicas.
- **Mods en vivo, beta (2.2.0):** añade, quita o actualiza mods mientras el juego está abierto, incluso dentro de un mundo (Fabric, Quilt, NeoForge y Forge 1.19 o posterior). **Aplicar mods y volver a entrar (2.2.0):** para los cambios que necesitan un reinicio, una tarjeta reinicia el juego y te devuelve directamente al mismo servidor o mundo.
- **Tienda de mods dentro del juego (2.2.0):** explora y añade mods sobre el juego en marcha (Windows).
- **Ajustes de mods en un solo sitio (2.2.0):** cambia los ajustes de tus mods en la página de la instancia, o sobre el juego, con interruptores y campos en lugar de archivos de configuración. Cada cambio indica si se aplica ya o tras un reinicio.
- **Resin Boost (2.2.0):** un clic añade un conjunto probado de mods para rendimiento, aspecto, extras, PvP o SkyBlock. Se dejan fuera los mods que no encajan con tu versión o tu cargador, o que chocarían con los que ya tienes.
- **Memoria automática (2.2.0):** cada instancia recibe la memoria que piden sus mods y tu PC, con ajustes más ligeros en PC modestos.
- **Reparador de cierres (1.2.7):** cuando Minecraft se cierra inesperadamente, ResinCraft lee el informe de error y los registros. Te explica con palabras sencillas qué ha fallado y te ofrece un arreglo con un clic. Arreglos: instalar un mod que falta, desactivar un mod que ha provocado el cierre, elegir el Java correcto, dar más memoria al juego. Desde la 2.2.0 encuentra más causas, puede deshacer sus arreglos y puede probar tus mods para encontrar el que provoca el cierre. Aparece una **pantalla de error** en lugar de una ventana negra (2.1.0).
- **Juega con amigos con un código de invitación (1.5.0):** abre un mundo en LAN y ResinCraft te da un código para compartir. Tus amigos entran desde **Unión rápida** sin servidor ni mods. La conexión va cifrada, y va directa cuando tu router lo permite; si no, a través de ResinCraft Relay. Se puede dejar entrar a jugadores sin conexión (Minecraft 26.1 o posterior). Desde la 2.2.0 el cifrado es poscuántico, y los jugadores que entran en un mundo en modo sin conexión conservan sus aspectos.
- **Unión rápida (1.1.0):** tus servidores recientes, y tus mundos de un jugador (1.2.3); un clic y entras directamente.
- **Mi primer mundo (2.1.0):** la primera instalación trae una instancia lista para jugar.
- **Copias automáticas de los mundos (1.4.0):** mientras un juego o un servidor está en marcha, se hace una copia de seguridad de sus mundos cada 30 minutos y se guardan las 3 más recientes de cada mundo (Ajustes → Copia de seguridad automática).
- **Restaurar una copia (1.4.0):** recupera un mundo desde cualquier copia, tuya o automática, o tráelo de vuelta como copia. El mundo que se reemplaza va a la Papelera de reciclaje.
- **Sincronizar ajustes del juego (2.1.0):** mantén iguales los controles, los ajustes de vídeo y de sonido en tus instancias, en los grupos que elijas (2.1.1).
- **Multinúcleo con un clic (1.5.0):** **Rendimiento multinúcleo → Configurar** en una instancia o un servidor instala los mods que encajan con su cargador y su versión de Minecraft, y se salta todo lo que chocaría. **Deshacer** los manda a la Papelera de reciclaje.
- **ZGC (1.5.0):** menos tirones, con Java 21 o posterior y 4 GB de RAM o más. Para todas las instancias en Ajustes, o para una sola en **Flags de Java**.
- **RTX Remix (1.6.0):** iluminación con trazado de rutas en Windows con una tarjeta gráfica RTX, con 6 a 8 GB de memoria asignados automáticamente para ello (2.2.0).
- **Horizon (1.5.0):** las instancias y los servidores Horizon siguen la compilación nightly más reciente o se quedan en una compilación. Los mods nativos se compilan una vez y comparten archivos con la compilación base, así que una compilación tarda segundos y ocupa unos cientos de MB en lugar de gigas.
- **Java (0.1.0):** encuentra los Java instalados y descarga Eclipse Temurin si ninguno sirve. Cada juego recibe exactamente el Java que necesita su versión (1.6.1).
- **Flags de Java optimizados (1.2.7):** los juegos arrancan con los flags G1GC de ResinCraft para que los fotogramas vayan más fluidos (Ajustes → Java, o por instancia).
- **Cambiar versión y cargador (1.2.7):** cambia la versión de Minecraft o el cargador de mods de una instancia desde su pestaña Ajustes, como en Prism. La etiqueta de versión de la página de la instancia te lleva ahí.
- **Mundos (0.1.0):** cámbiale el nombre a un mundo, haz una copia de seguridad o importa un mundo desde un zip. Juega un mundo directamente (1.2.0). **Mueve o copia un mundo a otra instancia (1.5.0).**
- **Reinstalar (1.3.0):** vuelve a descargar los archivos del juego de una instancia, o devuelve los archivos de un modpack tal como los tiene el pack. Desde el menú de la instancia o **Ajustes → Reparar**. Los mundos se quedan.
- **Discord Rich Presence (1.2.3):** nombre del pack, versión, tiempo de juego, un jugador o servidor. Botones para tus amigos (1.2.6): **View modpack** (ver modpack) y **Get ResinCraft** (consigue ResinCraft). Desde la 2.2.0 muestra el logo de ResinCraft y el nombre del mundo, y cuenta como jugar a Minecraft.
- **Uso de RAM (1.2.1):** cuánta memoria usan el launcher, cada juego y cada servidor (también en Inicio, si quieres).

## Contenido y Descubrir

- **Sitios (0.1.0):** mods, modpacks, paquetes de recursos y shaders de Modrinth, CurseForge, FTB, ATLauncher, Technic y releases de GitHub (0.3.1), filtrados por la versión y el cargador de la instancia. Plugins de pago de BuiltByBit y otros sitios (1.6.0). Desde la 2.2.0, Descubrir muestra los resultados de cada sitio en cuanto responde.
- **Instalaciones inteligentes (0.3.0):** elige cualquier versión, instala varias cosas a la vez, las dependencias necesarias se añaden solas y se detecta el mismo mod repetido desde dos sitios. Desde la 2.2.0, ResinCraft elige la versión que encaja con tu cargador y tus otros mods, trae los mods necesarios, deja fuera los mods hechos para otro cargador y te ofrece actualizar Fabric Loader cuando un mod lo necesita. Marca varios mods, packs o shaders y añádelos juntos.
- **Modpacks más rápidos (2.2.0):** los modpacks se instalan y se actualizan más rápido.
- **Actualizaciones (0.1.0):** busca y aplica actualizaciones (una o todas); actualizaciones de modpacks y cambio de versión (1.1.0). **Actualizar todo** descarga hasta cuatro a la vez (1.4.1).
- **Mapas (1.5.0):** Descubrir tiene un tipo **Mundos**: descarga un mapa directamente en una instancia. El registro de mods propio de Horizon también está en Descubrir.
- **Más filtros (2.1.0):** filtra como en Modrinth y CurseForge, en un panel **Más filtros**.
- **Páginas de modpacks (1.2.0)** con descripción, galería, versiones, registros de cambios y **los mods que contiene el pack (1.2.5)**.
- **Publica tus propios proyectos (2.1.0):** **Descubrir → Mis proyectos** publica tus mods, modpacks, paquetes de recursos y shaders en ResinCraft, donde cualquier jugador puede encontrarlos. Sube varios archivos a la vez, con las versiones y los cargadores leídos de cada archivo (2.2.0). La pestaña **ResinCraft** muestra los mods propios de ResinCraft (2.2.0).
- **Plugins de servidor en ResinCraft (2.2.0):** publica plugins de Paper, Spigot, Bukkit, Purpur, Folia, Velocity, BungeeCord y Waterfall, con su versión y sus plataformas leídas del propio plugin. Descubrir tiene un tipo **Plugins** con filtro de plataforma, e **Instalar** te pregunta en cuál de tus servidores va.
- **Encontrar servidores (1.4.0):** Descubrir → **Servidores** muestra los servidores alojados con ResinCraft y los que han añadido los jugadores. Busca y filtra por categoría, región, idioma, modpack, y si admiten Bedrock o perfiles sin conexión; dales me gusta y denúncialos. Cada entrada muestra todo el rango de versiones que acepta un servidor (1.5.0).
- **Entrar con un clic (1.4.0):** **Entrar** elige la instancia que encaja, o te pregunta. **Instalar y entrar** crea una instancia con exactamente los mods del servidor y entra.
- **Una página para cada servidor (1.4.1):** la descripción completa y el MOTD, todos los detalles, su pack de cliente, enlaces y un cuadro para pedir la whitelist.
- **Pedir entrar en la whitelist (1.4.0):** **Pedir entrar** envía una solicitud firmada con tu cuenta de Minecraft. Muestra **Waiting for the host** (esperando al anfitrión), **On the whitelist** (en la whitelist) o **Ask again** (volver a pedir), y ResinCraft te avisa (y hace parpadear la barra de tareas) cuando el anfitrión responde (1.4.1).
- **Descargas manuales (1.0.1):** los archivos de CurseForge cuyos autores bloquean a los launchers se recogen de tu carpeta de descargas o de otras **Carpetas vigiladas** (1.0.5, Ajustes → Descargas).
- **Listas (0.4.0):** exporta los mods, paquetes de recursos o shaders como lista, e instala una lista en otra instancia.

## Amigos, chat y llamadas

- **Amigos y chat (2.1.0):** añade amigos, chatea uno a uno o en chats de grupo con códigos de invitación, con estados, perfiles y apodos. Envía imágenes, archivos de hasta 100 GB y mensajes de voz, con formato y mensajes fijados. Notificaciones de Windows para los mensajes nuevos. Todo está en un solo **Buzón** junto con tu correo.
- **Enviar al chat (2.1.0):** comparte una instancia, mods, packs, capturas o archivos en un chat. Desde la 2.2.0, elige exactamente qué mods, packs, shaders o mundos envías, y los enlaces a mods en el chat se convierten en tarjetas con **Añadir todo a una instancia**.
- **Llamadas de voz (2.1.1):** llama a un amigo o a un grupo, con cámaras y **Go Live** para compartir tu pantalla, elegida en la propia ventana del launcher. Un tono de llamada, un aviso de mensaje y **Rechazar** (2.2.0).
- **Página de amigos (2.1.1):** chats fijados, imágenes de grupo y arrastrar archivos a un chat.
- **Mira a qué juegan tus amigos (2.1.2):** su último juego y, desde la 2.2.0, a qué juegan ahora mismo, en directo: la instancia, las versiones, el servidor o un jugador, y cuánto tiempo. En Ajustes hay un interruptor **Mostrar el servidor en el que estoy**.
- **Únete a un amigo sin código (2.2.0):** mientras un amigo deja que sus amigos se unan, aparece **Unirse** junto al juego al que juega, en Unión rápida, en el chat y en su tarjeta de perfil. Las invitaciones a mundos y los enlaces a servidores en el chat se convierten en tarjetas con **Unirse**.
- **Preparar y unirse (2.2.0):** compara tus mods con el mundo de un amigo y consigue una copia lista de tu instancia con un clic. Los mods solo de cliente se quedan. Un mod que no está en ningún sitio puede venir del PC de tu amigo, tras un análisis.
- **Enlaces de invitación (2.2.0):** **Copiar enlace** da una página que abre ResinCraft, o que ofrece la descarga a quien no lo tiene.
- **Instancias compartidas (2.2.0):** comparte una instancia con amigos, con roles (propietario, editor, espectador, moderador o uno propio). Los cambios llegan a todos en segundos. Enlaces para compartir con una tarjeta **Unirse** en el chat y una página en el navegador, una página para tu servidor compartido con noticias y una lista pública de instancias, informes de error que llegan al propietario, y archivos bloqueados.
- **Sonidos del launcher (2.2.0):** desactiva cada sonido o usa tu propio archivo.

## Streaming y clips

- **Chat y alertas para streamers (2.2.0):** el chat de Twitch, YouTube y TikTok LIVE (beta) sobre el juego, con alertas de follows, suscripciones, regalos, raids y más, y una página para OBS. **Mostrar en el directo** decide si OBS ve el chat o solo lo ves tú. El chat de Twitch funciona solo con el nombre del canal; **Iniciar sesión con Twitch** añade puntos del canal, hype trains, encuestas, predicciones, donaciones benéficas y shoutouts. Cada tipo de alerta tiene su propio interruptor, por plataforma.
- **Tus propias extensiones (2.2.0):** los eventos del directo llegan a tus propios programas, que también pueden ejecutar comandos en el juego si lo permites (desactivado por defecto). Resin Stream Actions y las extensiones de ejemplo muestran cómo.
- **Clips, beta (2.2.0):** una tecla rápida (F8) guarda los últimos 15 a 120 segundos de tu partida como MP4, solo con el sonido del juego. Los clips pueden guardarse solos con bajas, muertes y progresos. La página **Clips** los reproduce, recorta y renombra. Windows.

## Alojar servidores

- **Tipos de servidor (0.1.0):** Vanilla, Paper, Purpur, Folia, Spigot, Fabric, Quilt, Forge y NeoForge; Leaf, Arclight (mods y plugins juntos) y Bedrock Dedicated Server desde 0.3.1. Pufferfish, CraftBukkit, Sponge, Mohist, Glowstone, Cuberite y proxies desde 1.5.0, cada uno arrancado con los flags adecuados.
- **Desde un modpack o una instancia (0.1.0):** crea un servidor desde Modrinth, CurseForge (con el server pack oficial si existe) o FTB, o desde una de tus instancias.
- **Compartir con amigos:**
  - ResinCraft Relay (`<name>.rscraft.resincore.tech`, 0.3.0)
  - **Automatic** (automático) para los servidores nuevos (1.3.2): primero tu router, luego ResinCraft Relay, luego playit.gg
  - tu router (UPnP, 0.2.0)
  - playit.gg (0.2.0)
  - tu propio dominio, con DNS de Cloudflare automático (0.2.0), verificado con un registro TXT (**Verificación pendiente**, **Verificado**, 1.3.1)
  - bore (0.2.0)
- **Gestión (0.1.0):** consola, editor de propiedades, gestor de plugins y mods con actualizaciones (0.3.0), whitelist, ops y baneos, icono del servidor (1.2.5), copias de seguridad. Instala mods en tus servidores directamente desde Descubrir (2.1.1), y plugins desde ResinCraft (2.2.0).
- **Control remoto (1.3.0):** maneja tus servidores desde cualquier navegador o desde el móvil con la consola web en `console.rscraft.resincore.tech`, con la misma cuenta de Minecraft, mientras ResinCraft está abierto o en la bandeja del sistema (Ajustes → Control remoto). Puede hacer todo lo que hace el gestor de servidores. El gestor de archivos, los ajustes de Java y los plugins desde cualquier enlace necesitan un segundo interruptor, **Permitir control total**. Un botón **Consola web** en la página Servers (1.3.1).
- **Los jugadores de Bedrock pueden entrar (0.3.1)** a servidores Java (Geyser + Floodgate).
- **Los jugadores deben usar mi pack (2.2.0):** mantiene a los jugadores en el pack de cliente de tu servidor: al entrar, primero se instala o actualiza la instancia del pack, y la lista de servidores lo indica.
- **Jugadores de RV (2.2.0):** un interruptor **Jugadores de RV**, también en el creador de servidores: los servidores con mods reciben Resin VR o Vivecraft, y los de plugins, Vivecraft Spigot Extension.
- **Solicitudes de whitelist (1.2.7):** los jugadores piden entrar y tú los aceptas o rechazas en la pestaña Players.
  - **Página web:** en la propia dirección de tu servidor o en tu dominio verificado (1.3.2, con ResinCraft Relay).
  - **Tu propio bot de Discord:** los jugadores escriben `/whitelist`.
  - **La lista de servidores (1.4.0):** los jugadores con ResinCraft lo piden desde Descubrir → Servidores.
  - **Tu respuesta:** Accept (aceptar) los añade a la whitelist; el bot se lo dice por mensaje directo.
  - **Protección:** los jugadores baneados se rechazan; **Reject and block** (rechazar y bloquear) evita que alguien vuelva a pedirlo, con una lista **Blocked** (bloqueados) y **Unblock** (desbloquear) para cada jugador (1.4.1).
- **Pon tu servidor en la lista (1.4.0):** Settings → **Lista de servidores** lo pone en Descubrir → Servidores con una descripción, etiquetas, región e idioma. Los servidores que tienes en otro sitio se pueden añadir con **Enviar un servidor**.
- **Packs de cliente (1.4.0):** publica lo que necesitan los jugadores para entrar. Desde 1.4.1: el modpack del servidor (instalado desde su propio sitio), cada mod adicional desde Modrinth o CurseForge, y tus propios archivos directamente desde tu PC; también paquetes de recursos y shaders; también para servidores de plugins y vanilla.
- **Deja que tus amigos ayuden (1.4.1):** Ajustes → Control remoto → **People who can use your servers** (personas que pueden usar tus servidores): da a una cuenta de Minecraft acceso de **Viewer** (observador), **Operator** (operador) o **Manager** (gestor), a todos tus servidores o a los que elijas. Los archivos, los ajustes de Java y crear o borrar servidores siguen siendo cosa tuya.
- **Tus otros PC (1.4.1):** el menú de PC de la pestaña Servers abre los servidores de tus otros PC que tienen el control remoto activado: iniciar, detener, gestionar jugadores, plugins y ajustes, y crear o importar servidores allí.
- **¿Sin server pack oficial? (1.2.11):** ResinCraft monta el servidor a partir de la lista de mods del propio pack, te lo dice al crear el servidor y muestra la insignia **Built by ResinCraft** (creado por ResinCraft).
- **Mods solo de cliente, desactivados solo si fallan (1.2.8):** los mods de cliente se quedan en el servidor mientras arranque bien. Si un arranque falla porque un mod intentó usar el cliente del juego, ese mod se desactiva (`.jar.disabled`) y el servidor vuelve a arrancar solo. Si otro mod lo necesita, se queda activado.
- **Archivos que descargas tú (1.2.9):** los archivos cuyos autores solo permiten descargarlos desde su web aparecen en la pestaña **Console** (consola) del servidor. Antes de cada arranque, ResinCraft los busca en tu carpeta de descargas y en tus instancias del mismo pack, y los pone en su sitio.
- **Memoria según el tamaño del pack (1.2.9):** un servidor nuevo con mods recibe 6 GB a partir de 80 mods y 8 GB a partir de 150 (como mucho la mitad de la RAM de tu PC).
- **Actualizaciones más rápidas (1.4.1):** **Actualizar todo** descarga hasta cuatro plugins o mods a la vez y los instala juntos, o los deja en cola para el siguiente reinicio si el servidor está en marcha.
- **Multinúcleo para servidores (1.5.0):** el mismo **Configurar** que en las instancias. Los servidores Paper pueden pasarse a Folia si quieres: antes se hace una copia de seguridad del mundo, y **Volver** regresa al software anterior.
- **Anti-cheat (1.4.0):** un solo interruptor instala el anticheat Grim en los servidores de plugins.
- **Anti-xray (1.3.0):** los servidores Paper, Purpur, Folia y Leaf pueden ocultar los minerales a los mods y paquetes de texturas de rayos X (Settings → Anti-xray).
- **En línea ahora (1.2.7):** los jugadores de tu servidor, comprobados en directo cada pocos segundos.
- **Reiniciar y menú de más opciones (1.2.7):** Reiniciar junto a Stop; un menú con copiar dirección, abrir carpeta, hacer copia de seguridad, ajustes y eliminar.
- **Regenerar mundo (1.4.0):** vuelve a empezar un servidor con un mundo nuevo; el antiguo va a la Papelera de reciclaje.
- **Reinstalar (1.3.0):** vuelve a instalar el software de un servidor, o devuelve los archivos de su modpack. El mundo y los ajustes se quedan.
- **Borrar y crear al instante (1.3.0):** un servidor borrado desaparece en el acto; un servidor que se está creando aparece en la lista enseguida, con su progreso.
- **Flags de Java (0.2.0):** los flags optimizados de ResinCraft o los del propio modpack (`user_jvm_args.txt`, scripts de inicio, 1.2.7).
- **ResinCraft Panel (Panel 1.0.0):** ejecuta y gestiona servidores en una máquina Linux, con su propia instalación.

## Servidores de FreeMcHosting (beta)

Servidores de Minecraft gratuitos que siguen en línea mientras tu PC está apagado. Actívalos en **Ajustes → FreeMcHosting** y luego vincula tu cuenta de FreeMcHosting en la página Servers.

- **Una sola lista de servidores (2.2.0):** los servidores de FreeMcHosting están junto a los de tu PC. **Nuevo servidor** pregunta dónde va a funcionar, y cada servidor tiene su propia página.
- **Vincular a través de ResinCraft (2.2.0):** vincula tu cuenta una vez en el navegador; la página te devuelve a ResinCraft. Crea una cuenta, consulta tu saldo exacto de créditos y gana créditos.
- **Gestiónalos (2.2.0):** iniciar, detener, reiniciar y forzar el cierre; la consola con el registro y los comandos del servidor; propiedades, archivos, jugadores y la EULA, todo en el launcher.
- **Mods y plugins (2.2.0):** instálalos desde el mismo navegador que los servidores de tu PC, y quítalos de nuevo. Elige el software y la versión cuando FreeMcHosting no indica cuál usa un servidor.
- **Una dirección de ResinCraft (2.2.0):** los jugadores entran en `<name>.rscraft.resincore.tech` y llegan directamente a tu servidor de FreeMcHosting.

## ResinCraft Relay: Tienda y nombres

- **Tienda (1.5.0):** una página **Tienda** en la barra lateral vende complementos y packs del relay, cada uno para una cuenta de Microsoft. Pon varios en el **Carrito** y paga todo junto. El pago anual cuesta lo mismo que 10 meses.
- **Formas de pago (1.5.0):** una vez con tarjeta o PromptPay (la opción por defecto, renovada con **Renovar**), renovación automática con tarjeta (una suscripción hasta que la canceles), o un angpao de TrueMoney para 1 persona. Los datos de la tarjeta van directamente a Stripe.
- **Resin Credit (2.1.0):** un monedero para la Tienda. Envía crédito o artículos de la Tienda a un amigo como regalo, por su nombre, y consulta tu historial de la Tienda.
- **Códigos promocionales y de regalo (1.5.0):** los códigos promocionales descuentan dinero; los códigos de regalo añaden una compra a una cuenta. Cambia, cancela o renueva desde la misma página.
- **Prioridad de servidores (1.5.0):** cuando termina un complemento, todo sigue funcionando durante 3 días. Después, los nombres que están arriba en tu lista **Prioridad de servidores** (en la pestaña **Servers**, una por cuenta) conservan ResinCraft Relay; el resto se pausa, sin borrarse, hasta que renueves.
- **Nombres del relay (1.5.0):** consulta todos los nombres del relay reservados con tus cuentas y pide más. **Ir a** abre el servidor que usa un nombre, incluso en otro de tus PC. Al borrar un servidor se libera su nombre.
- **Buzón (2.1.0):** noticias y correo de ResinCraft, tickets de **ResinCraft Support** y sorteos en los que puedes participar (2.2.0). **ResinCraft Status** muestra si todo funciona.

## Instancias

- **Duplicar (0.1.0), exportar** (Modrinth `.mrpack` o CurseForge `.zip`, 1.0.5; ResinCraft `.resinpack`, 2.2.0) y **convertirla en tu propio modpack (1.1.0)**.
- **Copiar de otra instancia (1.2.5):** mundos, shaders, paquetes de recursos y ajustes del juego; los mods y sus ajustes (carpeta config) desde 1.2.6.
- **Organiza:** grupos (0.2.0), tu propio orden (0.3.1, arrastra para ordenar), iconos y banners (0.3.0), y colores (0.1.0). Las instancias llevan el logo de su cargador (2.0.0).
- **Bibliotecas de juegos (2.2.0):** guarda instancias en carpetas de otros discos, como en Steam: Ajustes → Almacenamiento, un selector **Instalar en** y la opción de mover instancias entre ellas. Un disco que no está conectado aparece como **Disco no conectado**.
- **Seleccionar varias (1.1.0):** mueve, borra, duplica o actualiza muchas instancias a la vez.
- **Pestañas (0.1.0):** Contenido, Mundos, Servidores, Capturas, Notas, Archivos (gestor y editor de archivos integrado, 0.2.0), Registros y Ajustes.
- **Interruptores instantáneos (1.2.7):** activar o desactivar un mod es instantáneo; el cambio de nombre se hace en segundo plano.
- **Borrar y crear al instante (1.3.0):** una instancia borrada desaparece en el acto y va a la Papelera de reciclaje en segundo plano. Un modpack que se está instalando aparece en la Biblioteca enseguida, con su progreso en la tarjeta.
- **Comandos y entorno (1.2.0):** comandos que se ejecutan antes de iniciar y después de cerrar el juego, y variables de entorno.

## Cuentas y seguridad

- **Inicio de sesión con Microsoft (0.1.0)**, con los tokens guardados cifrados. **Perfiles sin conexión (0.1.0)** para un jugador y LAN. **Perfiles de Bedrock (1.0.0)** para cuentas de Microsoft sin Java Edition.
- **Resin Accounts (2.2.0):** para jugadores sin Minecraft. Elige cualquier nombre libre, juega sin conexión como con un perfil sin conexión e inicia sesión con tu correo y la verificación en dos pasos.
- **Aspectos, capas y cambio de nombre (0.1.0).** Una biblioteca de aspectos, aspectos a partir de un nombre de jugador y búsqueda en línea (1.0.3); un visor de aspectos en 3D (1.1.0).
- **Tus propias capas (2.2.0):** diseña una capa en el diseñador de capas o a partir de una imagen (también en HD), póntela y muéstrala en tus élitros. Con **Resin Cosmetics**, los demás jugadores la ven en el juego (Fabric, Quilt, Forge y NeoForge, de 1.8.9 a 26.4). Las capas se pueden denunciar.
- **Protección contra mods con virus (2.1.2):** después de instalar un modpack, un mod o un archivo desde un enlace, sus mods (y las bibliotecas que llevan dentro) se analizan en segundo plano. También se comprueba cada arranque: una instancia con malware no se inicia. Ajustes → Protección analiza todas las instancias, comprueba si este PC tiene fractureiser y muestra los archivos en cuarentena. Desde la 2.2.0 el análisis da menos falsas alarmas y es más rápido. Lee los mods y no es un antivirus completo, así que mantén activada la Seguridad de Windows.
- **Modo seguro (2.2.0):** ejecuta los juegos en un sandbox, con un análisis de mods más a fondo antes (experimental, desactivado por defecto, Windows).
- **Sin secretos dentro (2.2.0):** el launcher no guarda ninguna clave de CurseForge ni otros secretos; se quedan en ResinCraft Relay.

## Mandos y RV

- **Mandos (1.6.0):** usa el launcher con un mando. **Modo pantalla grande (2.0.0):** el launcher a pantalla completa, pensado para una tele, con soporte completo para mando y teclado en pantalla.
- **Resin Controller (2.1.2):** el mod de mandos propio de ResinCraft; **Jugar con mando** lo añade a una instancia. Desde la 2.2.0 no necesita bibliotecas adicionales, y los mandos conectados se detectan solos.
- **Juega en RV (2.2.0):** **Modo RV** en una instancia añade Resin VR, un mod de RV por instancia. Los mods que necesitan Vivecraft funcionan con él.

## Venir desde otro launcher

- **Importar (1.0.5):** instancias de Prism Launcher, MultiMC, la Modrinth App, la app de CurseForge, ATLauncher, GDLauncher y el Minecraft Launcher oficial, con sus mods, mundos, packs y ajustes, desde cualquier unidad (2.1.0). También se pueden importar servidores.
- **Pasar a otro PC (1.1.1):** Ajustes → Pasar a otro PC guarda todo en un solo archivo `.resincraft`; ábrelo en el PC nuevo.

## Bedrock Edition (Windows)

- **Página de Bedrock (0.3.1):** instala (1.0.0), actualiza y repara (1.2.0), abre y desinstala (1.2.3) Minecraft para Windows y Minecraft Preview (antes se hace una copia de seguridad de los mundos).

## La app

- **Windows (0.1.0), macOS** (Apple Silicon e Intel) **y Linux** (x64 y ARM64: AppImage, `.deb`, 1.2.0; `.tar.gz`, 1.2.4). Desde la 2.2.0: **Windows on ARM**, un **`.rpm`** para Fedora y openSUSE, y paquetes de Flatpak, AUR, COPR y winget.
- **Un aspecto nuevo (2.0.0):** una cabecera más limpia, un Inicio protagonizado por imágenes y tarjetas de instancia con la imagen primero, rediseñado de nuevo en la 2.2.0 con un estilo oscuro y plano, una cabecera como la de esta web y una bienvenida en el primer arranque. **Diseño clásico (2.1.0)** mantiene la barra lateral de la 1.6. Un ajuste de **tamaño de la interfaz** (2.1.0), y un menú de Ajustes que se desplaza por sí solo (2.2.0).
- **Temas:** Oscuro, Claro y Sistema (0.1.0); Obsidiana, Pizarra profunda, Cerezo, Nether y El End (1.3.0). **Crear tema (1.3.0):** tu propio tema, con **Ajuste fino** para cualquier color (selectores de color) y CSS para partes de la app (1.3.2). Nieve en diciembre y un tema navideño del 20 al 31 de diciembre (2.1.1).
- **Compartir temas (1.3.2):** **Exportar** un archivo `.rctheme`, con su imagen y su CSS; **Importar tema**, o haz doble clic en el archivo (1.4.0).
- **CSS propio (1.3.0):** tu propio CSS sobre cualquier tema, partiendo de los colores actuales, con una guía integrada de los colores, las partes de la app y ejemplos listos para usar.
- Y una sorpresa escondida (1.3.0). Prueba el código Konami.
- **16 idiomas (0.1.0):** English, Deutsch, Español, Français, Bahasa Indonesia, Italiano, 日本語, 한국어, Polski, Português (Brasil), Русский, ไทย, Türkçe, Tiếng Việt, 简体中文, 繁體中文.
- **Actualizaciones (0.3.0):** se buscan automáticamente. Un botón **Actualizar** en la barra de título (1.2.7). Actualizaciones estables o beta, y tu canal se mantiene (2.1.0). Desde la 2.2.0 una actualización termina aunque el launcher antiguo tarde en cerrarse.
  - **Cerrarlos y actualizar**, cuando hay juegos o servidores en marcha (1.2.7).
  - **Actualizar en silencio** en segundo plano (1.2.7).
- **Seguir en la bandeja del sistema (1.2.7):** al cerrar la ventana, los servidores, el bot de Discord, el control remoto y las descargas siguen funcionando. Activado por defecto desde la 2.2.0, con tus juegos recientes en el menú de la bandeja.
- **Instaladores para Windows:** el `.exe` (0.1.0), un `.msi` para instalaciones gestionadas (1.2.10) y **ResinCraft Setup (1.3.0)**: un instalador pequeño que siempre instala la versión más reciente, en un enlace que nunca cambia.
- **Gestor de almacenamiento (1.1.0):** guarda las instancias en otra unidad. **Mover instancias** allí, o **Usar sin mover** (1.4.1).
- **Reinstalar ResinCraft (1.3.0):** Ajustes → Actualizaciones vuelve a instalar la app sobre sí misma para repararla. Las instancias, cuentas y ajustes se quedan.
- **Restablecer ajustes** y **Desinstalar ResinCraft (1.4.0)** en Ajustes.
- **Más ligero y estable (1.5.0):** el launcher y los servidores usan menos RAM y los servidores arrancan más rápido. Las descargas continúan donde se cortó la conexión, y un archivo con una suma de verificación incorrecta se detiene tras 3 intentos. Desde la 2.0.0 el launcher usa unos 40 a 70 MB mientras está en primer plano.
- **Ventana HTTPS (1.5.0):** la ventana del launcher usa HTTPS, que es lo que necesitan los pagos con tarjeta. Los ajustes, los grupos y las actualizaciones ocultas se trasladan la primera vez que se inicia.
