// How a stream event reads: the panel over the game (pages/StreamPanel.tsx) and Settings' preview use `alertText`;
// the OBS page (src-tauri/src/stream/obs.rs) does the same in its own script with the strings `pushStreamStrings` sends.
import type { StreamEvent } from '@shared/types'
import { api, isTauri } from './api'
import en from './i18n/en/streaming'
import { currentLanguage, message, t, type Key } from './i18n'

const alertKey = (e: StreamEvent): Key =>
  `stream.alert.${e.kind === 'giftsub' && e.platform === 'youtube' ? 'giftmember' : e.kind === 'gift' && e.platform === 'tiktok' ? 'giftTiktok' : e.kind}` as Key

/** "Alex gifted 5 subs"; a TikTok action's own alert says its own words, a goal says its name. */
export function alertText(e: StreamEvent): string {
  if (e.kind === 'custom') return e.text ?? ''
  return t(alertKey(e), { user: e.user || t('stream.anonymous'), count: e.count ?? e.months, amount: e.amount, gift: e.amount, name: e.text })
}

/** The line under an alert: the message that came with it (not for alerts whose text is the alert itself). */
export function alertDetail(e: StreamEvent): string | undefined {
  return e.kind === 'custom' || e.kind === 'goal' ? undefined : e.text
}

/** The chip beside an alert: a Super Chat's amount, a sub's tier, a membership's level. */
export function alertChip(e: StreamEvent): string | undefined {
  if (e.amount && (e.kind === 'superchat' || e.kind === 'supersticker')) return e.amount
  if (!e.tier) return undefined
  if (/^[123]$/.test(e.tier)) return t('stream.tier', { tier: e.tier })
  return e.tier === 'prime' ? 'Prime' : e.tier
}

let sent = ''
/** Sends the alert strings in the UI language to the engine, for the OBS page (once per language). */
export function pushStreamStrings() {
  if (!isTauri) return
  const lang = currentLanguage()
  if (sent === lang) return
  sent = lang
  const messages: Record<string, unknown> = {}
  for (const key of Object.keys(en)) if (key.startsWith('stream.alert.') || key === 'stream.anonymous' || key === 'stream.tier') messages[key] = message(key as Key)
  void api.stream.setStrings({ lang, messages }).catch(() => (sent = ''))
}

/** An engine error (`stream.err.<code>`) or a platform's own words, in the UI language. */
export function streamError(e: unknown): string {
  const text = typeof e === 'string' ? e : (e as Error)?.message ?? String(e)
  return text in en ? t(text as Key) : text
}
