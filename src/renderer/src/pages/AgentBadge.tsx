import { Bot } from 'lucide-react'
import { t } from '../i18n'
import '../stream.css'

/**
 * "AI playing" over a Horizon game while an assistant plays it (src-tauri/src/game/agent_badge.rs): a click-through
 * window at the top of the screen. Horizon takes control back on the player's own input.
 */
export default function AgentBadge() {
  return (
    <div className="agent-badge" role="status">
      <Bot size={16} aria-hidden />
      <span>{t('settings.mcp.badge')}</span>
    </div>
  )
}
