// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Dev Mod（{count}）",
  "servers.admin.dev.mods.lead": "release-dev-mod.bat でアップロードした、自分たちの Mod の最新 jar です。開発者とランチャー管理者には、GitHub に公開される前でもその Mod のバージョンとして表示されます。新しいバージョンは古いものを置き換えます。",
  "servers.admin.dev.mods.none": "Dev Mod はまだありません。",
  "servers.admin.dev.mods.files": {"other": "{count} ファイル"},
  "servers.admin.dev.mods.partly": "{count} ファイル中 {ready} ファイルをアップロード済み",
  "servers.admin.dev.mods.remove": "削除",
  "servers.admin.dev.mods.removeTitle": "Dev Mod を削除",
  "servers.admin.dev.mods.removeConfirm": "{name} {version} の Dev ビルドを削除しますか？プレイヤーがインストール済みのものはそのまま残ります。",
  "servers.admin.dev.mods.removed": "{name} を削除しました",
}

export default dict
