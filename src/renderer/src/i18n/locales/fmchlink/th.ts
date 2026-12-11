// Thai. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "ยังใช้ FreeMcHosting บน ResinCraft Relay ไม่ได้",
  "servers.fmch.signInRelay": "ลงชื่อเข้าใช้ด้วยบัญชี Microsoft หรือบัญชี Resin ในหน้าบัญชีเพื่อใช้ FreeMcHosting",
  "servers.fmch.linkWaiting": "อนุมัติการเชื่อมต่อในหน้าของ FreeMcHosting บนเบราว์เซอร์ หน้าต่างนี้จะอัปเดตเองเมื่อเสร็จ",
  "servers.fmch.error.pending": "กำลังรอให้คุณอนุมัติการเชื่อมต่อบน FreeMcHosting",
  "servers.fmch.error.linkExpired": "การเชื่อมต่อใช้เวลานานเกินไปหรือหมดอายุแล้ว ปิดหน้านี้แล้วลองใหม่",
  "servers.fmch.error.linkCancelled": "การเชื่อมต่อถูกยกเลิกบน FreeMcHosting",
  "servers.fmch.error.unavailable": "ยังใช้ FreeMcHosting บน ResinCraft Relay ไม่ได้",
  "servers.fmch.error.needsAccount": "ลงชื่อเข้าใช้ด้วยบัญชี Microsoft หรือบัญชี Resin เพื่อใช้ FreeMcHosting",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "ผู้เล่นเชื่อมบัญชี FreeMcHosting ในลันเชอร์และควบคุมเซิร์ฟเวอร์ FreeMcHosting ผ่านรีเลย์ ซึ่งเก็บโทเค็น FreeMcHosting ของผู้เล่นและคีย์พาร์ตเนอร์ไว้",
  "servers.admin.fmch.notSetUp": "การเชื่อมต่อปิดอยู่: ตั้งค่า {keys} ใน [fmch] ของ relay.toml",
  "servers.admin.fmch.noPartner": "การสร้างบัญชีให้ผู้เล่น Microsoft ปิดอยู่จนกว่าจะตั้งค่า [fmch] api_key และ api_base",
  "servers.admin.fmch.callback": "FreeMcHosting จะส่งเบราว์เซอร์ของผู้เล่นกลับไปที่ {url}",
  "servers.admin.fmch.linked": "บัญชีที่เชื่อมแล้ว",
  "servers.admin.fmch.calls": "การเรียก FreeMcHosting วันนี้ (UTC)",
  "servers.admin.fmch.errors": "ข้อผิดพลาดล่าสุด",
  "servers.admin.fmch.players": "ผู้เล่นที่เชื่อมแล้ว",
  "servers.admin.fmch.col.fmch": "บัญชี FMCH",
  "servers.admin.fmch.col.linked": "เชื่อมเมื่อ",
  "servers.admin.fmch.col.last": "ใช้ล่าสุด",
  "servers.admin.fmch.unlink": "ยกเลิกการเชื่อม",
  "servers.admin.fmch.unlinkTitle": "ยกเลิกการเชื่อมของ {name}?",
  "servers.admin.fmch.unlinkBody": "บัญชี FreeMcHosting {account} จะถูกยกเลิกการเชื่อม รีเลย์จะเพิกถอนและลบโทเค็นของบัญชีนี้ ผู้เล่นเชื่อมใหม่ได้ในลันเชอร์",
  "servers.admin.fmch.unlinked": "ยกเลิกการเชื่อมของ {name} แล้ว",
  "servers.admin.fmch.empty": "ยังไม่มีใครเชื่อม FreeMcHosting",
  "servers.admin.fmch.noErrors": "ไม่มีข้อผิดพลาด",
}
export default dict
