// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "選擇要發布的檔案",
  "community.files.pickMany": "選擇檔案",
  "community.files.pickManyHint": "一個或多個檔案，每個最大 {max}。版本、Minecraft 版本和載入器會從檔案讀取。",
  "community.files.reading": "正在讀取檔案…",
  "community.files.remove": "移除此檔案",
  "community.files.note.plugin": "這看起來是伺服器外掛（plugin.yml），不是模組。玩家無法把它加入實例。",
  "community.files.note.noInfo": "此檔案中找不到版本資訊，請自行填寫。",
  "community.files.note.anyVersion": "此檔案聲稱可在任何 Minecraft 版本上執行。請選擇你測試過的版本。",
  "community.files.note.trimmed": "它支援超過 {max} 個 Minecraft 版本，因此選擇了最新的 {max} 個。",
  "community.files.mcAdd": "新增版本",
  "community.files.mcSearch": "搜尋版本",
  "community.files.mcDone": "完成",
  "community.files.mcClear": "清除",
  "community.files.mcLine": "全部 {line}",
  "community.files.mcNone": "尚未選擇",
  "community.files.mcRemove": "移除 {version}",
  "community.files.sendMany": {"one": "發布 {count} 個檔案", "other": "發布 {count} 個檔案"},
  "community.files.addedMany": {"one": "已新增 {count} 個檔案", "other": "已新增 {count} 個檔案"},
  "community.files.tooMany": "一次最多 {max} 個檔案",
  "community.files.needs": "每個檔案都需要版本、Minecraft 版本和載入器",
  "community.files.sameVersion": "相同版本的檔案會顯示在一起。",
}

export default dict
