import { useEffect, useState } from 'react'
import { Gauge, MemoryStick, Play } from 'lucide-react'
import type { MemoryCheck } from '@shared/types'
import { t } from '../i18n'
import { fixed } from '../util'
import { Modal } from './ui'

/**
 * A start stopped by the engine's memory check (core/automemory.rs `before_launch`, `memory.overPc` / `packTooBig` /
 * `lowFree`): more memory than this PC can safely give, a pack that asks for more than that, or less free right now
 * than the game will use. Says why in the engine's words and offers what helps: a smaller amount that fits, lighter
 * game settings, or starting anyway, and "don't ask again" for this instance. Opened from the store's `start`, mounted
 * once in App.
 */

export type MemoryAnswer =
  | { kind: 'cancel' }
  | { kind: 'anyway'; never: boolean }
  | { kind: 'use'; mb: number; never: boolean }
  | { kind: 'lowEnd'; never: boolean }

type Ask = { why: string; check: MemoryCheck; resolve: (a: MemoryAnswer) => void }
let host: ((ask: Ask) => void) | null = null

/** Asks about a start the memory check stopped; resolves with what the player chose. */
export function askMemoryCheck(why: string, params: Record<string, unknown>): Promise<MemoryAnswer> {
  const check = params.check as MemoryCheck | undefined
  return new Promise((resolve) => (host && check ? host({ why, check, resolve }) : resolve({ kind: 'anyway', never: false })))
}

export function MemoryCheckHost() {
  const [ask, setAsk] = useState<Ask>()
  useEffect(() => {
    host = (a) => setAsk(a)
    return () => {
      host = null
    }
  }, [])
  if (!ask) return null
  const finish = (a: MemoryAnswer) => {
    ask.resolve(a)
    setAsk(undefined)
  }
  return <MemoryCheckDialog ask={ask} onDone={finish} />
}

const gb = (mb: number) => t('common.size.gb', { n: fixed(mb / 1024, 1) })

function MemoryCheckDialog({ ask, onDone }: { ask: Ask; onDone: (a: MemoryAnswer) => void }) {
  const [never, setNever] = useState(false)
  const c = ask.check
  return (
    <Modal
      title={t(c.warning === 'lowFree' ? 'memory.check.lowFreeTitle' : 'memory.check.title')}
      onClose={() => onDone({ kind: 'cancel' })}
      footer={
        <>
          <button className="btn ghost" onClick={() => onDone({ kind: 'cancel' })}>
            {t('common.cancel')}
          </button>
          <button className="btn" onClick={() => onDone({ kind: 'anyway', never })}>
            <Play /> {t('memory.check.anyway')}
          </button>
        </>
      }
    >
      <p>{ask.why}</p>
      <div className="memory-check-numbers muted">
        <span>
          <MemoryStick /> {t('memory.check.numbers', { heap: gb(c.heapMb), safe: gb(c.safeMb), free: gb(c.freeMb) })}
        </span>
      </div>
      <div className="memory-check-options">
        {c.suggestMb != null && (
          <button className="btn primary" onClick={() => onDone({ kind: 'use', mb: c.suggestMb!, never })}>
            <MemoryStick /> {t('memory.check.use', { size: gb(c.suggestMb) })}
          </button>
        )}
        <button className={c.suggestMb != null ? 'btn' : 'btn primary'} onClick={() => onDone({ kind: 'lowEnd', never })}>
          <Gauge /> {t('memory.check.lowEnd')}
        </button>
        <p className="hint">{t('memory.check.lowEndHint')}</p>
      </div>
      <label className="row" style={{ gap: 8, marginTop: 12 }}>
        <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} />
        <span>{t('memory.check.dontAsk')}</span>
      </label>
    </Modal>
  )
}
