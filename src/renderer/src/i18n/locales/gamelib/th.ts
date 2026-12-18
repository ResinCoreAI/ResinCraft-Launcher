// Thai. Game libraries: keys and {placeholders} match ../../en/gamelib.ts and the engine's gamelib.* strings.
import type { GameLibStrings } from './types'

const dict: GameLibStrings = {
  'gamelib.title': "คลังเกม",
  'gamelib.lead':
    "เก็บอินสแตนซ์ไว้ในหลายไดรฟ์ได้ คลังเกมแต่ละแห่งเก็บอินสแตนซ์ทั้งชุด (โลก มอด การกำหนดค่า) ส่วนไฟล์ที่ Minecraft ใช้ร่วมกันจะอยู่ในคลังหลัก คุณเลือกคลังเกมได้ตอนเพิ่มอินสแตนซ์",
  'gamelib.main': "คลังหลัก",
  'gamelib.onDrive': "{label} ({drive})",
  'gamelib.onDriveNoLabel': "ไดรฟ์ {drive}",
  'gamelib.number': "#{n}",
  'gamelib.default': "ค่าเริ่มต้น",
  'gamelib.notConnected': "ไม่ได้เชื่อมต่อดิสก์",
  'gamelib.missingHint': {
    other: "มี {count} อินสแตนซ์อยู่ในดิสก์นี้ เสียบดิสก์เพื่อเล่น แล้วทุกอย่างจะกลับมาเหมือนเดิม"
  },
  'gamelib.space': "ว่าง {free} จาก {total}",
  'gamelib.instances': { other: "{count} อินสแตนซ์" },
  'gamelib.uses': "อินสแตนซ์ใช้ {size}",
  'gamelib.free': "ว่าง {free}",
  'gamelib.makeDefault': "ตั้งเป็นค่าเริ่มต้น",
  'gamelib.defaultSet': "ต่อจากนี้อินสแตนซ์ใหม่จะไปอยู่ที่ {name}",
  'gamelib.add': "เพิ่มคลังเกม…",
  'gamelib.addHint': "เพิ่มโฟลเดอร์ในไดรฟ์อื่นเพื่อเก็บอินสแตนซ์เพิ่มไว้ที่นั่น",
  'gamelib.added': "{path} เป็นคลังเกมแล้ว",
  'gamelib.addTitle': "เพิ่มคลังเกม",
  'gamelib.addSubtitle': 'เลือกไดรฟ์หรือโฟลเดอร์ใดก็ได้ อินสแตนซ์ที่คุณใส่ไว้ที่นั่นจะเก็บอยู่ในโฟลเดอร์ "instances" ของมัน',
  'gamelib.addConfirm': "เพิ่มคลัง",
  'gamelib.addOk': "ใช้ได้ ที่นั่นว่าง {free}",
  'gamelib.existing': {
    other: "ที่นั่นมีอินสแตนซ์ ResinCraft อยู่แล้ว {count} รายการ ซึ่งจะแสดงในคลังของคุณหลังจากเพิ่ม"
  },
  'gamelib.noOtherDrives': "ทุกไดรฟ์มีคลังเกมแล้ว พิมพ์โฟลเดอร์เพื่อเพิ่มคลังอื่น",
  'gamelib.pickTitle': "เลือกโฟลเดอร์สำหรับคลังเกม",
  'gamelib.remove': "นำคลังออก",
  'gamelib.removed': "{path} ไม่ได้เป็นคลังเกมแล้ว",
  'gamelib.removeTitle': "นำ {name} ออกไหม",
  'gamelib.removeHint': "ResinCraft จะเลิกใช้ {path} สำหรับอินสแตนซ์ ไม่มีอะไรในโฟลเดอร์ถูกลบ",
  'gamelib.removeStuck': {
    other: "คลังนี้ยังมี {count} อินสแตนซ์ ย้ายไปยังคลังเกมอื่นก่อน (อินสแตนซ์ → การตั้งค่า → ย้ายไปยังคลังเกมอื่น) แล้วจึงนำคลังนี้ออก"
  },
  'gamelib.forget': "ลืมคลัง",
  'gamelib.forgetHint': {
    other: "ไม่ได้เชื่อมต่อดิสก์ของคลังนี้ และคลังนี้มี {count} อินสแตนซ์ การลืมคลังจะซ่อนอินสแตนซ์เหล่านั้นไว้จากที่นี่ ไฟล์ยังอยู่ในดิสก์ที่ {path} และหากเพิ่มโฟลเดอร์นั้นอีกครั้งภายหลัง อินสแตนซ์จะกลับมา"
  },
  'gamelib.installTo': "ติดตั้งไปที่",
  'gamelib.tooSmall': "ต้องใช้ประมาณ {need} แต่ไดรฟ์นั้นว่างเพียง {free}",
  'gamelib.choose.title': "จะติดตั้งที่ไหน",
  'gamelib.choose.titleNamed': "จะติดตั้ง {name} ที่ไหน",
  'gamelib.choose.estimate': "ใช้พื้นที่ประมาณ {size}",
  'gamelib.choose.install': "ติดตั้งที่นี่",
  'gamelib.section': "คลังเกม",
  'gamelib.move.button': "ย้ายไปยังคลังเกมอื่น…",
  'gamelib.move.closeFirst': "ปิดเกมก่อนจึงจะย้ายได้",
  'gamelib.move.title': "ย้าย {name}",
  'gamelib.move.subtitle':
    "ระบบจะคัดลอกและตรวจสอบก่อน แล้วจึงลบสำเนาเดิม หากคุณยกเลิกหรือมีอะไรผิดพลาด อินสแตนซ์จะอยู่ที่เดิม",
  'gamelib.move.confirm': "ย้าย",
  'gamelib.move.done': "{name} อยู่ใน {library} แล้ว",
  'gamelib.card.diskMissing': "ไม่ได้เชื่อมต่อดิสก์",
  'gamelib.card.diskMissingToast': "{name} อยู่ในดิสก์ที่ไม่ได้เชื่อมต่อ ({path}) เสียบดิสก์เพื่อเล่น",

  'engine.gamelib.already': "{path} เป็นคลังเกมอยู่แล้ว",
  'engine.gamelib.alreadyThere': "{name} อยู่ในคลังเกมนั้นอยู่แล้ว",
  'engine.gamelib.diskFull': "ไดรฟ์ของคลังนั้นเต็ม อินสแตนซ์ยังอยู่ที่เดิม",
  'engine.gamelib.inTheWay': "มี {path} อยู่แล้ว ย้ายหรือเปลี่ยนชื่อก่อน",
  'engine.gamelib.isHome': "นั่นคือโฟลเดอร์ของตัวเปิดเกมเอง เลือกโฟลเดอร์ในไดรฟ์อื่น",
  'engine.gamelib.isMain': "นั่นคือคลังหลักของคุณอยู่แล้ว",
  'engine.gamelib.libNotConnected': "ไม่ได้เชื่อมต่อดิสก์ของ {path} เสียบดิสก์ หรือเลือกคลังเกมอื่น",
  'engine.gamelib.mainStays': "นำคลังหลักออกไม่ได้ ให้เปลี่ยนที่เก็บคลังหลักแทน",
  'engine.gamelib.moveFailed': "ย้ายอินสแตนซ์ไม่ได้ ({reason}) อินสแตนซ์ยังอยู่ที่เดิม",
  'engine.gamelib.moving': "กำลังย้ายอินสแตนซ์นี้ไปยังคลังเกมอื่น รอให้เสร็จก่อน",
  'engine.gamelib.nested': "โฟลเดอร์นั้นอยู่ภายในคลังเกมอื่น หรือมีคลังเกมอยู่ข้างใน ({path}) เลือกโฟลเดอร์แยกต่างหาก",
  'engine.gamelib.nestedMain': "โฟลเดอร์นั้นอยู่ภายในคลังหลักของคุณ ({path}) หรือมีคลังหลักอยู่ข้างใน เลือกโฟลเดอร์แยกต่างหาก",
  'engine.gamelib.noRecycleBin': "{name} อยู่ในดิสก์แบบถอดได้ซึ่งไม่มีถังรีไซเคิล การลบที่นั่นจะลบถาวร ย้ายไปยังคลังเกมอื่นก่อน หรือลบโฟลเดอร์ของอินสแตนซ์นั้นด้วยตัวเอง",
  'engine.gamelib.noSpace': "การย้ายต้องใช้ {need} แต่ไดรฟ์นั้นว่างเพียง {free}",
  'engine.gamelib.notConnected': "{name} อยู่ในดิสก์ที่ไม่ได้เชื่อมต่อ ({path}) เสียบดิสก์เพื่อเล่น",
  'engine.gamelib.notEmpty': "{path} ยังมี {count} อินสแตนซ์ ย้ายไปยังคลังเกมอื่นก่อน",
  'engine.gamelib.serversLeft': "{path} ยังมีเซิร์ฟเวอร์อยู่ {count} เครื่อง ลบออกก่อน",
  'engine.gamelib.notEmptyMissing': "{path} มี {count} อินสแตนซ์ และไม่ได้เชื่อมต่อดิสก์ของคลังนี้ เสียบดิสก์เพื่อย้ายอินสแตนซ์ หรือลืมคลังนี้",
  'engine.gamelib.oneAtATime': "กำลังย้ายอินสแตนซ์อื่นอยู่ รอให้เสร็จก่อน",
  'engine.gamelib.running': "ปิด {name} ก่อน: ยังทำงานอยู่",
  'engine.gamelib.task': "กำลังย้าย {name} ไปที่ {path}",
  'engine.gamelib.unknown': "คลังเกมนั้นไม่อยู่ใน การตั้งค่า → พื้นที่จัดเก็บ แล้ว",
  'engine.gamelib.verifyFailed': "คัดลอก {path} ไม่ถูกต้อง อินสแตนซ์ยังอยู่ที่เดิม",
  'engine.storage.isLibrary': "{path} เป็นหนึ่งในคลังเกมของคุณ เลือกโฟลเดอร์นอกคลังนั้น"
}

export default dict
