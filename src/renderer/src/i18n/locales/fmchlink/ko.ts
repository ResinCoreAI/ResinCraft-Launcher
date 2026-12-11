// Korean. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "FreeMcHosting은 아직 ResinCraft Relay에서 쓸 수 없어요.",
  "servers.fmch.signInRelay": "FreeMcHosting을 쓰려면 계정에서 Microsoft 계정이나 Resin 계정으로 로그인하세요.",
  "servers.fmch.linkWaiting": "브라우저의 FreeMcHosting 페이지에서 연결을 승인하세요. 끝나면 이 창이 저절로 바뀌어요.",
  "servers.fmch.error.pending": "FreeMcHosting에서 연결을 승인하기를 기다리는 중이에요.",
  "servers.fmch.error.linkExpired": "연결이 너무 오래 걸렸거나 만료됐어요. 닫고 다시 시도하세요.",
  "servers.fmch.error.linkCancelled": "FreeMcHosting에서 연결이 취소됐어요.",
  "servers.fmch.error.unavailable": "FreeMcHosting은 아직 ResinCraft Relay에서 쓸 수 없어요.",
  "servers.fmch.error.needsAccount": "FreeMcHosting을 쓰려면 Microsoft 계정이나 Resin 계정으로 로그인하세요.",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "플레이어는 런처에서 FreeMcHosting 계정을 연결하고 릴레이를 통해 FreeMcHosting 서버를 관리해요. 릴레이가 FreeMcHosting 토큰과 파트너 키를 보관해요.",
  "servers.admin.fmch.notSetUp": "연결이 꺼져 있어요: relay.toml의 [fmch]에 {keys}을(를) 설정하세요.",
  "servers.admin.fmch.noPartner": "[fmch] api_key와 api_base를 설정하기 전까지 Microsoft 플레이어용 계정 만들기는 꺼져 있어요.",
  "servers.admin.fmch.callback": "FreeMcHosting은 플레이어의 브라우저를 {url}(으)로 돌려보내요.",
  "servers.admin.fmch.linked": "연결된 계정",
  "servers.admin.fmch.calls": "오늘 FreeMcHosting 호출 (UTC)",
  "servers.admin.fmch.errors": "최근 오류",
  "servers.admin.fmch.players": "연결된 플레이어",
  "servers.admin.fmch.col.fmch": "FMCH 계정",
  "servers.admin.fmch.col.linked": "연결됨",
  "servers.admin.fmch.col.last": "마지막 사용",
  "servers.admin.fmch.unlink": "연결 해제",
  "servers.admin.fmch.unlinkTitle": "{name}의 연결을 해제할까요?",
  "servers.admin.fmch.unlinkBody": "FreeMcHosting 계정 {account}의 연결을 해제해요. 릴레이가 토큰을 취소하고 지워요. 런처에서 다시 연결할 수 있어요.",
  "servers.admin.fmch.unlinked": "{name}의 연결을 해제했어요",
  "servers.admin.fmch.empty": "아직 아무도 FreeMcHosting을 연결하지 않았어요.",
  "servers.admin.fmch.noErrors": "오류가 없어요.",
}
export default dict
