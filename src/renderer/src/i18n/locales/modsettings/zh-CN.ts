// Simplified Chinese. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': '模组设置',
  'modSettings.modsTab': '模组',
  'modSettings.loading': '正在查找配置文件…',
  'modSettings.search': '搜索模组',
  'modSettings.searchSettings': '搜索设置',
  'modSettings.files': { other: '{count} 个文件' },
  'modSettings.off': '已停用',
  'modSettings.other': '其他配置文件',
  'modSettings.noMods': '没有与“{query}”匹配的模组。',
  'modSettings.none.title': '还没有配置文件',
  'modSettings.none.body': '模组会在游戏第一次带着它们启动时写入配置文件。先玩一次，再回到这里。',
  'modSettings.pick': '选择一个模组，查看它的设置。',

  'modSettings.appliesNow': '立即生效',
  'modSettings.appliesNow.hint': '这个模组会在游戏运行时重新加载设置，所以保存后更改马上生效。',
  'modSettings.appliesRestart': '重启后生效',
  'modSettings.appliesRestart.hint': '游戏在启动时读取这些设置。保存后重启游戏即可使用。',
  'modSettings.restart': '重启游戏',
  'modSettings.restart.hint': '保存你的更改，然后重启游戏，并带你回到原来的世界或服务器。',

  'modSettings.view.form': '设置',
  'modSettings.view.raw': '原始文本',
  'modSettings.file': '配置文件',
  'modSettings.revert': '撤销更改',
  'modSettings.saved': '已保存 {name}',
  'modSettings.savedRestart': '已保存 {name}，游戏重启后生效。',
  'modSettings.general': '常规',
  'modSettings.noForm': '此文件没有表单可以显示的设置，请以原始文本编辑。',
  'modSettings.parseError': '无法将此文件读取为 {format}，因此以原始文本打开：{error}',
  'modSettings.rawOnly': '以原始文本编辑',
  'modSettings.noMatch': '没有与“{query}”匹配的设置。',
  'modSettings.list.add': '添加',
  'modSettings.list.remove': '移除 {item}',
  'modSettings.list.empty': '列表为空。',
  'modSettings.number.invalid': '请输入数字',
  'modSettings.number.range': '{min} 到 {max}',
  'modSettings.number.min': '至少 {min}',
  'modSettings.number.max': '最多 {max}',

  'modSettings.disk.changed': '你编辑期间，此文件已在磁盘上被更改（可能是游戏保存了它）。',
  'modSettings.disk.reload': '加载新版本',
  'modSettings.disk.keep': '保留我的更改',
  'modSettings.disk.reloaded': '{name} 已在磁盘上更改，已重新加载。',
  'modSettings.tooLarge': '此文件太大，无法在这里编辑（{size}）。请改在“文件”标签页中打开。',
  'modSettings.binary': '此文件不是文本，无法在这里编辑。',
  'modSettings.missing': '此文件已不存在。可能是模组移动或删除了它。'
}

export default dict
