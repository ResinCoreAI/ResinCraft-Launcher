// Russian. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': 'Настройки модов',
  'modSettings.modsTab': 'Моды',
  'modSettings.loading': 'Ищем файлы настроек…',
  'modSettings.search': 'Поиск модов',
  'modSettings.searchSettings': 'Поиск настроек',
  'modSettings.files': { one: '{count} файл', few: '{count} файла', many: '{count} файлов', other: '{count} файла' },
  'modSettings.off': 'Отключён',
  'modSettings.other': 'Другие файлы настроек',
  'modSettings.noMods': 'Нет модов по запросу «{query}».',
  'modSettings.none.title': 'Файлов настроек пока нет',
  'modSettings.none.body': 'Моды создают свои файлы настроек при первом запуске игры с ними. Сыграйте один раз и вернитесь сюда.',
  'modSettings.pick': 'Выберите мод, чтобы увидеть его настройки.',

  'modSettings.appliesNow': 'Применяется сразу',
  'modSettings.appliesNow.hint': 'Этот мод перечитывает настройки прямо во время игры, поэтому изменения работают сразу после сохранения.',
  'modSettings.appliesRestart': 'После перезапуска',
  'modSettings.appliesRestart.hint': 'Игра читает эти настройки при запуске. Сохраните, а затем перезапустите игру, чтобы они заработали.',
  'modSettings.restart': 'Перезапустить игру',
  'modSettings.restart.hint': 'Сохраняет изменения, перезапускает игру и возвращает вас в ваш мир или на сервер.',

  'modSettings.view.form': 'Настройки',
  'modSettings.view.raw': 'Текст',
  'modSettings.file': 'Файл настроек',
  'modSettings.revert': 'Отменить изменения',
  'modSettings.saved': 'Файл {name} сохранён',
  'modSettings.savedRestart': 'Файл {name} сохранён. Изменения вступят в силу после перезапуска игры.',
  'modSettings.general': 'Общие',
  'modSettings.noForm': 'В этом файле нет настроек, которые можно показать в форме. Отредактируйте его как текст.',
  'modSettings.parseError': 'Не удалось прочитать файл как {format}, поэтому он открыт как текст: {error}',
  'modSettings.rawOnly': 'Изменить как текст',
  'modSettings.noMatch': 'Нет настроек по запросу «{query}».',
  'modSettings.list.add': 'Добавить',
  'modSettings.list.remove': 'Удалить {item}',
  'modSettings.list.empty': 'Список пуст.',
  'modSettings.number.invalid': 'Введите число',
  'modSettings.number.range': 'От {min} до {max}',
  'modSettings.number.min': 'Не меньше {min}',
  'modSettings.number.max': 'Не больше {max}',

  'modSettings.disk.changed': 'Файл изменился на диске, пока вы его редактировали (возможно, его сохранила игра).',
  'modSettings.disk.reload': 'Загрузить новую версию',
  'modSettings.disk.keep': 'Оставить мои изменения',
  'modSettings.disk.reloaded': 'Файл {name} изменился на диске и загружен заново.',
  'modSettings.tooLarge': 'Файл слишком большой, чтобы редактировать его здесь ({size}). Откройте его на вкладке «Файлы».',
  'modSettings.binary': 'Это не текстовый файл, его нельзя редактировать здесь.',
  'modSettings.missing': 'Файл исчез. Возможно, мод переместил или удалил его.'
}

export default dict
