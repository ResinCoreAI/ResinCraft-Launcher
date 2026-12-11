// Simplified Chinese. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "ResinCraft Relay 暂时还不支持 FreeMcHosting。",
  "servers.fmch.signInRelay": "请在“账户”中用 Microsoft 账户或 Resin 账户登录，才能使用 FreeMcHosting。",
  "servers.fmch.linkWaiting": "请在浏览器的 FreeMcHosting 页面上批准关联。完成后此窗口会自动更新。",
  "servers.fmch.error.pending": "正在等待你在 FreeMcHosting 上批准关联。",
  "servers.fmch.error.linkExpired": "关联耗时过长或已过期。请关闭后重试。",
  "servers.fmch.error.linkCancelled": "关联已在 FreeMcHosting 上取消。",
  "servers.fmch.error.unavailable": "ResinCraft Relay 暂时还不支持 FreeMcHosting。",
  "servers.fmch.error.needsAccount": "请用 Microsoft 账户或 Resin 账户登录，才能使用 FreeMcHosting。",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "玩家在启动器中关联 FreeMcHosting 账户，并通过中继管理自己的 FreeMcHosting 服务器；中继保管他们的 FreeMcHosting 令牌和合作伙伴密钥。",
  "servers.admin.fmch.notSetUp": "关联已关闭：请在 relay.toml 的 [fmch] 中设置 {keys}。",
  "servers.admin.fmch.noPartner": "在设置 [fmch] api_key 和 api_base 之前，无法为 Microsoft 玩家创建账户。",
  "servers.admin.fmch.callback": "FreeMcHosting 会把玩家的浏览器送回 {url}。",
  "servers.admin.fmch.linked": "已关联账户",
  "servers.admin.fmch.calls": "今日对 FreeMcHosting 的调用（UTC）",
  "servers.admin.fmch.errors": "最近错误",
  "servers.admin.fmch.players": "已关联玩家",
  "servers.admin.fmch.col.fmch": "FMCH 账户",
  "servers.admin.fmch.col.linked": "关联于",
  "servers.admin.fmch.col.last": "最近使用",
  "servers.admin.fmch.unlink": "取消关联",
  "servers.admin.fmch.unlinkTitle": "取消 {name} 的关联？",
  "servers.admin.fmch.unlinkBody": "其 FreeMcHosting 账户 {account} 将被取消关联：中继会吊销并删除其令牌。之后可在启动器中重新关联。",
  "servers.admin.fmch.unlinked": "已取消 {name} 的关联",
  "servers.admin.fmch.empty": "还没有人关联 FreeMcHosting。",
  "servers.admin.fmch.noErrors": "没有错误。",
}
export default dict
