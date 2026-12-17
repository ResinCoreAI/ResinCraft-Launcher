// Korean. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': '접속하면 켜기',
  'together.wake.hint':
    '서버가 잠들어 있을 때 {address}(으)로 접속한 플레이어가 서버를 켭니다. ResinCraft에서 접속한 플레이어는 서버가 켜지는 대로 들어가고, 다른 플레이어는 1분쯤 뒤에 다시 접속하라는 안내를 받아요. 켤 때마다 FreeMcHosting 크레딧이 사용됩니다.',
  'together.wake.credits': '크레딧이 {credits}개 있어요.',
  'together.wake.off': '끔',
  'together.wake.friends': '친구와 화이트리스트',
  'together.wake.anyone': '누구나',
  'together.wake.set.off': '이제 아무도 접속해서 {address}을(를) 켤 수 없어요',
  'together.wake.set.friends': '이제 친구와 화이트리스트 플레이어가 접속해서 {address}을(를) 켤 수 있어요',
  'together.wake.set.anyone': '이제 누구나 접속해서 {address}을(를) 켤 수 있어요',

  'together.host.button': '서버 열기',
  'together.host.buttonHint': '이 인스턴스를 서버로 열기 (이 PC 또는 FreeMcHosting)',
  'together.host.create': '만들고 업로드',
  'together.host.fmchHint':
    '서버가 만들어지면 {name}의 모드와 설정 파일이 업로드돼요. 게임 창에서만 동작하는 모드는 빠집니다.',
  'together.host.fmchNo':
    'FreeMcHosting은 인스턴스로 만든 바닐라와 Fabric 서버만 돌릴 수 있어요. {name}은(는) 이 PC에서 서버로 열어 주세요.',
  'together.host.onPc': '이 PC에서',
  'together.host.uploaded': '파일이 이제 {name}에 있어요',
  'together.host.failed': '{name}에 파일을 업로드하지 못했어요: {error}',
  'together.host.ready': '{name} 준비 완료',
  'together.host.openServer': '서버 열기',
  'together.host.sendTitle': '친구에게 인스턴스 보내기',
  'together.host.sendHint':
    '채팅으로 보내세요. 같은 모드 그대로 친구의 라이브러리에 들어가서 바로 접속할 수 있어요.',
  'together.host.send': '{name} 보내기',
  'together.host.addressTitle': '주소 알려 주기',
  'together.host.addressFmch':
    '서버 페이지에서 ResinCraft 주소를 고르세요. 친구는 그 주소로 접속하고, 서버가 잠들어 있으면 접속할 때 서버가 켜져요.',
  'together.host.addressPc': '서버를 켜세요. 친구가 접속할 주소는 서버 페이지에 나와요.',
  'together.sync.from': '원본 인스턴스',
  'together.sync.hint':
    '동기화하면 인스턴스의 모드와 설정 파일을 다시 업로드하고, 인스턴스에 더 이상 없는 모드는 빼요. 적용하려면 서버를 다시 시작하세요.',
  'together.sync.button': '동기화',
  'together.sync.done': '{name}이(가) 인스턴스와 동기화됐어요',
  'together.host.droppedHint': '게임 창에서만 동작하는 모드예요. 친구는 보낸 인스턴스에서 그대로 쓸 수 있어요.',

  'engine.fmch.wake.title': '{address} 켜는 중',
  'engine.fmch.wake.knocking': '서버에 시작을 요청하는 중…',
  'engine.fmch.wake.starting': '서버 시작 중… {secs}초',
  'engine.fmch.wake.said': '서버가 시작되지 않았어요: {reason}',
  'engine.fmch.host.title': 'FreeMcHosting에서 {name} 서버 여는 중',
  'engine.fmch.host.building': '서버 파일 만드는 중…',
  'engine.fmch.software.title': '{name}을(를) {software} {version}(으)로 전환하는 중',
  'engine.fmch.software.getting': '{software} {version} 받는 중…',
  'engine.fmch.software.stopping': '서버 중지 중…',
  'engine.fmch.software.starting': '서버 시작 중…',
  'engine.fmch.software.unsupported': '런처는 FreeMcHosting 서버에 {software}을(를) 설치할 수 없어요.',
  'engine.fmch.host.uploading': '{file} 업로드 중',
  'engine.fmch.host.tooBig': '{file}은(는) 너무 커서 FreeMcHosting에 업로드할 수 없어요.',
  'engine.fmch.host.unsupported':
    'FreeMcHosting은 인스턴스로 만든 바닐라와 Fabric 서버만 돌릴 수 있어요. 이 {loader} 인스턴스는 이 PC에서 서버로 열어 주세요.',
  'engine.fmch.wake.notStarted':
    '서버가 시작되지 않았어요. 주인이 서버를 켜는 걸 허용하지 않았거나 FreeMcHosting 크레딧이 떨어졌을 수 있어요.'
}

export default dict
