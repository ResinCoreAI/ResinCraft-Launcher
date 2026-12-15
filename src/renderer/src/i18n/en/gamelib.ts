// Game libraries: more folders for instances on other drives, like Steam's library folders
// (components/GameLibraries.tsx; the engine's gamelib.* strings are in engine.ts).
export default {
  'gamelib.title': 'Game libraries',
  'gamelib.lead':
    "Keep instances on more than one drive. Each library holds whole instances (worlds, mods, configs); Minecraft's shared files stay in the main library. You pick a library when you add an instance.",
  'gamelib.main': 'Main library',
  'gamelib.onDrive': '{label} ({drive})',
  'gamelib.onDriveNoLabel': 'Drive {drive}',
  'gamelib.number': '#{n}',
  'gamelib.default': 'Default',
  'gamelib.notConnected': 'Disk not connected',
  'gamelib.missingHint': {
    one: "{count} instance is on this disk. Plug it in to play it; it comes back as it was.",
    other: '{count} instances are on this disk. Plug it in to play them; they come back as they were.'
  },
  'gamelib.space': '{free} free of {total}',
  'gamelib.instances': { one: '{count} instance', other: '{count} instances' },
  'gamelib.uses': 'instances use {size}',
  'gamelib.free': '{free} free',
  'gamelib.makeDefault': 'Make default',
  'gamelib.defaultSet': 'New instances go to {name} from now on',
  'gamelib.add': 'Add a library…',
  'gamelib.addHint': 'Add a folder on another drive to keep more instances there.',
  'gamelib.added': '{path} is now a game library',
  'gamelib.addTitle': 'Add a game library',
  'gamelib.addSubtitle': 'Pick a drive, or any folder. Instances you put there are kept in its "instances" folder.',
  'gamelib.addConfirm': 'Add library',
  'gamelib.addOk': 'Good to use: {free} free there.',
  'gamelib.existing': {
    one: 'It already has {count} ResinCraft instance: it shows up in your library once added.',
    other: 'It already has {count} ResinCraft instances: they show up in your library once added.'
  },
  'gamelib.noOtherDrives': 'Every drive has a library already. Type a folder to add another one.',
  'gamelib.pickTitle': 'Pick a folder for a game library',
  'gamelib.remove': 'Remove library',
  'gamelib.removed': '{path} is no longer a game library',
  'gamelib.removeTitle': 'Remove {name}?',
  'gamelib.removeHint': "ResinCraft stops using {path} for instances. Nothing in the folder is deleted.",
  'gamelib.removeStuck': {
    one: 'It still has {count} instance. Move it to another library first (Instance → Settings → Move to another library), then remove this one.',
    other: 'It still has {count} instances. Move them to another library first (Instance → Settings → Move to another library), then remove this one.'
  },
  'gamelib.forget': 'Forget library',
  'gamelib.forgetHint': {
    one: "Its disk isn't connected, and it had {count} instance. Forgetting the library hides it here; its files stay on the disk in {path}, and adding that folder again later brings it back.",
    other: "Its disk isn't connected, and it had {count} instances. Forgetting the library hides them here; their files stay on the disk in {path}, and adding that folder again later brings them back."
  },
  'gamelib.installTo': 'Install to',
  'gamelib.tooSmall': 'This needs about {need}, but that drive has only {free} free.',
  'gamelib.choose.title': 'Where should it go?',
  'gamelib.choose.titleNamed': 'Where should {name} go?',
  'gamelib.choose.estimate': 'It takes about {size}.',
  'gamelib.choose.install': 'Install here',
  'gamelib.section': 'Game library',
  'gamelib.move.button': 'Move to another library…',
  'gamelib.move.closeFirst': 'Close the game to move it.',
  'gamelib.move.title': 'Move {name}',
  'gamelib.move.subtitle':
    'It is copied and checked first, then the old copy is removed. If you cancel, or something goes wrong, it stays where it is now.',
  'gamelib.move.confirm': 'Move',
  'gamelib.move.done': '{name} is now in {library}',
  'gamelib.card.diskMissing': 'Disk not connected',
  'gamelib.card.diskMissingToast': "{name} is on a disk that isn't connected ({path}). Plug it in to play."
}
