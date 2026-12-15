// Chinese (Simplified). Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}：已添加其他模组需要的 {mods}",
  'moddeps.notFound': "{instance}：{who} 需要 {dep}，但找不到适用于此 Minecraft 版本和模组加载器的版本",
  'engine.autodeps.title': "正在添加其他模组需要的模组",
  'engine.autodeps.finding': "正在查找 {id}（{by} 需要）",
  'moddeps.alsoUpdated': "{instance}：因为 {who} 需要 {range}，也把 {mod} 从 {from} 更新到了 {to}",
  'moddeps.loader.title': "需要更新的 {loader}",
  'moddeps.loader.body': "ResinCraft 可以把 {loader} 更新到这些模组接受的最新版本，然后安装它们。之后也可以在实例设置里更改加载器版本。",
  'moddeps.loader.update': "更新 {loader} 并安装",
  'moddeps.loader.done': "{instance}：{loader} 已更新到 {version}",
  'moddeps.loader.failed': "无法更新 {loader}：{error}",
  'engine.fit.checking': "正在检查 {name} 的哪个版本合适",
  'engine.fit.conflict': "未添加：{name} 需要 {dep} {range}，此实例的 {dep} 是 {have}，且没有适合所有模组的 {dep} 版本",
  'engine.fit.needsJava': "{name} 需要 Java {want}；Minecraft {mc} 运行在 Java {have} 上",
  'engine.fit.needsLoader': "{name} 需要 {loader} {want}；此实例是 {have}",
  'engine.fit.noLoader': "没有足够新的 Minecraft {mc} 版 {loader}",
  'engine.fit.refused': "未添加：{who} 需要 {name} {range}，而此 Minecraft 版本和加载器下没有在该范围内的 {name} 版本",
  'engine.fit.updating': "正在为 {who} 把 {name} 更新到 {version}"
}
export default dict
