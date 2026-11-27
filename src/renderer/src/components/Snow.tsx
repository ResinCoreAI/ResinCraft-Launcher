// Snow falling over the launcher through December (themes.ts snowNow), with falling-snow's canvas: it lets every click
// through, pauses while the window is hidden, and stands still for players who ask for less motion. Under dialogs and
// notes, over everything else. Settings → Appearance → Snowfall turns it off.
import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { ALL_THEMES_EVENT, snowNow } from '../themes'

export function Snow() {
  const { settings } = useStore()
  const [season, setSeason] = useState(() => snowNow())
  // A launcher left open starts snowing on the first of December (and stops after New Year's Eve).
  useEffect(() => {
    const check = () => setSeason(snowNow())
    const hourly = window.setInterval(check, 60 * 60 * 1000)
    // A Dev build's Show all themes.
    window.addEventListener(ALL_THEMES_EVENT, check)
    return () => (window.clearInterval(hourly), window.removeEventListener(ALL_THEMES_EVENT, check))
  }, [])
  const on = season && !!settings && settings.snowfall !== false

  useEffect(() => {
    if (!on) return
    let gone = false
    let snow: { destroy(): void } | null = null
    // Loaded only in December.
    void import('falling-snow').then(({ Snowfall }) => {
      if (gone) return
      snow = new Snowfall({ count: 80, speed: 0.7, wind: 0.15, size: [3, 13], opacity: [0.3, 0.85], depth: 0.8, zIndex: 90 })
    })
    return () => {
      gone = true
      snow?.destroy()
    }
  }, [on])
  return null
}
