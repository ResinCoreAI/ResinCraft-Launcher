// Russian. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "FreeMcHosting пока недоступен в ResinCraft Relay.",
  "servers.fmch.signInRelay": "Войдите в разделе «Аккаунты» с аккаунтом Microsoft или аккаунтом Resin, чтобы пользоваться FreeMcHosting.",
  "servers.fmch.linkWaiting": "Подтвердите привязку на странице FreeMcHosting в браузере. Это окно обновится само, когда закончите.",
  "servers.fmch.error.pending": "Ждём, пока вы подтвердите привязку на FreeMcHosting.",
  "servers.fmch.error.linkExpired": "Привязка заняла слишком много времени или истекла. Закройте это окно и попробуйте снова.",
  "servers.fmch.error.linkCancelled": "Привязка отменена на FreeMcHosting.",
  "servers.fmch.error.unavailable": "FreeMcHosting пока недоступен в ResinCraft Relay.",
  "servers.fmch.error.needsAccount": "Войдите с аккаунтом Microsoft или аккаунтом Resin, чтобы пользоваться FreeMcHosting.",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "Игроки привязывают аккаунт FreeMcHosting в лаунчере и управляют своими серверами FreeMcHosting через relay, который хранит их токены FreeMcHosting и партнёрский ключ.",
  "servers.admin.fmch.notSetUp": "Привязка выключена: укажите {keys} в [fmch] файла relay.toml.",
  "servers.admin.fmch.noPartner": "Создание аккаунтов для игроков Microsoft выключено, пока не заданы [fmch] api_key и api_base.",
  "servers.admin.fmch.callback": "FreeMcHosting возвращает браузер игрока на {url}.",
  "servers.admin.fmch.linked": "Привязанные аккаунты",
  "servers.admin.fmch.calls": "Запросов к FreeMcHosting сегодня (UTC)",
  "servers.admin.fmch.errors": "Последние ошибки",
  "servers.admin.fmch.players": "Привязанные игроки",
  "servers.admin.fmch.col.fmch": "Аккаунт FMCH",
  "servers.admin.fmch.col.linked": "Привязан",
  "servers.admin.fmch.col.last": "Последнее использование",
  "servers.admin.fmch.unlink": "Отвязать",
  "servers.admin.fmch.unlinkTitle": "Отвязать {name}?",
  "servers.admin.fmch.unlinkBody": "Аккаунт FreeMcHosting {account} будет отвязан: relay отзовёт и забудет его токен. Привязать его снова можно в лаунчере.",
  "servers.admin.fmch.unlinked": "{name} отвязан",
  "servers.admin.fmch.empty": "Пока никто не привязал FreeMcHosting.",
  "servers.admin.fmch.noErrors": "Ошибок нет.",
}
export default dict
