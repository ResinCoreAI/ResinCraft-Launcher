// German. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': 'Beim Beitreten wecken',
  'together.wake.hint':
    'Solange der Server schläft, startet ihn jeder, der über {address} beitritt. Wer aus ResinCraft beitritt, kommt rein, sobald er läuft; alle anderen werden gebeten, es in etwa einer Minute noch einmal zu versuchen. Jeder Start kostet deine FreeMcHosting-Credits.',
  'together.wake.credits': 'Du hast {credits} Credits.',
  'together.wake.off': 'Aus',
  'together.wake.friends': 'Freunde und Whitelist',
  'together.wake.anyone': 'Alle',
  'together.wake.set.off': 'Niemand kann {address} jetzt durch Beitreten wecken',
  'together.wake.set.friends': 'Deine Freunde und Spieler auf der Whitelist können {address} jetzt durch Beitreten wecken',
  'together.wake.set.anyone': 'Jeder kann {address} jetzt durch Beitreten wecken',

  'together.host.button': 'Hosten',
  'together.host.buttonHint': 'Diese Instanz als Server hosten, auf diesem PC oder bei FreeMcHosting',
  'together.host.create': 'Erstellen und hochladen',
  'together.host.fmchHint':
    'Die Mods und Configs von {name} werden hochgeladen, sobald der Server erstellt ist. Mods, die nur im Spielfenster laufen, bleiben weg.',
  'together.host.fmchNo':
    'FreeMcHosting kann aus einer Instanz nur Vanilla- und Fabric-Server betreiben. Hoste {name} stattdessen auf diesem PC.',
  'together.host.onPc': 'Auf diesem PC',
  'together.host.uploaded': 'Die Dateien sind jetzt auf {name}',
  'together.host.failed': 'Die Dateien konnten nicht auf {name} hochgeladen werden: {error}',
  'together.host.ready': '{name} ist bereit',
  'together.host.openServer': 'Server öffnen',
  'together.host.sendTitle': 'Schick Freunden die Instanz',
  'together.host.sendHint':
    'Schick sie im Chat: Sie landet mit denselben Mods in ihrer Bibliothek, so können sie sofort beitreten.',
  'together.host.send': '{name} senden',
  'together.host.addressTitle': 'Gib ihnen die Adresse',
  'together.host.addressFmch':
    'Wähl auf der Seite des Servers eine ResinCraft-Adresse. Freunde treten darüber bei, und wer beitritt, startet den Server, wenn er schläft.',
  'together.host.addressPc': 'Starte den Server: Seine Seite zeigt die Adresse, über die Freunde beitreten.',
  'together.sync.from': 'Erstellt aus',
  'together.sync.hint':
    'Synchronisieren lädt die Mods und Configs der Instanz erneut hoch und entfernt Mods, die sie nicht mehr hat. Starte den Server neu, damit er sie nutzt.',
  'together.sync.button': 'Synchronisieren',
  'together.sync.done': '{name} ist mit seiner Instanz synchron',
  'together.host.droppedHint': 'Sie laufen nur im Spielfenster. Freunde behalten sie in der Instanz, die du schickst.',

  'engine.fmch.wake.title': '{address} wird gestartet',
  'engine.fmch.wake.knocking': 'Server wird gebeten zu starten…',
  'engine.fmch.wake.starting': 'Der Server startet… {secs} s',
  'engine.fmch.wake.said': 'Der Server ist nicht gestartet: {reason}',
  'engine.fmch.host.title': '{name} wird bei FreeMcHosting gehostet',
  'engine.fmch.host.building': 'Serverdateien werden erstellt…',
  'engine.fmch.software.title': '{name} wird auf {software} {version} umgestellt',
  'engine.fmch.software.getting': '{software} {version} wird geholt…',
  'engine.fmch.software.stopping': 'Server wird gestoppt…',
  'engine.fmch.software.starting': 'Server wird gestartet…',
  'engine.fmch.software.unsupported': 'Der Launcher kann {software} nicht auf einen FreeMcHosting-Server bringen.',
  'engine.fmch.host.uploading': '{file} wird hochgeladen',
  'engine.fmch.host.tooBig': '{file} ist zu groß, um es zu FreeMcHosting hochzuladen.',
  'engine.fmch.host.unsupported':
    'FreeMcHosting kann aus einer Instanz nur Vanilla- und Fabric-Server betreiben. Hoste diese {loader}-Instanz stattdessen auf diesem PC.',
  'engine.fmch.wake.notStarted':
    'Der Server ist nicht gestartet. Vielleicht lässt dich der Besitzer ihn nicht wecken, oder er hat keine FreeMcHosting-Credits mehr.'
}

export default dict
