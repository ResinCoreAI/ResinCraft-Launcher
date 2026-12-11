// Polish. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': 'Ustawienia modów',
  'modSettings.modsTab': 'Mody',
  'modSettings.loading': 'Szukanie plików konfiguracyjnych…',
  'modSettings.search': 'Szukaj modów',
  'modSettings.searchSettings': 'Szukaj ustawień',
  'modSettings.files': { one: '{count} plik', few: '{count} pliki', many: '{count} plików', other: '{count} pliku' },
  'modSettings.off': 'Wyłączony',
  'modSettings.other': 'Inne pliki konfiguracyjne',
  'modSettings.noMods': 'Żaden mod nie pasuje do „{query}”.',
  'modSettings.none.title': 'Brak plików konfiguracyjnych',
  'modSettings.none.body': 'Mody tworzą swoje pliki konfiguracyjne przy pierwszym uruchomieniu gry z nimi. Zagraj raz, a potem wróć tutaj.',
  'modSettings.pick': 'Wybierz mod, aby zobaczyć jego ustawienia.',

  'modSettings.appliesNow': 'Działa od razu',
  'modSettings.appliesNow.hint': 'Ten mod wczytuje ustawienia ponownie w trakcie gry, więc zmiana działa, gdy tylko zapiszesz.',
  'modSettings.appliesRestart': 'Działa po restarcie',
  'modSettings.appliesRestart.hint': 'Gra wczytuje te ustawienia przy starcie. Zapisz, a potem uruchom grę ponownie, aby ich użyć.',
  'modSettings.restart': 'Uruchom grę ponownie',
  'modSettings.restart.hint': 'Zapisuje zmiany, uruchamia grę ponownie i zabiera cię z powrotem do twojego świata lub na serwer.',

  'modSettings.view.form': 'Ustawienia',
  'modSettings.view.raw': 'Surowy tekst',
  'modSettings.file': 'Plik konfiguracyjny',
  'modSettings.revert': 'Cofnij zmiany',
  'modSettings.saved': 'Zapisano {name}',
  'modSettings.savedRestart': 'Zapisano {name}. Zmiany zadziałają po ponownym uruchomieniu gry.',
  'modSettings.general': 'Ogólne',
  'modSettings.noForm': 'Ten plik nie ma ustawień, które formularz potrafi pokazać. Edytuj go jako surowy tekst.',
  'modSettings.parseError': 'Nie udało się odczytać tego pliku jako {format}, więc otwiera się jako surowy tekst: {error}',
  'modSettings.rawOnly': 'Edytuj jako surowy tekst',
  'modSettings.noMatch': 'Żadne ustawienie nie pasuje do „{query}”.',
  'modSettings.list.add': 'Dodaj',
  'modSettings.list.remove': 'Usuń {item}',
  'modSettings.list.empty': 'Lista jest pusta.',
  'modSettings.number.invalid': 'Wpisz liczbę',
  'modSettings.number.range': 'Od {min} do {max}',
  'modSettings.number.min': 'Co najmniej {min}',
  'modSettings.number.max': 'Co najwyżej {max}',

  'modSettings.disk.changed': 'Ten plik zmienił się na dysku, gdy go edytowałeś (może zapisała go gra).',
  'modSettings.disk.reload': 'Wczytaj nową wersję',
  'modSettings.disk.keep': 'Zachowaj moje zmiany',
  'modSettings.disk.reloaded': 'Plik {name} zmienił się na dysku i został wczytany ponownie.',
  'modSettings.tooLarge': 'Ten plik jest za duży, aby edytować go tutaj ({size}). Otwórz go w karcie Pliki.',
  'modSettings.binary': 'Ten plik nie jest tekstem, więc nie można go tu edytować.',
  'modSettings.missing': 'Tego pliku już nie ma. Mod mógł go przenieść lub usunąć.'
}

export default dict
