import type { Key } from './i18n'

/**
 * What the Settings page holds, for its own side list and for the quick search (components/QuickSearch.tsx),
 * which jumps straight to a section or to one setting in it. Kept apart from the page so the search can list
 * settings without loading the page.
 */

/** The sections, in page order; `id` is the section's element id on the page. */
export const SETTING_SECTIONS: { id: string; label: Key }[] = [
  { id: 'appearance', label: 'settings.nav.appearance' },
  { id: 'game', label: 'settings.nav.game' },
  { id: 'sync', label: 'gameSync.title' },
  { id: 'voice-chat', label: 'settings.voiceChat' },
  { id: 'sounds', label: 'sounds.title' },
  { id: 'streaming', label: 'stream.nav' },
  { id: 'clips', label: 'clips.nav' },
  { id: 'protection', label: 'safety.nav' },
  { id: 'java', label: 'settings.nav.java' },
  { id: 'commands', label: 'commands.nav' },
  { id: 'downloads', label: 'settings.nav.downloads' },
  { id: 'storage', label: 'storage.nav' },
  { id: 'native-mods', label: 'native.settings.title' },
  { id: 'autobackup', label: 'settings.autoBackup' },
  { id: 'backup', label: 'backup.nav' },
  { id: 'remote', label: 'settings.remote' },
  { id: 'mcp', label: 'settings.mcp' },
  { id: 'updates', label: 'updates.nav' },
  { id: 'resin-accounts', label: 'resinAcc.section' },
  { id: 'store-history', label: 'storeHistory.title' },
  { id: 'about', label: 'settings.nav.about' }
]

/**
 * One setting: its label exactly as its row shows it (the search finds the row on the page by that text), its
 * hint (searched too, so "RAM" or "tray" find the right switch), and the id of the section it is in. A new
 * setting needs a line here to be found.
 */
