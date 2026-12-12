// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Dev 模组（{count}）",
  "servers.admin.dev.mods.lead": "我们自己模组的最新 jar，通过 release-dev-mod.bat 上传。开发者和启动器管理员会把每个都当作该模组的一个版本获取，即使它还没上 GitHub。新版本会替换旧版本。",
  "servers.admin.dev.mods.none": "还没有 Dev 模组。",
  "servers.admin.dev.mods.files": {"other": "{count} 个文件"},
  "servers.admin.dev.mods.partly": "已上传 {ready}/{count} 个文件",
  "servers.admin.dev.mods.remove": "移除",
  "servers.admin.dev.mods.removeTitle": "移除 Dev 模组",
  "servers.admin.dev.mods.removeConfirm": "移除 {name} {version} 的 Dev 版本？玩家已安装的会保留。",
  "servers.admin.dev.mods.removed": "已移除 {name}",
}

export default dict
