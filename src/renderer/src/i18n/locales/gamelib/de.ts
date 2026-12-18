// German. Game libraries: keys and {placeholders} match ../../en/gamelib.ts and the engine's gamelib.* strings.
import type { GameLibStrings } from './types'

const dict: GameLibStrings = {
  'gamelib.title': "Spielbibliotheken",
  'gamelib.lead':
    "Bewahre Instanzen auf mehr als einem Laufwerk auf. Jede Spielbibliothek enthält ganze Instanzen (Welten, Mods, Konfigurationen); die gemeinsamen Dateien von Minecraft bleiben in der Hauptbibliothek. Beim Hinzufügen einer Instanz wählst du eine Spielbibliothek.",
  'gamelib.main': "Hauptbibliothek",
  'gamelib.onDrive': "{label} ({drive})",
  'gamelib.onDriveNoLabel': "Laufwerk {drive}",
  'gamelib.number': "#{n}",
  'gamelib.default': "Standard",
  'gamelib.notConnected': "Datenträger nicht angeschlossen",
  'gamelib.missingHint': {
    one: "{count} Instanz liegt auf diesem Datenträger. Schließe ihn an, um sie zu spielen; sie ist dann wieder wie vorher da.",
    other: "{count} Instanzen liegen auf diesem Datenträger. Schließe ihn an, um sie zu spielen; sie sind dann wieder wie vorher da."
  },
  'gamelib.space': "{free} frei von {total}",
  'gamelib.instances': { one: "{count} Instanz", other: "{count} Instanzen" },
  'gamelib.uses': "Instanzen belegen {size}",
  'gamelib.free': "{free} frei",
  'gamelib.makeDefault': "Als Standard festlegen",
  'gamelib.defaultSet': "Neue Instanzen landen ab jetzt in {name}",
  'gamelib.add': "Spielbibliothek hinzufügen…",
  'gamelib.addHint': "Füge einen Ordner auf einem anderen Laufwerk hinzu, um dort weitere Instanzen aufzubewahren.",
  'gamelib.added': "{path} ist jetzt eine Spielbibliothek",
  'gamelib.addTitle': "Spielbibliothek hinzufügen",
  'gamelib.addSubtitle': "Wähle ein Laufwerk oder einen beliebigen Ordner. Instanzen, die du dort ablegst, liegen in seinem Ordner „instances“.",
  'gamelib.addConfirm': "Spielbibliothek hinzufügen",
  'gamelib.addOk': "Passt: dort sind {free} frei.",
  'gamelib.existing': {
    one: "Dort liegt schon {count} ResinCraft-Instanz: Sie erscheint nach dem Hinzufügen in deiner Bibliothek.",
    other: "Dort liegen schon {count} ResinCraft-Instanzen: Sie erscheinen nach dem Hinzufügen in deiner Bibliothek."
  },
  'gamelib.noOtherDrives': "Jedes Laufwerk hat schon eine Spielbibliothek. Gib einen Ordner ein, um eine weitere hinzuzufügen.",
  'gamelib.pickTitle': "Ordner für eine Spielbibliothek wählen",
  'gamelib.remove': "Spielbibliothek entfernen",
  'gamelib.removed': "{path} ist keine Spielbibliothek mehr",
  'gamelib.removeTitle': "{name} entfernen?",
  'gamelib.removeHint': "ResinCraft nutzt {path} nicht mehr für Instanzen. Im Ordner wird nichts gelöscht.",
  'gamelib.removeStuck': {
    one: "Dort liegt noch {count} Instanz. Verschiebe sie zuerst in eine andere Spielbibliothek (Instanz → Einstellungen → In eine andere Spielbibliothek verschieben) und entferne diese dann.",
    other: "Dort liegen noch {count} Instanzen. Verschiebe sie zuerst in eine andere Spielbibliothek (Instanz → Einstellungen → In eine andere Spielbibliothek verschieben) und entferne diese dann."
  },
  'gamelib.forget': "Spielbibliothek vergessen",
  'gamelib.forgetHint': {
    one: "Ihr Datenträger ist nicht angeschlossen, und sie hatte {count} Instanz. Wenn du die Spielbibliothek vergisst, wird sie hier ausgeblendet; ihre Dateien bleiben auf dem Datenträger in {path}, und wenn du den Ordner später wieder hinzufügst, ist sie zurück.",
    other: "Ihr Datenträger ist nicht angeschlossen, und sie hatte {count} Instanzen. Wenn du die Spielbibliothek vergisst, werden sie hier ausgeblendet; ihre Dateien bleiben auf dem Datenträger in {path}, und wenn du den Ordner später wieder hinzufügst, sind sie zurück."
  },
  'gamelib.installTo': "Installieren in",
  'gamelib.tooSmall': "Das braucht etwa {need}, auf diesem Laufwerk sind aber nur {free} frei.",
  'gamelib.choose.title': "Wohin soll es?",
  'gamelib.choose.titleNamed': "Wohin soll {name}?",
  'gamelib.choose.estimate': "Es braucht etwa {size}.",
  'gamelib.choose.install': "Hier installieren",
  'gamelib.section': "Spielbibliothek",
  'gamelib.move.button': "In eine andere Spielbibliothek verschieben…",
  'gamelib.move.closeFirst': "Beende das Spiel, um es zu verschieben.",
  'gamelib.move.title': "{name} verschieben",
  'gamelib.move.subtitle':
    "Zuerst wird kopiert und geprüft, dann wird die alte Kopie entfernt. Wenn du abbrichst oder etwas schiefgeht, bleibt alles, wo es jetzt ist.",
  'gamelib.move.confirm': "Verschieben",
  'gamelib.move.done': "{name} liegt jetzt in {library}",
  'gamelib.card.diskMissing': "Datenträger nicht angeschlossen",
  'gamelib.card.diskMissingToast': "{name} liegt auf einem Datenträger, der nicht angeschlossen ist ({path}). Schließe ihn an, um zu spielen.",

  'engine.gamelib.already': "{path} ist schon eine Spielbibliothek.",
  'engine.gamelib.alreadyThere': "{name} ist schon in dieser Spielbibliothek.",
  'engine.gamelib.diskFull': "Das Laufwerk dieser Spielbibliothek ist voll. Die Instanz bleibt, wo sie war.",
  'engine.gamelib.inTheWay': "{path} existiert bereits. Verschiebe oder benenne es zuerst um.",
  'engine.gamelib.isHome': "Das ist der eigene Ordner des Launchers. Wähle einen Ordner auf einem anderen Laufwerk.",
  'engine.gamelib.isMain': "Das ist schon deine Hauptbibliothek.",
  'engine.gamelib.libNotConnected': "Der Datenträger von {path} ist nicht angeschlossen. Schließe ihn an oder wähle eine andere Spielbibliothek.",
  'engine.gamelib.mainStays': "Die Hauptbibliothek kann nicht entfernt werden. Ändere stattdessen, wo sie gespeichert wird.",
  'engine.gamelib.moveFailed': "Die Instanz konnte nicht verschoben werden ({reason}). Sie bleibt, wo sie war.",
  'engine.gamelib.moving': "Diese Instanz wird gerade in eine andere Spielbibliothek verschoben. Warte, bis das abgeschlossen ist.",
  'engine.gamelib.nested': "Dieser Ordner liegt in einer anderen Spielbibliothek oder enthält eine ({path}). Wähle einen eigenen Ordner.",
  'engine.gamelib.nestedMain': "Dieser Ordner liegt in deiner Hauptbibliothek ({path}) oder enthält sie. Wähle einen eigenen Ordner.",
  'engine.gamelib.noRecycleBin': "{name} liegt auf einem Wechseldatenträger, der keinen Papierkorb hat: Dort zu löschen wäre endgültig. Verschiebe sie zuerst in eine andere Spielbibliothek oder lösche ihren Ordner selbst.",
  'engine.gamelib.noSpace': "Zum Verschieben werden {need} benötigt, auf diesem Laufwerk sind aber nur {free} frei.",
  'engine.gamelib.notConnected': "{name} liegt auf einem Datenträger, der nicht angeschlossen ist ({path}). Schließe ihn an, um zu spielen.",
  'engine.gamelib.notEmpty': "In {path} liegen noch {count} Instanzen. Verschiebe sie zuerst in eine andere Spielbibliothek.",
  'engine.gamelib.serversLeft': "In {path} liegen noch {count} Server. Lösche sie zuerst.",
  'engine.gamelib.notEmptyMissing': "In {path} lagen {count} Instanzen, und sein Datenträger ist nicht angeschlossen. Schließe ihn an, um sie zu verschieben, oder vergiss die Spielbibliothek.",
  'engine.gamelib.oneAtATime': "Gerade wird eine andere Instanz verschoben. Warte, bis das abgeschlossen ist.",
  'engine.gamelib.running': "Beende zuerst {name}: Es läuft noch.",
  'engine.gamelib.task': "Verschiebe {name} nach {path}",
  'engine.gamelib.unknown': "Diese Spielbibliothek steht nicht mehr unter Einstellungen → Speicher.",
  'engine.gamelib.verifyFailed': "{path} wurde nicht richtig kopiert. Die Instanz bleibt, wo sie war.",
  'engine.storage.isLibrary': "{path} ist eine deiner Spielbibliotheken. Wähle einen Ordner außerhalb davon."
}

export default dict
