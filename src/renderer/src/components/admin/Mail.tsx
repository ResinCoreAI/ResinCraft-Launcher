// Admin → Mail: write to players, into their launcher's Inbox, by email to addresses they confirmed, or both; check
// the mail server with a test email; schedule a send for later or to repeat (Schedules.tsx); see what was sent and
// take a mail back out of the inboxes; start a giveaway (Giveaways.tsx) (relay-server's `/api/mail`,
// `/api/mail/send|remove|test`, `/api/mail/schedules…`, `/api/mail/giveaways…`; the relay dashboard's Mail page has the same).
import { useEffect, useState } from 'react'
import { AlertTriangle, CalendarClock, Eye, Gift, Mail, MailCheck, PartyPopper, Send, Trash2, X } from 'lucide-react'
import { t, type Key } from '../../i18n'
import { ConfirmModal, Segmented } from '../ui'
import MailText from '../MailText'
import { ago, Loading, Stat, useAct, useAdmin, when } from './common'
import '../../inbox.css'
import { CATEGORY, RewardsEditor, WelcomeAdmin, type Category, type Reward } from './Welcome'
import { MailTags, SEND_TAGS } from './MailTags'
import { fromSchedule, newTiming, ScheduleTiming, SchedulesList, timingOk, toEnds, toRepeat, type Schedule, type SchedulesData, type ScheduleSend } from './Schedules'
import { endsAt, endsOk, GiveawayFields, GiveawaysList, newEnds, type Announce, type GiveawaysData } from './Giveaways'

type Delivery = 'inbox' | 'email' | 'both'

interface Segment {
  id: string
  label: string
  count: number
  emails: number
}
interface Sent {
  id: string
  from: string
  subject: string
  body: string
  category: Category
  sentAt: number
  by: string
  audience: string
  toCount: number
  toNames: string[]
  inbox: boolean
  email: boolean
  inboxCount: number
  readCount: number
  emailTotal: number
  emailSent: number
  emailFailed: number
  emailSkipped: number
  emailDone: boolean
  emailError: string
  attachments?: Reward[]
  claimedCount?: number
}
interface MailData {
  email: { on: boolean; checker: string }
  everyone: { count: number; emails: number }
  segments: Segment[]
  categories: Exclude<Category, ''>[]
  limits: { subject: number; body: number; from: number; players: number; attachments?: number; credit?: number; days?: number }
  products?: { id: string; name: string; kind: string }[]
  currency?: string
  sent: Sent[]
}

/** The relay's groups by id (its English labels are for the dashboard). */
const SEGMENT: Record<string, Key> = {
  developers: 'servers.admin.mail.seg.developers',
  testers: 'servers.admin.mail.seg.testers',
  buyers: 'servers.admin.mail.seg.buyers',
  hosts: 'servers.admin.mail.seg.hosts',
  admins: 'servers.admin.mail.seg.admins',
  verified: 'servers.admin.mail.seg.verified',
  status: 'servers.admin.mail.seg.status',
  all: 'servers.admin.mail.seg.all',
  new: 'servers.admin.mail.seg.new',
  credit: 'servers.admin.mail.seg.credit'
}
const segName = (s: { id: string; label: string }) => (SEGMENT[s.id] ? t(SEGMENT[s.id]) : s.label)

const EMPTY = {
  audience: 'players',
  players: '',
  delivery: 'inbox' as Delivery,
  from: 'ResinCraft',
  category: '' as Category,
  subject: '',
  body: '',
  attachments: [] as Reward[],
  /** Send now, save as a schedule (`timing`), or start a giveaway; `editing` is the schedule being changed. */
  mode: 'now' as 'now' | 'schedule' | 'giveaway',
  timing: newTiming(),
  editing: '',
  /** A giveaway's winners, end (the admin's local date and time) and who hears the result; its prize is `attachments`. */
  winners: 1,
  ends: newEnds(),
  announce: 'entrants' as Announce
}
/** "50.00 THB" for the smallest unit. */
const money = (n: number, cur?: string) => `${(n / 100).toFixed(2)} ${(cur ?? '').toUpperCase()}`.trim()
/** The draft survives switching sections (not the launcher closing). */
let draft = { ...EMPTY }

