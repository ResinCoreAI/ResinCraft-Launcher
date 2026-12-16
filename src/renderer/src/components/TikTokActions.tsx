// Settings → Streaming: TikTok LIVE (beta) and TikTok actions (src-tauri/src/stream/tiktok). The streamer connects
// their @username; gifts, likes, follows, shares and chat then set off their rules: Minecraft commands in their game
// or hosted server, alerts on the panel and the OBS page, goals. Every command passes the allow-list, and limits,
// pause and the log keep it in hand.
import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Eye, EyeOff, FlaskConical, Pause, Pencil, Play, Plus, RotateCcw, Trash2, Unplug, X } from 'lucide-react'
import type {
  StreamPlatformStatus,
  StreamStatus,
  TikTokAction,
  TikTokActionType,
  TikTokCounts,
  TikTokGoal,
  TikTokGoalView,
  TikTokLog,
  TikTokMockEvent,
  TikTokRule,
  TikTokSettings,
  TikTokSettingsPatch,
  TikTokTarget,
  TikTokTrigger,
  TikTokTriggerType,
  TikTokWho
} from '@shared/types'
import { api } from '../api'
import { t, type Key } from '../i18n'
import { useStore } from '../store'
import { streamError } from '../streamText'
import { Switch } from './ui'

const tt = api.stream.tiktok

const TRIGGERS: TikTokTriggerType[] = ['gift', 'likes', 'follow', 'share', 'subscribe', 'join', 'chat', 'goal']
const ACTIONS: TikTokActionType[] = ['summon', 'give', 'effect', 'weather', 'time', 'sound', 'title', 'message', 'particle', 'command', 'alert', 'goal', 'wait']
const WHO: TikTokWho[] = ['anyone', 'followers', 'subscribers', 'moderators']
const COUNTS: TikTokCounts[] = ['likes', 'coins', 'gifts', 'follows', 'shares', 'subscribes', 'nothing']
const PLACEHOLDERS = ['{nickname}', '{user}', '{gift}', '{count}', '{coins}', '{total}', '{likes}', '{message}']

const newId = () => Math.random().toString(16).slice(2, 14)

function defaultTrigger(type: TikTokTriggerType, goals: TikTokGoal[]): TikTokTrigger {
  switch (type) {
    case 'gift':
      return { type, gift: 'Rose', minCount: 0, minCoins: 0 }
    case 'likes':
      return { type, every: 100 }
    case 'chat':
      return { type, mode: 'starts', text: '!tnt' }
    case 'goal':
      return { type, goal: goals[0]?.id ?? '' }
    default:
      return { type }
  }
}

function defaultAction(type: TikTokActionType, goals: TikTokGoal[]): TikTokAction {
  switch (type) {
    case 'summon':
      return { type, mob: 'zombie', count: 1 }
    case 'give':
      return { type, item: 'diamond', count: 1 }
    case 'effect':
      return { type, effect: 'speed', seconds: 10, level: 1 }
    case 'weather':
      return { type, weather: 'thunder' }
    case 'time':
      return { type, time: 'night' }
    case 'sound':
      return { type, sound: 'entity.ender_dragon.growl' }
    case 'title':
      return { type, title: '{nickname}', subtitle: t('tiktok.default.subtitle') }
    case 'message':
      return { type, text: t('tiktok.default.message') }
    case 'particle':
      return { type, particle: 'heart' }
    case 'command':
      return { type, command: 'say {nickname} sent {gift}' }
    case 'alert':
      return { type, text: t('tiktok.default.alert') }
    case 'goal':
      return { type, goal: goals[0]?.id ?? '', add: 1 }
    case 'wait':
      return { type, seconds: 1 }
  }
}

const rule = (name: string, trigger: TikTokTrigger, actions: TikTokAction[], extra: Partial<TikTokRule> = {}): TikTokRule => ({
  id: newId(),
  name,
  enabled: true,
  trigger,
  who: 'anyone',
  cooldown: 3,
  userCooldown: 0,
  repeat: true,
  maxRepeats: 10,
  actions,
  ...extra
})

