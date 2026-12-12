// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Dev modları ({count})",
  "servers.admin.dev.mods.lead": "Kendi modlarımızın release-dev-mod.bat ile yüklenen en yeni jar dosyaları. Geliştiriciler ve başlatıcı yöneticileri, GitHub’a çıkmadan önce bile her birini o modun bir sürümü olarak alır. Yeni sürüm eskisinin yerini alır.",
  "servers.admin.dev.mods.none": "Henüz Dev modu yok.",
  "servers.admin.dev.mods.files": {"one": "{count} dosya", "other": "{count} dosya"},
  "servers.admin.dev.mods.partly": "{count} dosyadan {ready} tanesi yüklendi",
  "servers.admin.dev.mods.remove": "Kaldır",
  "servers.admin.dev.mods.removeTitle": "Dev modunu kaldır",
  "servers.admin.dev.mods.removeConfirm": "{name} {version} Dev sürümü kaldırılsın mı? Oyuncular kurduklarını korur.",
  "servers.admin.dev.mods.removed": "{name} kaldırıldı",
}

export default dict
