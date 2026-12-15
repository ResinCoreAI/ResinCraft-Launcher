// Korean. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: 다른 모드에 필요한 {mods}을(를) 추가했습니다",
  'moddeps.notFound': "{instance}: {who}에 {dep}이(가) 필요하지만 이 Minecraft 버전과 모드 로더용을 찾지 못했습니다",
  'engine.autodeps.title': "다른 모드에 필요한 모드 추가 중",
  'engine.autodeps.finding': "{id} 찾는 중 ({by}에 필요)",
  'moddeps.alsoUpdated': "{instance}: {who}에 {range}이(가) 필요해서 {mod}도 {from} → {to}(으)로 업데이트했습니다",
  'moddeps.loader.title': "더 새로운 {loader}이(가) 필요합니다",
  'moddeps.loader.body': "ResinCraft가 {loader}을(를) 이 모드들이 받아들이는 최신 버전으로 업데이트한 뒤 설치할 수 있습니다. 로더 버전은 나중에 인스턴스 설정에서 바꿀 수 있습니다.",
  'moddeps.loader.update': "{loader} 업데이트 후 설치",
  'moddeps.loader.done': "{instance}: {loader}을(를) {version}(으)로 업데이트했습니다",
  'moddeps.loader.failed': "{loader}을(를) 업데이트할 수 없습니다: {error}",
  'engine.fit.checking': "{name}의 맞는 버전을 확인하는 중",
  'engine.fit.conflict': "추가하지 않음: {name}에 {dep} {range}이(가) 필요하지만 이 인스턴스의 {dep}은(는) {have}이고, 모든 모드에 맞는 {dep} 버전이 없습니다",
  'engine.fit.needsJava': "{name}에 Java {want}이(가) 필요합니다. Minecraft {mc}은(는) Java {have}에서 실행됩니다",
  'engine.fit.needsLoader': "{name}에 {loader} {want}이(가) 필요합니다. 이 인스턴스는 {have}입니다",
  'engine.fit.noLoader': "Minecraft {mc}용 {loader} 중 충분히 새로운 버전이 없습니다",
  'engine.fit.refused': "추가하지 않음: {who}에 {name} {range}이(가) 필요하지만 이 Minecraft 버전과 로더용 {name} 중 그 범위에 드는 버전이 없습니다",
  'engine.fit.updating': "{who}을(를) 위해 {name}을(를) {version}(으)로 업데이트하는 중"
}
export default dict
