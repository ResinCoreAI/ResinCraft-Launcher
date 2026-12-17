// Traditional Chinese. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': '加入時喚醒',
  'together.wake.hint':
    '伺服器休眠時，透過 {address} 加入的玩家會把它啟動。從 ResinCraft 加入的玩家在伺服器啟動後就能進入；其他玩家會被提示大約一分鐘後再加入。每次啟動都會消耗你的 FreeMcHosting 點數。',
  'together.wake.credits': '你有 {credits} 點。',
  'together.wake.off': '關',
  'together.wake.friends': '好友和白名單',
  'together.wake.anyone': '任何人',
  'together.wake.set.off': '現在沒有人能透過加入來喚醒 {address}',
  'together.wake.set.friends': '現在你的好友和白名單玩家可以透過加入來喚醒 {address}',
  'together.wake.set.anyone': '現在任何人都可以透過加入來喚醒 {address}',

  'together.host.button': '開服',
  'together.host.buttonHint': '把這個實例開成伺服器，在這台電腦上或在 FreeMcHosting 上',
  'together.host.create': '建立並上傳',
  'together.host.fmchHint':
    '伺服器建立好後，會上傳 {name} 的模組和設定檔。只在遊戲視窗中執行的模組不會上傳。',
  'together.host.fmchNo':
    'FreeMcHosting 只能執行從實例建立的原版和 Fabric 伺服器。請改為在這台電腦上為 {name} 開服。',
  'together.host.onPc': '在這台電腦上',
  'together.host.uploaded': '檔案已上傳到 {name}',
  'together.host.failed': '無法把檔案上傳到 {name}：{error}',
  'together.host.ready': '{name} 已就緒',
  'together.host.openServer': '開啟伺服器',
  'together.host.sendTitle': '把實例傳給好友',
  'together.host.sendHint':
    '在聊天裡傳送：它會帶著相同的模組進入好友的收藏庫，他們馬上就能加入。',
  'together.host.send': '傳送 {name}',
  'together.host.addressTitle': '把位址告訴他們',
  'together.host.addressFmch':
    '在伺服器頁面上選一個 ResinCraft 位址。好友用它加入；伺服器休眠時，加入這個位址就會啟動伺服器。',
  'together.host.addressPc': '啟動伺服器：伺服器頁面會顯示好友加入用的位址。',
  'together.sync.from': '建立自',
  'together.sync.hint':
    '同步會重新上傳實例的模組和設定檔，並移除實例中已沒有的模組。重新啟動伺服器後生效。',
  'together.sync.button': '同步',
  'together.sync.done': '{name} 已與其實例同步',
  'together.host.droppedHint': '它們只在遊戲視窗中執行。好友在你傳送的實例裡仍然保有它們。',

  'engine.fmch.wake.title': '正在啟動 {address}',
  'engine.fmch.wake.knocking': '正在請求伺服器啟動…',
  'engine.fmch.wake.starting': '伺服器正在啟動… {secs} 秒',
  'engine.fmch.wake.said': '伺服器沒有啟動：{reason}',
  'engine.fmch.host.title': '正在 FreeMcHosting 上為 {name} 開服',
  'engine.fmch.host.building': '正在產生伺服器檔案…',
  'engine.fmch.software.title': '正在將 {name} 切換為 {software} {version}',
  'engine.fmch.software.getting': '正在取得 {software} {version}…',
  'engine.fmch.software.stopping': '正在停止伺服器…',
  'engine.fmch.software.starting': '正在啟動伺服器…',
  'engine.fmch.software.unsupported': '啟動器無法為 FreeMcHosting 伺服器裝上 {software}。',
  'engine.fmch.host.uploading': '正在上傳 {file}',
  'engine.fmch.host.tooBig': '{file} 太大，無法上傳到 FreeMcHosting。',
  'engine.fmch.host.unsupported':
    'FreeMcHosting 只能執行從實例建立的原版和 Fabric 伺服器。請改為在這台電腦上為這個 {loader} 實例開服。',
  'engine.fmch.wake.notStarted':
    '伺服器沒有啟動。服主可能不允許你喚醒它，或者 FreeMcHosting 點數已用完。'
}

export default dict
