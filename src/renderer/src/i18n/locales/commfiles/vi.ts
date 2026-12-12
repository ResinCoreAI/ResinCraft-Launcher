// Posting several files at once: keys and {placeholders} match ../../en/commfiles.ts.
import type { CommFilesStrings } from './types'

const dict: CommFilesStrings = {
  "engine.community.pickFiles": "Chọn các tệp để đăng",
  "community.files.pickMany": "Chọn tệp",
  "community.files.pickManyHint": "Một hoặc nhiều tệp, mỗi tệp tối đa {max}. Phiên bản, các phiên bản Minecraft và loader được đọc từ tệp.",
  "community.files.reading": "Đang đọc tệp…",
  "community.files.remove": "Bỏ tệp này",
  "community.files.note.plugin": "Tệp này có vẻ là plugin máy chủ (plugin.yml), không phải mod. Người chơi không thể thêm nó vào instance.",
  "community.files.note.noInfo": "Không tìm thấy thông tin phiên bản trong tệp này. Hãy tự điền.",
  "community.files.note.anyVersion": "Tệp nói rằng nó chạy trên mọi phiên bản Minecraft. Hãy chọn các phiên bản bạn đã thử.",
  "community.files.note.trimmed": "Nó hỗ trợ hơn {max} phiên bản Minecraft, nên {max} phiên bản mới nhất đã được chọn.",
  "community.files.mcAdd": "Thêm phiên bản",
  "community.files.mcSearch": "Tìm phiên bản",
  "community.files.mcDone": "Xong",
  "community.files.mcClear": "Xóa hết",
  "community.files.mcLine": "Tất cả {line}",
  "community.files.mcNone": "Chưa chọn phiên bản nào",
  "community.files.mcRemove": "Bỏ {version}",
  "community.files.sendMany": {"one": "Đăng {count} tệp", "other": "Đăng {count} tệp"},
  "community.files.addedMany": {"one": "Đã thêm {count} tệp", "other": "Đã thêm {count} tệp"},
  "community.files.tooMany": "Tối đa {max} tệp mỗi lần",
  "community.files.needs": "Mỗi tệp cần phiên bản, phiên bản Minecraft và loader",
  "community.files.sameVersion": "Các tệp cùng phiên bản được hiển thị cùng nhau.",
}

export default dict
