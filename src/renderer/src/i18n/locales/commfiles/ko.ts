// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "게시할 파일 선택",
  "community.files.pickMany": "파일 선택",
  "community.files.pickManyHint": "파일 하나 이상, 각각 최대 {max}. 버전, Minecraft 버전, 로더는 파일에서 읽어 옵니다.",
  "community.files.reading": "파일 읽는 중…",
  "community.files.remove": "이 파일 빼기",
  "community.files.note.plugin": "모드가 아니라 서버 플러그인(plugin.yml)으로 보여요. 플레이어가 인스턴스에 추가할 수 없어요.",
  "community.files.note.noInfo": "이 파일에서 버전 정보를 찾지 못했어요. 직접 입력해 주세요.",
  "community.files.note.anyVersion": "이 파일은 모든 Minecraft 버전에서 돌아간다고 해요. 테스트한 버전을 고르세요.",
  "community.files.note.trimmed": "{max}개가 넘는 Minecraft 버전을 지원해서 최신 {max}개를 골랐어요.",
  "community.files.mcAdd": "버전 추가",
  "community.files.mcSearch": "버전 검색",
  "community.files.mcDone": "완료",
  "community.files.mcClear": "비우기",
  "community.files.mcLine": "{line} 전체",
  "community.files.mcNone": "아직 고른 버전이 없어요",
  "community.files.mcRemove": "{version} 빼기",
  "community.files.sendMany": {"one": "파일 {count}개 게시", "other": "파일 {count}개 게시"},
  "community.files.addedMany": {"one": "파일 {count}개를 추가했어요", "other": "파일 {count}개를 추가했어요"},
  "community.files.tooMany": "한 번에 최대 {max}개 파일",
  "community.files.needs": "파일마다 버전, Minecraft 버전, 로더가 필요해요",
  "community.files.sameVersion": "같은 버전의 파일은 함께 표시돼요.",
}

export default dict
