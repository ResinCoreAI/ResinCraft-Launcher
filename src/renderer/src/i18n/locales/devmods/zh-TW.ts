// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Dev 模組（{count}）",
  "servers.admin.dev.mods.lead": "我們自己模組的最新 jar，透過 release-dev-mod.bat 上傳。開發者和啟動器管理員會把每個都當作該模組的一個版本取得，即使它還沒上 GitHub。新版本會取代舊版本。",
  "servers.admin.dev.mods.none": "還沒有 Dev 模組。",
  "servers.admin.dev.mods.files": {"other": "{count} 個檔案"},
  "servers.admin.dev.mods.partly": "已上傳 {ready}/{count} 個檔案",
  "servers.admin.dev.mods.remove": "移除",
  "servers.admin.dev.mods.removeTitle": "移除 Dev 模組",
  "servers.admin.dev.mods.removeConfirm": "移除 {name} {version} 的 Dev 版本？玩家已安裝的會保留。",
  "servers.admin.dev.mods.removed": "已移除 {name}",
}

export default dict