export function MailAdmin() {
  // While emails are going out, look every 3 s; otherwise every 30 s.
  const [fast, setFast] = useState(false)
  const { data, error, reload } = useAdmin<MailData>('/api/mail', fast ? 3_000 : 30_000)
  const { data: sched, error: schedError, reload: reloadSched } = useAdmin<SchedulesData>('/api/mail/schedules', 30_000)
  const { data: gaData, error: gaError, reload: reloadGa } = useAdmin<GiveawaysData>('/api/mail/giveaways', 30_000)
  // A schedule's run and a giveaway's invitation and results add to the sent list, so changes reload all three.
  const act = useAct(async () => {
    await Promise.all([reload(), reloadSched(), reloadGa()])
  })
  const [form, setFormState] = useState(draft)
  const setForm = (f: typeof draft) => setFormState((draft = f))
  const [confirming, setConfirming] = useState(false)
  const [removing, setRemoving] = useState<Sent | null>(null)
  const [testTo, setTestTo] = useState('')
  const [preview, setPreview] = useState(false)
  useEffect(() => setFast(!!data?.sent.some((m) => m.email && !m.emailDone)), [data])
  if (!data) return <Loading error={error} />

  const emailOn = data.email.on
  const giveaway = form.mode === 'giveaway'
  // A giveaway's invitation goes to the Inbox (the Join button is there), by email too at most.
  const delivery: Delivery = !emailOn ? 'inbox' : giveaway && form.delivery === 'email' ? 'inbox' : form.delivery
  const named = form.players.split(/[\s,;]+/).filter(Boolean).length
  const group = form.audience === 'everyone' ? data.everyone : data.segments.find((s) => s.id === form.audience)
  const count = form.audience === 'players' ? named : (group?.count ?? 0)
  const emails = form.audience === 'players' ? null : (group?.emails ?? 0)
  const rewardsNeedInbox = form.attachments.length > 0 && delivery === 'email'
  const scheduling = form.mode === 'schedule'
  const gaFull = !!gaData && gaData.open >= gaData.limits.open
  const ready =
    !!form.subject.trim() &&
    !!form.body.trim() &&
    count > 0 &&
    !rewardsNeedInbox &&
    form.attachments.every((a) => (a.kind === 'credit' ? a.amount > 0 : !!a.product)) &&
    (!scheduling || (timingOk(form.timing) && !!sched)) &&
    (!giveaway || (!!gaData && !gaFull && form.attachments.length > 0 && form.winners >= 1 && form.winners <= gaData.limits.winners && endsOk(form.ends, gaData.limits)))
  const products = data.products ?? []
  const maxRewards = data.limits.attachments ?? 5
  const who =
    form.audience === 'everyone'
      ? t('servers.admin.mail.toEveryone', { count })
      : form.audience === 'players'
        ? t('servers.admin.mail.toPlayers', { count })
        : `${segName(group as Segment)} (${count})`
  const goes = [
    delivery !== 'email' && t('servers.admin.mail.goesInbox', { count }),
    delivery !== 'inbox' && (emails == null ? t('servers.admin.mail.goesEmailNamed') : t('servers.admin.mail.goesEmail', { count: emails }))
  ]
    .filter(Boolean)
    .join(' · ')
  const send = async () => {
    const ok = await act('/api/mail/send', sendBody(), 'servers.admin.mail.sent')
    if (ok) setForm({ ...EMPTY })
  }
  function sendBody() {
    return { audience: form.audience, players: form.players, delivery, from: form.from, category: form.category, subject: form.subject, body: form.body, attachments: form.attachments }
  }
  const startGiveaway = async () => {
    const { attachments, ...send } = sendBody()
    const ok = await act(
      '/api/mail/giveaways/create',
      { ...send, prize: attachments, winners: form.winners, endsAt: endsAt(form.ends), announce: form.announce },
      'servers.admin.mail.giveaway.started'
    )
    if (ok) setForm({ ...EMPTY, mode: 'giveaway', ends: newEnds() })
  }
  /** Switches the form's mode; a giveaway's end that has passed starts again a day ahead. */
  const setMode = (mode: typeof form.mode) =>
    setForm({ ...form, mode, ...(mode !== 'schedule' ? { editing: '' } : {}), ...(mode === 'giveaway' && !endsOk(form.ends) ? { ends: newEnds() } : {}) })
  const saveSchedule = async () => {
    const tz = form.timing.tz.trim() || sched?.defaultTz
    const ok = await act(
      '/api/mail/schedules/save',
      { ...(form.editing ? { id: form.editing } : {}), send: sendBody(), repeat: toRepeat(form.timing), ends: toEnds(form.timing), tz },
      form.editing ? 'servers.admin.mail.schedule.updated' : 'servers.admin.mail.schedule.saved'
    )
    if (ok) setForm({ ...EMPTY, mode: 'schedule', timing: newTiming() })
  }
  /** Loads a schedule into the form in "Schedule" mode. */
  const edit = (s: Schedule) => {
    const names = s.send.players.map((uuid, i) => s.send.playerNames[i] || uuid)
    setForm({
      audience: s.send.audience,
      players: names.join(', '),
      delivery: s.send.delivery,
      from: s.send.from,
      category: s.send.category ?? '',
      subject: s.send.subject,
      body: s.send.body,
      attachments: (s.send.attachments ?? []).map((a): Reward => (a.kind === 'item' ? { kind: 'item', product: a.product, days: a.days } : a)),
      mode: 'schedule',
      timing: fromSchedule(s),
      editing: s.id,
      winners: form.winners,
      ends: form.ends,
      announce: form.announce
    })
    document.querySelector('.mail-compose')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const audienceOf = (audience: string) =>
    audience === 'everyone'
      ? t('servers.admin.mail.schedule.toEveryone')
      : audience === 'players'
        ? t('servers.admin.mail.named')
        : segName(data.segments.find((g) => g.id === audience) ?? { id: audience, label: audience })
  const scheduleAudience = (s: ScheduleSend) =>
    s.audience === 'everyone'
      ? t('servers.admin.mail.schedule.toEveryone')
      : s.audience === 'players'
        ? s.players.map((uuid, i) => s.playerNames[i] || uuid.slice(0, 8)).join(', ') || t('servers.admin.mail.named')
        : segName(data.segments.find((g) => g.id === s.audience) ?? { id: s.audience, label: s.audience })
  const audienceText = (m: Sent) =>
    m.audience === 'everyone'
      ? t('servers.admin.mail.toEveryone', { count: m.toCount })
      : m.audience === 'players'
        ? m.toNames.map((n) => n || '?').join(', ') + (m.toCount > m.toNames.length ? ` +${m.toCount - m.toNames.length}` : '')
        : `${segName(data.segments.find((s) => s.id === m.audience) ?? { id: m.audience, label: m.audience })} (${m.toCount})`

  return (
    <>
      <p className="hint">{t('servers.admin.mail.lead')}</p>

      <div className="stats admin-stats">
        <Stat label={t('servers.admin.mail.accounts')} value={data.everyone.count} />
        <Stat label={t('servers.admin.mail.confirmed')} value={data.everyone.emails} tone="ok" />
        <Stat label={t('servers.admin.mail.sentCount')} value={data.sent.length} />
      </div>

      <div className="settings-section">
        <h3>
          <MailCheck className="inline" /> {t('servers.admin.mail.server')}
        </h3>
        <div className="card">
          {emailOn ? (
            <div className="setting">
              <div className="text">
                <b>{t('servers.admin.mail.viaChecker', { url: data.email.checker })}</b>
              </div>
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault()
                  void act('/api/mail/test', { to: testTo.trim() }, 'servers.admin.mail.testSent')
                }}
              >
                <input className="input" type="email" placeholder="you@example.com" value={testTo} onChange={(e) => setTestTo(e.target.value)} aria-label={t('servers.admin.mail.testTo')} />
                <button className="btn sm" type="submit" disabled={!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(testTo.trim())}>
                  <Send /> {t('servers.admin.mail.test')}
                </button>
              </form>
            </div>
          ) : (
            <div className="setting">
              <div className="text">
                <b>
                  <AlertTriangle className="inline" /> {t('servers.admin.mail.serverOff')}
                </b>
                <span>{t('servers.admin.mail.serverOffChecker')}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      <WelcomeAdmin />

      <div className="settings-section mail-compose">
        <h3>
          {giveaway ? <PartyPopper className="inline" /> : <Mail className="inline" />} {form.editing ? t('servers.admin.mail.schedule.editTitle') : t('servers.admin.mail.write')}
        </h3>
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault()
            if (!ready) return
            if (scheduling) void saveSchedule()
            else setConfirming(true) // Send now, or Start giveaway: both ask first.
          }}
        >
          <div className="setting stack">
            <div className="listing-fields">
              <div className="row wrap">
                <Segmented
                  value={form.mode}
                  onChange={setMode}
                  options={[
                    { value: 'now', label: t('servers.admin.mail.schedule.modeNow') },
                    { value: 'schedule', label: t('servers.admin.mail.schedule.modeSchedule') },
                    { value: 'giveaway', label: t('servers.admin.mail.giveaway.mode') }
                  ]}
                />
                {form.editing && (
                  <>
                    <span className="hint grow">{t('servers.admin.mail.schedule.editingHint', { id: form.editing })}</span>
                    <button type="button" className="btn sm ghost" onClick={() => setForm({ ...EMPTY, mode: 'schedule', timing: newTiming() })}>
                      <X /> {t('servers.admin.mail.schedule.cancelEdit')}
                    </button>
                  </>
                )}
              </div>
              <div className="field-row">
                <label className="field">
                  <span>{t('servers.admin.mail.to')}</span>
                  <select className="input" value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>
                    <option value="players">{t('servers.admin.mail.named')}</option>
                    <option value="everyone">{t('servers.admin.mail.everyoneOption', { count: data.everyone.count, emails: data.everyone.emails })}</option>
                    {data.segments.map((s) => (
                      <option key={s.id} value={s.id}>
                        {t('servers.admin.mail.segmentOption', { name: segName(s), count: s.count, emails: s.emails })}
                      </option>
                    ))}
                  </select>
                  {form.audience === 'everyone' && <span className="hint">{t('servers.admin.mail.audienceHint')}</span>}
                </label>
                <label className="field">
                  <span>{t('servers.admin.mail.delivery')}</span>
                  <Segmented
                    value={delivery}
                    onChange={(v) => setForm({ ...form, delivery: v })}
                    options={
                      giveaway
                        ? [
                            { value: 'inbox', label: t('servers.admin.mail.deliveryInbox') },
                            { value: 'both', label: t('servers.admin.mail.schedule.delivery.both'), disabled: !emailOn }
                          ]
                        : [
                            { value: 'inbox', label: t('servers.admin.mail.deliveryInbox') },
                            { value: 'email', label: t('servers.admin.mail.deliveryEmail'), disabled: !emailOn },
                            { value: 'both', label: t('servers.admin.mail.deliveryBoth'), disabled: !emailOn }
                          ]
                    }
                  />
                  {giveaway && delivery === 'both' && <span className="hint">{t('servers.admin.mail.giveaway.deliveryHint')}</span>}
                </label>
              </div>
              {form.audience === 'players' && (
                <label className="field">
                  <span>{t('servers.admin.mail.players')}</span>
                  <textarea
                    className="input"
                    rows={2}
                    placeholder={t('servers.admin.mail.playersHint', { max: data.limits.players })}
                    value={form.players}
                    onChange={(e) => setForm({ ...form, players: e.target.value })}
                  />
                </label>
              )}
              <div className="field-row">
                <label className="field">
                  <span>{t('servers.admin.mail.from')}</span>
                  <input className="input" value={form.from} maxLength={data.limits.from} placeholder="ResinCraft" onChange={(e) => setForm({ ...form, from: e.target.value })} />
                </label>
                <label className="field">
                  <span>{t('servers.admin.mail.category')}</span>
                  <select className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as Category })}>
                    <option value="">{t('servers.admin.mail.noCategory')}</option>
                    {data.categories.map((c) => (
                      <option key={c} value={c}>
                        {t(CATEGORY[c])}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="field">
                <span>{t('servers.admin.mail.subject')}</span>
                <input className="input" data-tags="compose" value={form.subject} maxLength={data.limits.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} />
              </label>
              <label className="field">
                <span>{t('servers.admin.mail.message')}</span>
                <textarea className="input" data-tags="compose" rows={8} value={form.body} maxLength={data.limits.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
                <span className="hint">{t('servers.admin.mail.formatting')}</span>
              </label>
              <MailTags group="compose" tags={SEND_TAGS} />
              <div className="field">
                <span>{giveaway ? t('servers.admin.mail.giveaway.prize') : t('servers.admin.mail.rewards')}</span>
                <RewardsEditor
                  value={form.attachments}
                  onChange={(attachments) => setForm({ ...form, attachments })}
                  products={products}
                  currency={data.currency ?? ''}
                  max={maxRewards}
                  maxDays={data.limits.days ?? 3650}
                />
                {giveaway ? (
                  <span className={`hint ${form.attachments.length ? '' : 'bad'}`}>{form.attachments.length ? t('servers.admin.mail.giveaway.prizeHint') : t('servers.admin.mail.giveaway.prizeNeeded')}</span>
                ) : (
                  <span className={`hint ${rewardsNeedInbox ? 'bad' : ''}`}>{rewardsNeedInbox ? t('servers.admin.mail.rewardsNeedInbox') : t('servers.admin.mail.rewardsHint')}</span>
                )}
              </div>
              {giveaway && (
                <div className="field">
                  <span>
                    <PartyPopper className="inline" /> {t('servers.admin.mail.giveaway.mode')}
                  </span>
                  {gaData ? (
                    <GiveawayFields
                      winners={form.winners}
                      ends={form.ends}
                      announce={form.announce}
                      data={gaData}
                      onChange={(p) => setForm({ ...form, ...p })}
                    />
                  ) : (
                    <Loading error={gaError} />
                  )}
                  {gaFull && <span className="hint bad">{t('servers.admin.mail.giveaway.tooMany', { max: gaData.limits.open })}</span>}
                </div>
              )}
              {scheduling && (
                <div className="field">
                  <span>
                    <CalendarClock className="inline" /> {t('servers.admin.mail.schedule.when')}
                  </span>
                  {sched ? <ScheduleTiming value={form.timing} onChange={(timing) => setForm({ ...form, timing })} data={sched} /> : <Loading error={schedError} />}
                </div>
              )}
              {preview && (
                <div className="card ib-admin-preview">
                  <div className="hint">
                    {form.from.trim() || 'ResinCraft'}
                    {form.category && ` · ${t(CATEGORY[form.category])}`}
                  </div>
                  <b>{form.subject.trim() || t('servers.admin.mail.subject')}</b>
                  <MailText text={form.body} />
                </div>
              )}
              <div className="row">
                <span className="hint grow">{count > 0 ? goes : t('servers.admin.mail.nobody')}</span>
                <button type="button" className="btn sm ghost" onClick={() => setPreview(!preview)} aria-pressed={preview}>
                  <Eye /> {t('servers.admin.mail.preview')}
                </button>
                {scheduling ? (
                  <button className="btn sm primary" type="submit" disabled={!ready}>
                    <CalendarClock /> {form.editing ? t('servers.admin.mail.schedule.update') : t('servers.admin.mail.schedule.save')}
                  </button>
                ) : giveaway ? (
                  <button className="btn sm primary" type="submit" disabled={!ready}>
                    <PartyPopper /> {t('servers.admin.mail.giveaway.start')}
                  </button>
                ) : (
                  <button className="btn sm primary" type="submit" disabled={!ready}>
                    <Send /> {t('servers.admin.mail.send')}
                  </button>
                )}
              </div>
            </div>
          </div>
        </form>
      </div>

      {sched ? (
        <SchedulesList data={sched} act={act} audienceText={scheduleAudience} currency={data.currency ?? ''} products={products} editing={form.editing} onEdit={edit} />
      ) : (
        schedError && <p className="hint bad">{schedError}</p>
      )}

      {gaData ? (
        <GiveawaysList data={gaData} act={act} audienceText={audienceOf} currency={data.currency ?? ''} products={products} />
      ) : (
        gaError && <p className="hint bad">{gaError}</p>
      )}

      <div className="settings-section">
        <h3>{t('servers.admin.mail.history', { count: data.sent.length })}</h3>
        {data.sent.length === 0 ? (
          <p className="hint">{t('servers.admin.mail.noneSent')}</p>
        ) : (
          <div className="card admin-items">
            {data.sent.map((m) => (
              <div key={m.id} className="setting">
                <div className="text">
                  <b>
                    {m.subject} {m.category && <span className="chip compact">{t(CATEGORY[m.category])}</span>}
                  </b>
                  <span>
                    {t('servers.admin.mail.sentLine', { to: audienceText(m), from: m.from })}
                  </span>
                  <div className="row wrap" style={{ gap: 6, marginTop: 4 }}>
                    {m.inbox && <span className="chip compact success">{t('servers.admin.mail.inboxChip', { count: m.inboxCount, read: m.readCount })}</span>}
                    {m.email && (
                      <span className={`chip compact ${m.emailFailed ? 'warn' : m.emailDone ? 'success' : 'accent'}`} title={m.emailError || undefined}>
                        {m.emailDone
                          ? t('servers.admin.mail.emailChip', { sent: m.emailSent, total: m.emailTotal })
                          : t('servers.admin.mail.emailSending', { done: m.emailSent + m.emailFailed, total: m.emailTotal })}
                      </span>
                    )}
                    {m.emailFailed > 0 && (
                      <span className="chip compact danger" title={m.emailError}>
                        {t('servers.admin.mail.failedChip', { count: m.emailFailed })}
                      </span>
                    )}
                    {m.emailSkipped > 0 && <span className="chip compact">{t('servers.admin.mail.skippedChip', { count: m.emailSkipped })}</span>}
                    {m.attachments?.map((r, i) => (
                      <span key={i} className="chip compact accent">
                        <Gift className="inline" /> {r.kind === 'credit' ? money(r.amount, data.currency) : `${r.name ?? r.product} · ${r.days ? t('inbox.reward.days', { days: r.days }) : t('inbox.reward.forGood')}`}
                      </span>
                    ))}
                    {!!m.attachments?.length && <span className="chip compact">{t('servers.admin.mail.claimedChip', { count: m.claimedCount ?? 0 })}</span>}
                  </div>
                  <details className="ib-admin-body">
                    <summary className="hint">{t('servers.admin.mail.show')}</summary>
                    <MailText text={m.body} />
                  </details>
                  <div className="hint" title={when(m.sentAt)}>
                    {ago(m.sentAt)} · {m.by}
                  </div>
                </div>
                {m.inbox && (
                  <button className="btn sm danger" onClick={() => setRemoving(m)} title={t('servers.admin.mail.remove')}>
                    <Trash2 />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {confirming && giveaway && (
        <ConfirmModal
          title={t('servers.admin.mail.giveaway.confirmTitle')}
          body={t('servers.admin.mail.giveaway.confirmBody', { subject: form.subject.trim(), to: who, how: goes, count: form.winners, when: when(endsAt(form.ends)) })}
          confirm={t('servers.admin.mail.giveaway.start')}
          onConfirm={startGiveaway}
          onClose={() => setConfirming(false)}
        />
      )}
      {confirming && !giveaway && (
        <ConfirmModal
          title={t('servers.admin.mail.confirmTitle')}
          body={t('servers.admin.mail.confirmBody', { subject: form.subject.trim(), to: who, how: goes })}
          confirm={t('servers.admin.mail.send')}
          onConfirm={send}
          onClose={() => setConfirming(false)}
        />
      )}
      {removing && (
        <ConfirmModal
          title={t('servers.admin.mail.remove')}
          body={t('servers.admin.mail.removeConfirm', { subject: removing.subject })}
          confirm={t('servers.admin.mail.remove')}
          onConfirm={async () => void (await act('/api/mail/remove', { id: removing.id }, 'servers.admin.mail.removed'))}
          onClose={() => setRemoving(null)}
        />
      )}
    </>
  )
}