/** Ready-made rules the streamer can start from. */
function presets(): { key: Key; make: () => TikTokRule }[] {
  return [
    { key: 'tiktok.preset.rose', make: () => rule(t('tiktok.preset.rose'), { type: 'gift', gift: 'Rose', minCount: 0, minCoins: 0 }, [{ type: 'summon', mob: 'zombie', count: 1 }], { cooldown: 0 }) },
    {
      key: 'tiktok.preset.follow',
      make: () => rule(t('tiktok.preset.follow'), { type: 'follow' }, [{ type: 'summon', mob: 'firework_rocket', count: 3 }, { type: 'title', title: '{nickname}', subtitle: t('tiktok.default.subtitle') }], { cooldown: 2 })
    },
    { key: 'tiktok.preset.share', make: () => rule(t('tiktok.preset.share'), { type: 'share' }, [{ type: 'give', item: 'diamond', count: 1 }, { type: 'message', text: t('tiktok.default.message') }]) },
    { key: 'tiktok.preset.likes', make: () => rule(t('tiktok.preset.likes'), { type: 'likes', every: 500 }, [{ type: 'weather', weather: 'thunder' }], { repeat: false, cooldown: 30 }) },
    { key: 'tiktok.preset.tnt', make: () => rule(t('tiktok.preset.tnt'), { type: 'chat', mode: 'starts', text: '!tnt' }, [{ type: 'summon', mob: 'tnt', count: 1 }], { cooldown: 30, userCooldown: 120, who: 'followers' }) },
    {
      key: 'tiktok.preset.big',
      make: () =>
        rule(t('tiktok.preset.big'), { type: 'gift', gift: '', minCount: 0, minCoins: 100 }, [
          { type: 'give', item: 'enchanted_golden_apple', count: 1 },
          { type: 'sound', sound: 'ui.toast.challenge_complete' },
          { type: 'alert', text: t('tiktok.default.alert') }
        ], { repeat: false })
    },
    { key: 'tiktok.preset.sub', make: () => rule(t('tiktok.preset.sub'), { type: 'subscribe' }, [{ type: 'effect', effect: 'regeneration', seconds: 20, level: 2 }]) }
  ]
}

/** "Gift Rose (5+)", "Every 100 likes", "Chat starts with !tnt". */
function triggerText(tr: TikTokTrigger, goals: TikTokGoal[]): string {
  switch (tr.type) {
    case 'gift':
      return tr.gift ? t('tiktok.sum.gift', { gift: tr.gift }) : t('tiktok.sum.anyGift') + (tr.minCoins ? ` · ${t('tiktok.sum.coins', { n: tr.minCoins })}` : '')
    case 'likes':
      return t('tiktok.sum.likes', { n: tr.every })
    case 'chat':
      return tr.text ? t(`tiktok.sum.chat.${tr.mode}` as Key, { text: tr.text }) : t('tiktok.sum.anyChat')
    case 'goal':
      return t('tiktok.sum.goal', { name: goals.find((g) => g.id === tr.goal)?.name ?? '?' })
    default:
      return t(`tiktok.trigger.${tr.type}` as Key)
  }
}

function actionText(a: TikTokAction): string {
  switch (a.type) {
    case 'summon':
      return `${a.count} × ${a.mob}`
    case 'give':
      return `${a.count} × ${a.item}`
    case 'effect':
      return `${a.effect} ${a.seconds}s`
    case 'weather':
      return t(`tiktok.weather.${a.weather}` as Key)
    case 'time':
      return t(`tiktok.time.${a.time}` as Key)
    case 'command':
      return `/${a.command}`
    case 'wait':
      return `${a.seconds}s`
    default:
      return t(`tiktok.action.${a.type}` as Key)
  }
}

function Num({ value, min, max, step = 1, onChange, label }: { value: number; min: number; max: number; step?: number; onChange: (n: number) => void; label: string }) {
  return (
    <input
      className="input tt-num"
      type="number"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => {
        const n = Number(e.target.value)
        if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)))
      }}
    />
  )
}

function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`tt-field ${wide ? 'wide' : ''}`}>
      <span>{label}</span>
      {children}
    </label>
  )
}

function TriggerFields({ tr, goals, onChange }: { tr: TikTokTrigger; goals: TikTokGoal[]; onChange: (t: TikTokTrigger) => void }) {
  switch (tr.type) {
    case 'gift':
      return (
        <>
          <Field label={t('tiktok.field.gift')}>
            <input className="input" value={tr.gift} placeholder={t('tiktok.field.anyGift')} onChange={(e) => onChange({ ...tr, gift: e.target.value })} />
          </Field>
          <Field label={t('tiktok.field.minCount')}>
            <Num value={tr.minCount} min={0} max={100000} label={t('tiktok.field.minCount')} onChange={(minCount) => onChange({ ...tr, minCount })} />
          </Field>
          <Field label={t('tiktok.field.minCoins')}>
            <Num value={tr.minCoins} min={0} max={1000000} label={t('tiktok.field.minCoins')} onChange={(minCoins) => onChange({ ...tr, minCoins })} />
          </Field>
        </>
      )
    case 'likes':
      return (
        <Field label={t('tiktok.field.every')}>
          <Num value={tr.every} min={1} max={1000000} label={t('tiktok.field.every')} onChange={(every) => onChange({ ...tr, every })} />
        </Field>
      )
    case 'chat':
      return (
        <>
          <Field label={t('tiktok.field.match')}>
            <select className="select" value={tr.mode} onChange={(e) => onChange({ ...tr, mode: e.target.value as typeof tr.mode })}>
              {(['starts', 'contains', 'exact'] as const).map((m) => (
                <option key={m} value={m}>
                  {t(`tiktok.match.${m}` as Key)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('tiktok.field.text')}>
            <input className="input" value={tr.text} placeholder={t('tiktok.field.anyText')} onChange={(e) => onChange({ ...tr, text: e.target.value })} />
          </Field>
        </>
      )
    case 'goal':
      return (
        <Field label={t('tiktok.field.goal')}>
          <select className="select" value={tr.goal} onChange={(e) => onChange({ ...tr, goal: e.target.value })}>
            {goals.length === 0 && <option value="">{t('tiktok.goal.none')}</option>}
            {goals.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name || t('tiktok.goal.unnamed')}
              </option>
            ))}
          </select>
        </Field>
      )
    default:
      return null
  }
}

