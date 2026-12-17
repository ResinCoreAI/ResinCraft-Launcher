// Polish. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': 'Budzenie przy dołączeniu',
  'together.wake.hint':
    'Gdy serwer śpi, gracze, którzy dołączają przez {address}, uruchamiają go. Gracze dołączający z ResinCraft wchodzą, gdy tylko serwer wstanie; pozostali dostają prośbę, by dołączyć ponownie za około minutę. Każde uruchomienie zużywa Twoje kredyty FreeMcHosting.',
  'together.wake.credits': 'Twoje kredyty: {credits}.',
  'together.wake.off': 'Wył.',
  'together.wake.friends': 'Znajomi i whitelista',
  'together.wake.anyone': 'Każdy',
  'together.wake.set.off': 'Teraz nikt nie obudzi {address}, dołączając do niego',
  'together.wake.set.friends': 'Teraz Twoi znajomi i gracze z whitelisty mogą obudzić {address}, dołączając do niego',
  'together.wake.set.anyone': 'Teraz każdy może obudzić {address}, dołączając do niego',

  'together.host.button': 'Postaw serwer',
  'together.host.buttonHint': 'Postaw serwer z tej instancji, na tym komputerze albo na FreeMcHosting',
  'together.host.create': 'Utwórz i wyślij',
  'together.host.fmchHint':
    'Mody i konfiguracje z {name} zostaną wysłane, gdy serwer powstanie. Mody, które działają tylko w oknie gry, zostają pominięte.',
  'together.host.fmchNo':
    'FreeMcHosting uruchamia z instancji tylko serwery vanilla i Fabric. Postaw serwer z {name} na tym komputerze.',
  'together.host.onPc': 'Na tym komputerze',
  'together.host.uploaded': 'Pliki są już na {name}',
  'together.host.failed': 'Nie udało się wysłać plików na {name}: {error}',
  'together.host.ready': '{name} jest gotowy',
  'together.host.openServer': 'Otwórz serwer',
  'together.host.sendTitle': 'Wyślij znajomym instancję',
  'together.host.sendHint':
    'Wyślij ją na czacie: trafi do ich Biblioteki z tymi samymi modami, więc od razu mogą dołączyć.',
  'together.host.send': 'Wyślij {name}',
  'together.host.addressTitle': 'Daj im adres',
  'together.host.addressFmch':
    'Wybierz adres ResinCraft na stronie serwera. Znajomi dołączają przez niego, a dołączenie uruchamia serwer, gdy śpi.',
  'together.host.addressPc': 'Uruchom serwer: na jego stronie widać adres, przez który dołączają znajomi.',
  'together.sync.from': 'Utworzony z',
  'together.sync.hint':
    'Synchronizacja ponownie wysyła mody i konfiguracje instancji i usuwa mody, których już w niej nie ma. Uruchom serwer ponownie, aby ich użyć.',
  'together.sync.button': 'Synchronizuj',
  'together.sync.done': '{name} jest zsynchronizowany ze swoją instancją',
  'together.host.droppedHint': 'Działają tylko w oknie gry. Znajomi zachowają je w instancji, którą wyślesz.',

  'engine.fmch.wake.title': 'Uruchamianie {address}',
  'engine.fmch.wake.knocking': 'Prośba o uruchomienie serwera…',
  'engine.fmch.wake.starting': 'Serwer się uruchamia… {secs} s',
  'engine.fmch.wake.said': 'Serwer się nie uruchomił: {reason}',
  'engine.fmch.host.title': 'Stawianie serwera {name} na FreeMcHosting',
  'engine.fmch.host.building': 'Tworzenie plików serwera…',
  'engine.fmch.software.title': 'Przełączanie {name} na {software} {version}',
  'engine.fmch.software.getting': 'Pobieranie {software} {version}…',
  'engine.fmch.software.stopping': 'Zatrzymywanie serwera…',
  'engine.fmch.software.starting': 'Uruchamianie serwera…',
  'engine.fmch.software.unsupported': 'Launcher nie może wgrać {software} na serwer FreeMcHosting.',
  'engine.fmch.host.uploading': 'Wysyłanie {file}',
  'engine.fmch.host.tooBig': '{file} jest za duży, by wysłać go na FreeMcHosting.',
  'engine.fmch.host.unsupported':
    'FreeMcHosting uruchamia z instancji tylko serwery vanilla i Fabric. Postaw serwer z tej instancji {loader} na tym komputerze.',
  'engine.fmch.wake.notStarted':
    'Serwer się nie uruchomił. Być może właściciel nie pozwala Ci go budzić albo skończyły mu się kredyty FreeMcHosting.'
}

export default dict
