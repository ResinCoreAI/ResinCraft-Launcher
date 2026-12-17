# ResinCraft Launcher: features

A modern, friendly Minecraft launcher by **Puirkle**, for Windows, macOS and Linux. No telemetry, and no ResinCraft account needed.

> NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.

The version in brackets is the one each feature arrived in. The newest is 2.2.0. Features marked **beta** work, but how they work may still change.

## Playing

- **Play (0.1.0):** one click. **Play as** another account, or run the same instance twice with two accounts (1.0.5). Play starts sooner, since your sign-in is kept fresh in the background (2.1.0).
- **Instances (0.1.0):** separate installs per version or modpack, each with its own mods, worlds, Java, memory and JVM arguments.
- **Mod loaders (0.1.0):** Fabric, Quilt, Forge and NeoForge, with a loader version picker. Classic Forge for 1.7.10 to 1.12.2 (1.1.2), Forge back to Minecraft 1.2.5 and LiteLoader (1.2.0). OptiFine (1.0.1) and jar mods (1.2.0) too. **Legacy Fabric and Ornithe (2.2.0)** for 1.8.9 and other old versions.
- **Any Minecraft version (0.1.0):** every release and snapshot, back to the classic alphas.
- **Live mods, beta (2.2.0):** add, remove or update mods while the game runs, even inside an open world (Fabric, Quilt, NeoForge, and Forge 1.19 or newer). **Apply mods and rejoin (2.2.0):** for changes that need a restart, a card restarts the game straight back into the same server or world.
- **In-game mod store (2.2.0):** browse and add mods over the running game (Windows).
- **Mod settings in one place (2.2.0):** change your mods' settings on the instance page, or over the game, with switches and fields instead of config files. Changes say whether they apply now or after a restart.
- **Resin Boost (2.2.0):** one click adds a tested set of mods for speed, looks, extras, PvP or SkyBlock. Mods that don't fit your version or loader, or would clash with what you have, are left out.
- **Automatic memory (2.2.0):** each instance gets the memory its mods and your PC call for, with lighter settings on low-end PCs.
- **Crash fixer (1.2.7):** when Minecraft crashes, ResinCraft reads the crash report and logs. It tells you what went wrong in plain words and offers a one-click fix. Fixes: install a missing mod, turn off a mod that crashed, choose the right Java, give the game more memory. Since 2.2.0 it finds more causes, can undo its fixes, and can test your mods to find the one that crashes. A **crash screen** shows instead of a black window (2.1.0).
- **Play with friends by invite code (1.5.0):** open a world to LAN and ResinCraft gives you a code to share. Friends join from **Quick join** without a server or a mod. The connection is encrypted, and goes directly when your router allows it, otherwise through ResinCraft Relay. Offline players can be let in (Minecraft 26.1 or newer). Since 2.2.0 the encryption is post-quantum, and players who join an offline-mode world keep their skins.
- **Quick join (1.1.0):** your recent servers, and singleplayer worlds (1.2.3), one click to jump straight in.
- **My First World (2.1.0):** a first install comes with an instance ready to play.
- **Automatic world backups (1.4.0):** while a game or server runs, its worlds are backed up every 30 minutes, keeping the newest 3 per world (Settings → Auto backup).
- **Restore a backup (1.4.0):** put a world back from any backup, your own or automatic, or bring it back as a copy. The world it replaces goes to the Recycle Bin.
- **Sync game settings (2.1.0):** keep keybinds, video and sound settings the same across your instances, in groups you choose (2.1.1).
- **One-click multi-core (1.5.0):** **Multi-core performance → Set up** on an instance or a server installs the mods that fit its loader and Minecraft version, and skips anything that would clash. **Undo** sends them to the Recycle Bin.
- **ZGC (1.5.0):** fewer stutters, with Java 21 or newer and 4 GB of RAM or more. For every instance in Settings, or for one under **Java flags**.
- **RTX Remix (1.6.0):** path-traced lighting on Windows with an RTX graphics card, with 6 to 8 GB of memory for it set automatically (2.2.0).
- **Horizon (1.5.0):** Horizon instances and servers follow the newest nightly build or stay on one build. Native mods build once and share files with the base build, so a build takes seconds and a few hundred MB instead of gigabytes.
- **Java (0.1.0):** finds installed Javas and downloads Eclipse Temurin when none fits. Each game gets exactly the Java its version needs (1.6.1).
- **Tuned Java flags (1.2.7):** games start with ResinCraft's G1GC flags for smoother frames (Settings → Java, or per instance).
- **Change version and loader (1.2.7):** switch an instance's Minecraft version or mod loader from its Settings tab, as in Prism. The version chip on the instance page opens it.
- **Worlds (0.1.0):** rename a world, back it up, import a world from a zip. Play a world directly (1.2.0). **Move or copy a world to another instance (1.5.0).**
- **Reinstall (1.3.0):** download an instance's game files again, or put a modpack's own files back as the pack has them. From the instance's menu or **Settings → Repair**. Worlds stay.
- **Discord Rich Presence (1.2.3):** pack name, version, play time, singleplayer or server. Buttons for friends (1.2.6): **View modpack** and **Get ResinCraft**. Since 2.2.0 it shows the ResinCraft logo and the world's name, and counts as playing Minecraft.
- **RAM display (1.2.1):** how much memory the launcher, each game and each server use (optionally on Home).

