// Korean. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: 다른 모드에 필요한 {mods}을(를) 추가했습니다",
  'moddeps.notFound': "{instance}: {who}에 {dep}이(가) 필요하지만 이 Minecraft 버전과 모드 로더용을 찾지 못했습니다",
  'engine.autodeps.title': "다른 모드에 필요한 모드 추가 중",
  'engine.autodeps.finding': "{id} 찾는 중 ({by}에 필요)"
}
export default dict
