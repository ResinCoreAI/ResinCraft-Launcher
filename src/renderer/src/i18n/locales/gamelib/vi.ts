// Vietnamese. Game libraries: keys and {placeholders} match ../../en/gamelib.ts and the engine's gamelib.* strings.
import type { GameLibStrings } from './types'

const dict: GameLibStrings = {
  'gamelib.title': "Thư viện trò chơi",
  'gamelib.lead':
    "Lưu các bản cài đặt trên nhiều ổ đĩa. Mỗi thư viện trò chơi chứa trọn vẹn các bản cài đặt (thế giới, mod, cấu hình); các tệp dùng chung của Minecraft vẫn nằm trong thư viện chính. Bạn chọn thư viện trò chơi khi thêm một bản cài đặt.",
  'gamelib.main': "Thư viện chính",
  'gamelib.onDrive': "{label} ({drive})",
  'gamelib.onDriveNoLabel': "Ổ {drive}",
  'gamelib.number': "#{n}",
  'gamelib.default': "Mặc định",
  'gamelib.notConnected': "Chưa kết nối ổ đĩa",
  'gamelib.missingHint': {
    other: "Có {count} bản cài đặt trên ổ đĩa này. Hãy cắm ổ vào để chơi; mọi thứ sẽ trở lại như cũ."
  },
  'gamelib.space': "Trống {free} / {total}",
  'gamelib.instances': { other: "{count} bản cài đặt" },
  'gamelib.uses': "các bản cài đặt dùng {size}",
  'gamelib.free': "Trống {free}",
  'gamelib.makeDefault': "Đặt làm mặc định",
  'gamelib.defaultSet': "Từ giờ các bản cài đặt mới sẽ vào {name}",
  'gamelib.add': "Thêm thư viện trò chơi…",
  'gamelib.addHint': "Thêm một thư mục trên ổ khác để lưu thêm bản cài đặt ở đó.",
  'gamelib.added': "{path} giờ là một thư viện trò chơi",
  'gamelib.addTitle': "Thêm thư viện trò chơi",
  'gamelib.addSubtitle': 'Chọn một ổ đĩa hoặc thư mục bất kỳ. Các bản cài đặt bạn đặt ở đó được lưu trong thư mục "instances" của nó.',
  'gamelib.addConfirm': "Thêm thư viện",
  'gamelib.addOk': "Dùng được: ở đó còn trống {free}.",
  'gamelib.existing': {
    other: "Ở đó đã có {count} bản cài đặt ResinCraft: chúng sẽ hiện trong Thư viện của bạn sau khi thêm."
  },
  'gamelib.noOtherDrives': "Ổ nào cũng đã có thư viện trò chơi. Hãy nhập một thư mục để thêm thư viện khác.",
  'gamelib.pickTitle': "Chọn thư mục cho thư viện trò chơi",
  'gamelib.remove': "Gỡ thư viện",
  'gamelib.removed': "{path} không còn là thư viện trò chơi",
  'gamelib.removeTitle': "Gỡ {name}?",
  'gamelib.removeHint': "ResinCraft sẽ thôi dùng {path} cho các bản cài đặt. Không có gì trong thư mục bị xóa.",
  'gamelib.removeStuck': {
    other: "Thư viện này vẫn còn {count} bản cài đặt. Hãy chuyển chúng sang thư viện trò chơi khác trước (Bản cài đặt → Cài đặt → Chuyển sang thư viện trò chơi khác), rồi gỡ thư viện này."
  },
  'gamelib.forget': "Quên thư viện",
  'gamelib.forgetHint': {
    other: "Ổ đĩa của thư viện này chưa được kết nối, và nó có {count} bản cài đặt. Quên thư viện sẽ ẩn chúng ở đây; các tệp vẫn nằm trên ổ đĩa tại {path}, và thêm lại thư mục đó sau này sẽ đưa chúng trở lại."
  },
  'gamelib.installTo': "Cài vào",
  'gamelib.tooSmall': "Cần khoảng {need}, nhưng ổ đó chỉ còn trống {free}.",
  'gamelib.choose.title': "Cài vào đâu?",
  'gamelib.choose.titleNamed': "Cài {name} vào đâu?",
  'gamelib.choose.estimate': "Cần khoảng {size}.",
  'gamelib.choose.install': "Cài ở đây",
  'gamelib.section': "Thư viện trò chơi",
  'gamelib.move.button': "Chuyển sang thư viện trò chơi khác…",
  'gamelib.move.closeFirst': "Hãy đóng trò chơi để chuyển.",
  'gamelib.move.title': "Chuyển {name}",
  'gamelib.move.subtitle':
    "Bản cài đặt được sao chép và kiểm tra trước, sau đó bản cũ mới bị xóa. Nếu bạn hủy, hoặc có lỗi, nó vẫn ở nguyên chỗ hiện tại.",
  'gamelib.move.confirm': "Chuyển",
  'gamelib.move.done': "{name} giờ nằm trong {library}",
  'gamelib.card.diskMissing': "Chưa kết nối ổ đĩa",
  'gamelib.card.diskMissingToast': "{name} nằm trên một ổ đĩa chưa được kết nối ({path}). Hãy cắm ổ vào để chơi.",

  'engine.gamelib.already': "{path} đã là một thư viện trò chơi.",
  'engine.gamelib.alreadyThere': "{name} đã nằm trong thư viện trò chơi đó.",
  'engine.gamelib.diskFull': "Ổ của thư viện đó đã đầy. Bản cài đặt vẫn ở nguyên chỗ cũ.",
  'engine.gamelib.inTheWay': "{path} đã tồn tại. Hãy chuyển hoặc đổi tên nó trước.",
  'engine.gamelib.isHome': "Đó là thư mục riêng của launcher. Hãy chọn một thư mục trên ổ khác.",
  'engine.gamelib.isMain': "Đó đã là thư viện chính của bạn.",
  'engine.gamelib.libNotConnected': "Ổ đĩa của {path} chưa được kết nối. Hãy cắm ổ vào, hoặc chọn thư viện trò chơi khác.",
  'engine.gamelib.mainStays': "Không thể gỡ thư viện chính. Thay vào đó, hãy đổi nơi lưu nó.",
  'engine.gamelib.moveFailed': "Không thể chuyển bản cài đặt ({reason}). Nó vẫn ở nguyên chỗ cũ.",
  'engine.gamelib.moving': "Bản cài đặt này đang được chuyển sang thư viện trò chơi khác. Hãy đợi hoàn tất.",
  'engine.gamelib.nested': "Thư mục đó nằm trong một thư viện trò chơi khác, hoặc chứa một thư viện ({path}). Hãy chọn một thư mục riêng.",
  'engine.gamelib.nestedMain': "Thư mục đó nằm trong thư viện chính của bạn ({path}), hoặc chứa nó. Hãy chọn một thư mục riêng.",
  'engine.gamelib.noRecycleBin': "{name} nằm trên ổ rời, nơi không có Thùng rác: xóa ở đó sẽ mất vĩnh viễn. Hãy chuyển nó sang thư viện trò chơi khác trước, hoặc tự xóa thư mục của nó.",
  'engine.gamelib.noSpace': "Việc chuyển cần {need}, nhưng ổ đó chỉ còn trống {free}.",
  'engine.gamelib.notConnected': "{name} nằm trên một ổ đĩa chưa được kết nối ({path}). Hãy cắm ổ vào để chơi.",
  'engine.gamelib.notEmpty': "{path} vẫn còn {count} bản cài đặt. Hãy chuyển chúng sang thư viện trò chơi khác trước.",
  'engine.gamelib.serversLeft': "{path} vẫn còn {count} máy chủ. Hãy xóa chúng trước.",
  'engine.gamelib.notEmptyMissing': "{path} có {count} bản cài đặt, và ổ đĩa của nó chưa được kết nối. Hãy cắm ổ vào để chuyển chúng, hoặc quên thư viện.",
  'engine.gamelib.oneAtATime': "Một bản cài đặt khác đang được chuyển. Hãy đợi hoàn tất.",
  'engine.gamelib.running': "Hãy đóng {name} trước: nó vẫn đang chạy.",
  'engine.gamelib.task': "Đang chuyển {name} đến {path}",
  'engine.gamelib.unknown': "Thư viện trò chơi đó không còn trong Cài đặt → Lưu trữ.",
  'engine.gamelib.verifyFailed': "{path} chưa được sao chép đúng. Bản cài đặt vẫn ở nguyên chỗ cũ.",
  'engine.storage.isLibrary': "{path} là một trong các thư viện trò chơi của bạn. Hãy chọn thư mục bên ngoài nó."
}

export default dict