## Content and Discover

- **Sites (0.1.0):** mods, modpacks, resource packs and shaders from Modrinth, CurseForge, FTB, ATLauncher, Technic and GitHub releases (0.3.1), filtered to the instance's version and loader. Paid plugins from BuiltByBit and other sites (1.6.0). Since 2.2.0 Discover shows each site's results as soon as it answers.
- **Smart installs (0.3.0):** pick any version, install several at once, required dependencies added automatically, the same mod from two sites caught. Since 2.2.0, ResinCraft picks the version that fits your loader and your other mods, brings required mods along, leaves out mods made for another loader, and offers a Fabric Loader update when a mod needs one. Tick several mods, packs or shaders and add them together.
- **Faster modpacks (2.2.0):** modpacks install and update faster.
- **Updates (0.1.0):** check for and apply updates (one or all); modpack updates and version switching (1.1.0). **Update all** downloads up to four at a time (1.4.1).
- **Maps (1.5.0):** Discover has a **Worlds** kind: download a map straight into an instance. Horizon's own mod registry is in Discover too.
- **More filters (2.1.0):** filter like on Modrinth and CurseForge, in a **More filters** panel.
- **Modpack pages (1.2.0)** with description, gallery, versions, changelogs, and **the mods the pack contains (1.2.5)**.
- **Post your own projects (2.1.0):** **Discover → My projects** publishes your mods, modpacks, resource packs and shaders on ResinCraft, where every player can find them. Upload several files at once, with versions and loaders read from each file (2.2.0). The **ResinCraft** tab lists ResinCraft's own mods (2.2.0).
- **Server plugins on ResinCraft (2.2.0):** post Paper, Spigot, Bukkit, Purpur, Folia, Velocity, BungeeCord and Waterfall plugins, with their version and platforms read from the plugin. Discover has a **Plugins** kind with a platform filter, and **Install** asks which of your servers gets it.
- **Find servers (1.4.0):** Discover → **Servers** lists servers hosted with ResinCraft and servers players added. Search and filter by category, region, language, modpack, Bedrock or offline-profile support; like and report. Each entry shows the full range of versions a server accepts (1.5.0).
- **Join in one click (1.4.0):** **Join** picks the instance that fits, or asks. **Install & join** makes an instance with exactly the server's mods and joins.
- **A page for each server (1.4.1):** the full description and MOTD, every detail, its client pack, links and a whitelist request box.
- **Ask to be whitelisted (1.4.0):** **Ask to join** sends a request signed with your Minecraft account. It shows **Waiting for the host**, **On the whitelist** or **Ask again**, and ResinCraft tells you (and flashes the taskbar) when the host answers (1.4.1).
- **Manual downloads (1.0.1):** CurseForge files whose authors block launchers are picked up from your Downloads folder or other **watch folders** (1.0.5, Settings → Downloads).
- **Lists (0.4.0):** export the mods, resource packs or shaders as a list, and install a list into another instance.

## Friends, chat and calls

