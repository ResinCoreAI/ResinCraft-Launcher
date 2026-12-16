// The stream panel over the game (src-tauri/src/stream/window.rs): chat and alert pop-ups, in a transparent,
// click-through window the engine keeps in the game's corner. In the browser preview: ?stream, with the mock's
// chat arriving every few seconds.
import { useEffect, useRef, useState } from 'react'
import { Crown, Shield } from 'lucide-react'
import type { StreamEvent, StreamPanelSettings, TikTokGoalView } from '@shared/types'
import { api } from '../api'
import { t } from '../i18n'
import { alertChip, alertDetail, alertText } from '../streamText'
import '../stream.css'

const MAX_LINES = 60
const ALERT_MS = 8000

interface Shown {
  e: StreamEvent
  leaving?: boolean
}

export function ChatLine({ e }: { e: StreamEvent }) {
  const color = e.color && /^#[0-9a-f]{6}$/i.test(e.color) ? e.color : undefined
  return (
    <div className={`stream-line ${e.platform}`}>
      <span className="stream-mark" />
      {e.badges?.includes('broadcaster') && <Crown className="stream-badge" />}
      {e.badges?.includes('moderator') && <Shield className="stream-badge" />}
      <span className="stream-who" style={color ? { color } : undefined}>
        {e.user || t('stream.anonymous')}
      </span>
      <span className="stream-text">{e.text}</span>
    </div>
  )
}

export function AlertCard({ e, leaving }: { e: StreamEvent; leaving?: boolean }) {
  const chip = alertChip(e)
  return (
    <div className={`stream-alert ${e.platform} ${leaving ? 'leaving' : ''}`}>
      {chip && <span className="stream-chip">{chip}</span>}
      <b>{alertText(e)}</b>
      {alertDetail(e) && <span className="stream-detail">{alertDetail(e)}</span>}
    </div>
  )
}

/** Chat only (the engine's stream CHAT_ONLY): alerts and goals are for extensions; their views stay for them. */
const CHAT_ONLY = true

/** TikTok actions' goals that show: a name, a count and a bar. */
export function GoalBars({ goals }: { goals: TikTokGoalView[] }) {
  const shown = goals.filter((g) => g.show)
  if (shown.length === 0) return null
  return (
    <div className="stream-goals">
      {shown.map((g) => (
        <div className="stream-goal" key={g.id}>
          <div className="top">
            <span>{g.name}</span>
            <span>
              {g.value.toLocaleString()} / {g.target.toLocaleString()}
            </span>
          </div>
          <div className="bar">
            <div style={{ width: `${Math.min(100, (g.value / Math.max(1, g.target)) * 100)}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Chat and alerts laid out for a corner: at the bottom, the newest line sits at the bottom edge. */
export function StreamView({ panel, lines, alerts, goals = [], empty }: { panel: StreamPanelSettings; lines: StreamEvent[]; alerts: Shown[]; goals?: TikTokGoalView[]; empty?: boolean }) {
  const bottom = panel.corner.startsWith('bottom')
  return (
    <div
      className={`stream-view ${bottom ? 'bottom' : 'top'} ${panel.corner.endsWith('left') ? 'left' : 'right'}`}
      style={{ fontSize: panel.fontSize, ['--stream-o' as string]: String(panel.opacity) }}
    >
      {!CHAT_ONLY && panel.alerts && <GoalBars goals={goals} />}
      {!CHAT_ONLY && panel.alerts && alerts.length > 0 && (
        <div className="stream-alerts">
          {alerts.map((a) => (
            <AlertCard key={a.e.platform + a.e.id} e={a.e} leaving={a.leaving} />
          ))}
        </div>
      )}
      {panel.chat && (
        <div className="stream-chat">
          {lines.map((e) => (
            <ChatLine key={e.platform + e.id} e={e} />
          ))}
          {empty && lines.length === 0 && <div className="stream-line faint">{t('stream.panel.waiting')}</div>}
        </div>
      )}
    </div>
  )
}

/** Chat lines and pop-ups from the engine's events, as the panel and Settings' preview show them. */
export function useStreamFeed(alertsOn = true) {
  const [lines, setLines] = useState<StreamEvent[]>([])
  const [alerts, setAlerts] = useState<Shown[]>([])
  const [goals, setGoals] = useState<TikTokGoalView[]>([])
  const timers = useRef<number[]>([])
  useEffect(() => {
    void api.stream.tiktok.goals().then(setGoals, () => {})
    return api.stream.tiktok.onGoals(setGoals)
  }, [])
  useEffect(() => {
    let live = true
    const add = (e: StreamEvent) => {
      if (e.kind === 'chat') {
        setLines((l) => (l.some((x) => x.id === e.id && x.platform === e.platform) ? l : [...l, e].slice(-MAX_LINES)))
        return
      }
      if (e.backlog || !alertsOn) return
      setAlerts((a) => [...a, { e }].slice(-3))
      const key = e.platform + e.id
      timers.current.push(
        window.setTimeout(() => setAlerts((a) => a.map((x) => (x.e.platform + x.e.id === key ? { ...x, leaving: true } : x))), ALERT_MS),
        window.setTimeout(() => setAlerts((a) => a.filter((x) => x.e.platform + x.e.id !== key)), ALERT_MS + 450)
      )
    }
    void api.stream.recent().then((r) => live && r.filter((e) => e.kind === 'chat').forEach(add), () => {})
    const off = api.stream.onEvent(add)
    return () => {
      live = false
      off()
      timers.current.forEach(clearTimeout)
    }
  }, [alertsOn])
  return { lines, alerts, goals }
}

export default function StreamPanel() {
  const [panel, setPanel] = useState<StreamPanelSettings>()
  const { lines, alerts, goals } = useStreamFeed()
  useEffect(() => {
    void api.stream.settings().then((s) => setPanel(s.panel), () => {})
    return api.stream.onSettings((s) => setPanel(s.panel))
  }, [])
  if (!panel) return null
  return <StreamView panel={panel} lines={lines} alerts={alerts} goals={goals} />
}
