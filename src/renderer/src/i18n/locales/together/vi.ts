// Vietnamese. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': 'Đánh thức khi vào',
  'together.wake.hint':
    'Khi máy chủ đang ngủ, người chơi vào qua {address} sẽ khởi động nó. Người vào từ ResinCraft được vào ngay khi máy chủ chạy; người khác được nhắc vào lại sau khoảng một phút. Mỗi lần khởi động sẽ dùng credit FreeMcHosting của bạn.',
  'together.wake.credits': 'Bạn có {credits} credit.',
  'together.wake.off': 'Tắt',
  'together.wake.friends': 'Bạn bè và whitelist',
  'together.wake.anyone': 'Bất kỳ ai',
  'together.wake.set.off': 'Giờ không ai có thể đánh thức {address} bằng cách vào nữa',
  'together.wake.set.friends': 'Giờ bạn bè của bạn và người chơi trong whitelist có thể đánh thức {address} bằng cách vào',
  'together.wake.set.anyone': 'Giờ bất kỳ ai cũng có thể đánh thức {address} bằng cách vào',

  'together.host.button': 'Mở máy chủ',
  'together.host.buttonHint': 'Mở instance này thành máy chủ, trên PC này hoặc trên FreeMcHosting',
  'together.host.create': 'Tạo và tải lên',
  'together.host.fmchHint':
    'Mod và cấu hình của {name} sẽ được tải lên khi máy chủ được tạo xong. Mod chỉ chạy trong cửa sổ game sẽ bị bỏ ra.',
  'together.host.fmchNo':
    'FreeMcHosting chỉ chạy được máy chủ vanilla và Fabric tạo từ instance. Hãy mở {name} thành máy chủ trên PC này.',
  'together.host.onPc': 'Trên PC này',
  'together.host.uploaded': 'Các tệp đã có trên {name}',
  'together.host.failed': 'Không tải được tệp lên {name}: {error}',
  'together.host.ready': '{name} đã sẵn sàng',
  'together.host.openServer': 'Mở máy chủ',
  'together.host.sendTitle': 'Gửi instance cho bạn bè',
  'together.host.sendHint':
    'Gửi trong chat: instance vào Thư viện của họ với đúng các mod đó, nên họ vào được ngay.',
  'together.host.send': 'Gửi {name}',
  'together.host.addressTitle': 'Đưa họ địa chỉ',
  'together.host.addressFmch':
    'Chọn một địa chỉ ResinCraft trên trang của máy chủ. Bạn bè vào bằng địa chỉ đó, và vào địa chỉ đó sẽ khởi động máy chủ khi nó đang ngủ.',
  'together.host.addressPc': 'Khởi động máy chủ: trang của nó hiện địa chỉ mà bạn bè dùng để vào.',
  'together.sync.from': 'Tạo từ',
  'together.sync.hint':
    'Đồng bộ sẽ tải lại mod và cấu hình của instance lên, và gỡ những mod instance không còn nữa. Khởi động lại máy chủ để dùng chúng.',
  'together.sync.button': 'Đồng bộ',
  'together.sync.done': '{name} đã đồng bộ với instance của nó',
  'together.host.droppedHint': 'Chúng chỉ chạy trong cửa sổ game. Bạn bè vẫn giữ chúng trong instance bạn gửi.',

  'engine.fmch.wake.title': 'Đang khởi động {address}',
  'engine.fmch.wake.knocking': 'Đang yêu cầu máy chủ khởi động…',
  'engine.fmch.wake.starting': 'Máy chủ đang khởi động… {secs} giây',
  'engine.fmch.wake.said': 'Máy chủ không khởi động: {reason}',
  'engine.fmch.host.title': 'Đang mở {name} trên FreeMcHosting',
  'engine.fmch.host.building': 'Đang tạo tệp máy chủ…',
  'engine.fmch.software.title': 'Đang chuyển {name} sang {software} {version}',
  'engine.fmch.software.getting': 'Đang lấy {software} {version}…',
  'engine.fmch.software.stopping': 'Đang dừng máy chủ…',
  'engine.fmch.software.starting': 'Đang khởi động máy chủ…',
  'engine.fmch.software.unsupported': 'Launcher không thể cài {software} lên máy chủ FreeMcHosting.',
  'engine.fmch.host.uploading': 'Đang tải lên {file}',
  'engine.fmch.host.tooBig': '{file} quá lớn để tải lên FreeMcHosting.',
  'engine.fmch.host.unsupported':
    'FreeMcHosting chỉ chạy được máy chủ vanilla và Fabric tạo từ instance. Hãy mở instance {loader} này thành máy chủ trên PC này.',
  'engine.fmch.wake.notStarted':
    'Máy chủ không khởi động. Có thể chủ máy chủ không cho bạn đánh thức nó, hoặc đã hết credit FreeMcHosting.'
}

export default dict
