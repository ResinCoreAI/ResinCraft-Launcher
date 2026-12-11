// Japanese. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': 'Modの設定',
  'modSettings.modsTab': 'Mod',
  'modSettings.loading': '設定ファイルを探しています…',
  'modSettings.search': 'Modを検索',
  'modSettings.searchSettings': '設定を検索',
  'modSettings.files': { other: '{count}個のファイル' },
  'modSettings.off': '無効',
  'modSettings.other': 'その他の設定ファイル',
  'modSettings.noMods': '「{query}」に一致するModはありません。',
  'modSettings.none.title': 'まだ設定ファイルがありません',
  'modSettings.none.body': 'Modは、そのModを入れてゲームを初めて起動したときに設定ファイルを作成します。一度プレイしてから、ここに戻ってきてください。',
  'modSettings.pick': 'Modを選ぶと、その設定が表示されます。',

  'modSettings.appliesNow': 'すぐに反映',
  'modSettings.appliesNow.hint': 'このModはゲームの実行中に設定を読み込み直すため、保存するとすぐに変更が反映されます。',
  'modSettings.appliesRestart': '再起動後に反映',
  'modSettings.appliesRestart.hint': 'ゲームはこれらの設定を起動時に読み込みます。保存してからゲームを再起動すると反映されます。',
  'modSettings.restart': 'ゲームを再起動',
  'modSettings.restart.hint': '変更を保存してゲームを再起動し、元のワールドやサーバーに戻ります。',

  'modSettings.view.form': '設定',
  'modSettings.view.raw': 'テキスト',
  'modSettings.file': '設定ファイル',
  'modSettings.revert': '変更を元に戻す',
  'modSettings.saved': '{name} を保存しました',
  'modSettings.savedRestart': '{name} を保存しました。ゲームの再起動後に反映されます。',
  'modSettings.general': '一般',
  'modSettings.noForm': 'このファイルにはフォームで表示できる設定がありません。テキストとして編集してください。',
  'modSettings.parseError': 'このファイルを {format} として読み込めなかったため、テキストとして開きます：{error}',
  'modSettings.rawOnly': 'テキストで編集',
  'modSettings.noMatch': '「{query}」に一致する設定はありません。',
  'modSettings.list.add': '追加',
  'modSettings.list.remove': '{item} を削除',
  'modSettings.list.empty': 'リストは空です。',
  'modSettings.number.invalid': '数値を入力してください',
  'modSettings.number.range': '{min}～{max}',
  'modSettings.number.min': '{min} 以上',
  'modSettings.number.max': '{max} 以下',

  'modSettings.disk.changed': '編集中にこのファイルがディスク上で変更されました（ゲームが保存した可能性があります）。',
  'modSettings.disk.reload': '新しい内容を読み込む',
  'modSettings.disk.keep': '自分の変更を残す',
  'modSettings.disk.reloaded': '{name} がディスク上で変更されたため、読み込み直しました。',
  'modSettings.tooLarge': 'このファイルは大きすぎるため、ここでは編集できません（{size}）。代わりに「ファイル」タブで開いてください。',
  'modSettings.binary': 'このファイルはテキストではないため、ここでは編集できません。',
  'modSettings.missing': 'このファイルが見つかりません。Modが移動または削除した可能性があります。'
}

export default dict
