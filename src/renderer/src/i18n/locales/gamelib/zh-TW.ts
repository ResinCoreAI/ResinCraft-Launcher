// Traditional Chinese (Taiwan). Game libraries: keys and {placeholders} match ../../en/gamelib.ts and the engine's gamelib.* strings.
import type { GameLibStrings } from './types'

const dict: GameLibStrings = {
  'gamelib.title': "遊戲庫資料夾",
  'gamelib.lead':
    "把實例放在多個磁碟機上。每個庫資料夾存放完整的實例（世界、模組、設定檔）；Minecraft 的共用檔案留在主庫資料夾中。新增實例時可以選擇放進哪個庫資料夾。",
  'gamelib.main': "主庫資料夾",
  'gamelib.onDrive': "{label} ({drive})",
  'gamelib.onDriveNoLabel': "磁碟機 {drive}",
  'gamelib.number': "#{n}",
  'gamelib.default': "預設",
  'gamelib.notConnected': "磁碟未連接",
  'gamelib.missingHint': {
    other: "此磁碟上有 {count} 個實例。插入磁碟即可遊玩，它們會維持原樣回來。"
  },
  'gamelib.space': "剩餘 {free}，共 {total}",
  'gamelib.instances': { other: "{count} 個實例" },
  'gamelib.uses': "實例佔用 {size}",
  'gamelib.free': "剩餘 {free}",
  'gamelib.makeDefault': "設為預設",
  'gamelib.defaultSet': "從現在起，新實例將放入 {name}",
  'gamelib.add': "新增庫資料夾…",
  'gamelib.addHint': "新增另一個磁碟機上的資料夾，在那裡存放更多實例。",
  'gamelib.added': "{path} 現在是一個庫資料夾",
  'gamelib.addTitle': "新增庫資料夾",
  'gamelib.addSubtitle': "選擇一個磁碟機或任意資料夾。放在那裡的實例會存放在它的「instances」資料夾中。",
  'gamelib.addConfirm': "新增庫資料夾",
  'gamelib.addOk': "可以使用：那裡剩餘 {free}。",
  'gamelib.existing': {
    other: "那裡已有 {count} 個 ResinCraft 實例：新增後它們會出現在你的遊戲庫中。"
  },
  'gamelib.noOtherDrives': "每個磁碟機都已有庫資料夾。輸入一個資料夾即可再新增一個。",
  'gamelib.pickTitle': "為庫資料夾選擇一個資料夾",
  'gamelib.remove': "移除庫資料夾",
  'gamelib.removed': "{path} 不再是庫資料夾",
  'gamelib.removeTitle': "移除 {name}？",
  'gamelib.removeHint': "ResinCraft 將不再使用 {path} 存放實例。資料夾中的內容不會被刪除。",
  'gamelib.removeStuck': {
    other: "其中還有 {count} 個實例。請先把它們移至其他庫資料夾（實例 → 設定 → 移至其他庫資料夾），再移除這個。"
  },
  'gamelib.forget': "忘記庫資料夾",
  'gamelib.forgetHint': {
    other: "它的磁碟未連接，其中有 {count} 個實例。忘記此庫資料夾後，這些實例會在這裡隱藏；檔案仍留在磁碟上的 {path} 中，之後再次新增該資料夾即可恢復。"
  },
  'gamelib.installTo': "安裝到",
  'gamelib.tooSmall': "這需要約 {need}，但該磁碟機只剩 {free}。",
  'gamelib.choose.title': "要安裝到哪裡？",
  'gamelib.choose.titleNamed': "要把 {name} 安裝到哪裡？",
  'gamelib.choose.estimate': "大約佔用 {size}。",
  'gamelib.choose.install': "安裝到這裡",
  'gamelib.section': "庫資料夾",
  'gamelib.move.button': "移至其他庫資料夾…",
  'gamelib.move.closeFirst': "關閉遊戲後才能移動。",
  'gamelib.move.title': "移動 {name}",
  'gamelib.move.subtitle':
    "會先複製並檢查，然後再刪除舊的副本。如果你取消或發生問題，它會留在現在的位置。",
  'gamelib.move.confirm': "移動",
  'gamelib.move.done': "{name} 現在位於 {library}",
  'gamelib.card.diskMissing': "磁碟未連接",
  'gamelib.card.diskMissingToast': "{name} 位於未連接的磁碟上（{path}）。插入磁碟即可遊玩。",

  'engine.gamelib.already': "{path} 已經是庫資料夾。",
  'engine.gamelib.alreadyThere': "{name} 已在該庫資料夾中。",
  'engine.gamelib.diskFull': "該庫資料夾所在的磁碟機已滿。實例維持在原處。",
  'engine.gamelib.inTheWay': "{path} 已存在。請先移動或重新命名它。",
  'engine.gamelib.isHome': "這是啟動器自己的資料夾。請選擇另一個磁碟機上的資料夾。",
  'engine.gamelib.isMain': "這已經是你的主庫資料夾。",
  'engine.gamelib.libNotConnected': "{path} 所在的磁碟未連接。請插入磁碟，或選擇其他庫資料夾。",
  'engine.gamelib.mainStays': "主庫資料夾無法移除。你可以改為變更它的存放位置。",
  'engine.gamelib.moveFailed': "無法移動該實例（{reason}）。它維持在原處。",
  'engine.gamelib.moving': "此實例正在移至其他庫資料夾。請等待完成。",
  'engine.gamelib.nested': "該資料夾位於另一個庫資料夾內，或包含一個庫資料夾（{path}）。請選擇一個獨立的資料夾。",
  'engine.gamelib.nestedMain': "該資料夾位於你的主庫資料夾（{path}）內，或包含它。請選擇一個獨立的資料夾。",
  'engine.gamelib.noRecycleBin': "{name} 位於卸除式磁碟上，那裡沒有資源回收筒：在那裡刪除將無法復原。請先把它移至其他庫資料夾，或自行刪除它的資料夾。",
  'engine.gamelib.noSpace': "移動需要 {need}，但該磁碟機只剩 {free}。",
  'engine.gamelib.notConnected': "{name} 位於未連接的磁碟上（{path}）。插入磁碟即可遊玩。",
  'engine.gamelib.notEmpty': "{path} 中還有 {count} 個實例。請先把它們移至其他庫資料夾。",
  'engine.gamelib.serversLeft': "{path} 中還有 {count} 個伺服器。請先刪除它們。",
  'engine.gamelib.notEmptyMissing': "{path} 中有 {count} 個實例，但它的磁碟未連接。請插入磁碟後移動它們，或忘記此庫資料夾。",
  'engine.gamelib.oneAtATime': "另一個實例正在移動。請等待完成。",
  'engine.gamelib.running': "請先關閉 {name}：它仍在執行。",
  'engine.gamelib.task': "正在將 {name} 移動到 {path}",
  'engine.gamelib.unknown': "該庫資料夾已不在「設定 → 儲存空間」中。",
  'engine.gamelib.verifyFailed': "{path} 未能正確複製。實例維持在原處。",
  'engine.storage.isLibrary': "{path} 是你的庫資料夾之一。請選擇其外部的資料夾。"
}

export default dict
