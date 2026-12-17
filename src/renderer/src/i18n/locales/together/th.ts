// Thai. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': 'ปลุกเมื่อมีคนเข้า',
  'together.wake.hint':
    'ระหว่างที่เซิร์ฟเวอร์หลับอยู่ ผู้เล่นที่เข้าผ่าน {address} จะเปิดเซิร์ฟเวอร์ขึ้นมา ผู้เล่นที่เข้าจาก ResinCraft จะได้เข้าทันทีที่เซิร์ฟเวอร์พร้อม ส่วนคนอื่นจะถูกขอให้เข้าใหม่อีกครั้งในอีกประมาณหนึ่งนาที การเปิดแต่ละครั้งใช้เครดิต FreeMcHosting ของคุณ',
  'together.wake.credits': 'คุณมี {credits} เครดิต',
  'together.wake.off': 'ปิด',
  'together.wake.friends': 'เพื่อนและไวท์ลิสต์',
  'together.wake.anyone': 'ทุกคน',
  'together.wake.set.off': 'ตอนนี้ไม่มีใครปลุก {address} ด้วยการเข้าได้แล้ว',
  'together.wake.set.friends': 'ตอนนี้เพื่อนของคุณและผู้เล่นในไวท์ลิสต์ปลุก {address} ได้ด้วยการเข้า',
  'together.wake.set.anyone': 'ตอนนี้ทุกคนปลุก {address} ได้ด้วยการเข้า',

  'together.host.button': 'เปิดเซิร์ฟเวอร์',
  'together.host.buttonHint': 'เปิดอินสแตนซ์นี้เป็นเซิร์ฟเวอร์ บนพีซีเครื่องนี้หรือบน FreeMcHosting',
  'together.host.create': 'สร้างและอัปโหลด',
  'together.host.fmchHint':
    'ม็อดและไฟล์ตั้งค่าของ {name} จะถูกอัปโหลดเมื่อสร้างเซิร์ฟเวอร์เสร็จ ม็อดที่ทำงานเฉพาะในหน้าต่างเกมจะไม่ถูกใส่ไป',
  'together.host.fmchNo':
    'FreeMcHosting รันได้เฉพาะเซิร์ฟเวอร์วานิลลาและ Fabric ที่สร้างจากอินสแตนซ์ ให้เปิด {name} บนพีซีเครื่องนี้แทน',
  'together.host.onPc': 'บนพีซีเครื่องนี้',
  'together.host.uploaded': 'ไฟล์อยู่บน {name} แล้ว',
  'together.host.failed': 'อัปโหลดไฟล์ไปยัง {name} ไม่ได้: {error}',
  'together.host.ready': '{name} พร้อมแล้ว',
  'together.host.openServer': 'เปิดหน้าเซิร์ฟเวอร์',
  'together.host.sendTitle': 'ส่งอินสแตนซ์ให้เพื่อน',
  'together.host.sendHint':
    'ส่งในแชท: อินสแตนซ์จะเข้าไปอยู่ในคลังของเพื่อนพร้อมม็อดชุดเดียวกัน เพื่อนจึงเข้าเล่นได้ทันที',
  'together.host.send': 'ส่ง {name}',
  'together.host.addressTitle': 'บอกที่อยู่ให้เพื่อน',
  'together.host.addressFmch':
    'เลือกที่อยู่ ResinCraft ในหน้าของเซิร์ฟเวอร์ เพื่อนจะเข้าด้วยที่อยู่นี้ และการเข้าจะเปิดเซิร์ฟเวอร์ขึ้นมาถ้าเซิร์ฟเวอร์หลับอยู่',
  'together.host.addressPc': 'เปิดเซิร์ฟเวอร์: หน้าของเซิร์ฟเวอร์จะแสดงที่อยู่ที่เพื่อนใช้เข้า',
  'together.sync.from': 'สร้างจาก',
  'together.sync.hint':
    'ซิงก์จะอัปโหลดม็อดและไฟล์ตั้งค่าของอินสแตนซ์อีกครั้ง และเอาม็อดที่อินสแตนซ์ไม่มีแล้วออก รีสตาร์ตเซิร์ฟเวอร์เพื่อใช้งาน',
  'together.sync.button': 'ซิงก์',
  'together.sync.done': '{name} ซิงก์กับอินสแตนซ์แล้ว',
  'together.host.droppedHint': 'ม็อดเหล่านี้ทำงานเฉพาะในหน้าต่างเกม เพื่อนยังมีม็อดเหล่านี้อยู่ในอินสแตนซ์ที่คุณส่งให้',

  'engine.fmch.wake.title': 'กำลังเปิด {address}',
  'engine.fmch.wake.knocking': 'กำลังขอให้เซิร์ฟเวอร์เปิด…',
  'engine.fmch.wake.starting': 'เซิร์ฟเวอร์กำลังเปิด… {secs} วินาที',
  'engine.fmch.wake.said': 'เซิร์ฟเวอร์ไม่เปิด: {reason}',
  'engine.fmch.host.title': 'กำลังเปิด {name} บน FreeMcHosting',
  'engine.fmch.host.building': 'กำลังสร้างไฟล์เซิร์ฟเวอร์…',
  'engine.fmch.software.title': 'กำลังเปลี่ยน {name} เป็น {software} {version}',
  'engine.fmch.software.getting': 'กำลังดึง {software} {version}…',
  'engine.fmch.software.stopping': 'กำลังหยุดเซิร์ฟเวอร์…',
  'engine.fmch.software.starting': 'กำลังเปิดเซิร์ฟเวอร์…',
  'engine.fmch.software.unsupported': 'ลันเชอร์ติดตั้ง {software} บนเซิร์ฟเวอร์ FreeMcHosting ไม่ได้',
  'engine.fmch.host.uploading': 'กำลังอัปโหลด {file}',
  'engine.fmch.host.tooBig': '{file} ใหญ่เกินกว่าจะอัปโหลดไปยัง FreeMcHosting',
  'engine.fmch.host.unsupported':
    'FreeMcHosting รันได้เฉพาะเซิร์ฟเวอร์วานิลลาและ Fabric ที่สร้างจากอินสแตนซ์ ให้เปิดอินสแตนซ์ {loader} นี้บนพีซีเครื่องนี้แทน',
  'engine.fmch.wake.notStarted':
    'เซิร์ฟเวอร์ไม่เปิด เจ้าของอาจไม่อนุญาตให้คุณปลุก หรือเครดิต FreeMcHosting ของเขาหมดแล้ว'
}

export default dict
