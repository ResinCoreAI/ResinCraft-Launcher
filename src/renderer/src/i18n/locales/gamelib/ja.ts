// Japanese. Game libraries: keys and {placeholders} match ../../en/gamelib.ts and the engine's gamelib.* strings.
import type { GameLibStrings } from './types'

const dict: GameLibStrings = {
  'gamelib.title': "ゲームライブラリ",
  'gamelib.lead':
    "インスタンスを複数のドライブに置けます。各ゲームライブラリにはインスタンス全体(ワールド、Mod、設定ファイル)が入り、Minecraft の共有ファイルはメインライブラリに残ります。インスタンスを追加するときにゲームライブラリを選びます。",
  'gamelib.main': "メインライブラリ",
  'gamelib.onDrive': "{label} ({drive})",
  'gamelib.onDriveNoLabel': "ドライブ {drive}",
  'gamelib.number': "#{n}",
  'gamelib.default': "既定",
  'gamelib.notConnected': "ディスクが接続されていません",
  'gamelib.missingHint': {
    other: "このディスクには {count} 個のインスタンスがあります。接続すればプレイでき、元のままの状態で戻ります。"
  },
  'gamelib.space': "空き {free} / 全体 {total}",
  'gamelib.instances': { other: "{count} 個のインスタンス" },
  'gamelib.uses': "インスタンスの使用量: {size}",
  'gamelib.free': "空き {free}",
  'gamelib.makeDefault': "既定にする",
  'gamelib.defaultSet': "今後、新しいインスタンスは {name} に入ります",
  'gamelib.add': "ゲームライブラリを追加…",
  'gamelib.addHint': "別のドライブのフォルダーを追加すると、そこにもインスタンスを置けます。",
  'gamelib.added': "{path} をゲームライブラリにしました",
  'gamelib.addTitle': "ゲームライブラリを追加",
  'gamelib.addSubtitle': "ドライブまたは任意のフォルダーを選んでください。そこに置くインスタンスは、その中の「instances」フォルダーに保存されます。",
  'gamelib.addConfirm': "ライブラリを追加",
  'gamelib.addOk': "使用できます。空きは {free} です。",
  'gamelib.existing': {
    other: "すでに {count} 個の ResinCraft インスタンスがあります。追加するとライブラリに表示されます。"
  },
  'gamelib.noOtherDrives': "すべてのドライブにゲームライブラリがあります。別のライブラリを追加するには、フォルダーを入力してください。",
  'gamelib.pickTitle': "ゲームライブラリにするフォルダーを選択",
  'gamelib.remove': "ライブラリを削除",
  'gamelib.removed': "{path} はゲームライブラリではなくなりました",
  'gamelib.removeTitle': "{name} を削除しますか?",
  'gamelib.removeHint': "ResinCraft は {path} をインスタンスの保存先として使わなくなります。フォルダー内のものは何も削除されません。",
  'gamelib.removeStuck': {
    other: "まだ {count} 個のインスタンスがあります。先に別のゲームライブラリへ移動してから(インスタンス → 設定 → 別のゲームライブラリへ移動)、このライブラリを削除してください。"
  },
  'gamelib.forget': "ライブラリの登録を解除",
  'gamelib.forgetHint': {
    other: "ディスクが接続されておらず、{count} 個のインスタンスがありました。登録を解除するとここには表示されなくなりますが、ファイルはディスクの {path} に残ります。後でそのフォルダーをもう一度追加すれば元に戻ります。"
  },
  'gamelib.installTo': "インストール先",
  'gamelib.tooSmall': "約 {need} 必要ですが、そのドライブの空きは {free} しかありません。",
  'gamelib.choose.title': "どこにインストールしますか?",
  'gamelib.choose.titleNamed': "{name} をどこにインストールしますか?",
  'gamelib.choose.estimate': "約 {size} 使用します。",
  'gamelib.choose.install': "ここにインストール",
  'gamelib.section': "ゲームライブラリ",
  'gamelib.move.button': "別のゲームライブラリへ移動…",
  'gamelib.move.closeFirst': "移動するにはゲームを終了してください。",
  'gamelib.move.title': "{name} を移動",
  'gamelib.move.subtitle':
    "まずコピーして確認し、それから古いコピーを削除します。キャンセルした場合や問題が起きた場合は、今の場所に残ります。",
  'gamelib.move.confirm': "移動",
  'gamelib.move.done': "{name} を {library} に移動しました",
  'gamelib.card.diskMissing': "ディスクが接続されていません",
  'gamelib.card.diskMissingToast': "{name} は接続されていないディスク({path})にあります。プレイするには接続してください。",

  'engine.gamelib.already': "{path} はすでにゲームライブラリです。",
  'engine.gamelib.alreadyThere': "{name} はすでにそのゲームライブラリにあります。",
  'engine.gamelib.diskFull': "そのライブラリのドライブがいっぱいです。インスタンスは元の場所に残っています。",
  'engine.gamelib.inTheWay': "{path} はすでに存在します。先に移動するか名前を変更してください。",
  'engine.gamelib.isHome': "そこはランチャー自身のフォルダーです。別のドライブのフォルダーを選んでください。",
  'engine.gamelib.isMain': "そこはすでにメインライブラリです。",
  'engine.gamelib.libNotConnected': "{path} のディスクが接続されていません。接続するか、別のゲームライブラリを選んでください。",
  'engine.gamelib.mainStays': "メインライブラリは削除できません。代わりに保存場所を変更してください。",
  'engine.gamelib.moveFailed': "インスタンスを移動できませんでした({reason})。元の場所に残っています。",
  'engine.gamelib.moving': "このインスタンスは別のゲームライブラリへ移動中です。完了するまでお待ちください。",
  'engine.gamelib.nested': "そのフォルダーは別のゲームライブラリの中にあるか、ゲームライブラリを含んでいます({path})。独立したフォルダーを選んでください。",
  'engine.gamelib.nestedMain': "そのフォルダーはメインライブラリ({path})の中にあるか、メインライブラリを含んでいます。独立したフォルダーを選んでください。",
  'engine.gamelib.noRecycleBin': "{name} はごみ箱のないリムーバブルディスクにあるため、そこで削除すると元に戻せません。先に別のゲームライブラリへ移動するか、フォルダーをご自身で削除してください。",
  'engine.gamelib.noSpace': "移動には {need} 必要ですが、そのドライブの空きは {free} しかありません。",
  'engine.gamelib.notConnected': "{name} は接続されていないディスク({path})にあります。プレイするには接続してください。",
  'engine.gamelib.notEmpty': "{path} にはまだ {count} 個のインスタンスがあります。先に別のゲームライブラリへ移動してください。",
  'engine.gamelib.serversLeft': "{path} にはまだ {count} 個のサーバーがあります。先に削除してください。",
  'engine.gamelib.notEmptyMissing': "{path} には {count} 個のインスタンスがありましたが、ディスクが接続されていません。接続して移動するか、ライブラリの登録を解除してください。",
  'engine.gamelib.oneAtATime': "別のインスタンスを移動中です。完了するまでお待ちください。",
  'engine.gamelib.running': "先に {name} を終了してください。まだ実行中です。",
  'engine.gamelib.task': "{name} を {path} に移動中",
  'engine.gamelib.unknown': "そのゲームライブラリはもう「設定 → ストレージ」にありません。",
  'engine.gamelib.verifyFailed': "{path} を正しくコピーできませんでした。インスタンスは元の場所に残っています。",
  'engine.storage.isLibrary': "{path} はゲームライブラリの 1 つです。その外のフォルダーを選んでください。"
}

export default dict
