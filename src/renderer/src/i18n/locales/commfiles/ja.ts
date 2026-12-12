// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "投稿するファイルを選ぶ",
  "community.files.pickMany": "ファイルを選ぶ",
  "community.files.pickManyHint": "1つ以上のファイル（各最大{max}）。バージョン、Minecraftのバージョン、ローダーはファイルから読み取られます。",
  "community.files.reading": "ファイルを読み取り中…",
  "community.files.remove": "このファイルを外す",
  "community.files.note.plugin": "これはModではなくサーバープラグイン（plugin.yml）のようです。プレイヤーはインスタンスに追加できません。",
  "community.files.note.noInfo": "このファイルにはバージョンの情報がありませんでした。自分で入力してください。",
  "community.files.note.anyVersion": "このファイルはどのMinecraftバージョンでも動くとしています。テストしたバージョンを選んでください。",
  "community.files.note.trimmed": "{max}を超えるMinecraftバージョンに対応しているため、新しい順に{max}個を選びました。",
  "community.files.mcAdd": "バージョンを追加",
  "community.files.mcSearch": "バージョンを検索",
  "community.files.mcDone": "完了",
  "community.files.mcClear": "クリア",
  "community.files.mcLine": "{line} をすべて",
  "community.files.mcNone": "まだ選ばれていません",
  "community.files.mcRemove": "{version} を外す",
  "community.files.sendMany": {"one": "{count}個のファイルを投稿", "other": "{count}個のファイルを投稿"},
  "community.files.addedMany": {"one": "{count}個のファイルを追加しました", "other": "{count}個のファイルを追加しました"},
  "community.files.tooMany": "一度に最大{max}個のファイルまで",
  "community.files.needs": "各ファイルにはバージョン、Minecraftのバージョン、ローダーが必要です",
  "community.files.sameVersion": "同じバージョンのファイルはまとめて表示されます。",
}

export default dict
