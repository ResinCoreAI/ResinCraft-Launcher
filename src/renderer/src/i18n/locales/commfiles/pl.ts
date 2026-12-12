// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "Wybierz pliki do opublikowania",
  "community.files.pickMany": "Wybierz pliki",
  "community.files.pickManyHint": "Jeden lub więcej plików, każdy najwyżej {max}. Wersja, wersje Minecrafta i loadery są odczytywane z plików.",
  "community.files.reading": "Czytanie pliku…",
  "community.files.remove": "Usuń ten plik",
  "community.files.note.plugin": "To wygląda na plugin serwera (plugin.yml), nie moda. Gracze nie mogą dodać go do instancji.",
  "community.files.note.noInfo": "W tym pliku nie ma nic o wersjach. Wpisz je sam.",
  "community.files.note.anyVersion": "Plik mówi, że działa na każdej wersji Minecrafta. Wybierz te, które sprawdziłeś.",
  "community.files.note.trimmed": "Obejmuje ponad {max} wersji Minecrafta, więc wybrano {max} najnowszych.",
  "community.files.mcAdd": "Dodaj wersje",
  "community.files.mcSearch": "Szukaj wersji",
  "community.files.mcDone": "Gotowe",
  "community.files.mcClear": "Wyczyść",
  "community.files.mcLine": "Wszystkie {line}",
  "community.files.mcNone": "Nic jeszcze nie wybrano",
  "community.files.mcRemove": "Usuń {version}",
  "community.files.sendMany": {"one": "Opublikuj {count} plik", "few": "Opublikuj {count} pliki", "many": "Opublikuj {count} plików", "other": "Opublikuj {count} pliku"},
  "community.files.addedMany": {"one": "Dodano {count} plik", "few": "Dodano {count} pliki", "many": "Dodano {count} plików", "other": "Dodano {count} pliku"},
  "community.files.tooMany": "Najwyżej {max} plików naraz",
  "community.files.needs": "Każdy plik potrzebuje wersji, wersji Minecrafta i loaderów",
  "community.files.sameVersion": "Pliki z tą samą wersją są pokazane razem.",
}

export default dict
