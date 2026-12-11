// Traditional Chinese. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': '模組設定',
  'modSettings.modsTab': '模組',
  'modSettings.loading': '正在尋找設定檔…',
  'modSettings.search': '搜尋模組',
  'modSettings.searchSettings': '搜尋設定',
  'modSettings.files': { other: '{count} 個檔案' },
  'modSettings.off': '已停用',
  'modSettings.other': '其他設定檔',
  'modSettings.noMods': '沒有符合「{query}」的模組。',
  'modSettings.none.title': '還沒有設定檔',
  'modSettings.none.body': '模組會在遊戲第一次搭配它們啟動時寫入設定檔。先玩一次，再回到這裡。',
  'modSettings.pick': '選擇一個模組，查看它的設定。',

  'modSettings.appliesNow': '立即生效',
  'modSettings.appliesNow.hint': '這個模組會在遊戲執行時重新載入設定，所以儲存後變更馬上生效。',
  'modSettings.appliesRestart': '重新啟動後生效',
  'modSettings.appliesRestart.hint': '遊戲會在啟動時讀取這些設定。儲存後重新啟動遊戲即可使用。',
  'modSettings.restart': '重新啟動遊戲',
  'modSettings.restart.hint': '儲存你的變更，接著重新啟動遊戲，並帶你回到原本的世界或伺服器。',

  'modSettings.view.form': '設定',
  'modSettings.view.raw': '純文字',
  'modSettings.file': '設定檔',
  'modSettings.revert': '復原變更',
  'modSettings.saved': '已儲存 {name}',
  'modSettings.savedRestart': '已儲存 {name}，遊戲重新啟動後生效。',
  'modSettings.general': '一般',
  'modSettings.noForm': '此檔案沒有表單可以顯示的設定，請以純文字編輯。',
  'modSettings.parseError': '無法將此檔案讀取為 {format}，因此以純文字開啟：{error}',
  'modSettings.rawOnly': '以純文字編輯',
  'modSettings.noMatch': '沒有符合「{query}」的設定。',
  'modSettings.list.add': '新增',
  'modSettings.list.remove': '移除 {item}',
  'modSettings.list.empty': '清單是空的。',
  'modSettings.number.invalid': '請輸入數字',
  'modSettings.number.range': '{min} 到 {max}',
  'modSettings.number.min': '至少 {min}',
  'modSettings.number.max': '最多 {max}',

  'modSettings.disk.changed': '你編輯期間，此檔案已在磁碟上變更（可能是遊戲儲存了它）。',
  'modSettings.disk.reload': '載入新版本',
  'modSettings.disk.keep': '保留我的變更',
  'modSettings.disk.reloaded': '{name} 已在磁碟上變更，已重新載入。',
  'modSettings.tooLarge': '此檔案太大，無法在這裡編輯（{size}）。請改在「檔案」分頁中開啟。',
  'modSettings.binary': '此檔案不是文字檔，無法在這裡編輯。',
  'modSettings.missing': '此檔案已不存在。可能是模組移動或刪除了它。'
}

export default dict
