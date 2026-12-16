# Resin Stream Actions

An extension for ResinCraft Launcher. Twitch, YouTube and TikTok events run Minecraft commands in the game you play
from ResinCraft, or in a server ResinCraft hosts, by your own rules.

## Set up

1. In ResinCraft, Settings → Streaming: turn on **Stream chat** and connect your platforms.
2. Under Extensions, turn on **Event feed for extensions** and **Let extensions run commands**, then **Copy address**.
3. Open Resin Stream Actions, paste the address and press **Connect**.
4. Start your game from ResinCraft (Fabric 1.20+, Forge 1.19+, NeoForge 1.21+ or 26.x) and open a world of your own
   (singleplayer, or one opened to LAN). Or pick a server ResinCraft hosts under **Where commands go**.
5. Add a rule, or a ready-made one, and press **Try**.

## Rules

A rule has a platform (or any), what happens (a gift, bits, a Super Chat, a sub, a raid, a chat word…), an optional
smallest amount (coins, bits, money, raiders, likes) and the commands it runs, one a line. Put the viewer's values in
with `{user}`, `{count}`, `{amount}`, `{text}` and `{platform}`; `@s` and `~` mean your player.

**Once for each one** runs a rule once per gift (at most 20 for one event). **Wait before running again** keeps a
rule from running more often than you want.

## Safety

- Only commands on **Allowed commands** run (also after `execute … run`).
- Never op, deop, stop, ban, kick, whitelist, reload, datapack or other server commands. ResinCraft refuses them too.
- At most **Commands a minute** run (ResinCraft allows 120 a minute from all extensions); the rest wait in a queue of
  **Queue size**, and the log says what was dropped.
- **Pause** stops everything and empties the queue.
- Viewer names and messages are cleaned before they go in a command.

## Build

From this folder, with Rust and the launcher's packages installed (`npm install` at the repository root):

```
node ../../node_modules/@tauri-apps/cli/tauri.js build
```

The installer lands in `src-tauri/target/release/bundle/nsis/` (or your `CARGO_TARGET_DIR`). `cargo test` in
`src-tauri` runs the rule tests and a full run against a stand-in feed.

Settings are kept in `%APPDATA%\ai.resincore.streamactions\settings.json`.
