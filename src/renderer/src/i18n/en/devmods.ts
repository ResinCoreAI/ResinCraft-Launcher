// Strings for this area of the UI (see ../index.tsx for the format).
// Admin → Dev: our own mods' Dev builds on the relay, listed with Remove (components/admin/Dev.tsx; relay-server's
// devmods.rs).
export default {
  'servers.admin.dev.mods.title': 'Dev mods ({count})',
  'servers.admin.dev.mods.lead': "Our own mods' newest jars, uploaded with release-dev-mod.bat. Developers and launcher admins get each one as a version of that mod, even before it's on GitHub. A new version replaces the old one.",
  'servers.admin.dev.mods.none': 'No Dev mods yet.',
  'servers.admin.dev.mods.files': { one: "{count} file", other: "{count} files" },
  'servers.admin.dev.mods.partly': '{ready} of {count} files uploaded',
  'servers.admin.dev.mods.remove': 'Remove',
  'servers.admin.dev.mods.removeTitle': 'Remove the Dev mod',
  'servers.admin.dev.mods.removeConfirm': 'Remove the Dev build of {name} {version}? Players keep what they installed.',
  'servers.admin.dev.mods.removed': '{name} removed'
}
