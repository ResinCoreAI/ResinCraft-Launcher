'use client'
import { useEffect, useState } from 'react'

/** The launcher's own link (resincraft://open, src/renderer/src/links.ts): Windows opens ResinCraft when it's installed. */
const APP_LINK = 'resincraft://open'
/** How long to wait for the launcher before taking the player to the download. */
const WAIT_MS = 2500

/**
 * Tries to open ResinCraft. If it opens, the browser loses focus (the launcher comes to the front, or the browser asks
 * "Open ResinCraft Launcher?") and this page stays put. If nothing answers, it isn't installed: on to the download.
 */
export default function OpenLauncher() {
  const [state, setState] = useState('trying')

  useEffect(() => {
    let left = false
    const away = () => {
      left = true
      setState('opened')
    }
    const hidden = () => document.hidden && away()
    window.addEventListener('blur', away)
    document.addEventListener('visibilitychange', hidden)
    window.location.href = APP_LINK
    const timer = window.setTimeout(() => {
      if (left || document.hidden || !document.hasFocus()) return setState('opened')
      setState('download')
      window.location.replace('/#downloads')
    }, WAIT_MS)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('blur', away)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [])

  return (
    <section className="not-found open-launcher" aria-live="polite">
      <h1>{state === 'opened' ? 'ResinCraft is opening' : state === 'download' ? 'Getting ResinCraft' : 'Opening ResinCraft…'}</h1>
      <p className="muted">
        {state === 'opened'
          ? 'If your browser asks, choose Open. You can close this tab.'
          : state === 'download'
            ? "ResinCraft isn't installed on this PC yet. Taking you to the download."
            : "If ResinCraft is installed, it opens now. If not, you'll go to the download."}
      </p>
      <div className="cta-row center">
        <a className="btn primary" href={APP_LINK}>
          Open ResinCraft
        </a>
        <a className="btn" href="/#downloads">
          Download ResinCraft
        </a>
      </div>
    </section>
  )
}
