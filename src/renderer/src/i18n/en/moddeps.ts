// Strings for this area of the UI (see ../index.tsx for the format).
// Required mods added on their own (src-tauri/src/content/autodeps.rs, the modDeps event; components/ModDepsToasts.tsx),
// and versions picked to fit the loader and the other mods (src-tauri/src/content/fit.rs).
export default {
  'moddeps.added': '{instance}: added {mods}, which other mods need',
  'moddeps.notFound': "{instance}: {who} needs {dep}, and it wasn't found for this Minecraft version and mod loader",
  'moddeps.alsoUpdated': '{instance}: also updated {mod} {from} → {to} because {who} needs {range}',
  'moddeps.loader.title': 'A newer {loader} is needed',
  'moddeps.loader.body': 'ResinCraft can update {loader} to the newest version these mods accept, then install them. You can change the loader version later in the instance settings.',
  'moddeps.loader.update': 'Update {loader} and install',
  'moddeps.loader.done': '{instance}: {loader} updated to {version}',
  'moddeps.loader.failed': "Couldn't update {loader}: {error}"
}
