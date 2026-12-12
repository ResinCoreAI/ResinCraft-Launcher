// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "Mod Dev ({count})",
  "servers.admin.dev.mods.lead": "Các file jar mới nhất của mod do chúng ta làm, tải lên bằng release-dev-mod.bat. Nhà phát triển và quản trị launcher nhận mỗi bản như một phiên bản của mod đó, kể cả trước khi có trên GitHub. Phiên bản mới thay thế bản cũ.",
  "servers.admin.dev.mods.none": "Chưa có mod Dev nào.",
  "servers.admin.dev.mods.files": {"other": "{count} file"},
  "servers.admin.dev.mods.partly": "Đã tải lên {ready}/{count} file",
  "servers.admin.dev.mods.remove": "Gỡ",
  "servers.admin.dev.mods.removeTitle": "Gỡ mod Dev",
  "servers.admin.dev.mods.removeConfirm": "Gỡ bản Dev của {name} {version}? Người chơi vẫn giữ những gì đã cài.",
  "servers.admin.dev.mods.removed": "Đã gỡ {name}",
}

export default dict
