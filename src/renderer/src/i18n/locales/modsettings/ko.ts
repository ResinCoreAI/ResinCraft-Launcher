// Korean. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': '모드 설정',
  'modSettings.modsTab': '모드',
  'modSettings.loading': '설정 파일을 찾는 중…',
  'modSettings.search': '모드 검색',
  'modSettings.searchSettings': '설정 검색',
  'modSettings.files': { other: '파일 {count}개' },
  'modSettings.off': '꺼짐',
  'modSettings.other': '기타 설정 파일',
  'modSettings.noMods': '“{query}”와(과) 일치하는 모드가 없어요.',
  'modSettings.none.title': '아직 설정 파일이 없어요',
  'modSettings.none.body': '모드는 그 모드와 함께 게임을 처음 시작할 때 설정 파일을 만들어요. 한 번 플레이한 다음 여기로 돌아오세요.',
  'modSettings.pick': '모드를 선택하면 설정을 볼 수 있어요.',

  'modSettings.appliesNow': '바로 적용',
  'modSettings.appliesNow.hint': '이 모드는 게임 실행 중에 설정을 다시 불러오므로, 저장하는 즉시 변경 사항이 적용돼요.',
  'modSettings.appliesRestart': '다시 시작 후 적용',
  'modSettings.appliesRestart.hint': '게임은 시작할 때 이 설정을 읽어요. 저장한 다음 게임을 다시 시작해야 적용돼요.',
  'modSettings.restart': '게임 다시 시작',
  'modSettings.restart.hint': '변경 사항을 저장한 뒤 게임을 다시 시작하고, 원래 있던 월드나 서버로 돌아가요.',

  'modSettings.view.form': '설정',
  'modSettings.view.raw': '텍스트',
  'modSettings.file': '설정 파일',
  'modSettings.revert': '변경 취소',
  'modSettings.saved': '{name} 저장됨',
  'modSettings.savedRestart': '{name} 저장됨. 게임을 다시 시작하면 적용돼요.',
  'modSettings.general': '일반',
  'modSettings.noForm': '이 파일에는 양식으로 보여 줄 수 있는 설정이 없어요. 텍스트로 편집하세요.',
  'modSettings.parseError': '이 파일을 {format}(으)로 읽을 수 없어서 텍스트로 열어요: {error}',
  'modSettings.rawOnly': '텍스트로 편집',
  'modSettings.noMatch': '“{query}”와(과) 일치하는 설정이 없어요.',
  'modSettings.list.add': '추가',
  'modSettings.list.remove': '{item} 제거',
  'modSettings.list.empty': '목록이 비어 있어요.',
  'modSettings.number.invalid': '숫자를 입력하세요',
  'modSettings.number.range': '{min}~{max}',
  'modSettings.number.min': '{min} 이상',
  'modSettings.number.max': '{max} 이하',

  'modSettings.disk.changed': '편집하는 동안 디스크에서 이 파일이 바뀌었어요(게임이 저장했을 수 있어요).',
  'modSettings.disk.reload': '새 버전 불러오기',
  'modSettings.disk.keep': '내 변경 사항 유지',
  'modSettings.disk.reloaded': '디스크에서 {name}이(가) 바뀌어서 다시 불러왔어요.',
  'modSettings.tooLarge': '이 파일은 여기서 편집하기엔 너무 커요({size}). 대신 파일 탭에서 여세요.',
  'modSettings.binary': '텍스트 파일이 아니라서 여기서 편집할 수 없어요.',
  'modSettings.missing': '이 파일이 없어졌어요. 모드가 옮기거나 삭제했을 수 있어요.'
}

export default dict
