// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Mods Dev ({count})",
  "servers.admin.dev.mods.lead": "Os jars mais novos dos nossos próprios mods, enviados com release-dev-mod.bat. Desenvolvedores e administradores do launcher recebem cada um como uma versão desse mod, mesmo antes de estar no GitHub. Uma versão nova substitui a anterior.",
  "servers.admin.dev.mods.none": "Nenhum mod Dev ainda.",
  "servers.admin.dev.mods.files": {"one": "{count} arquivo", "other": "{count} arquivos"},
  "servers.admin.dev.mods.partly": "{ready} de {count} arquivos enviados",
  "servers.admin.dev.mods.remove": "Remover",
  "servers.admin.dev.mods.removeTitle": "Remover o mod Dev",
  "servers.admin.dev.mods.removeConfirm": "Remover a versão Dev de {name} {version}? Os jogadores mantêm o que instalaram.",
  "servers.admin.dev.mods.removed": "{name} removido",
}

export default dict
