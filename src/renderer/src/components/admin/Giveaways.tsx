// Admin → Mail → Giveaways: an invitation mail with a Join button in the players' Inbox; when the time is up the relay
// draws the winners at random from those who joined, gives each the prize and announces the result. The timing fields
// Mail.tsx's compose form shows in "Giveaway" mode, and the list of giveaways under it: end now, cancel, remove
// (relay-server's `/api/mail/giveaways`, `/api/mail/giveaways/create|end|cancel|remove`).
import { useState } from 'react'
import { Ban, Gift, PartyPopper, Square, Trash2 } from 'lucide-react'
import { currentLanguage, t } from '../../i18n'
import { ConfirmModal, Segmented } from '../ui'
import MailText from '../MailText'
import { ago, when } from './common'
import { CATEGORY, rewardText, type Category, type Product, type Reward } from './Welcome'

export type Announce = 'entrants' | 'everyone' | 'none'
export interface Giveaway {
  id: string
  mail: string
  title: string
  from: string
  body: string
  category?: Category
  prize: Reward[]
  winners: number
  endsAt: number
  created: number
  by: string
  audience: string
  announce: Announce
  state: 'open' | 'ended' | 'cancelled'
  endedAt: number
  entrants: number
  entrantList: { uuid: string; name: string; at: number }[]
  invited: number
  won: { uuid: string; name: string; mail: string; given: boolean }[]
  resultsMail: string
}
export interface GiveawaysData {
  giveaways: Giveaway[]
  open: number
  announce: Announce[]
  limits: { winners: number; open: number; minSecs: number; maxSecs: number }
}

/** The end time as the form keeps it: the admin's own local date and time. */
export interface GiveawayEnds {
  date: string
  time: string
}
const pad = (n: number) => String(n).padStart(2, '0')
const toFields = (secs: number): GiveawayEnds => {
  const d = new Date(secs * 1000)
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }
}
/** About a day from now, on the next full hour. */
export function newEnds(): GiveawayEnds {
  const d = new Date(Date.now() + 86400_000)
  d.setMinutes(60, 0, 0)
  return toFields(d.getTime() / 1000)
}
/** The fields as Unix seconds (0 when they aren't a time). */
export function endsAt(x: GiveawayEnds): number {
  const [y, m, d] = x.date.split('-').map(Number)
  const [h, mi] = x.time.split(':').map(Number)
  if (!y || !m || !d || Number.isNaN(h) || Number.isNaN(mi)) return 0
  return Math.floor(new Date(y, m - 1, d, h, mi).getTime() / 1000)
}
const LIMITS = { winners: 100, open: 20, minSecs: 60, maxSecs: 7776000 }
/** Inside the relay's window: a minute to 90 days ahead. */
export const endsOk = (x: GiveawayEnds, limits = LIMITS) => {
  const at = endsAt(x)
  const now = Date.now() / 1000
  return at >= now + limits.minSecs && at <= now + limits.maxSecs
}

