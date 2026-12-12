// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "เลือกไฟล์ที่จะโพสต์",
  "community.files.pickMany": "เลือกไฟล์",
  "community.files.pickManyHint": "ไฟล์เดียวหรือหลายไฟล์ ไฟล์ละไม่เกิน {max} เวอร์ชัน เวอร์ชัน Minecraft และตัวโหลดจะอ่านจากไฟล์ให้",
  "community.files.reading": "กำลังอ่านไฟล์…",
  "community.files.remove": "เอาไฟล์นี้ออก",
  "community.files.note.plugin": "ไฟล์นี้ดูเหมือนปลั๊กอินเซิร์ฟเวอร์ (plugin.yml) ไม่ใช่ม็อด ผู้เล่นเพิ่มลงในอินสแตนซ์ไม่ได้",
  "community.files.note.noInfo": "ไม่พบข้อมูลเวอร์ชันในไฟล์นี้ กรอกเองได้เลย",
  "community.files.note.anyVersion": "ไฟล์นี้บอกว่าใช้ได้กับ Minecraft ทุกเวอร์ชัน เลือกเวอร์ชันที่คุณทดสอบแล้ว",
  "community.files.note.trimmed": "รองรับ Minecraft มากกว่า {max} เวอร์ชัน จึงเลือก {max} เวอร์ชันล่าสุดให้",
  "community.files.mcAdd": "เพิ่มเวอร์ชัน",
  "community.files.mcSearch": "ค้นหาเวอร์ชัน",
  "community.files.mcDone": "เสร็จ",
  "community.files.mcClear": "ล้าง",
  "community.files.mcLine": "ทั้งหมดของ {line}",
  "community.files.mcNone": "ยังไม่ได้เลือก",
  "community.files.mcRemove": "เอา {version} ออก",
  "community.files.sendMany": {"one": "โพสต์ {count} ไฟล์", "other": "โพสต์ {count} ไฟล์"},
  "community.files.addedMany": {"one": "เพิ่มแล้ว {count} ไฟล์", "other": "เพิ่มแล้ว {count} ไฟล์"},
  "community.files.tooMany": "ครั้งละไม่เกิน {max} ไฟล์",
  "community.files.needs": "ทุกไฟล์ต้องมีเวอร์ชัน เวอร์ชัน Minecraft และตัวโหลด",
  "community.files.sameVersion": "ไฟล์ที่เป็นเวอร์ชันเดียวกันจะแสดงอยู่ด้วยกัน",
}

export default dict
