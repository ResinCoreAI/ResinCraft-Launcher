// German. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': 'Mod-Einstellungen',
  'modSettings.modsTab': 'Mods',
  'modSettings.loading': 'Konfigurationsdateien werden gesucht…',
  'modSettings.search': 'Mods durchsuchen',
  'modSettings.searchSettings': 'Einstellungen durchsuchen',
  'modSettings.files': { one: '{count} Datei', other: '{count} Dateien' },
  'modSettings.off': 'Deaktiviert',
  'modSettings.other': 'Andere Konfigurationsdateien',
  'modSettings.noMods': 'Keine Mods passen zu „{query}“.',
  'modSettings.none.title': 'Noch keine Konfigurationsdateien',
  'modSettings.none.body':
    'Mods legen ihre Konfigurationsdateien an, wenn das Spiel zum ersten Mal mit ihnen startet. Spiel einmal und komm dann hierher zurück.',
  'modSettings.pick': 'Wähle einen Mod, um seine Einstellungen zu sehen.',

  'modSettings.appliesNow': 'Gilt sofort',
  'modSettings.appliesNow.hint': 'Dieser Mod lädt seine Einstellungen bei laufendem Spiel neu, eine Änderung wirkt also, sobald du speicherst.',
  'modSettings.appliesRestart': 'Gilt nach Neustart',
  'modSettings.appliesRestart.hint': 'Das Spiel liest diese Einstellungen beim Start. Speichere und starte das Spiel dann neu, um sie zu nutzen.',
  'modSettings.restart': 'Spiel neu starten',
  'modSettings.restart.hint': 'Speichert deine Änderungen, startet das Spiel neu und bringt dich zurück in deine Welt oder auf deinen Server.',

  'modSettings.view.form': 'Einstellungen',
  'modSettings.view.raw': 'Rohtext',
  'modSettings.file': 'Konfigurationsdatei',
  'modSettings.revert': 'Änderungen verwerfen',
  'modSettings.saved': '{name} gespeichert',
  'modSettings.savedRestart': '{name} gespeichert. Die Änderung gilt nach dem Neustart des Spiels.',
  'modSettings.general': 'Allgemein',
  'modSettings.noForm': 'Diese Datei hat keine Einstellungen, die das Formular anzeigen kann. Bearbeite sie als Rohtext.',
  'modSettings.parseError': 'Diese Datei ließ sich nicht als {format} lesen und wird deshalb als Rohtext geöffnet: {error}',
  'modSettings.rawOnly': 'Im Rohtext bearbeiten',
  'modSettings.noMatch': 'Keine Einstellung passt zu „{query}“.',
  'modSettings.list.add': 'Hinzufügen',
  'modSettings.list.remove': '{item} entfernen',
  'modSettings.list.empty': 'Die Liste ist leer.',
  'modSettings.number.invalid': 'Gib eine Zahl ein',
  'modSettings.number.range': 'Von {min} bis {max}',
  'modSettings.number.min': 'Mindestens {min}',
  'modSettings.number.max': 'Höchstens {max}',

  'modSettings.disk.changed': 'Diese Datei wurde auf dem Datenträger geändert, während du sie bearbeitet hast (vielleicht hat das Spiel sie gespeichert).',
  'modSettings.disk.reload': 'Neue Version laden',
  'modSettings.disk.keep': 'Meine Änderungen behalten',
  'modSettings.disk.reloaded': '{name} wurde auf dem Datenträger geändert und neu geladen.',
  'modSettings.tooLarge': 'Diese Datei ist zu groß, um sie hier zu bearbeiten ({size}). Öffne sie stattdessen im Tab „Dateien“.',
  'modSettings.binary': 'Diese Datei ist kein Text und kann hier nicht bearbeitet werden.',
  'modSettings.missing': 'Diese Datei ist weg. Vielleicht hat der Mod sie verschoben oder gelöscht.'
}

export default dict
