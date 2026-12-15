// Chinese (Traditional). Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}：已加入其他模組需要的 {mods}",
  'moddeps.notFound': "{instance}：{who} 需要 {dep}，但找不到適用於此 Minecraft 版本和模組載入器的版本",
  'engine.autodeps.title': "正在加入其他模組需要的模組",
  'engine.autodeps.finding': "正在尋找 {id}（{by} 需要）",
  'moddeps.alsoUpdated': "{instance}：因為 {who} 需要 {range}，也把 {mod} 從 {from} 更新到 {to}",
  'moddeps.loader.title': "需要較新的 {loader}",
  'moddeps.loader.body': "ResinCraft 可以把 {loader} 更新到這些模組接受的最新版本，再安裝它們。之後也能在實例設定裡更改載入器版本。",
  'moddeps.loader.update': "更新 {loader} 並安裝",
  'moddeps.loader.done': "{instance}：{loader} 已更新到 {version}",
  'moddeps.loader.failed': "無法更新 {loader}：{error}",
  'engine.fit.checking': "正在檢查 {name} 的哪個版本合適",
  'engine.fit.conflict': "未加入：{name} 需要 {dep} {range}，此實例的 {dep} 是 {have}，且沒有適合所有模組的 {dep} 版本",
  'engine.fit.needsJava': "{name} 需要 Java {want}；Minecraft {mc} 在 Java {have} 上執行",
  'engine.fit.needsLoader': "{name} 需要 {loader} {want}；此實例是 {have}",
  'engine.fit.noLoader': "沒有夠新的 Minecraft {mc} 版 {loader}",
  'engine.fit.refused': "未加入：{who} 需要 {name} {range}，而此 Minecraft 版本與載入器下沒有在該範圍內的 {name} 版本",
  'engine.fit.updating': "正在為 {who} 把 {name} 更新到 {version}"
}
export default dict
