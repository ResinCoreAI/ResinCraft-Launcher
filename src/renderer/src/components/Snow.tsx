// Snow falling over the launcher through December (themes.ts snowNow), with falling-snow's canvas: it lets every click
// through, pauses while the window is hidden, and stands still for players who ask for less motion. Under dialogs and
// notes, over everything else. Settings → Appearance → Snowfall turns it off.
import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { snowNow } from '../themes'

export function Snow() {
  const { settings } = useStore()
  const [season, setSeason] = useState(() => snowNow())
  // A launcher left open starts snowing on the first of December (and stops after New Year's Eve).
  useEffect(() => {
    const hourly = window.setInterval(() => setSeason(snowNow()), 60 * 60 * 1000)
    return () => window.clearInterval(hourly)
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
