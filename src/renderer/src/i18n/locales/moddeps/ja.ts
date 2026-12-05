// Japanese. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: 他のMODが必要とする {mods} を追加しました",
  'moddeps.notFound': "{instance}: {who} には {dep} が必要ですが、このMinecraftバージョンとMODローダー用のものが見つかりませんでした",
  'engine.autodeps.title': "他のMODが必要とするMODを追加しています",
  'engine.autodeps.finding': "{id} を検索中（{by} が必要）"
}
export default dict