- **Friends and chat (2.1.0):** add friends, chat one to one or in group chats with invite codes, with statuses, profiles and nicknames. Send pictures, files up to 100 GB and voice messages, with formatting and pinned messages. Windows notifications for new messages. Everything is in one **Inbox** with your mail.
- **Send to chat (2.1.0):** share an instance, mods, packs, screenshots or files in a chat. Since 2.2.0, pick exactly which mods, packs, shaders or worlds to send, and mod links in chat become cards with **Add all to an instance**.
- **Voice calls (2.1.1):** call a friend or a group, with cameras and **Go Live** to share your screen, picked in the launcher's own window. A ringtone, a message chime and **Decline** (2.2.0).
- **Friends page (2.1.1):** pinned chats, group pictures, and dragging files onto a chat.
- **See what your friends play (2.1.2):** their latest game, and since 2.2.0 what they play right now, live: the instance, the versions, the server or singleplayer, and how long. Settings has a **Show the server I'm on** switch.
- **Join a friend without a code (2.2.0):** while a friend lets friends join, **Join** sits next to the game they play, in Quick join, the chat and their profile card. World invites and server links in chat become cards with **Join**.
- **Prepare and join (2.2.0):** compare your mods with a friend's world and get a ready copy of your instance in one click. Client-only mods stay. A mod no site has can come from your friend's PC, after a scan.
- **Invite links (2.2.0):** **Copy link** gives a page that opens ResinCraft, or offers the download to someone who doesn't have it.
- **Shared instances (2.2.0):** share an instance with friends, with roles (owner, editor, viewer, moderator or your own). Changes reach everyone within seconds. Share links with a **Join** card in chat and a page in the browser, a page for your shared server with news and a public instance list, crash reports that reach the owner, and locked files.
- **Launcher sounds (2.2.0):** turn each sound off, or use your own file.

## Streaming and clips

- **Streamer chat and alerts (2.2.0):** Twitch, YouTube and TikTok LIVE (beta) chat over the game, with alerts for follows, subscriptions, gifts, raids and more, and a page for OBS. **Show on stream** decides whether OBS sees the chat or only you do. Twitch chat works with just the channel name; **Sign in with Twitch** adds channel points, hype trains, polls, predictions, charity and shoutouts. Each kind of alert has its own switch, per platform.
- **Your own extensions (2.2.0):** stream events go to your own programs, which may also run commands in the game if you allow it (off by default). Resin Stream Actions and sample extensions show how.
- **Clips, beta (2.2.0):** a hotkey (F8) saves the last 15 to 120 seconds of your game as an MP4, with only the game's sound. Clips can save themselves on kills, deaths and advancements. The **Clips** page plays, trims and renames them. Windows.

## Hosting servers

- **Server types (0.1.0):** Vanilla, Paper, Purpur, Folia, Spigot, Fabric, Quilt, Forge and NeoForge; Leaf, Arclight (mods and plugins together) and Bedrock Dedicated Server since 0.3.1. Pufferfish, CraftBukkit, Sponge, Mohist, Glowstone, Cuberite and proxies since 1.5.0, each started with the right flags for it.
- **From a modpack or an instance (0.1.0):** create a server from Modrinth, CurseForge (official server pack when there is one) or FTB, or from one of your instances.
- **Sharing with friends:**
  - ResinCraft Relay (`<name>.rscraft.resincore.tech`, 0.3.0)
  - **Automatic** for new servers (1.3.2): your router first, then ResinCraft Relay, then playit.gg
  - your router (UPnP, 0.2.0)
  - playit.gg (0.2.0)
  - your own domain, with Cloudflare DNS automation (0.2.0), verified with a TXT record (**Pending verification**, **Verified**, 1.3.1)
  - bore (0.2.0)
- **Manage (0.1.0):** console, properties editor, plugin and mod manager with updates (0.3.0), whitelist, ops and bans, server icon (1.2.5), backups. Install mods onto your servers straight from Discover (2.1.1), and plugins from ResinCraft (2.2.0).
- **Remote control (1.3.0):** run your servers from any browser or your phone with the web console at `console.rscraft.resincore.tech`, signed in with the same Minecraft account, while ResinCraft is open or in the system tray (Settings → Remote control). It can do everything the server manager does. The file manager, Java settings and plugins from any link need a second switch, **Allow full control**. A **Web console** button on the Servers page (1.3.1).
- **Bedrock players can join (0.3.1)** Java servers (Geyser + Floodgate).
- **Players must use my pack (2.2.0):** keeps players on your server's client pack: joining installs or updates the pack's instance first, and the server list says so.
- **VR players (2.2.0):** a **VR players** switch, also in the server creator: mod servers get Resin VR or Vivecraft, plugin servers the Vivecraft Spigot Extension.
- **Whitelist requests (1.2.7):** players ask to join, and you accept or reject them in the Players tab.
  - **Web page:** at your server's own address or your verified domain (1.3.2, with ResinCraft Relay).
  - **Your own Discord bot:** players type `/whitelist`.
  - **The server list (1.4.0):** players with ResinCraft ask from Discover → Servers.
  - **Your answer:** Accept puts them on the whitelist; the bot tells them in a direct message.
  - **Protection:** banned players are refused; **Reject and block** stops someone from asking again, with a **Blocked** list and **Unblock** per player (1.4.1).
