// Japanese. FreeMcHosting through the relay: keys and {placeholders} match ../../en/fmchlink.ts.
import type { FmchLinkStrings } from './types'

const dict: FmchLinkStrings = {
  "servers.fmch.unavailable": "FreeMcHostingはまだResinCraft Relayで使えません。",
  "servers.fmch.signInRelay": "FreeMcHostingを使うには、アカウントでMicrosoftアカウントかResinアカウントにサインインしてください。",
  "servers.fmch.linkWaiting": "ブラウザーのFreeMcHostingのページで連携を承認してください。終わるとこのウィンドウは自動で更新されます。",
  "servers.fmch.error.pending": "FreeMcHostingで連携が承認されるのを待っています。",
  "servers.fmch.error.linkExpired": "連携に時間がかかりすぎたか、期限が切れました。閉じてもう一度試してください。",
  "servers.fmch.error.linkCancelled": "FreeMcHostingで連携がキャンセルされました。",
  "servers.fmch.error.unavailable": "FreeMcHostingはまだResinCraft Relayで使えません。",
  "servers.fmch.error.needsAccount": "FreeMcHostingを使うには、MicrosoftアカウントかResinアカウントでサインインしてください。",
  "servers.admin.nav.fmch": "FreeMcHosting",
  "servers.admin.fmch.lead": "プレイヤーはランチャーでFreeMcHostingアカウントを連携し、リレー経由でFreeMcHostingのサーバーを操作します。FreeMcHostingのトークンとパートナーキーはリレーが保管します。",
  "servers.admin.fmch.notSetUp": "連携はオフです：relay.tomlの[fmch]に{keys}を設定してください。",
  "servers.admin.fmch.noPartner": "[fmch]のapi_keyとapi_baseを設定するまで、Microsoftプレイヤー向けのアカウント作成はオフです。",
  "servers.admin.fmch.callback": "FreeMcHostingはプレイヤーのブラウザーを{url}に戻します。",
  "servers.admin.fmch.linked": "連携済みアカウント",
  "servers.admin.fmch.calls": "今日のFreeMcHostingへの呼び出し（UTC）",
  "servers.admin.fmch.errors": "最近のエラー",
  "servers.admin.fmch.players": "連携済みプレイヤー",
  "servers.admin.fmch.col.fmch": "FMCHアカウント",
  "servers.admin.fmch.col.linked": "連携日時",
  "servers.admin.fmch.col.last": "最終使用",
  "servers.admin.fmch.unlink": "連携解除",
  "servers.admin.fmch.unlinkTitle": "{name}の連携を解除しますか？",
  "servers.admin.fmch.unlinkBody": "FreeMcHostingアカウント{account}の連携を解除します。リレーはトークンを無効にして削除します。ランチャーからまた連携できます。",
  "servers.admin.fmch.unlinked": "{name}の連携を解除しました",
  "servers.admin.fmch.empty": "まだ誰もFreeMcHostingを連携していません。",
  "servers.admin.fmch.noErrors": "エラーはありません。",
}
export default dict
