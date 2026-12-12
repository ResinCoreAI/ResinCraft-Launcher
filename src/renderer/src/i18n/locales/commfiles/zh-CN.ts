// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "选择要发布的文件",
  "community.files.pickMany": "选择文件",
  "community.files.pickManyHint": "一个或多个文件，每个最大 {max}。版本、Minecraft 版本和加载器会从文件中读取。",
  "community.files.reading": "正在读取文件…",
  "community.files.remove": "移除此文件",
  "community.files.note.plugin": "这看起来是服务器插件（plugin.yml），不是模组。玩家无法把它添加到实例中。",
  "community.files.note.noInfo": "此文件中没有找到版本信息，请自行填写。",
  "community.files.note.anyVersion": "该文件声称可在任何 Minecraft 版本上运行。请选择你测试过的版本。",
  "community.files.note.trimmed": "它支持超过 {max} 个 Minecraft 版本，因此选择了最新的 {max} 个。",
  "community.files.mcAdd": "添加版本",
  "community.files.mcSearch": "搜索版本",
  "community.files.mcDone": "完成",
  "community.files.mcClear": "清空",
  "community.files.mcLine": "全部 {line}",
  "community.files.mcNone": "尚未选择",
  "community.files.mcRemove": "移除 {version}",
  "community.files.sendMany": {"one": "发布 {count} 个文件", "other": "发布 {count} 个文件"},
  "community.files.addedMany": {"one": "已添加 {count} 个文件", "other": "已添加 {count} 个文件"},
  "community.files.tooMany": "一次最多 {max} 个文件",
  "community.files.needs": "每个文件都需要版本、Minecraft 版本和加载器",
  "community.files.sameVersion": "相同版本的文件会显示在一起。",
}

export default dict