- **List your server (1.4.0):** Settings → **Server list** puts it in Discover → Servers with a description, tags, region and language. Servers you run elsewhere can be added with **Submit a server**.
- **Client packs (1.4.0):** publish what players need to join. Since 1.4.1: the server's modpack (installed from its own site), each other mod from Modrinth or CurseForge, and your own files straight from your PC; resource packs and shaders along; plugin and vanilla servers too.
- **Let friends help (1.4.1):** Settings → Remote control → **People who can use your servers**: give a Minecraft account **Viewer**, **Operator** or **Manager** access, to all your servers or the ones you pick. Files, Java settings, and making or deleting servers stay yours.
- **Your other PCs (1.4.1):** the Servers tab's PC menu opens the servers on your other PCs with remote control on: start, stop, manage players, plugins and settings, and make or import servers there.
- **No official server pack? (1.2.11):** ResinCraft builds the server from the pack's own mod list, says so when the server is made, and shows a **Built by ResinCraft** badge.
- **Client-only mods turned off only when they crash (1.2.8):** client mods stay on the server as long as it starts fine. If a start crashes because a mod reached for the game client, that mod is turned off (`.jar.disabled`) and the server starts again by itself. A mod another mod needs stays on.
- **Files to download yourself (1.2.9):** files whose authors only allow downloads from their website are listed on the server's **Console** tab. Before each start, ResinCraft looks for them in your Downloads folder and in your instances of the same pack, and puts them in place.
- **Memory by pack size (1.2.9):** a new modded server gets 6 GB from 80 mods and 8 GB from 150 (at most half your PC's RAM).
- **Faster updates (1.4.1):** **Update all** downloads up to four plugins or mods at a time and puts them in together, or queues them for the next restart while the server runs.
- **Multi-core for servers (1.5.0):** the same **Set up** as instances. Paper servers can optionally move to Folia: the world is backed up first, and **Go back** returns to the old software.
- **Anti-cheat (1.4.0):** one switch installs the Grim anti-cheat on plugin servers.
- **Anti-xray (1.3.0):** Paper, Purpur, Folia and Leaf servers can hide ores from x-ray mods and texture packs (Settings → Anti-xray).
- **Online now (1.2.7):** the players on your server, checked live every few seconds.
- **Restart and more menu (1.2.7):** Restart next to Stop; a menu with copy address, open folder, back up, settings and delete.
- **Regenerate world (1.4.0):** start a server over with a new world; the old one goes to the Recycle Bin.
- **Reinstall (1.3.0):** install a server's software again, or put its modpack files back. The world and settings stay.
- **Instant delete and create (1.3.0):** a deleted server disappears at once; a server being made shows on the list straight away with its progress.
- **Java flags (0.2.0):** ResinCraft's tuned flags, or the modpack's own (`user_jvm_args.txt`, start scripts, 1.2.7).
- **ResinCraft Panel (Panel 1.0.0):** run and manage servers on a Linux machine, with its own install.

## FreeMcHosting servers (beta)

Free Minecraft servers that stay online while your PC is off. Turn them on in **Settings → FreeMcHosting**, then link your FreeMcHosting account on the Servers page.

- **One Servers list (2.2.0):** FreeMcHosting servers sit next to the ones on your PC. **New server** asks where it will run, and each server has its own page.
- **Link through ResinCraft (2.2.0):** link your account once in the browser; the page brings you back to ResinCraft. Make an account, see your exact credit balance, and earn credits.
- **Run them (2.2.0):** start, stop, restart and kill; the console with the server's log and commands; properties, files, players and the EULA, all in the launcher.
- **Mods and plugins (2.2.0):** install them from the same browser as servers on your PC, and remove them again. Pick the software and version when FreeMcHosting doesn't say which one a server runs.
- **A ResinCraft address (2.2.0):** players join `<name>.rscraft.resincore.tech` and go straight to your FreeMcHosting server.

## ResinCraft Relay: Store and names

- **Store (1.5.0):** a **Store** page in the sidebar sells relay add-ons and packs, each for one Microsoft account. Put several in the **Cart** and pay together. Yearly costs the same as 10 months.
- **Ways to pay (1.5.0):** once by card or PromptPay (the default, renewed with **Renew**), renew automatically by card (a subscription until you cancel), or a TrueMoney angpao for 1 person. Card details go straight to Stripe.
- **Resin Credit (2.1.0):** a wallet for the Store. Send credit or Store items to a friend as a gift, by name, and see your Store history.
- **Promo and gift codes (1.5.0):** promo codes take money off; gift codes add a purchase to an account. Change, cancel or renew from the same page.
- **Server priority (1.5.0):** when an add-on ends, everything keeps working for 3 days. After that the names at the top of your **Server priority** list (on the **Servers** tab, one per account) keep ResinCraft Relay; the rest are paused, not deleted, until you renew.
- **Relay names (1.5.0):** see every relay name reserved with your accounts and ask for more. **Go to** opens the server that uses a name, even on another PC of yours. Deleting a server releases its name.
- **Inbox (2.1.0):** news and mail from ResinCraft, **ResinCraft Support** tickets, and giveaways you can join (2.2.0). **ResinCraft Status** shows whether everything is up.

## Instances

- **Duplicate (0.1.0), export** (Modrinth `.mrpack` or CurseForge `.zip`, 1.0.5; ResinCraft `.resinpack`, 2.2.0) and **make it your own modpack (1.1.0)**.
- **Copy from another instance (1.2.5):** worlds, shader packs, resource packs and game settings; mods and their settings (config folder) since 1.2.6.
- **Organise:** groups (0.2.0), your own order (0.3.1, drag to arrange), icons and banners (0.3.0), and colours (0.1.0). Instances wear their loader's logo (2.0.0).
- **Game libraries (2.2.0):** keep instances in folders on other disks, like Steam: Settings → Storage, an **Install to** picker, and moving instances between them. A disk that isn't plugged in shows as **Disk not connected**.
- **Select several (1.1.0):** move, delete, duplicate or update many instances at once.
- **Tabs (0.1.0):** Content, Worlds, Servers, Screenshots, Notes, Files (built-in file manager and editor, 0.2.0), Logs and Settings.
- **Instant switches (1.2.7):** turning a mod on or off is instant; the rename happens in the background.
- **Instant delete and create (1.3.0):** a deleted instance disappears at once and goes to the Recycle Bin in the background. A modpack being installed shows in the Library straight away, with its progress on the card.
- **Commands and environment (1.2.0):** commands to run before launch and after the game closes, and environment variables.

## Accounts and safety

- **Microsoft sign-in (0.1.0)**, with tokens kept encrypted. **Offline profiles (0.1.0)** for singleplayer and LAN. **Bedrock profiles (1.0.0)** for Microsoft accounts without Java Edition.
- **Resin Accounts (2.2.0):** for players without Minecraft. Pick any free name, play offline like an offline profile, and sign in with your email and two-factor authentication.
- **Skins, capes and name change (0.1.0).** A skin library, skins from a player name and online search (1.0.3); a 3D skin viewer (1.1.0).
- **Your own capes (2.2.0):** design a cape in the cape designer or from a picture (HD too), wear it, and show it on your elytra. With **Resin Cosmetics**, players see it in the game (Fabric, Quilt, Forge and NeoForge, 1.8.9 to 26.4). Capes can be reported.
- **Protection from mods with viruses (2.1.2):** after you install a modpack, a mod or a file from a link, its mods (and the libraries inside them) are scanned in the background. Every launch is checked too: an instance with malware doesn't start. Settings → Protection scans every instance, checks this PC for fractureiser, and lists quarantined files. Since 2.2.0 the scan raises fewer false alarms and is faster. It reads mods and isn't a full antivirus, so keep Windows Security on.
- **Safety Mode (2.2.0):** run games in a sandbox, with a deeper mod scan first (experimental, off by default, Windows).
- **No secrets inside (2.2.0):** the launcher holds no CurseForge key or other secrets; they stay on ResinCraft Relay.

## Controllers and VR

- **Controllers (1.6.0):** use the launcher with a controller. **Big screen mode (2.0.0):** the launcher fullscreen, made for a TV, with full controller support and an on-screen keyboard.
- **Resin Controller (2.1.2):** ResinCraft's own controller mod; **Play with a controller** adds it to an instance. Since 2.2.0 it needs no extra libraries, and plugged-in controllers are found by themselves.
- **Play in VR (2.2.0):** **VR mode** on an instance adds Resin VR, one VR mod per instance. Mods that need Vivecraft play with it.

## Moving from another launcher

- **Import (1.0.5):** instances from Prism Launcher, MultiMC, the Modrinth App, the CurseForge app, ATLauncher, GDLauncher and the official Minecraft Launcher, with their mods, worlds, packs and settings, from every drive (2.1.0). Servers can be imported too.
- **Move to another PC (1.1.1):** Settings → Move to another PC saves everything to one `.resincraft` file; open it on the new PC.

## Bedrock Edition (Windows)

- **Bedrock page (0.3.1):** install (1.0.0), update and repair (1.2.0), launch and uninstall (1.2.3) Minecraft for Windows and Minecraft Preview (worlds are backed up first).

## The app

- **Windows (0.1.0), macOS** (Apple Silicon and Intel) **and Linux** (x64 and ARM64: AppImage, `.deb`, 1.2.0; `.tar.gz`, 1.2.4). Since 2.2.0: **Windows on ARM**, an **`.rpm`** for Fedora and openSUSE, and Flatpak, AUR, COPR and winget packages.
- **A new look (2.0.0):** a cleaner header, a picture-led Home and picture-first instance cards, redesigned again in 2.2.0 as a flat dark design with a header like this website's and a first-run welcome. **Classic layout (2.1.0)** keeps the 1.6 sidebar. An **interface size** setting (2.1.0), and a Settings menu that scrolls on its own (2.2.0).
- **Themes:** Dark, Light and System (0.1.0); Obsidian, Deepslate, Cherry, Nether and The End (1.3.0). **Create theme (1.3.0):** your own theme, with **Fine-tune** for any colour (colour pickers) and CSS for parts of the app (1.3.2). Snow in December and a Christmas theme from 20 to 31 December (2.1.1).
- **Share themes (1.3.2):** **Export** a `.rctheme` file, with its picture and CSS; **Import theme**, or double-click the file (1.4.0).
- **Custom CSS (1.3.0):** your own CSS over any theme, starting from the current colours, with a built-in guide to the colours, the parts of the app and ready-made examples.
- And a hidden surprise (1.3.0). Try the Konami code.
- **16 languages (0.1.0):** English, Deutsch, Español, Français, Bahasa Indonesia, Italiano, 日本語, 한국어, Polski, Português (Brasil), Русский, ไทย, Türkçe, Tiếng Việt, 简体中文, 繁體中文.
- **Updates (0.3.0):** checked automatically. An **Update** button in the title bar (1.2.7). Stable or Beta updates, and your channel stays put (2.1.0). Since 2.2.0 an update finishes even when the old launcher is slow to close.
  - **Close them and update**, when games or servers are running (1.2.7).
  - **Update silently** in the background (1.2.7).
- **Keep running in the system tray (1.2.7):** closing the window keeps servers, the Discord bot, remote control and downloads going. On by default since 2.2.0, with your recent games in the tray menu.
- **Windows installers:** the `.exe` (0.1.0), an `.msi` for managed installs (1.2.10), and **ResinCraft Setup (1.3.0)**: a small installer that always installs the newest version, at a link that never changes.
- **Storage manager (1.1.0):** keep instances on another drive. **Move instances** there, or **Use without moving** (1.4.1).
- **Reinstall ResinCraft (1.3.0):** Settings → Updates installs the app again over itself, to repair it. Instances, accounts and settings stay.
- **Reset settings** and **Uninstall ResinCraft (1.4.0)** in Settings.
- **Lighter and steadier (1.5.0):** the launcher and servers use less RAM and servers start faster. Downloads carry on where a dropped connection stopped, and a file with a wrong checksum stops after 3 tries. Since 2.0.0 the launcher uses about 40 to 70 MB while in front.
- **HTTPS window (1.5.0):** the launcher window uses HTTPS, which card payments need. Settings, groups and hidden updates are carried over the first time it starts.
