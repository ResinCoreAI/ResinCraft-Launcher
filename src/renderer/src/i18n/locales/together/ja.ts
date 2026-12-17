// Japanese. Wake on join and Host this instance: keys and {placeholders} match ../../en/together.ts.
import type { TogetherStrings } from './types'

const dict: TogetherStrings = {
  'together.wake.title': '参加で起動',
  'together.wake.hint':
    'サーバーがスリープ中でも、{address} から参加したプレイヤーがサーバーを起動します。ResinCraft から参加したプレイヤーは起動しだい入れます。それ以外のプレイヤーには、1 分ほどしてからもう一度参加するよう案内します。起動のたびに FreeMcHosting のクレジットを使います。',
  'together.wake.credits': 'クレジット: {credits}',
  'together.wake.off': 'オフ',
  'together.wake.friends': 'フレンドとホワイトリスト',
  'together.wake.anyone': '誰でも',
  'together.wake.set.off': '今後は誰も参加で {address} を起動できません',
  'together.wake.set.friends': 'フレンドとホワイトリストのプレイヤーが参加で {address} を起動できるようになりました',
  'together.wake.set.anyone': '誰でも参加で {address} を起動できるようになりました',

  'together.host.button': 'サーバーにする',
  'together.host.buttonHint': 'このインスタンスをサーバーとして立てます（この PC か FreeMcHosting で）',
  'together.host.create': '作成してアップロード',
  'together.host.fmchHint':
    'サーバーができると {name} の Mod と設定ファイルがアップロードされます。ゲーム画面でしか動かない Mod は除かれます。',
  'together.host.fmchNo':
    'FreeMcHosting でインスタンスから動かせるのはバニラと Fabric のサーバーだけです。{name} はこの PC でサーバーにしてください。',
  'together.host.onPc': 'この PC で',
  'together.host.uploaded': 'ファイルを {name} に送りました',
  'together.host.failed': '{name} にファイルをアップロードできませんでした: {error}',
  'together.host.ready': '{name} の準備ができました',
  'together.host.openServer': 'サーバーを開く',
  'together.host.sendTitle': 'フレンドにインスタンスを送る',
  'together.host.sendHint':
    'チャットで送ってください。同じ Mod のままフレンドのライブラリに入るので、すぐに参加できます。',
  'together.host.send': '{name} を送る',
  'together.host.addressTitle': 'アドレスを伝える',
  'together.host.addressFmch':
    'サーバーのページで ResinCraft アドレスを選んでください。フレンドはそのアドレスで参加でき、スリープ中なら参加するとサーバーが起動します。',
  'together.host.addressPc': 'サーバーを起動してください。フレンドが参加に使うアドレスはサーバーのページに表示されます。',
  'together.sync.from': '作成元',
  'together.sync.hint':
    '同期すると、インスタンスの Mod と設定ファイルをもう一度アップロードし、インスタンスから消えた Mod を取り除きます。反映するにはサーバーを再起動してください。',
  'together.sync.button': '同期',
  'together.sync.done': '{name} はインスタンスと同期済みです',
  'together.host.droppedHint': 'ゲーム画面でしか動かない Mod です。送ったインスタンスには残るので、フレンドはそのまま使えます。',

  'engine.fmch.wake.title': '{address} を起動しています',
  'engine.fmch.wake.knocking': 'サーバーに起動を頼んでいます…',
  'engine.fmch.wake.starting': 'サーバーを起動中… {secs} 秒',
  'engine.fmch.wake.said': 'サーバーが起動しませんでした: {reason}',
  'engine.fmch.host.title': '{name} を FreeMcHosting でサーバーにしています',
  'engine.fmch.host.building': 'サーバーのファイルを作成中…',
  'engine.fmch.software.title': '{name} を {software} {version} に切り替えています',
  'engine.fmch.software.getting': '{software} {version} を取得中…',
  'engine.fmch.software.stopping': 'サーバーを停止中…',
  'engine.fmch.software.starting': 'サーバーを起動中…',
  'engine.fmch.software.unsupported': 'ランチャーは FreeMcHosting のサーバーに {software} を入れられません。',
  'engine.fmch.host.uploading': '{file} をアップロード中',
  'engine.fmch.host.tooBig': '{file} は大きすぎて FreeMcHosting にアップロードできません。',
  'engine.fmch.host.unsupported':
    'FreeMcHosting でインスタンスから動かせるのはバニラと Fabric のサーバーだけです。この {loader} インスタンスはこの PC でサーバーにしてください。',
  'engine.fmch.wake.notStarted':
    'サーバーが起動しませんでした。オーナーが起動を許可していないか、FreeMcHosting のクレジットが足りない可能性があります。'
}

export default dict
