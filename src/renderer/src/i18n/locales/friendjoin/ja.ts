// Japanese. Joining friends from chat: keys and {placeholders} match ../../en/friendjoin.ts.
import type { FriendjoinStrings } from './types'

const dict: FriendjoinStrings = {
  "friendjoin.connected": "{name} さんのワールドに接続しました。インスタンスを選んで「参加」を押してください。",
  "friendjoin.connectedAny": "フレンドのワールドに接続しました。インスタンスを選んで「参加」を押してください。",
  "friendjoin.sendHint": "この招待をフレンドのチャットに送ります。フレンドはコードを入力せずに「参加」を押すだけです。",
  "friendjoin.sendTitle": "{name}（招待）",
  "friendjoin.sendServerHint": "チャットに「参加」付きのカードで表示されます",
  "friendjoin.card.kind": "フレンドのワールド",
  "friendjoin.card.title": "{name} さんがあなたをワールドに招待しました",
  "friendjoin.card.mineTitle": "フレンドを自分のワールドに招待しました",
  "friendjoin.card.mine": "ここで「参加」を押したフレンドは、ワールドが LAN に公開されている間、あなたのワールドに入れます。",
  "friendjoin.card.ends": "新しいプレイヤーは {time} まで参加できます。",
  "friendjoin.card.ended": "この招待は終了しました。新しい招待を頼んでください。",
  "friendjoin.inviteHere": "自分のワールドに招待",
  "friendjoin.invited": "招待を送りました",
  "friendjoin.joinWorld": "{name} さんのワールドに参加",
  "friendjoin.playingNow": "今プレイ中のフレンド",
  "friendjoin.switch": "フレンドはコードなしで参加できる",
  "friendjoin.switchHint": "招待している間、フレンドにはあなたのプレイ中の表示の横に「参加」が出ます。",
  "friendjoin.switchNoActivity": "フレンドに「参加」は表示されません：設定 → {section} の「{setting}」がオフです。"
}

export default dict
