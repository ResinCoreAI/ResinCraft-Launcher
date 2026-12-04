// Settings → Game → In-game mod store: the hotkey that opens the store over a running game (src-tauri/src/overlay.rs).
import { useEffect, useState } from 'react'
import { Keyboard } from 'lucide-react'
import { Switch } from './ui'
import { t } from '../i18n'
import '../overlay.css'

export const DEFAULT_OVERLAY_KEY = 'Ctrl+Shift+M'

/** The name overlay.rs reads for a pressed key (from KeyboardEvent.code), or undefined for keys it doesn't take. */
export function keyName(code: string): string | undefined {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3)
  if (/^Digit\d$/.test(code)) return code.slice(5)
  if (/^F([1-9]|1\d|2[0-4])$/.test(code)) return code
  if (/^Numpad\d$/.test(code)) return `Num${code.slice(6)}`
  if (code === 'Backquote') return '`'
  return ['Tab', 'Space', 'PageUp', 'PageDown', 'End', 'Home', 'Insert', 'Delete', 'Pause'].includes(code) ? code : undefined
}

/** "Ctrl+Shift+M" as the player reads it. */
export const showKey = (key: string) => key.split('+').join(' + ')

/** A key the store takes: Ctrl or Alt with a key, or a function key alone (plain keys would fire in the game's chat). */
export function combo(e: KeyboardEvent): string | undefined | null {
  const key = keyName(e.code)
  if (!key) return undefined
  const fn = /^F\d+$/.test(key)
  if (!e.ctrlKey && !e.altKey && !fn) return null
  return [e.ctrlKey && 'Ctrl', e.shiftKey && 'Shift', e.altKey && 'Alt', key].filter(Boolean).join('+')
}

export function OverlayKeySetting({ value, onChange }: { value: string; onChange: (key: string) => void }) {
  const [recording, setRecording] = useState(false)
  const [invalid, setInvalid] = useState(false)

  useEffect(() => {
    if (!recording) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return setRecording(false)
      const got = combo(e)
      // A modifier on its own: wait for the key.
      if (got === undefined) return
      if (got === null) return setInvalid(true)
      setInvalid(false)
      setRecording(false)
      onChange(got)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [recording, onChange])

  const on = value.trim() !== ''
  return (
    <div className="setting">
      <div className="text">
        <b>{t('overlay.setting')}</b>
        <span>{t('overlay.setting.hint')}</span>
        {invalid && recording && <span className="overlay-key-error">{t('overlay.setting.invalid')}</span>}
      </div>
      <div className="overlay-key">
        {on && (
          <button
            type="button"
            className={`btn sm ${recording ? 'primary' : ''}`}
            title={t('overlay.setting.change')}
            onClick={() => {
              setInvalid(false)
              setRecording((r) => !r)
            }}
            onBlur={() => setRecording(false)}
          >
            <Keyboard /> {recording ? t('overlay.setting.press') : showKey(value)}
          </button>
        )}
        <Switch on={on} onChange={(v) => onChange(v ? DEFAULT_OVERLAY_KEY : '')} label={t('overlay.setting')} />
      </div>
    </div>
  )
}
