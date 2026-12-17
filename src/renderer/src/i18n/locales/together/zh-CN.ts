// Simplified Chinese. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': '加入时唤醒',
  'together.wake.hint':
    '服务器休眠时，通过 {address} 加入的玩家会把它启动。从 ResinCraft 加入的玩家在服务器启动后就能进入；其他玩家会被提示大约一分钟后再加入。每次启动都会消耗你的 FreeMcHosting 积分。',
  'together.wake.credits': '你有 {credits} 积分。',
  'together.wake.off': '关',
  'together.wake.friends': '好友和白名单',
  'together.wake.anyone': '任何人',
  'together.wake.set.off': '现在没有人能通过加入来唤醒 {address}',
  'together.wake.set.friends': '现在你的好友和白名单玩家可以通过加入来唤醒 {address}',
  'together.wake.set.anyone': '现在任何人都可以通过加入来唤醒 {address}',

  'together.host.button': '开服',
  'together.host.buttonHint': '把这个实例开成服务器，在这台电脑上或在 FreeMcHosting 上',
  'together.host.create': '创建并上传',
  'together.host.fmchHint':
    '服务器创建好后，会上传 {name} 的模组和配置文件。只在游戏窗口中运行的模组不会上传。',
  'together.host.fmchNo':
    'FreeMcHosting 只能运行从实例创建的原版和 Fabric 服务器。请改为在这台电脑上为 {name} 开服。',
  'together.host.onPc': '在这台电脑上',
  'together.host.uploaded': '文件已上传到 {name}',
  'together.host.failed': '无法把文件上传到 {name}：{error}',
  'together.host.ready': '{name} 已就绪',
  'together.host.openServer': '打开服务器',
  'together.host.sendTitle': '把实例发给好友',
  'together.host.sendHint':
    '在聊天里发送：它会带着相同的模组进入好友的库，他们马上就能加入。',
  'together.host.send': '发送 {name}',
  'together.host.addressTitle': '把地址告诉他们',
  'together.host.addressFmch':
    '在服务器页面上选一个 ResinCraft 地址。好友用它加入；服务器休眠时，加入这个地址就会启动服务器。',
  'together.host.addressPc': '启动服务器：服务器页面会显示好友加入用的地址。',
  'together.sync.from': '创建自',
  'together.sync.hint':
    '同步会重新上传实例的模组和配置文件，并移除实例中已没有的模组。重启服务器后生效。',
  'together.sync.button': '同步',
  'together.sync.done': '{name} 已与其实例同步',
  'together.host.droppedHint': '它们只在游戏窗口中运行。好友在你发送的实例里仍然保留它们。',

  'engine.fmch.wake.title': '正在启动 {address}',
  'engine.fmch.wake.knocking': '正在请求服务器启动…',
  'engine.fmch.wake.starting': '服务器正在启动… {secs} 秒',
  'engine.fmch.wake.said': '服务器没有启动：{reason}',
  'engine.fmch.host.title': '正在 FreeMcHosting 上为 {name} 开服',
  'engine.fmch.host.building': '正在生成服务器文件…',
  'engine.fmch.software.title': '正在把 {name} 切换到 {software} {version}',
  'engine.fmch.software.getting': '正在获取 {software} {version}…',
  'engine.fmch.software.stopping': '正在停止服务器…',
  'engine.fmch.software.starting': '正在启动服务器…',
  'engine.fmch.software.unsupported': '启动器无法为 FreeMcHosting 服务器装上 {software}。',
  'engine.fmch.host.uploading': '正在上传 {file}',
  'engine.fmch.host.tooBig': '{file} 太大，无法上传到 FreeMcHosting。',
  'engine.fmch.host.unsupported':
    'FreeMcHosting 只能运行从实例创建的原版和 Fabric 服务器。请改为在这台电脑上为这个 {loader} 实例开服。',
  'engine.fmch.wake.notStarted':
    '服务器没有启动。服主可能不允许你唤醒它，或者 FreeMcHosting 积分已用完。'
}

export default dict