/** "3 h", "2 days", "45 min" until `secs`. */
export function leftText(secs: number) {
  const minutes = Math.max(1, Math.ceil((secs * 1000 - Date.now()) / 60_000))
  if (minutes < 120) return t('inbox.giveaway.left.minutes', { count: minutes })
  if (minutes < 48 * 60) return t('inbox.giveaway.left.hours', { count: Math.round(minutes / 60) })
  return t('inbox.giveaway.left.days', { count: Math.round(minutes / 1440) })
}
const longWhen = (secs: number) =>
  new Date(secs * 1000).toLocaleString(currentLanguage(), { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/** The giveaway fields of the compose form: winners, the end time (with quick picks) and who hears the result. */
export function GiveawayFields({
  winners,
  ends,
  announce,
  data,
  onChange
}: {
  winners: number
  ends: GiveawayEnds
  announce: Announce
  data?: GiveawaysData
  onChange: (p: { winners?: number; ends?: GiveawayEnds; announce?: Announce }) => void
}) {
  const limits = data?.limits ?? LIMITS
  const at = endsAt(ends)
  const ok = endsOk(ends, limits)
  const plus = (secs: number) => onChange({ ends: toFields(Math.ceil(Date.now() / 60_000) * 60 + secs) })
  return (
    <div className="mail-schedule mail-giveaway">
      <label className="field">
        <span>{t('servers.admin.mail.giveaway.winners')}</span>
        <input
          className="input mail-giveaway-winners"
          type="number"
          min={1}
          max={limits.winners}
          value={winners}
          onChange={(e) => onChange({ winners: Math.max(1, Math.min(limits.winners, Math.round(Number(e.target.value)) || 1)) })}
        />
        <span className="hint">{t('servers.admin.mail.giveaway.winnersHint', { max: limits.winners })}</span>
      </label>
      <div className="field">
        <span>{t('servers.admin.mail.giveaway.ends')}</span>
        <div className="row wrap">
          <input className="input mail-schedule-date" type="date" value={ends.date} onChange={(e) => onChange({ ends: { ...ends, date: e.target.value } })} aria-label={t('servers.admin.mail.schedule.date')} />
          <input className="input mail-schedule-time" type="time" value={ends.time} onChange={(e) => onChange({ ends: { ...ends, time: e.target.value } })} aria-label={t('servers.admin.mail.schedule.time')} />
          <span className="row mail-giveaway-quick">
            <span className="hint">{t('servers.admin.mail.giveaway.fromNow')}</span>
            <button type="button" className="btn sm ghost" onClick={() => plus(3600)}>
              {t('servers.admin.mail.giveaway.plusHour')}
            </button>
            <button type="button" className="btn sm ghost" onClick={() => plus(86400)}>
              {t('servers.admin.mail.giveaway.plusDay')}
            </button>
            <button type="button" className="btn sm ghost" onClick={() => plus(7 * 86400)}>
              {t('servers.admin.mail.giveaway.plusWeek')}
            </button>
          </span>
        </div>
        {ok ? (
          <span className="hint">{t('servers.admin.mail.giveaway.endsWhen', { when: longWhen(at), left: leftText(at) })}</span>
        ) : (
          <span className="hint bad">{t('servers.admin.mail.giveaway.endsRange', { days: Math.round(limits.maxSecs / 86400) })}</span>
        )}
      </div>
      <div className="field">
        <span>{t('servers.admin.mail.giveaway.announce')}</span>
        <div className="row wrap">
          <Segmented
            value={announce}
            onChange={(a) => onChange({ announce: a })}
            options={(data?.announce ?? (['entrants', 'everyone', 'none'] as Announce[])).map((a) => ({ value: a, label: t(`servers.admin.mail.giveaway.announce.${a}`) }))}
          />
        </div>
        <span className="hint">{t('servers.admin.mail.giveaway.announceHint')}</span>
      </div>
    </div>
  )
}

const STATE = { open: 'success', ended: '', cancelled: 'warn' } as const

/** The giveaways under the compose form. */
export function GiveawaysList({
  data,
  act,
  audienceText,
  currency,
  products
}: {
  data: GiveawaysData
  act: (path: string, body: unknown, done?: Parameters<typeof t>[0]) => Promise<boolean>
  audienceText: (audience: string) => string
  currency: string
  products: Product[]
}) {
  const [ending, setEnding] = useState<Giveaway | null>(null)
  const [cancelling, setCancelling] = useState<Giveaway | null>(null)
  const [removing, setRemoving] = useState<Giveaway | null>(null)
  const list = data.giveaways
  return (
    <div className="settings-section">
      <h3>
        <PartyPopper className="inline" /> {t('servers.admin.mail.giveaways.title', { count: list.length })}
      </h3>
      <p className="hint">{t('servers.admin.mail.giveaways.lead')}</p>
      {list.length === 0 ? (
        <p className="hint">{t('servers.admin.mail.giveaways.none')}</p>
      ) : (
        <div className="card admin-items">
          {list.map((g) => (
            <div key={g.id} className="setting admin-item">
              <div className="text">
                <b>
                  {g.title}
                  <span className={`chip compact ${STATE[g.state]}`}>{t(`servers.admin.mail.giveaways.state.${g.state}`)}</span>
                  {g.category && <span className="chip compact">{t(CATEGORY[g.category])}</span>}
                </b>
                <div className="mail-schedule-line">
                  {t('servers.admin.mail.sentLine', { to: audienceText(g.audience), from: g.from || 'ResinCraft' })} · {t('servers.admin.mail.giveaways.invited', { count: g.invited })}
                </div>
                <div className="mail-schedule-line">
                  <span title={when(g.state === 'open' ? g.endsAt : g.endedAt)}>
                    {g.state === 'open'
                      ? t('servers.admin.mail.giveaways.endsAt', { when: `${longWhen(g.endsAt)} (${leftText(g.endsAt)})` })
                      : t(g.state === 'ended' ? 'servers.admin.mail.giveaways.endedAt' : 'servers.admin.mail.giveaways.cancelledAt', { when: ago(g.endedAt) })}
                  </span>{' '}
                  · {t('servers.admin.mail.giveaways.winners', { count: g.winners })} ·{' '}
                  {t('servers.admin.mail.giveaways.resultsTo', { who: t(`servers.admin.mail.giveaway.announce.${g.announce}`) })}
                </div>
                <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
                  {g.prize.map((r, i) => (
                    <span key={i} className="chip compact accent">
                      <Gift className="inline" /> {rewardText(r, currency, products)}
                    </span>
                  ))}
                </div>
                {g.state === 'ended' && (
                  <div className="row wrap mail-giveaway-won">
                    <span className="hint">{t('servers.admin.mail.giveaways.won')}:</span>
                    {g.won.length === 0 ? (
                      <span className="hint">{t('servers.admin.mail.giveaways.noWinners')}</span>
                    ) : (
                      g.won.map((w) => (
                        <span key={w.uuid} className={`chip compact ${w.given ? 'success' : 'warn'}`}>
                          {t(w.given ? 'servers.admin.mail.giveaways.given' : 'servers.admin.mail.giveaways.waiting', { name: w.name || w.uuid.slice(0, 8) })}
                        </span>
                      ))
                    )}
                  </div>
                )}
                {g.entrants > 0 ? (
                  <details className="ib-admin-body">
                    <summary className="hint">{t('servers.admin.mail.giveaways.entrants', { count: g.entrants })}</summary>
                    <div className="mail-giveaway-names">
                      {g.entrantList.map((e) => e.name || e.uuid.slice(0, 8)).join(', ')}
                      {g.entrants > g.entrantList.length && ` ${t('servers.admin.mail.giveaways.more', { count: g.entrants - g.entrantList.length })}`}
                    </div>
                  </details>
                ) : (
                  <div className="hint">{t('servers.admin.mail.giveaways.entrants', { count: 0 })}</div>
                )}
                <details className="ib-admin-body">
                  <summary className="hint">{t('servers.admin.mail.show')}</summary>
                  <MailText text={g.body} />
                </details>
                <div className="hint" title={when(g.created)}>
                  {ago(g.created)} · {g.by}
                </div>
              </div>
              <div className="row mail-schedule-actions">
                {g.state === 'open' ? (
                  <>
                    <button className="btn sm" onClick={() => setEnding(g)}>
                      <Square /> {t('servers.admin.mail.giveaways.end')}
                    </button>
                    <button className="btn sm ghost" onClick={() => setCancelling(g)}>
                      <Ban /> {t('servers.admin.mail.giveaways.cancel')}
                    </button>
                  </>
                ) : null}
                <button
                  className="btn sm ghost icon danger"
                  disabled={g.state === 'open'}
                  onClick={() => setRemoving(g)}
                  title={g.state === 'open' ? t('servers.admin.mail.giveaways.removeOpen') : t('servers.admin.mail.giveaways.remove')}
                  aria-label={t('servers.admin.mail.giveaways.remove')}
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      {ending && (
        <ConfirmModal
          title={t('servers.admin.mail.giveaways.endTitle')}
          body={t('servers.admin.mail.giveaways.endBody', { title: ending.title, count: ending.entrants })}
          confirm={t('servers.admin.mail.giveaways.end')}
          onConfirm={async () => void (await act('/api/mail/giveaways/end', { id: ending.id }, 'servers.admin.mail.giveaways.ended'))}
          onClose={() => setEnding(null)}
        />
      )}
      {cancelling && (
        <ConfirmModal
          title={t('servers.admin.mail.giveaways.cancelTitle')}
          body={t('servers.admin.mail.giveaways.cancelBody', { title: cancelling.title })}
          confirm={t('servers.admin.mail.giveaways.cancel')}
          onConfirm={async () => void (await act('/api/mail/giveaways/cancel', { id: cancelling.id }, 'servers.admin.mail.giveaways.cancelled'))}
          onClose={() => setCancelling(null)}
        />
      )}
      {removing && (
        <ConfirmModal
          title={t('servers.admin.mail.giveaways.removeTitle')}
          body={t('servers.admin.mail.giveaways.removeBody', { title: removing.title })}
          confirm={t('servers.admin.mail.giveaways.remove')}
          onConfirm={async () => void (await act('/api/mail/giveaways/remove', { id: removing.id }, 'servers.admin.mail.giveaways.removed'))}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  )
}