export const SETTINGS_INDEX: { label: Key; hint?: Key; section: string }[] = [
  { label: 'settings.theme', section: 'appearance' },
  { label: 'stream.enabled', hint: 'stream.enabledHint', section: 'streaming' },
  { label: 'stream.panel.enabled', hint: 'stream.panel.enabledHint', section: 'streaming' },
  { label: 'stream.panel.onStream', hint: 'stream.panel.onStreamHint', section: 'streaming' },
  { label: 'stream.obs.enabled', hint: 'stream.obs.enabledHint', section: 'streaming' },
  { label: 'clips.set.enabled', hint: 'clips.set.enabledHint', section: 'clips' },
  { label: 'clips.set.key', hint: 'clips.set.keyHint', section: 'clips' },
  { label: 'clips.set.length', hint: 'clips.set.lengthHint', section: 'clips' },
  { label: 'clips.set.auto', hint: 'clips.set.autoHint', section: 'clips' },
  { label: 'clips.set.folder', section: 'clips' },
  { label: 'scan.scanAll', hint: 'scan.scanAllHint', section: 'protection' },
  { label: 'scan.quarantineTitle', hint: 'scan.quarantineHint', section: 'protection' },
  { label: 'safety.sandbox', hint: 'safety.sandboxHint', section: 'protection' },
  { label: 'safety.autoScan', hint: 'safety.autoScanHint', section: 'protection' },
  { label: 'safety.folders', hint: 'safety.foldersHint', section: 'protection' },
  { label: 'safety.hideToken', hint: 'safety.hideTokenHint', section: 'protection' },
  { label: 'voice.mic', hint: 'voice.deviceHint', section: 'voice-chat' },
  { label: 'sounds.on', hint: 'sounds.onHint', section: 'sounds' },
  { label: 'sounds.volume', hint: 'sounds.volumeHint', section: 'sounds' },
  { label: 'voice.micTest', hint: 'voice.micTest.hint', section: 'voice-chat' },
  { label: 'voice.noise', hint: 'voice.noiseHint', section: 'voice-chat' },
  { label: 'voice.speaker', hint: 'voice.speakerHint', section: 'voice-chat' },
  { label: 'chat.settings.sound', hint: 'chat.settings.soundHint', section: 'voice-chat' },
  { label: 'chat.settings.popups', hint: 'chat.popups.hint', section: 'voice-chat' },
  { label: 'chat.settings.receipts', hint: 'chat.receipts.hint', section: 'voice-chat' },
  { label: 'chat.settings.byName', hint: 'chat.privacy.byNameHint', section: 'voice-chat' },
  { label: 'chat.settings.activity', hint: 'chat.settings.activityHint', section: 'voice-chat' },
  { label: 'chat.settings.activityServer', hint: 'chat.settings.activityServerHint', section: 'voice-chat' },
  { label: 'settings.language', hint: 'settings.language.hint', section: 'appearance' },
  { label: 'settings.zoom', hint: 'settings.zoom.hint', section: 'appearance' },
  { label: 'memory.setting', hint: 'memory.settingHint', section: 'appearance' },
  { label: 'settings.tray', hint: 'settings.tray.hint', section: 'appearance' },
  { label: 'settings.freeMemory', hint: 'settings.freeMemory.hint', section: 'appearance' },
  { label: 'settings.guide', hint: 'settings.guide.hint', section: 'appearance' },
  { label: 'settings.winButtons', hint: 'settings.winButtons.hint', section: 'appearance' },

  { label: 'settings.autoMemory', hint: 'settings.autoMemory.hint', section: 'game' },
  { label: 'settings.memory', section: 'game' },
  { label: 'settings.windowSize', hint: 'settings.windowSize.hint', section: 'game' },
  { label: 'overlay.setting', hint: 'overlay.setting.hint', section: 'game' },
  { label: 'settings.onLaunch', hint: 'settings.onLaunch.hint', section: 'game' },
  { label: 'settings.launchScreen', hint: 'settings.launchScreen.hint', section: 'game' },
  { label: 'settings.snapshots', hint: 'settings.snapshots.hint', section: 'game' },
  { label: 'settings.gamepad', hint: 'settings.gamepad.hint', section: 'game' },
  { label: 'settings.vrMode', hint: 'settings.vrMode.hint', section: 'game' },
  { label: 'settings.discord', section: 'game' },
  { label: 'settings.discordServer', hint: 'settings.discordServer.hint', section: 'game' },
  { label: 'settings.discordLauncher', hint: 'settings.discordLauncher.hint', section: 'game' },

  { label: 'gameSync.group.new', hint: 'gameSync.lead', section: 'sync' },
  { label: 'gameSync.share', hint: 'gameSync.share.hint', section: 'sync' },
  { label: 'gameSync.servers', hint: 'gameSync.servers.hint', section: 'sync' },
  { label: 'gameSync.history', hint: 'gameSync.history.hint', section: 'sync' },
  { label: 'gameSync.hotbars', hint: 'gameSync.hotbars.hint', section: 'sync' },
  { label: 'gameSync.startFrom', section: 'sync' },

  { label: 'settings.autoJava', hint: 'settings.autoJava.hint', section: 'java' },
  { label: 'settings.javaToUse', section: 'java' },
  { label: 'settings.flags', hint: 'settings.flags.hint', section: 'java' },
  { label: 'settings.zgc', hint: 'settings.zgc.hint', section: 'java' },
  { label: 'settings.jvmArgs', hint: 'settings.jvmArgs.hint', section: 'java' },

  { label: 'settings.parallel', hint: 'settings.parallel.hint', section: 'downloads' },
  { label: 'settings.preferredSource', hint: 'settings.preferredSource.hint', section: 'downloads' },
  { label: 'settings.watchFolders', hint: 'settings.watchFolders.hint', section: 'downloads' },
  { label: 'packUpdates.setting', hint: 'packUpdates.settingHint', section: 'pack-updates' },

  { label: 'native.settings.size', section: 'native-mods' },
  { label: 'native.settings.keep', hint: 'native.settings.keepHint', section: 'native-mods' },
  { label: 'native.settings.builds', section: 'native-mods' },
  { label: 'native.settings.limit', hint: 'native.settings.limitHint', section: 'native-mods' },

  { label: 'settings.autoBackup.on', hint: 'settings.autoBackup.onHint', section: 'autobackup' },
  { label: 'settings.autoBackup.every', hint: 'settings.autoBackup.everyHint', section: 'autobackup' },
  { label: 'settings.autoBackup.keep', hint: 'settings.autoBackup.keepHint', section: 'autobackup' },

  { label: 'backup.export', hint: 'backup.exportHint', section: 'backup' },
  { label: 'backup.gameFiles', hint: 'backup.gameFilesHint', section: 'backup' },
  { label: 'backup.import', hint: 'backup.importHint', section: 'backup' },
  { label: 'backup.useSettings', hint: 'backup.useSettingsHint', section: 'backup' },

  { label: 'settings.remote.switch', hint: 'settings.remote.hint', section: 'remote' },
  { label: 'settings.mcp.switch', hint: 'settings.mcp.hint', section: 'mcp' },

  { label: 'updates.version', section: 'updates' },
  { label: 'updates.auto', hint: 'updates.auto.hint', section: 'updates' },
  { label: 'updates.silent', hint: 'updates.silent.hint', section: 'updates' },
  { label: 'updates.channel', hint: 'updates.channel.hint', section: 'updates' },

  { label: 'resinAcc.mergeOther.title', hint: 'resinAcc.mergeOther.hint', section: 'resin-accounts' },
  { label: 'resinAcc.add', hint: 'resinAcc.add.hint', section: 'resin-accounts' },

  { label: 'settings.reset', hint: 'settings.reset.hint', section: 'reset' },
  { label: 'settings.uninstall', hint: 'settings.uninstall.hint', section: 'reset' }
]
