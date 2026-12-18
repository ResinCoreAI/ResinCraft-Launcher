// Korean. Game libraries: keys and {placeholders} match ../../en/gamelib.ts and the engine's gamelib.* strings.
import type { GameLibStrings } from './types'

const dict: GameLibStrings = {
  'gamelib.title': "게임 라이브러리",
  'gamelib.lead':
    "인스턴스를 여러 드라이브에 나눠 보관할 수 있어요. 각 게임 라이브러리에는 인스턴스 전체(월드, 모드, 설정 파일)가 들어가고, Minecraft의 공용 파일은 메인 라이브러리에 남아요. 인스턴스를 추가할 때 게임 라이브러리를 고르면 돼요.",
  'gamelib.main': "메인 라이브러리",
  'gamelib.onDrive': "{label} ({drive})",
  'gamelib.onDriveNoLabel': "드라이브 {drive}",
  'gamelib.number': "#{n}",
  'gamelib.default': "기본값",
  'gamelib.notConnected': "디스크가 연결되지 않음",
  'gamelib.missingHint': {
    other: "이 디스크에 인스턴스 {count}개가 있어요. 디스크를 연결하면 플레이할 수 있고, 원래 상태 그대로 돌아와요."
  },
  'gamelib.space': "전체 {total} 중 {free} 남음",
  'gamelib.instances': { other: "인스턴스 {count}개" },
  'gamelib.uses': "인스턴스가 {size} 사용 중",
  'gamelib.free': "{free} 남음",
  'gamelib.makeDefault': "기본값으로 설정",
  'gamelib.defaultSet': "이제부터 새 인스턴스는 {name}에 들어가요",
  'gamelib.add': "게임 라이브러리 추가…",
  'gamelib.addHint': "다른 드라이브의 폴더를 추가하면 그곳에도 인스턴스를 보관할 수 있어요.",
  'gamelib.added': "{path}이(가) 이제 게임 라이브러리예요",
  'gamelib.addTitle': "게임 라이브러리 추가",
  'gamelib.addSubtitle': '드라이브나 원하는 폴더를 고르세요. 그곳에 넣은 인스턴스는 그 안의 "instances" 폴더에 보관돼요.',
  'gamelib.addConfirm': "라이브러리 추가",
  'gamelib.addOk': "사용할 수 있어요. 그곳에 {free} 남아 있어요.",
  'gamelib.existing': {
    other: "이미 ResinCraft 인스턴스 {count}개가 있어요. 추가하면 라이브러리에 표시돼요."
  },
  'gamelib.noOtherDrives': "모든 드라이브에 이미 게임 라이브러리가 있어요. 하나 더 추가하려면 폴더를 입력하세요.",
  'gamelib.pickTitle': "게임 라이브러리로 쓸 폴더 선택",
  'gamelib.remove': "라이브러리 제거",
  'gamelib.removed': "{path}은(는) 더 이상 게임 라이브러리가 아니에요",
  'gamelib.removeTitle': "{name}을(를) 제거할까요?",
  'gamelib.removeHint': "ResinCraft가 더 이상 {path}을(를) 인스턴스 보관에 쓰지 않아요. 폴더 안의 파일은 하나도 삭제되지 않아요.",
  'gamelib.removeStuck': {
    other: "아직 인스턴스 {count}개가 남아 있어요. 먼저 다른 게임 라이브러리로 옮긴 뒤(인스턴스 → 설정 → 다른 게임 라이브러리로 이동) 이 라이브러리를 제거하세요."
  },
  'gamelib.forget': "라이브러리 등록 해제",
  'gamelib.forgetHint': {
    other: "디스크가 연결되어 있지 않고, 인스턴스 {count}개가 있었어요. 등록을 해제하면 여기에서 보이지 않게 돼요. 파일은 디스크의 {path}에 그대로 남고, 나중에 그 폴더를 다시 추가하면 돌아와요."
  },
  'gamelib.installTo': "설치 위치",
  'gamelib.tooSmall': "약 {need}가 필요한데, 그 드라이브에는 {free}만 남아 있어요.",
  'gamelib.choose.title': "어디에 설치할까요?",
  'gamelib.choose.titleNamed': "{name}을(를) 어디에 설치할까요?",
  'gamelib.choose.estimate': "약 {size}를 차지해요.",
  'gamelib.choose.install': "여기에 설치",
  'gamelib.section': "게임 라이브러리",
  'gamelib.move.button': "다른 게임 라이브러리로 이동…",
  'gamelib.move.closeFirst': "이동하려면 게임을 종료하세요.",
  'gamelib.move.title': "{name} 이동",
  'gamelib.move.subtitle':
    "먼저 복사하고 확인한 다음 이전 사본을 지워요. 취소하거나 문제가 생기면 지금 위치에 그대로 남아요.",
  'gamelib.move.confirm': "이동",
  'gamelib.move.done': "{name}이(가) 이제 {library}에 있어요",
  'gamelib.card.diskMissing': "디스크가 연결되지 않음",
  'gamelib.card.diskMissingToast': "{name}은(는) 연결되지 않은 디스크({path})에 있어요. 플레이하려면 디스크를 연결하세요.",

  'engine.gamelib.already': "{path}은(는) 이미 게임 라이브러리예요.",
  'engine.gamelib.alreadyThere': "{name}은(는) 이미 그 게임 라이브러리에 있어요.",
  'engine.gamelib.diskFull': "그 라이브러리의 드라이브가 가득 찼어요. 인스턴스는 원래 위치에 그대로 있어요.",
  'engine.gamelib.inTheWay': "{path}이(가) 이미 있어요. 먼저 옮기거나 이름을 바꾸세요.",
  'engine.gamelib.isHome': "런처 자체 폴더예요. 다른 드라이브의 폴더를 고르세요.",
  'engine.gamelib.isMain': "이미 메인 라이브러리예요.",
  'engine.gamelib.libNotConnected': "{path}의 디스크가 연결되어 있지 않아요. 디스크를 연결하거나 다른 게임 라이브러리를 고르세요.",
  'engine.gamelib.mainStays': "메인 라이브러리는 제거할 수 없어요. 대신 보관 위치를 바꾸세요.",
  'engine.gamelib.moveFailed': "인스턴스를 이동하지 못했어요({reason}). 원래 위치에 그대로 있어요.",
  'engine.gamelib.moving': "이 인스턴스를 다른 게임 라이브러리로 이동하는 중이에요. 끝날 때까지 기다려 주세요.",
  'engine.gamelib.nested': "그 폴더는 다른 게임 라이브러리 안에 있거나, 게임 라이브러리를 포함하고 있어요({path}). 별도의 폴더를 고르세요.",
  'engine.gamelib.nestedMain': "그 폴더는 메인 라이브러리({path}) 안에 있거나, 메인 라이브러리를 포함하고 있어요. 별도의 폴더를 고르세요.",
  'engine.gamelib.noRecycleBin': "{name}은(는) 휴지통이 없는 이동식 디스크에 있어서, 그곳에서 삭제하면 되돌릴 수 없어요. 먼저 다른 게임 라이브러리로 옮기거나, 폴더를 직접 삭제하세요.",
  'engine.gamelib.noSpace': "이동하려면 {need}가 필요한데, 그 드라이브에는 {free}만 남아 있어요.",
  'engine.gamelib.notConnected': "{name}은(는) 연결되지 않은 디스크({path})에 있어요. 플레이하려면 디스크를 연결하세요.",
  'engine.gamelib.notEmpty': "{path}에 아직 인스턴스 {count}개가 있어요. 먼저 다른 게임 라이브러리로 옮기세요.",
  'engine.gamelib.serversLeft': "{path}에 아직 서버 {count}개가 있습니다. 먼저 삭제하세요.",
  'engine.gamelib.notEmptyMissing': "{path}에 인스턴스 {count}개가 있었는데, 디스크가 연결되어 있지 않아요. 옮기려면 디스크를 연결하거나, 라이브러리 등록을 해제하세요.",
  'engine.gamelib.oneAtATime': "다른 인스턴스를 이동하는 중이에요. 끝날 때까지 기다려 주세요.",
  'engine.gamelib.running': "먼저 {name}을(를) 종료하세요. 아직 실행 중이에요.",
  'engine.gamelib.task': "{name}을(를) {path}(으)로 이동 중",
  'engine.gamelib.unknown': "그 게임 라이브러리는 이제 설정 → 저장소에 없어요.",
  'engine.gamelib.verifyFailed': "{path}이(가) 제대로 복사되지 않았어요. 인스턴스는 원래 위치에 그대로 있어요.",
  'engine.storage.isLibrary': "{path}은(는) 게임 라이브러리 중 하나예요. 그 밖의 폴더를 고르세요."
}

export default dict
