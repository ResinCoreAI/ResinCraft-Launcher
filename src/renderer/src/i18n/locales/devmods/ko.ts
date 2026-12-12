// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Dev 모드 ({count})",
  "servers.admin.dev.mods.lead": "release-dev-mod.bat으로 올린 우리 모드의 최신 jar입니다. 개발자와 런처 관리자는 GitHub에 올라가기 전에도 각각을 그 모드의 버전으로 받습니다. 새 버전은 이전 버전을 대체합니다.",
  "servers.admin.dev.mods.none": "아직 Dev 모드가 없습니다.",
  "servers.admin.dev.mods.files": {"other": "파일 {count}개"},
  "servers.admin.dev.mods.partly": "파일 {count}개 중 {ready}개 업로드됨",
  "servers.admin.dev.mods.remove": "삭제",
  "servers.admin.dev.mods.removeTitle": "Dev 모드 삭제",
  "servers.admin.dev.mods.removeConfirm": "{name} {version}의 Dev 빌드를 삭제할까요? 플레이어가 설치한 것은 그대로 남습니다.",
  "servers.admin.dev.mods.removed": "{name} 삭제됨",
}

export default dict
