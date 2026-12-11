// Traditional Chinese. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "ResinCraft Relay 目前還不支援 FreeMcHosting。",
  "servers.fmch.signInRelay": "請在「帳戶」中用 Microsoft 帳戶或 Resin 帳戶登入，才能使用 FreeMcHosting。",
  "servers.fmch.linkWaiting": "請在瀏覽器的 FreeMcHosting 頁面上核准連結。完成後此視窗會自動更新。",
  "servers.fmch.error.pending": "正在等待你在 FreeMcHosting 上核准連結。",
  "servers.fmch.error.linkExpired": "連結耗時過久或已過期。請關閉後再試一次。",
  "servers.fmch.error.linkCancelled": "連結已在 FreeMcHosting 上取消。",
  "servers.fmch.error.unavailable": "ResinCraft Relay 目前還不支援 FreeMcHosting。",
  "servers.fmch.error.needsAccount": "請用 Microsoft 帳戶或 Resin 帳戶登入，才能使用 FreeMcHosting。",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "玩家在啟動器中連結 FreeMcHosting 帳戶，並透過中繼管理自己的 FreeMcHosting 伺服器；中繼保管他們的 FreeMcHosting 權杖和合作夥伴金鑰。",
  "servers.admin.fmch.notSetUp": "連結已關閉：請在 relay.toml 的 [fmch] 中設定 {keys}。",
  "servers.admin.fmch.noPartner": "在設定 [fmch] api_key 和 api_base 之前，無法為 Microsoft 玩家建立帳戶。",
  "servers.admin.fmch.callback": "FreeMcHosting 會把玩家的瀏覽器送回 {url}。",
  "servers.admin.fmch.linked": "已連結帳戶",
  "servers.admin.fmch.calls": "今日對 FreeMcHosting 的呼叫（UTC）",
  "servers.admin.fmch.errors": "最近的錯誤",
  "servers.admin.fmch.players": "已連結玩家",
  "servers.admin.fmch.col.fmch": "FMCH 帳戶",
  "servers.admin.fmch.col.linked": "連結於",
  "servers.admin.fmch.col.last": "最近使用",
  "servers.admin.fmch.unlink": "取消連結",
  "servers.admin.fmch.unlinkTitle": "取消 {name} 的連結？",
  "servers.admin.fmch.unlinkBody": "其 FreeMcHosting 帳戶 {account} 將被取消連結：中繼會撤銷並刪除其權杖。之後可在啟動器中重新連結。",
  "servers.admin.fmch.unlinked": "已取消 {name} 的連結",
  "servers.admin.fmch.empty": "還沒有人連結 FreeMcHosting。",
  "servers.admin.fmch.noErrors": "沒有錯誤。",
}
export default dict
