// Simplified Chinese. Game libraries: keys and {placeholders} match ../../en/gamelib.ts and the engine's gamelib.* strings.
import type { GameLibStrings } from './types'

const dict: GameLibStrings = {
  'gamelib.title': "游戏库文件夹",
  'gamelib.lead':
    "把实例放在多个驱动器上。每个库文件夹存放完整的实例（世界、模组、配置）；Minecraft 的共享文件留在主库文件夹中。添加实例时可以选择放进哪个库文件夹。",
  'gamelib.main': "主库文件夹",
  'gamelib.onDrive': "{label} ({drive})",
  'gamelib.onDriveNoLabel': "驱动器 {drive}",
  'gamelib.number': "#{n}",
  'gamelib.default': "默认",
  'gamelib.notConnected': "磁盘未连接",
  'gamelib.missingHint': {
    other: "此磁盘上有 {count} 个实例。插入磁盘即可游玩，它们会保持原样回来。"
  },
  'gamelib.space': "剩余 {free}，共 {total}",
  'gamelib.instances': { other: "{count} 个实例" },
  'gamelib.uses': "实例占用 {size}",
  'gamelib.free': "剩余 {free}",
  'gamelib.makeDefault': "设为默认",
  'gamelib.defaultSet': "从现在起，新实例将放入 {name}",
  'gamelib.add': "添加库文件夹…",
  'gamelib.addHint': "添加另一个驱动器上的文件夹，在那里存放更多实例。",
  'gamelib.added': "{path} 现在是一个库文件夹",
  'gamelib.addTitle': "添加库文件夹",
  'gamelib.addSubtitle': "选择一个驱动器或任意文件夹。放在那里的实例会存放在它的“instances”文件夹中。",
  'gamelib.addConfirm': "添加库文件夹",
  'gamelib.addOk': "可以使用：那里剩余 {free}。",
  'gamelib.existing': {
    other: "那里已有 {count} 个 ResinCraft 实例：添加后它们会出现在你的游戏库中。"
  },
  'gamelib.noOtherDrives': "每个驱动器都已有库文件夹。输入一个文件夹即可再添加一个。",
  'gamelib.pickTitle': "为库文件夹选择一个文件夹",
  'gamelib.remove': "移除库文件夹",
  'gamelib.removed': "{path} 不再是库文件夹",
  'gamelib.removeTitle': "移除 {name}？",
  'gamelib.removeHint': "ResinCraft 将不再使用 {path} 存放实例。文件夹中的内容不会被删除。",
  'gamelib.removeStuck': {
    other: "其中还有 {count} 个实例。请先把它们移到其他库文件夹（实例 → 设置 → 移到其他库文件夹），再移除这个。"
  },
  'gamelib.forget': "忘记库文件夹",
  'gamelib.forgetHint': {
    other: "它的磁盘未连接，其中有 {count} 个实例。忘记此库文件夹后，这些实例会在这里隐藏；文件仍留在磁盘上的 {path} 中，以后再次添加该文件夹即可恢复。"
  },
  'gamelib.installTo': "安装到",
  'gamelib.tooSmall': "这需要约 {need}，但该驱动器只剩 {free}。",
  'gamelib.choose.title': "要安装到哪里？",
  'gamelib.choose.titleNamed': "要把 {name} 安装到哪里？",
  'gamelib.choose.estimate': "大约占用 {size}。",
  'gamelib.choose.install': "安装到这里",
  'gamelib.section': "库文件夹",
  'gamelib.move.button': "移到其他库文件夹…",
  'gamelib.move.closeFirst': "关闭游戏后才能移动。",
  'gamelib.move.title': "移动 {name}",
  'gamelib.move.subtitle':
    "会先复制并检查，然后再删除旧的副本。如果你取消或出现问题，它会留在现在的位置。",
  'gamelib.move.confirm': "移动",
  'gamelib.move.done': "{name} 现在位于 {library}",
  'gamelib.card.diskMissing': "磁盘未连接",
  'gamelib.card.diskMissingToast': "{name} 位于未连接的磁盘上（{path}）。插入磁盘即可游玩。",

  'engine.gamelib.already': "{path} 已经是库文件夹。",
  'engine.gamelib.alreadyThere': "{name} 已在该库文件夹中。",
  'engine.gamelib.diskFull': "该库文件夹所在的驱动器已满。实例保持在原处。",
  'engine.gamelib.inTheWay': "{path} 已存在。请先移动或重命名它。",
  'engine.gamelib.isHome': "这是启动器自己的文件夹。请选择另一个驱动器上的文件夹。",
  'engine.gamelib.isMain': "这已经是你的主库文件夹。",
  'engine.gamelib.libNotConnected': "{path} 所在的磁盘未连接。请插入磁盘，或选择其他库文件夹。",
  'engine.gamelib.mainStays': "主库文件夹无法移除。你可以改为更改它的存放位置。",
  'engine.gamelib.moveFailed': "无法移动该实例（{reason}）。它保持在原处。",
  'engine.gamelib.moving': "此实例正在移到其他库文件夹。请等待完成。",
  'engine.gamelib.nested': "该文件夹位于另一个库文件夹内，或包含一个库文件夹（{path}）。请选择一个独立的文件夹。",
  'engine.gamelib.nestedMain': "该文件夹位于你的主库文件夹（{path}）内，或包含它。请选择一个独立的文件夹。",
  'engine.gamelib.noRecycleBin': "{name} 位于可移动磁盘上，那里没有回收站：在那里删除将无法恢复。请先把它移到其他库文件夹，或自己删除它的文件夹。",
  'engine.gamelib.noSpace': "移动需要 {need}，但该驱动器只剩 {free}。",
  'engine.gamelib.notConnected': "{name} 位于未连接的磁盘上（{path}）。插入磁盘即可游玩。",
  'engine.gamelib.notEmpty': "{path} 中还有 {count} 个实例。请先把它们移到其他库文件夹。",
  'engine.gamelib.serversLeft': "{path} 中还有 {count} 个服务器。请先删除它们。",
  'engine.gamelib.notEmptyMissing': "{path} 中有 {count} 个实例，但它的磁盘未连接。请插入磁盘后移动它们，或忘记此库文件夹。",
  'engine.gamelib.oneAtATime': "另一个实例正在移动。请等待完成。",
  'engine.gamelib.running': "请先关闭 {name}：它仍在运行。",
  'engine.gamelib.task': "正在将 {name} 移动到 {path}",
  'engine.gamelib.unknown': "该库文件夹已不在“设置 → 存储”中。",
  'engine.gamelib.verifyFailed': "{path} 未能正确复制。实例保持在原处。",
  'engine.storage.isLibrary': "{path} 是你的库文件夹之一。请选择其外部的文件夹。"
}

export default dict
