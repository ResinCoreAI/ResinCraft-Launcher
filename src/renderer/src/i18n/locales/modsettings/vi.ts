// Vietnamese. Mod settings: keys, {placeholders} and <tags> match ../../en/modsettings.ts.
import type { ModSettingsStrings } from './types'

const dict: ModSettingsStrings = {
  'modSettings.tab': 'Cài đặt mod',
  'modSettings.modsTab': 'Mod',
  'modSettings.loading': 'Đang tìm tệp cấu hình…',
  'modSettings.search': 'Tìm mod',
  'modSettings.searchSettings': 'Tìm cài đặt',
  'modSettings.files': { other: '{count} tệp' },
  'modSettings.off': 'Đã tắt',
  'modSettings.other': 'Tệp cấu hình khác',
  'modSettings.noMods': 'Không có mod nào khớp với “{query}”.',
  'modSettings.none.title': 'Chưa có tệp cấu hình',
  'modSettings.none.body': 'Mod sẽ tạo tệp cấu hình vào lần đầu game khởi động cùng chúng. Hãy chơi một lần rồi quay lại đây.',
  'modSettings.pick': 'Chọn một mod để xem cài đặt của nó.',

  'modSettings.appliesNow': 'Áp dụng ngay',
  'modSettings.appliesNow.hint': 'Mod này tải lại cài đặt khi game đang chạy, nên thay đổi có hiệu lực ngay khi bạn lưu.',
  'modSettings.appliesRestart': 'Áp dụng khi khởi động lại',
  'modSettings.appliesRestart.hint': 'Game đọc các cài đặt này khi khởi động. Hãy lưu rồi khởi động lại game để dùng chúng.',
  'modSettings.restart': 'Khởi động lại game',
  'modSettings.restart.hint': 'Lưu thay đổi của bạn, khởi động lại game và đưa bạn về thế giới hoặc máy chủ đang chơi.',

  'modSettings.view.form': 'Cài đặt',
  'modSettings.view.raw': 'Văn bản thô',
  'modSettings.file': 'Tệp cấu hình',
  'modSettings.revert': 'Hoàn tác thay đổi',
  'modSettings.saved': 'Đã lưu {name}',
  'modSettings.savedRestart': 'Đã lưu {name}. Thay đổi có hiệu lực khi game khởi động lại.',
  'modSettings.general': 'Chung',
  'modSettings.noForm': 'Tệp này không có cài đặt nào mà biểu mẫu hiển thị được. Hãy sửa nó dưới dạng văn bản thô.',
  'modSettings.parseError': 'Không đọc được tệp này dưới dạng {format}, nên tệp được mở dưới dạng văn bản thô: {error}',
  'modSettings.rawOnly': 'Sửa dạng văn bản thô',
  'modSettings.noMatch': 'Không có cài đặt nào khớp với “{query}”.',
  'modSettings.list.add': 'Thêm',
  'modSettings.list.remove': 'Gỡ {item}',
  'modSettings.list.empty': 'Danh sách trống.',
  'modSettings.number.invalid': 'Nhập một số',
  'modSettings.number.range': 'Từ {min} đến {max}',
  'modSettings.number.min': 'Ít nhất {min}',
  'modSettings.number.max': 'Tối đa {max}',

  'modSettings.disk.changed': 'Tệp này đã thay đổi trên ổ đĩa trong lúc bạn sửa (có thể game đã lưu nó).',
  'modSettings.disk.reload': 'Tải phiên bản mới',
  'modSettings.disk.keep': 'Giữ thay đổi của tôi',
  'modSettings.disk.reloaded': '{name} đã thay đổi trên ổ đĩa và được tải lại.',
  'modSettings.tooLarge': 'Tệp này quá lớn để sửa ở đây ({size}). Hãy mở nó trong thẻ Tệp.',
  'modSettings.binary': 'Tệp này không phải văn bản nên không thể sửa ở đây.',
  'modSettings.missing': 'Tệp này không còn nữa. Có thể mod đã di chuyển hoặc xóa nó.'
}

export default dict