function ActionFields({ a, goals, onChange }: { a: TikTokAction; goals: TikTokGoal[]; onChange: (a: TikTokAction) => void }) {
  const text = (label: Key, value: string, set: (v: string) => void, wide = false, mono = false) => (
    <Field label={t(label)} wide={wide}>
      <input className={`input ${mono ? 'mono' : ''}`} value={value} spellCheck={false} onChange={(e) => set(e.target.value)} />
    </Field>
  )
  switch (a.type) {
    case 'summon':
      return (
        <>
          {text('tiktok.field.mob', a.mob, (mob) => onChange({ ...a, mob }), false, true)}
          <Field label={t('tiktok.field.count')}>
            <Num value={a.count} min={1} max={20} label={t('tiktok.field.count')} onChange={(count) => onChange({ ...a, count })} />
          </Field>
        </>
      )
    case 'give':
      return (
        <>
          {text('tiktok.field.item', a.item, (item) => onChange({ ...a, item }), false, true)}
          <Field label={t('tiktok.field.count')}>
            <Num value={a.count} min={1} max={20} label={t('tiktok.field.count')} onChange={(count) => onChange({ ...a, count })} />
          </Field>
        </>
      )
    case 'effect':
      return (
        <>
          {text('tiktok.field.effect', a.effect, (effect) => onChange({ ...a, effect }), false, true)}
          <Field label={t('tiktok.field.seconds')}>
            <Num value={a.seconds} min={1} max={600} label={t('tiktok.field.seconds')} onChange={(seconds) => onChange({ ...a, seconds })} />
          </Field>
          <Field label={t('tiktok.field.level')}>
            <Num value={a.level} min={1} max={10} label={t('tiktok.field.level')} onChange={(level) => onChange({ ...a, level })} />
          </Field>
        </>
      )
    case 'weather':
      return (
        <Field label={t('tiktok.action.weather')}>
          <select className="select" value={a.weather} onChange={(e) => onChange({ ...a, weather: e.target.value as typeof a.weather })}>
            {(['clear', 'rain', 'thunder'] as const).map((w) => (
              <option key={w} value={w}>
                {t(`tiktok.weather.${w}` as Key)}
              </option>
            ))}
          </select>
        </Field>
      )
    case 'time':
      return (
        <Field label={t('tiktok.action.time')}>
          <select className="select" value={a.time} onChange={(e) => onChange({ ...a, time: e.target.value as typeof a.time })}>
            {(['day', 'noon', 'night', 'midnight'] as const).map((w) => (
              <option key={w} value={w}>
                {t(`tiktok.time.${w}` as Key)}
              </option>
            ))}
          </select>
        </Field>
      )
    case 'sound':
      return text('tiktok.field.sound', a.sound, (sound) => onChange({ ...a, sound }), true, true)
    case 'particle':
      return text('tiktok.field.particle', a.particle, (particle) => onChange({ ...a, particle }), true, true)
    case 'title':
      return (
        <>
          {text('tiktok.field.title', a.title, (title) => onChange({ ...a, title }), true)}
          {text('tiktok.field.subtitle', a.subtitle, (subtitle) => onChange({ ...a, subtitle }), true)}
        </>
      )
    case 'message':
      return text('tiktok.field.message', a.text, (v) => onChange({ ...a, text: v }), true)
    case 'alert':
      return text('tiktok.field.alert', a.text, (v) => onChange({ ...a, text: v }), true)
    case 'command':
      return text('tiktok.field.command', a.command, (command) => onChange({ ...a, command }), true, true)
    case 'goal':
      return (
        <>
          <Field label={t('tiktok.field.goal')}>
            <select className="select" value={a.goal} onChange={(e) => onChange({ ...a, goal: e.target.value })}>
              {goals.length === 0 && <option value="">{t('tiktok.goal.none')}</option>}
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name || t('tiktok.goal.unnamed')}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('tiktok.field.add')}>
            <Num value={a.add} min={0} max={1000000} label={t('tiktok.field.add')} onChange={(add) => onChange({ ...a, add })} />
          </Field>
        </>
      )
    case 'wait':
      return (
        <Field label={t('tiktok.field.seconds')}>
          <Num value={a.seconds} min={0} max={60} step={0.5} label={t('tiktok.field.seconds')} onChange={(seconds) => onChange({ ...a, seconds })} />
        </Field>
      )
  }
}

