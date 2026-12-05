// Vietnamese. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: đã thêm {mods}, mà các mod khác cần",
  'moddeps.notFound': "{instance}: {who} cần {dep}, nhưng không tìm thấy bản cho phiên bản Minecraft và trình tải mod này",
  'engine.autodeps.title': "Đang thêm các mod mà mod khác cần",
  'engine.autodeps.finding': "Đang tìm {id} ({by} cần)"
}
export default dict
