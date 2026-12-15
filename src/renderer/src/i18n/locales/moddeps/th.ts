// Thai. Required mods: keys and {placeholders} match ../../en/moddeps.ts and the engine's autodeps.* and fit.* strings.
import type { ModdepsStrings } from './types'

const dict: ModdepsStrings = {
  'moddeps.added': "{instance}: เพิ่ม {mods} ที่ม็อดอื่นต้องใช้แล้ว",
  'moddeps.notFound': "{instance}: {who} ต้องใช้ {dep} แต่ไม่พบเวอร์ชันสำหรับ Minecraft เวอร์ชันนี้และตัวโหลดม็อดนี้",
  'engine.autodeps.title': "กำลังเพิ่มม็อดที่ม็อดอื่นต้องใช้",
  'engine.autodeps.finding': "กำลังหา {id} (ที่ {by} ต้องใช้)",
  'moddeps.alsoUpdated': "{instance}: อัปเดต {mod} ด้วย {from} → {to} เพราะ {who} ต้องการ {range}",
  'moddeps.loader.title': "ต้องใช้ {loader} ที่ใหม่กว่านี้",
  'moddeps.loader.body': "ResinCraft อัปเดต {loader} เป็นเวอร์ชันล่าสุดที่ม็อดเหล่านี้รองรับ แล้วติดตั้งให้ได้ เปลี่ยนเวอร์ชันของโหลดเดอร์ภายหลังได้ในการตั้งค่าอินสแตนซ์",
  'moddeps.loader.update': "อัปเดต {loader} แล้วติดตั้ง",
  'moddeps.loader.done': "{instance}: อัปเดต {loader} เป็น {version} แล้ว",
  'moddeps.loader.failed': "อัปเดต {loader} ไม่ได้: {error}",
  'engine.fit.checking': "กำลังตรวจว่า {name} เวอร์ชันไหนใช้ได้",
  'engine.fit.conflict': "ไม่ได้เพิ่ม: {name} ต้องใช้ {dep} {range} แต่อินสแตนซ์นี้มี {dep} {have} และไม่มี {dep} เวอร์ชันไหนใช้ได้กับทุกม็อด",
  'engine.fit.needsJava': "{name} ต้องใช้ Java {want} แต่ Minecraft {mc} ทำงานบน Java {have}",
  'engine.fit.needsLoader': "{name} ต้องใช้ {loader} {want} แต่อินสแตนซ์นี้มี {have}",
  'engine.fit.noLoader': "ไม่มี {loader} เวอร์ชันใหม่พอสำหรับ Minecraft {mc}",
  'engine.fit.refused': "ไม่ได้เพิ่ม: {who} ต้องใช้ {name} {range} และไม่มี {name} เวอร์ชันสำหรับ Minecraft และโหลดเดอร์นี้ที่อยู่ในช่วงนั้น",
  'engine.fit.updating': "กำลังอัปเดต {name} เป็น {version} ให้ {who}"
}
export default dict
