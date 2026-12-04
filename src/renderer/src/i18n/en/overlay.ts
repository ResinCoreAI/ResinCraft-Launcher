// The in-game mod store over a running game (pages/Overlay.tsx, src-tauri/src/overlay.rs) and its hotkey setting.
export default {
  "overlay.title": "Mod store",
  "overlay.for": "Adding to {name}",
  "overlay.closeHint": "{key} or Esc: back to the game",
  "overlay.back": "Back to the game",
  "overlay.fullscreen": "Minecraft is in fullscreen, so Windows minimised it while the store is open. It comes back when you close the store. In windowed mode (F11 in the game) it stays visible behind the store.",
  "overlay.live": "Live mods is on: simple Fabric mods you add here start working in the game right away. Others need a restart, which the card in the corner does for you.",
  "overlay.restart": "Mods you add here start working when the game restarts. The card in the corner restarts it and takes you back to your world or server.",
  "overlay.turnOnLive": "Turn on live mods",
  "overlay.liveNext": "Live mods is on from the game's next start. Restart it once; after that, mods you add here load into the running game right away.",
  "overlay.restartNow": "Restart now",
  "overlay.noGame": "No game from the launcher is running.",
  "overlay.ended": "{name} has closed.",
  "overlay.setting": "In-game mod store",
  "overlay.setting.hint": "While a game runs, this key opens a store over it, like Steam's overlay: search for mods and add them to the instance you're playing. Press it again or Esc to go back. Works best with the game in windowed mode.",
  "overlay.setting.press": "Press keys…",
  "overlay.setting.change": "Change the key",
  "overlay.setting.invalid": "Use Ctrl or Alt with a key, or a function key (F1 to F24) on its own."
} as const
