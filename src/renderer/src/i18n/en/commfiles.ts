// Strings for this area of the UI (see ../index.tsx for the format).
// Discover → My projects: posting several files at once, each read for its version, Minecraft versions and loaders
// (components/CommunityProjects.tsx, components/McVersionPicker.tsx; the engine's content/fileinfo.rs).
export default {
  'engine.community.pickFiles': 'Choose the files to post',
  'community.files.pickMany': 'Choose files',
  'community.files.pickManyHint': 'One or more files, at most {max} each. Their version, Minecraft versions and loaders are read from the files.',
  'community.files.reading': 'Reading the file…',
  'community.files.remove': 'Remove this file',
  'community.files.note.plugin': "This looks like a server plugin (plugin.yml), not a mod. Players can't add it to an instance.",
  'community.files.note.noInfo': 'Nothing about versions was found in this file. Fill them in.',
  'community.files.note.anyVersion': 'The file says it runs on any Minecraft version. Pick the ones you tested.',
  'community.files.note.trimmed': 'It covers more than {max} Minecraft versions, so the newest {max} were picked.',
  'community.files.mcAdd': 'Add versions',
  'community.files.mcSearch': 'Search versions',
  'community.files.mcDone': 'Done',
  'community.files.mcClear': 'Clear',
  'community.files.mcLine': 'All {line}',
  'community.files.mcNone': 'None picked yet',
  'community.files.mcRemove': 'Remove {version}',
  'community.files.sendMany': { one: 'Post {count} file', other: 'Post {count} files' },
  'community.files.addedMany': { one: '{count} file added', other: '{count} files added' },
  'community.files.tooMany': 'At most {max} files at a time',
  'community.files.needs': 'Each file needs a version, Minecraft versions and loaders',
  'community.files.sameVersion': 'Files with the same version show together.'
}
