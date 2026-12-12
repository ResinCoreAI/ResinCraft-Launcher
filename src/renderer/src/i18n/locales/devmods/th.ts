// Dev mods on the Admin page: keys and {placeholders} match ../../en/devmods.ts.
import type { DevModsStrings } from './types'

const dict: DevModsStrings = {
  "servers.admin.dev.mods.title": "ม็อด Dev ({count})",
  "servers.admin.dev.mods.lead": "ไฟล์ jar ล่าสุดของม็อดของเราเอง อัปโหลดด้วย release-dev-mod.bat นักพัฒนาและผู้ดูแลลันเชอร์จะได้แต่ละตัวเป็นเวอร์ชันหนึ่งของม็อดนั้น แม้จะยังไม่ขึ้น GitHub เวอร์ชันใหม่จะแทนที่เวอร์ชันเก่า",
  "servers.admin.dev.mods.none": "ยังไม่มีม็อด Dev",
  "servers.admin.dev.mods.files": {"other": "{count} ไฟล์"},
  "servers.admin.dev.mods.partly": "อัปโหลดแล้ว {ready} จาก {count} ไฟล์",
  "servers.admin.dev.mods.remove": "ลบ",
  "servers.admin.dev.mods.removeTitle": "ลบม็อด Dev",
  "servers.admin.dev.mods.removeConfirm": "ลบบิลด์ Dev ของ {name} {version} ไหม? ผู้เล่นจะยังมีสิ่งที่ติดตั้งไว้แล้ว",
  "servers.admin.dev.mods.removed": "ลบ {name} แล้ว",
}

export default dict
