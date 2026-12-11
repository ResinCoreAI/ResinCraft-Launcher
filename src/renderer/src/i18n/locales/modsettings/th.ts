// Thai. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': 'การตั้งค่าม็อด',
  'modSettings.modsTab': 'ม็อด',
  'modSettings.loading': 'กำลังค้นหาไฟล์ตั้งค่า…',
  'modSettings.search': 'ค้นหาม็อด',
  'modSettings.searchSettings': 'ค้นหาการตั้งค่า',
  'modSettings.files': { other: '{count} ไฟล์' },
  'modSettings.off': 'ปิดอยู่',
  'modSettings.other': 'ไฟล์ตั้งค่าอื่นๆ',
  'modSettings.noMods': 'ไม่มีม็อดที่ตรงกับ “{query}”',
  'modSettings.none.title': 'ยังไม่มีไฟล์ตั้งค่า',
  'modSettings.none.body': 'ม็อดจะสร้างไฟล์ตั้งค่าตอนที่เกมเริ่มพร้อมม็อดนั้นเป็นครั้งแรก เล่นสักครั้งแล้วค่อยกลับมาที่นี่',
  'modSettings.pick': 'เลือกม็อดเพื่อดูการตั้งค่า',

  'modSettings.appliesNow': 'มีผลทันที',
  'modSettings.appliesNow.hint': 'ม็อดนี้โหลดการตั้งค่าใหม่ระหว่างที่เกมทำงาน การเปลี่ยนแปลงจึงมีผลทันทีที่คุณบันทึก',
  'modSettings.appliesRestart': 'มีผลหลังรีสตาร์ท',
  'modSettings.appliesRestart.hint': 'เกมจะอ่านการตั้งค่าเหล่านี้ตอนเริ่ม บันทึกแล้วรีสตาร์ทเกมเพื่อใช้งาน',
  'modSettings.restart': 'รีสตาร์ทเกม',
  'modSettings.restart.hint': 'บันทึกการเปลี่ยนแปลง แล้วรีสตาร์ทเกมและพาคุณกลับไปที่โลกหรือเซิร์ฟเวอร์เดิม',

  'modSettings.view.form': 'การตั้งค่า',
  'modSettings.view.raw': 'ข้อความดิบ',
  'modSettings.file': 'ไฟล์ตั้งค่า',
  'modSettings.revert': 'ยกเลิกการเปลี่ยนแปลง',
  'modSettings.saved': 'บันทึก {name} แล้ว',
  'modSettings.savedRestart': 'บันทึก {name} แล้ว จะมีผลเมื่อรีสตาร์ทเกม',
  'modSettings.general': 'ทั่วไป',
  'modSettings.noForm': 'ไฟล์นี้ไม่มีการตั้งค่าที่ฟอร์มแสดงได้ โปรดแก้ไขเป็นข้อความดิบ',
  'modSettings.parseError': 'อ่านไฟล์นี้เป็น {format} ไม่ได้ จึงเปิดเป็นข้อความดิบ: {error}',
  'modSettings.rawOnly': 'แก้ไขเป็นข้อความดิบ',
  'modSettings.noMatch': 'ไม่มีการตั้งค่าที่ตรงกับ “{query}”',
  'modSettings.list.add': 'เพิ่ม',
  'modSettings.list.remove': 'นำ {item} ออก',
  'modSettings.list.empty': 'รายการว่างเปล่า',
  'modSettings.number.invalid': 'ใส่ตัวเลข',
  'modSettings.number.range': '{min} ถึง {max}',
  'modSettings.number.min': 'อย่างน้อย {min}',
  'modSettings.number.max': 'ไม่เกิน {max}',

  'modSettings.disk.changed': 'ไฟล์นี้ถูกเปลี่ยนบนดิสก์ระหว่างที่คุณแก้ไข (เกมอาจบันทึกไฟล์นี้)',
  'modSettings.disk.reload': 'โหลดเวอร์ชันใหม่',
  'modSettings.disk.keep': 'เก็บการเปลี่ยนแปลงของฉัน',
  'modSettings.disk.reloaded': '{name} ถูกเปลี่ยนบนดิสก์และโหลดใหม่แล้ว',
  'modSettings.tooLarge': 'ไฟล์นี้ใหญ่เกินกว่าจะแก้ไขที่นี่ ({size}) เปิดในแท็บไฟล์แทน',
  'modSettings.binary': 'ไฟล์นี้ไม่ใช่ข้อความ จึงแก้ไขที่นี่ไม่ได้',
  'modSettings.missing': 'ไฟล์นี้หายไปแล้ว ม็อดอาจย้ายหรือลบไฟล์นี้'
}

export default dict
