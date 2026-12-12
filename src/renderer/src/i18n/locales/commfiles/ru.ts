// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "Выберите файлы для публикации",
  "community.files.pickMany": "Выбрать файлы",
  "community.files.pickManyHint": "Один или несколько файлов, до {max} каждый. Версия, версии Minecraft и загрузчики считываются из файлов.",
  "community.files.reading": "Чтение файла…",
  "community.files.remove": "Убрать этот файл",
  "community.files.note.plugin": "Похоже, это плагин сервера (plugin.yml), а не мод. Игроки не смогут добавить его в сборку.",
  "community.files.note.noInfo": "В этом файле нет сведений о версиях. Укажите их сами.",
  "community.files.note.anyVersion": "Файл говорит, что работает на любой версии Minecraft. Выберите те, что вы проверили.",
  "community.files.note.trimmed": "Он подходит больше чем к {max} версиям Minecraft, поэтому выбраны {max} новейших.",
  "community.files.mcAdd": "Добавить версии",
  "community.files.mcSearch": "Поиск версий",
  "community.files.mcDone": "Готово",
  "community.files.mcClear": "Очистить",
  "community.files.mcLine": "Все {line}",
  "community.files.mcNone": "Пока ничего не выбрано",
  "community.files.mcRemove": "Убрать {version}",
  "community.files.sendMany": {"one": "Опубликовать {count} файл", "few": "Опубликовать {count} файла", "many": "Опубликовать {count} файлов", "other": "Опубликовать {count} файла"},
  "community.files.addedMany": {"one": "Добавлен {count} файл", "few": "Добавлено {count} файла", "many": "Добавлено {count} файлов", "other": "Добавлено {count} файла"},
  "community.files.tooMany": "Не больше {max} файлов за раз",
  "community.files.needs": "Каждому файлу нужны версия, версии Minecraft и загрузчики",
  "community.files.sameVersion": "Файлы одной версии показываются вместе.",
}

export default dict
