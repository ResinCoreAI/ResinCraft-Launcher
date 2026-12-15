// Japanese. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: 他のMODが必要とする {mods} を追加しました",
  'moddeps.notFound': "{instance}: {who} には {dep} が必要ですが、このMinecraftバージョンとMODローダー用のものが見つかりませんでした",
  'engine.autodeps.title': "他のMODが必要とするMODを追加しています",
  'engine.autodeps.finding': "{id} を検索中（{by} が必要）",
  'moddeps.alsoUpdated': "{instance}: {who} が {range} を必要とするため、{mod} も {from} → {to} に更新しました",
  'moddeps.loader.title': "より新しい {loader} が必要です",
  'moddeps.loader.body': "ResinCraft は {loader} をこれらのMODが対応する最新バージョンに更新してから、MODをインストールできます。ローダーのバージョンは後からインスタンス設定で変更できます。",
  'moddeps.loader.update': "{loader} を更新してインストール",
  'moddeps.loader.done': "{instance}: {loader} を {version} に更新しました",
  'moddeps.loader.failed': "{loader} を更新できませんでした: {error}",
  'engine.fit.checking': "{name} の合うバージョンを確認中",
  'engine.fit.conflict': "追加しませんでした: {name} には {dep} {range} が必要ですが、このインスタンスの {dep} は {have} で、すべてのMODに合う {dep} のバージョンがありません",
  'engine.fit.needsJava': "{name} には Java {want} が必要です。Minecraft {mc} は Java {have} で動きます",
  'engine.fit.needsLoader': "{name} には {loader} {want} が必要です。このインスタンスは {have} です",
  'engine.fit.noLoader': "Minecraft {mc} 用の {loader} に十分新しいバージョンがありません",
  'engine.fit.refused': "追加しませんでした: {who} には {name} {range} が必要ですが、このMinecraftバージョンとローダー用の {name} にその範囲のバージョンがありません",
  'engine.fit.updating': "{who} のために {name} を {version} に更新中"
}
export default dict
