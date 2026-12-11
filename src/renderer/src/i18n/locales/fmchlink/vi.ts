// Vietnamese. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "FreeMcHosting chưa có trên ResinCraft Relay.",
  "servers.fmch.signInRelay": "Đăng nhập bằng tài khoản Microsoft hoặc Tài khoản Resin trong Tài khoản để dùng FreeMcHosting.",
  "servers.fmch.linkWaiting": "Duyệt liên kết trên trang FreeMcHosting trong trình duyệt. Cửa sổ này tự cập nhật khi bạn xong.",
  "servers.fmch.error.pending": "Đang chờ bạn duyệt liên kết trên FreeMcHosting.",
  "servers.fmch.error.linkExpired": "Liên kết mất quá lâu hoặc đã hết hạn. Đóng cửa sổ này và thử lại.",
  "servers.fmch.error.linkCancelled": "Liên kết đã bị hủy trên FreeMcHosting.",
  "servers.fmch.error.unavailable": "FreeMcHosting chưa có trên ResinCraft Relay.",
  "servers.fmch.error.needsAccount": "Đăng nhập bằng tài khoản Microsoft hoặc Tài khoản Resin để dùng FreeMcHosting.",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "Người chơi liên kết tài khoản FreeMcHosting trong launcher và điều khiển máy chủ FreeMcHosting qua relay, nơi giữ token FreeMcHosting của họ và khóa đối tác.",
  "servers.admin.fmch.notSetUp": "Liên kết đang tắt: đặt {keys} trong [fmch] của relay.toml.",
  "servers.admin.fmch.noPartner": "Tạo tài khoản cho người chơi Microsoft đang tắt cho đến khi đặt [fmch] api_key và api_base.",
  "servers.admin.fmch.callback": "FreeMcHosting đưa trình duyệt của người chơi về {url}.",
  "servers.admin.fmch.linked": "Tài khoản đã liên kết",
  "servers.admin.fmch.calls": "Lượt gọi FreeMcHosting hôm nay (UTC)",
  "servers.admin.fmch.errors": "Lỗi gần đây",
  "servers.admin.fmch.players": "Người chơi đã liên kết",
  "servers.admin.fmch.col.fmch": "Tài khoản FMCH",
  "servers.admin.fmch.col.linked": "Liên kết lúc",
  "servers.admin.fmch.col.last": "Dùng lần cuối",
  "servers.admin.fmch.unlink": "Hủy liên kết",
  "servers.admin.fmch.unlinkTitle": "Hủy liên kết của {name}?",
  "servers.admin.fmch.unlinkBody": "Tài khoản FreeMcHosting {account} sẽ bị hủy liên kết: relay thu hồi và quên token của nó. Họ có thể liên kết lại trong launcher.",
  "servers.admin.fmch.unlinked": "Đã hủy liên kết của {name}",
  "servers.admin.fmch.empty": "Chưa ai liên kết FreeMcHosting.",
  "servers.admin.fmch.noErrors": "Không có lỗi.",
}
export default dict
