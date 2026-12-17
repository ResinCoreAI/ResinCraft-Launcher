// Russian. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': 'Пробуждение при входе',
  'together.wake.hint':
    'Пока сервер спит, игроки, которые заходят по адресу {address}, запускают его. Те, кто заходит из ResinCraft, попадают на сервер, как только он запустится; остальных попросят зайти снова примерно через минуту. Каждый запуск тратит ваши кредиты FreeMcHosting.',
  'together.wake.credits': 'Ваши кредиты: {credits}.',
  'together.wake.off': 'Выкл.',
  'together.wake.friends': 'Друзья и белый список',
  'together.wake.anyone': 'Все',
  'together.wake.set.off': 'Теперь никто не может разбудить {address}, зайдя на него',
  'together.wake.set.friends': 'Теперь ваши друзья и игроки из белого списка могут разбудить {address}, зайдя на него',
  'together.wake.set.anyone': 'Теперь кто угодно может разбудить {address}, зайдя на него',

  'together.host.button': 'Сделать сервером',
  'together.host.buttonHint': 'Запустить эту сборку как сервер, на этом ПК или на FreeMcHosting',
  'together.host.create': 'Создать и загрузить',
  'together.host.fmchHint':
    'Моды и конфиги {name} загрузятся, как только сервер будет создан. Моды, которые работают только в окне игры, не попадут на сервер.',
  'together.host.fmchNo':
    'FreeMcHosting может запускать из сборки только серверы vanilla и Fabric. Запустите сервер {name} на этом ПК.',
  'together.host.onPc': 'На этом ПК',
  'together.host.uploaded': 'Файлы уже на {name}',
  'together.host.failed': 'Не удалось загрузить файлы на {name}: {error}',
  'together.host.ready': '{name} готов',
  'together.host.openServer': 'Открыть сервер',
  'together.host.sendTitle': 'Отправьте сборку друзьям',
  'together.host.sendHint':
    'Отправьте её в чате: она появится у них в библиотеке с теми же модами, и они сразу смогут зайти.',
  'together.host.send': 'Отправить {name}',
  'together.host.addressTitle': 'Дайте им адрес',
  'together.host.addressFmch':
    'Выберите адрес ResinCraft на странице сервера. Друзья заходят по нему, и вход по нему запускает сервер, если тот спит.',
  'together.host.addressPc': 'Запустите сервер: на его странице есть адрес, по которому заходят друзья.',
  'together.sync.from': 'Создан из',
  'together.sync.hint':
    'Синхронизация заново загружает моды и конфиги сборки и убирает моды, которых в ней больше нет. Перезапустите сервер, чтобы они заработали.',
  'together.sync.button': 'Синхронизировать',
  'together.sync.done': '{name} синхронизирован со своей сборкой',
  'together.host.droppedHint': 'Они работают только в окне игры. У друзей они останутся в сборке, которую вы отправите.',

  'engine.fmch.wake.title': 'Запуск {address}',
  'engine.fmch.wake.knocking': 'Просим сервер запуститься…',
  'engine.fmch.wake.starting': 'Сервер запускается… {secs} с',
  'engine.fmch.wake.said': 'Сервер не запустился: {reason}',
  'engine.fmch.host.title': 'Сервер {name} на FreeMcHosting',
  'engine.fmch.host.building': 'Сборка файлов сервера…',
  'engine.fmch.software.title': 'Переключение {name} на {software} {version}',
  'engine.fmch.software.getting': 'Загрузка {software} {version}…',
  'engine.fmch.software.stopping': 'Остановка сервера…',
  'engine.fmch.software.starting': 'Запуск сервера…',
  'engine.fmch.software.unsupported': 'Лаунчер не может поставить {software} на сервер FreeMcHosting.',
  'engine.fmch.host.uploading': 'Загрузка {file}',
  'engine.fmch.host.tooBig': '{file} слишком большой для загрузки на FreeMcHosting.',
  'engine.fmch.host.unsupported':
    'FreeMcHosting может запускать из сборки только серверы vanilla и Fabric. Запустите эту сборку {loader} как сервер на этом ПК.',
  'engine.fmch.wake.notStarted':
    'Сервер не запустился. Возможно, владелец не разрешает вам его будить или у него закончились кредиты FreeMcHosting.'
}

export default dict
