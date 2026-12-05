// Chinese (Simplified). Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}：已添加其他模组需要的 {mods}",
  'moddeps.notFound': "{instance}：{who} 需要 {dep}，但找不到适用于此 Minecraft 版本和模组加载器的版本",
  'engine.autodeps.title': "正在添加其他模组需要的模组",
  'engine.autodeps.finding': "正在查找 {id}（{by} 需要）"
}
export default dict
