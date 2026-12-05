// Chinese (Traditional). Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}：已加入其他模組需要的 {mods}",
  'moddeps.notFound': "{instance}：{who} 需要 {dep}，但找不到適用於此 Minecraft 版本和模組載入器的版本",
  'engine.autodeps.title': "正在加入其他模組需要的模組",
  'engine.autodeps.finding': "正在尋找 {id}（{by} 需要）"
}
export default dict