function RuleEditor({ initial, goals, onSave, onCancel }: { initial: TikTokRule; goals: TikTokGoal[]; onSave: (r: TikTokRule) => void; onCancel: () => void }) {
  const { toast } = useStore()
  const [r, setR] = useState<TikTokRule>(initial)
  const set = (p: Partial<TikTokRule>) => setR((x) => ({ ...x, ...p }))
  const setAction = (i: number, a: TikTokAction) => set({ actions: r.actions.map((x, j) => (j === i ? a : x)) })
  const move = (i: number, d: -1 | 1) => {
    const next = [...r.actions]
    const j = i + d
    if (j < 0 || j >= next.length) return
    ;[next[i], next[j]] = [next[j], next[i]]
    set({ actions: next })
  }
  const repeats = r.trigger.type === 'gift' || r.trigger.type === 'likes'
  return (
    <div className="tt-editor">
      <div className="tt-fields">
        <Field label={t('tiktok.field.name')} wide>
          <input className="input" value={r.name} maxLength={80} placeholder={triggerText(r.trigger, goals)} onChange={(e) => set({ name: e.target.value })} />
        </Field>
      </div>
      <h4>{t('tiktok.editor.when')}</h4>
      <div className="tt-fields">
        <Field label={t('tiktok.field.trigger')}>
          <select className="select" value={r.trigger.type} onChange={(e) => set({ trigger: defaultTrigger(e.target.value as TikTokTriggerType, goals) })}>
            {TRIGGERS.map((k) => (
              <option key={k} value={k}>
                {t(`tiktok.trigger.${k}` as Key)}
              </option>
            ))}
          </select>
        </Field>
        <TriggerFields tr={r.trigger} goals={goals} onChange={(trigger) => set({ trigger })} />
        {r.trigger.type !== 'goal' && (
          <Field label={t('tiktok.field.who')}>
            <select className="select" value={r.who} onChange={(e) => set({ who: e.target.value as TikTokWho })}>
              {WHO.map((w) => (
                <option key={w} value={w}>
                  {t(`tiktok.who.${w}` as Key)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={t('tiktok.field.cooldown')}>
          <Num value={r.cooldown} min={0} max={3600} label={t('tiktok.field.cooldown')} onChange={(cooldown) => set({ cooldown })} />
        </Field>
        {r.trigger.type !== 'goal' && (
          <Field label={t('tiktok.field.userCooldown')}>
            <Num value={r.userCooldown} min={0} max={3600} label={t('tiktok.field.userCooldown')} onChange={(userCooldown) => set({ userCooldown })} />
          </Field>
        )}
      </div>
      {repeats && (
        <div className="tt-fields">
          <label className="tt-check">
            <Switch on={r.repeat} onChange={(repeat) => set({ repeat })} label={t(r.trigger.type === 'gift' ? 'tiktok.field.repeatGift' : 'tiktok.field.repeatLikes')} />
            {t(r.trigger.type === 'gift' ? 'tiktok.field.repeatGift' : 'tiktok.field.repeatLikes')}
          </label>
          {r.repeat && (
            <Field label={t('tiktok.field.maxRepeats')}>
              <Num value={r.maxRepeats} min={1} max={50} label={t('tiktok.field.maxRepeats')} onChange={(maxRepeats) => set({ maxRepeats })} />
            </Field>
          )}
        </div>
      )}
      <h4>{t('tiktok.editor.then')}</h4>
      {r.actions.length === 0 && <p className="hint">{t('tiktok.editor.noActions')}</p>}
      <ol className="tt-actions">
        {r.actions.map((a, i) => (
          <li key={i}>
            <div className="tt-fields">
              <Field label={t('tiktok.field.action')}>
                <select className="select" value={a.type} onChange={(e) => setAction(i, defaultAction(e.target.value as TikTokActionType, goals))}>
                  {ACTIONS.map((k) => (
                    <option key={k} value={k}>
                      {t(`tiktok.action.${k}` as Key)}
                    </option>
                  ))}
                </select>
              </Field>
              <ActionFields a={a} goals={goals} onChange={(x) => setAction(i, x)} />
            </div>
            <div className="tt-row-tools">
              <button className="btn sm ghost icon" title={t('tiktok.up')} aria-label={t('tiktok.up')} disabled={i === 0} onClick={() => move(i, -1)}>
                <ArrowUp />
              </button>
              <button className="btn sm ghost icon" title={t('tiktok.down')} aria-label={t('tiktok.down')} disabled={i === r.actions.length - 1} onClick={() => move(i, 1)}>
                <ArrowDown />
              </button>
              <button className="btn sm ghost icon" title={t('tiktok.remove')} aria-label={t('tiktok.remove')} onClick={() => set({ actions: r.actions.filter((_, j) => j !== i) })}>
                <X />
              </button>
            </div>
          </li>
        ))}
      </ol>
      <div className="row">
        <select className="select" value="" aria-label={t('tiktok.editor.addAction')} disabled={r.actions.length >= 30} onChange={(e) => e.target.value && set({ actions: [...r.actions, defaultAction(e.target.value as TikTokActionType, goals)] })}>
          <option value="">{t('tiktok.editor.addAction')}</option>
          {ACTIONS.map((k) => (
            <option key={k} value={k}>
              {t(`tiktok.action.${k}` as Key)}
            </option>
          ))}
        </select>
      </div>
      <p className="hint tt-placeholders">
        {t('tiktok.editor.placeholders')} {PLACEHOLDERS.map((p) => <code key={p}>{p}</code>)}
      </p>
      <div className="row tt-editor-buttons">
        <button className="btn sm primary" onClick={() => onSave({ ...r, name: r.name.trim() || triggerText(r.trigger, goals) })}>
          {t('tiktok.editor.save')}
        </button>
        <button className="btn sm" onClick={() => void tt.testRule(r).then(() => toast(t('tiktok.tested'), 'success'), (e) => toast(streamError(e), 'error'))}>
          <FlaskConical /> {t('tiktok.test')}
        </button>
        <button className="btn sm ghost" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </div>
  )
}

/** The TikTok card in the platforms list: connect by @username. */
export function TikTokConnect({ st, onStatus, children }: { st: StreamPlatformStatus; onStatus: (s: StreamStatus) => void; children?: React.ReactNode }) {
  const { toast } = useStore()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(false)
  const connect = () => {
    setBusy(true)
    void tt
      .connect(name)
      .then(onStatus, (e) => toast(streamError(e), 'error'))
      .finally(() => setBusy(false))
  }
  const state =
    st.error ? (
      <span className="stream-state error">{streamError(st.error)}</span>
    ) : !st.connected ? (
      <span>{t('stream.notConnected')}</span>
    ) : (
      <span>
        {t('stream.connectedAs', { name: st.user ?? '' })}
        {st.state === 'off' ? <span className="hint"> · {t('stream.state.off')}</span> : <span className={`stream-state ${st.state}`}> · {t(`stream.state.${st.state}` as Key)}</span>}
      </span>
    )
  return (
    <div className="card stream-platform">
      <div className="setting stream-head">
        <span className="stream-dot tiktok" />
        <div className="text">
          <b>
            TikTok LIVE <span className="chip compact beta">{t('stream.tiktok.beta')}</span>
          </b>
          {state}
        </div>
        {st.connected && (
          <>
            <button className="btn sm" title={t('tiktok.pageHint')} onClick={() => void tt.showPage(!shown).then(setShown)}>
              {shown ? <EyeOff /> : <Eye />} {t(shown ? 'tiktok.hidePage' : 'tiktok.showPage')}
            </button>
            <button className="btn sm" onClick={() => void api.stream.disconnect('tiktok').then(onStatus, (e) => toast(streamError(e), 'error'))}>
              <Unplug /> {t('stream.disconnect')}
            </button>
          </>
        )}
      </div>
      {!st.connected && (
        <div className="setting">
          <div className="text">
            <span>{t('tiktok.connectHint')}</span>
          </div>
          <div className="row">
            <input
              className="input tt-user"
              value={name}
              placeholder="@username"
              aria-label={t('tiktok.username')}
              spellCheck={false}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && name.trim() && connect()}
            />
            <button className="btn sm primary" disabled={!st.available || busy || !name.trim()} onClick={connect}>
              {t('stream.connect')}
            </button>
          </div>
        </div>
      )}
      {st.state === 'check' && (
        <div className="setting">
          <span className="stream-state quota">{t('tiktok.checkHint')}</span>
        </div>
      )}
      <div className="setting stack">
        <span className="hint">{t('tiktok.howHint')}</span>
        {children}
      </div>
    </div>
  )
}

function Bar({ g }: { g: TikTokGoalView }) {
  const pct = Math.min(100, (g.value / Math.max(1, g.target)) * 100)
  return (
    <div className="tt-bar" role="progressbar" aria-valuenow={g.value} aria-valuemax={g.target} aria-label={g.name}>
      <div style={{ width: `${pct}%` }} />
    </div>
  )
}

const MOCKS: { key: Key; e: TikTokMockEvent }[] = [
  { key: 'tiktok.mock.rose', e: { type: 'gift', user: 'steve_mines', nickname: 'SteveMines', gift: 'Rose', count: 5, coins: 1 } },
  { key: 'tiktok.mock.lion', e: { type: 'gift', user: 'alex.builds', nickname: 'Alex 🦁', gift: 'Lion', count: 1, coins: 29999, follower: true } },
  { key: 'tiktok.mock.likes', e: { type: 'like', user: 'creeper_kid', nickname: 'creeper_kid', count: 100 } },
  { key: 'tiktok.mock.follow', e: { type: 'follow', user: 'redstone_rita', nickname: 'Redstone Rita', follower: true } },
  { key: 'tiktok.mock.share', e: { type: 'share', user: 'notchling', nickname: 'Notchling' } },
  { key: 'tiktok.mock.sub', e: { type: 'subscribe', user: 'steve_mines', nickname: 'SteveMines', subscriber: true, follower: true } },
  { key: 'tiktok.mock.chat', e: { type: 'chat', user: 'creeper_kid', nickname: 'creeper_kid', text: '!tnt please', follower: true } },
  { key: 'tiktok.mock.join', e: { type: 'join', user: 'newviewer', nickname: 'New viewer' } }
]

function logText(l: TikTokLog): string {
  switch (l.kind) {
    case 'ran':
      return t('tiktok.log.ran', { count: l.count })
    case 'failed':
      return t('tiktok.log.failed', { why: failText(l.detail) })
    case 'blocked': {
      // "NotAllowed: kill @e" from the engine.
      const m = /^(Never|NotAllowed|Bad|BadId): (.*)$/s.exec(l.detail)
      const why = m ? t(`tiktok.block.${m[1].charAt(0).toLowerCase()}${m[1].slice(1)}` as Key) : ''
      return t('tiktok.log.blocked', { why, what: m ? m[2] : l.detail })
    }
    case 'cleared':
      return t('tiktok.log.cleared', { count: Number(l.detail) || 0 })
    default:
      return t(`tiktok.log.${l.kind}` as Key)
  }
}

function failText(code: string): string {
  const known = ['no-world', 'no-game', 'server-off', 'no-target', 'bad-request']
  return known.includes(code) ? t(`tiktok.fail.${code.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())}` as Key) : code
}

/** Settings → Streaming → TikTok actions. */
export function TikTokActionsSection({ streaming }: { streaming: boolean }) {
  const { toast } = useStore()
  const [s, setS] = useState<TikTokSettings>()
  const [goals, setGoals] = useState<TikTokGoalView[]>([])
  const [log, setLog] = useState<TikTokLog[]>([])
  const [queue, setQueue] = useState(0)
  const [targets, setTargets] = useState<TikTokTarget[]>([])
  const [editing, setEditing] = useState<TikTokRule | null>(null)
  const [allowAdd, setAllowAdd] = useState('')

  useEffect(() => {
    void tt.settings().then(setS, () => {})
    void tt.goals().then(setGoals, () => {})
    void tt.log().then(setLog, () => {})
    void tt.queue().then(setQueue, () => {})
    void tt.targets().then(setTargets, () => {})
    const offs = [
      tt.onSettings(setS),
      tt.onGoals(setGoals),
      tt.onQueue(setQueue),
      tt.onLog((l) => setLog((x) => [...x, l].slice(-150)))
    ]
    const timer = window.setInterval(() => void tt.targets().then(setTargets, () => {}), 10000)
    return () => {
      offs.forEach((o) => o())
      clearInterval(timer)
    }
  }, [])

  const goalDefs = s?.goals ?? []
  const recent = useMemo(() => [...log].reverse().slice(0, 40), [log])
  if (!s) return null

  const set = (patch: TikTokSettingsPatch) => void tt.setSettings(patch).then(setS, (e) => toast(streamError(e), 'error'))
  const saveRule = (r: TikTokRule) => {
    const exists = s.rules.some((x) => x.id === r.id)
    set({ rules: exists ? s.rules.map((x) => (x.id === r.id ? r : x)) : [...s.rules, r] })
    setEditing(null)
  }
  const setGoal = (i: number, p: Partial<TikTokGoal>) => set({ goals: s.goals.map((g, j) => (j === i ? { ...g, ...p } : g)) })
  const target = targets.find((x) => x.id === s.target)
  const targetHint =
    s.target === 'off'
      ? t('tiktok.target.offHint')
      : s.target === 'game'
        ? t('tiktok.target.gameHint')
        : target && !target.running
          ? t('tiktok.target.serverOff')
          : t('tiktok.target.serverHint')

  return (
    <>
      <h3>{t('tiktok.title')}</h3>
      <p>{t('tiktok.lead')}</p>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('tiktok.enabled')}</b>
            <span>{streaming ? t('tiktok.enabledHint') : t('tiktok.needsStreaming')}</span>
          </div>
          <Switch on={s.actions} onChange={(actions) => set({ actions })} label={t('tiktok.enabled')} />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('tiktok.target')}</b>
            <span>{targetHint}</span>
          </div>
          <select className="select tt-pick" value={s.target} aria-label={t('tiktok.target')} onChange={(e) => set({ target: e.target.value })}>
            <option value="off">{t('tiktok.target.off')}</option>
            <option value="game">{t('tiktok.target.game')}</option>
            {targets
              .filter((x) => x.id.startsWith('server:'))
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {t('tiktok.target.server', { name: x.name })}
                  {x.running ? '' : ` (${t('tiktok.target.stopped')})`}
                </option>
              ))}
          </select>
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('tiktok.player')}</b>
            <span>{t('tiktok.playerHint')}</span>
          </div>
          <input
            className="input tt-user"
            defaultValue={s.player}
            key={s.player}
            maxLength={16}
            placeholder={t('tiktok.playerAuto')}
            aria-label={t('tiktok.player')}
            spellCheck={false}
            onBlur={(e) => e.target.value !== s.player && set({ player: e.target.value.trim() })}
          />
        </div>
        <div className="setting">
          <div className="text">
            <b>{s.paused ? t('tiktok.paused') : t('tiktok.running')}</b>
            <span>{t('tiktok.pauseHint', { key: s.pauseKey || '—' })}</span>
          </div>
          <div className="row">
            {queue > 0 && (
              <button className="btn sm ghost" onClick={() => void tt.clearQueue()}>
                {t('tiktok.clearQueue', { count: queue })}
              </button>
            )}
            <button className={`btn sm ${s.paused ? 'primary' : ''}`} onClick={() => void tt.pause(!s.paused).then(setS)}>
              {s.paused ? <Play /> : <Pause />} {s.paused ? t('tiktok.resume') : t('tiktok.pause')}
            </button>
          </div>
        </div>
      </div>

      <h4 className="tt-h">{t('tiktok.rules')}</h4>
      <div className="card">
        {s.rules.length === 0 && !editing && (
          <div className="setting">
            <span className="hint">{t('tiktok.noRules')}</span>
          </div>
        )}
        {s.rules.map((r) =>
          editing?.id === r.id ? (
            <div className="setting stack" key={r.id}>
              <RuleEditor initial={editing} goals={goalDefs} onSave={saveRule} onCancel={() => setEditing(null)} />
            </div>
          ) : (
            <div className={`setting tt-rule ${r.enabled ? '' : 'off'}`} key={r.id}>
              <Switch on={r.enabled} onChange={(enabled) => set({ rules: s.rules.map((x) => (x.id === r.id ? { ...x, enabled } : x)) })} label={r.name} />
              <div className="text">
                <b>{r.name || triggerText(r.trigger, goalDefs)}</b>
                <span>
                  {triggerText(r.trigger, goalDefs)} → {r.actions.length ? r.actions.map(actionText).join(', ') : t('tiktok.nothing')}
                  {r.cooldown > 0 && <span className="hint"> · {t('tiktok.sum.cooldown', { n: r.cooldown })}</span>}
                </span>
              </div>
              <div className="row">
                <button className="btn sm ghost icon" title={t('tiktok.test')} aria-label={t('tiktok.test')} onClick={() => void tt.testRule(r).then(() => toast(t('tiktok.tested'), 'success'), (e) => toast(streamError(e), 'error'))}>
                  <FlaskConical />
                </button>
                <button className="btn sm ghost icon" title={t('tiktok.edit')} aria-label={t('tiktok.edit')} onClick={() => setEditing(r)}>
                  <Pencil />
                </button>
                <button className="btn sm ghost icon" title={t('tiktok.remove')} aria-label={t('tiktok.remove')} onClick={() => set({ rules: s.rules.filter((x) => x.id !== r.id) })}>
                  <Trash2 />
                </button>
              </div>
            </div>
          )
        )}
        {editing && !s.rules.some((x) => x.id === editing.id) && (
          <div className="setting stack">
            <RuleEditor initial={editing} goals={goalDefs} onSave={saveRule} onCancel={() => setEditing(null)} />
          </div>
        )}
        {!editing && (
          <div className="setting">
            <div className="row">
              <button className="btn sm primary" disabled={s.rules.length >= 200} onClick={() => setEditing(rule('', { type: 'gift', gift: 'Rose', minCount: 0, minCoins: 0 }, [{ type: 'summon', mob: 'zombie', count: 1 }]))}>
                <Plus /> {t('tiktok.addRule')}
              </button>
              <select
                className="select"
                value=""
                aria-label={t('tiktok.addPreset')}
                disabled={s.rules.length >= 200}
                onChange={(e) => {
                  const p = presets().find((x) => x.key === e.target.value)
                  if (p) set({ rules: [...s.rules, p.make()] })
                }}
              >
                <option value="">{t('tiktok.addPreset')}</option>
                {presets().map((p) => (
                  <option key={p.key} value={p.key}>
                    {t(p.key)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      <h4 className="tt-h">{t('tiktok.goals')}</h4>
      <div className="card">
        {s.goals.length === 0 && (
          <div className="setting">
            <span className="hint">{t('tiktok.goalsHint')}</span>
          </div>
        )}
        {s.goals.map((g, i) => {
          const view = goals.find((x) => x.id === g.id) ?? { ...g, value: 0 }
          return (
            <div className="setting stack tt-goal" key={g.id || i}>
              <div className="tt-fields">
                <Field label={t('tiktok.field.name')}>
                  <input className="input" defaultValue={g.name} key={g.id + g.name} maxLength={60} onBlur={(e) => e.target.value !== g.name && setGoal(i, { name: e.target.value })} />
                </Field>
                <Field label={t('tiktok.goal.counts')}>
                  <select className="select" value={g.counts} onChange={(e) => setGoal(i, { counts: e.target.value as TikTokCounts })}>
                    {COUNTS.map((c) => (
                      <option key={c} value={c}>
                        {t(`tiktok.counts.${c}` as Key)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={t('tiktok.goal.target')}>
                  <Num value={g.target} min={1} max={1000000000} label={t('tiktok.goal.target')} onChange={(target) => setGoal(i, { target })} />
                </Field>
                <label className="tt-check">
                  <Switch on={g.again} onChange={(again) => setGoal(i, { again })} label={t('tiktok.goal.again')} />
                  {t('tiktok.goal.again')}
                </label>
                <label className="tt-check">
                  <Switch on={g.show} onChange={(show) => setGoal(i, { show })} label={t('tiktok.goal.show')} />
                  {t('tiktok.goal.show')}
                </label>
              </div>
              <div className="tt-goal-progress">
                <Bar g={view} />
                <span className="hint">
                  {view.value.toLocaleString()} / {g.target.toLocaleString()}
                </span>
                <button className="btn sm ghost icon" title={t('tiktok.goal.reset')} aria-label={t('tiktok.goal.reset')} onClick={() => void tt.resetGoal(g.id).then(setGoals)}>
                  <RotateCcw />
                </button>
                <button className="btn sm ghost icon" title={t('tiktok.remove')} aria-label={t('tiktok.remove')} onClick={() => set({ goals: s.goals.filter((_, j) => j !== i) })}>
                  <Trash2 />
                </button>
              </div>
            </div>
          )
        })}
        <div className="setting">
          <button className="btn sm" disabled={s.goals.length >= 20} onClick={() => set({ goals: [...s.goals, { id: newId(), name: t('tiktok.goal.newName'), counts: 'likes', target: 1000, again: true, show: true }] })}>
            <Plus /> {t('tiktok.addGoal')}
          </button>
        </div>
      </div>

      <h4 className="tt-h">{t('tiktok.try')}</h4>
      <div className="card">
        <div className="setting stack">
          <span className="hint">{t('tiktok.tryHint')}</span>
          <div className="row tt-mocks">
            {MOCKS.map((m) => (
              <button key={m.key} className="btn sm" onClick={() => void tt.mock(m.e).catch((e) => toast(streamError(e), 'error'))}>
                {t(m.key)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <h4 className="tt-h">{t('tiktok.safety')}</h4>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('tiktok.perMinute')}</b>
            <span>{t('tiktok.perMinuteHint')}</span>
          </div>
          <Num value={s.perMinute} min={1} max={300} label={t('tiktok.perMinute')} onChange={(perMinute) => set({ perMinute })} />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('tiktok.queue')}</b>
            <span>{t('tiktok.queueHint')}</span>
          </div>
          <Num value={s.queue} min={1} max={200} label={t('tiktok.queue')} onChange={(queue) => set({ queue })} />
        </div>
        <div className="setting stack">
          <div className="text">
            <b>{t('tiktok.allow')}</b>
            <span>{t('tiktok.allowHint')}</span>
          </div>
          <div className="tt-allow">
            {s.allow.map((a) => (
              <span className="chip" key={a}>
                /{a}
                <button className="tt-chip-x" aria-label={t('tiktok.remove')} title={t('tiktok.remove')} onClick={() => set({ allow: s.allow.filter((x) => x !== a) })}>
                  <X />
                </button>
              </span>
            ))}
            <input
              className="input tt-allow-add"
              value={allowAdd}
              placeholder={t('tiktok.allowAdd')}
              aria-label={t('tiktok.allowAdd')}
              spellCheck={false}
              onChange={(e) => setAllowAdd(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || !allowAdd.trim()) return
                set({ allow: [...s.allow, allowAdd.trim()] })
                setAllowAdd('')
              }}
            />
          </div>
          <span className="hint">{t('tiktok.never')}</span>
        </div>
      </div>

      <h4 className="tt-h">{t('tiktok.log')}</h4>
      <div className="card">
        <div className="setting stack">
          {recent.length === 0 ? (
            <span className="hint">{t('tiktok.logEmpty')}</span>
          ) : (
            <ul className="tt-log">
              {recent.map((l, i) => (
                <li key={`${l.at}-${i}`} className={l.kind}>
                  <time>{new Date(l.at).toLocaleTimeString()}</time>
                  {l.rule && <b>{l.rule}</b>}
                  {l.by && <span className="hint">{t('tiktok.log.by', { name: l.by })}</span>}
                  <span>{logText(l)}</span>
                  {l.kind === 'ran' && l.detail && <code>{l.detail}</code>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  )
}
