// Strings for this area of the UI (see ../index.tsx for the format).
// Required mods added on their own (src-tauri/src/content/autodeps.rs, the modDeps event; components/ModDepsToasts.tsx).
export default {
  'moddeps.added': '{instance}: added {mods}, which other mods need',
  'moddeps.notFound': "{instance}: {who} needs {dep}, and it wasn't found for this Minecraft version and mod loader"
}
