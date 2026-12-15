// Vietnamese. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: đã thêm {mods}, mà các mod khác cần",
  'moddeps.notFound': "{instance}: {who} cần {dep}, nhưng không tìm thấy bản cho phiên bản Minecraft và trình tải mod này",
  'engine.autodeps.title': "Đang thêm các mod mà mod khác cần",
  'engine.autodeps.finding': "Đang tìm {id} ({by} cần)",
  'moddeps.alsoUpdated': "{instance}: cũng đã cập nhật {mod} {from} → {to} vì {who} cần {range}",
  'moddeps.loader.title': "Cần {loader} mới hơn",
  'moddeps.loader.body': "ResinCraft có thể cập nhật {loader} lên phiên bản mới nhất mà các mod này chấp nhận, rồi cài chúng. Bạn có thể đổi phiên bản loader sau trong cài đặt của phiên bản chơi.",
  'moddeps.loader.update': "Cập nhật {loader} và cài",
  'moddeps.loader.done': "{instance}: đã cập nhật {loader} lên {version}",
  'moddeps.loader.failed': "Không cập nhật được {loader}: {error}",
  'engine.fit.checking': "Đang kiểm tra phiên bản {name} phù hợp",
  'engine.fit.conflict': "Chưa thêm: {name} cần {dep} {range}, phiên bản chơi này có {dep} {have}, và không có phiên bản {dep} nào hợp với mọi mod",
  'engine.fit.needsJava': "{name} cần Java {want}; Minecraft {mc} chạy trên Java {have}",
  'engine.fit.needsLoader': "{name} cần {loader} {want}; phiên bản chơi này có {have}",
  'engine.fit.noLoader': "Không có phiên bản {loader} nào cho Minecraft {mc} đủ mới",
  'engine.fit.refused': "Chưa thêm: {who} cần {name} {range}, và không có phiên bản {name} nào cho phiên bản Minecraft và loader này nằm trong khoảng đó",
  'engine.fit.updating': "Đang cập nhật {name} lên {version} cho {who}"
}
export default dict
