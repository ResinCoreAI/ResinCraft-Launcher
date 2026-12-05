// Thai. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: เพิ่ม {mods} ที่ม็อดอื่นต้องใช้แล้ว",
  'moddeps.notFound': "{instance}: {who} ต้องใช้ {dep} แต่ไม่พบเวอร์ชันสำหรับ Minecraft เวอร์ชันนี้และตัวโหลดม็อดนี้",
  'engine.autodeps.title': "กำลังเพิ่มม็อดที่ม็อดอื่นต้องใช้",
  'engine.autodeps.finding': "กำลังหา {id} (ที่ {by} ต้องใช้)"
}
export default dict
