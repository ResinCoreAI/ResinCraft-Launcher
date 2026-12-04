import type { Key } from './i18n'

/** A theme Settings → Appearance offers; its colours are in styles.css (`:root[data-theme='…']`). */
export interface ThemeInfo {
  id: string
  label: Key
  /** Background, accent, data and play, for the swatch. */
  swatch: [string, string, string, string]
  /** A holiday's theme (see `SEASONS`): offered, and on by itself, only while the holiday lasts. */
  seasonal?: boolean
}

export const THEMES: ThemeInfo[] = [
  { id: 'dark', label: 'settings.theme.dark', swatch: ['#111114', '#b26bff', '#22d3ee', '#3ddc84'] },
  { id: 'light', label: 'settings.theme.light', swatch: ['#f4f3f8', '#7c3aed', '#0e7490', '#15803d'] },
  { id: 'obsidian', label: 'settings.theme.obsidian', swatch: ['#000000', '#b26bff', '#22d3ee', '#39ff88'] },
  { id: 'deepslate', label: 'settings.theme.deepslate', swatch: ['#0e1116', '#6ea8ff', '#7fe0d0', '#39ff88'] },
  { id: 'cherry', label: 'settings.theme.cherry', swatch: ['#120a10', '#ff8cc6', '#ffd1e6', '#9dffb5'] },
  { id: 'nether', label: 'settings.theme.nether', swatch: ['#120807', '#ff7a3d', '#ffc85c', '#5cf2c8'] },
  { id: 'end', label: 'settings.theme.end', swatch: ['#0b0a10', '#e6e58c', '#c79bff', '#39ff88'] },
  { id: 'liquid', label: 'settings.theme.liquid', swatch: ['#2a2f6e', '#c3a6ff', '#7fe3ff', '#62f0a4'] },
  { id: 'halloween', label: 'settings.theme.halloween', swatch: ['#0c0710', '#ff8c1a', '#c084fc', '#9dff4f'], seasonal: true },
  { id: 'christmas', label: 'settings.theme.christmas', swatch: ['#07110c', '#ff5a6a', '#f2cf6b', '#6ff0a0'], seasonal: true }
]

/** A holiday: its theme turns on by itself from `from` to the holiday itself (`month`/`day`), and off the day after. */
export interface Season {
  /** The theme it turns on. */
  theme: string
  month: number
  day: number
  /** The first day it's on: [month, day]. */
  from: [number, number]
}

export const SEASONS: Season[] = [
  { theme: 'halloween', month: 10, day: 31, from: [10, 16] },
  { theme: 'christmas', month: 12, day: 31, from: [12, 20] }
]

// ---- Dev builds and Relay admins: every theme, whatever the date ----

let devBuild = false
let themeAdmin = false
const ALL_KEY = 'resin.dev.allThemes'
/** Fired when Show all themes is turned on or off, so the theme and the snow are worked out again. */
export const ALL_THEMES_EVENT = 'resin-all-themes'

/** Set by the store from the app's version: a Dev build (2.1.1-dev.N) or `npm run dev`. */
export function setDevBuild(on: boolean): void {
  if (devBuild === on) return
  devBuild = on
  window.dispatchEvent(new Event(ALL_THEMES_EVENT))
}
export const isDevBuild = (): boolean => devBuild

/** Set by App from the active account: one of ResinCraft Relay's admins or developers (adminStatus.ts). */
export function setThemeAdmin(on: boolean): void {
  if (themeAdmin === on) return
  themeAdmin = on
  window.dispatchEvent(new Event(ALL_THEMES_EVENT))
}

/** Whether Show all themes is offered: a Dev build, or a Relay admin's account. */
export const canShowAllThemes = (): boolean => devBuild || themeAdmin

/** Settings → Appearance → Show all themes (Dev builds and Relay admins, kept on this PC): the holiday themes can be
 * picked and the snow falls on any day, to see them before their dates. */
export function allThemesOn(): boolean {
  if (!canShowAllThemes()) return false
  try {
    return localStorage.getItem(ALL_KEY) === '1'
  } catch {
    return false
  }
}
export function setAllThemes(on: boolean): void {
  try {
    if (on) localStorage.setItem(ALL_KEY, '1')
    else localStorage.removeItem(ALL_KEY)
  } catch {}
  window.dispatchEvent(new Event(ALL_THEMES_EVENT))
}

/** Today. In a dev build `localStorage['resin.debug.date']` (like "2026-12-21") stands in for it, to see a holiday early. */
export function today(): Date {
  if (import.meta.env.DEV) {
    try {
      const d = localStorage.getItem('resin.debug.date')
      if (d && !Number.isNaN(Date.parse(d))) return new Date(`${d}T12:00:00`)
    } catch {}
  }
  return new Date()
}

/** Snow falls over the launcher from the first of December to New Year's Eve (Snow.tsx), the Christmas theme too. */
export function snowNow(now = today()): boolean {
  return now.getMonth() === 11 || allThemesOn()
}

/** The holiday whose theme is on today, and a key for this year's one (to remember "not this time"). */
export function activeSeason(now = today()): (Season & { key: string; until: Date }) | undefined {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  for (const s of SEASONS) {
    const day = new Date(now.getFullYear(), s.month - 1, s.day)
    const from = new Date(now.getFullYear(), s.from[0] - 1, s.from[1])
    if (today >= from && today <= day) return { ...s, key: `${s.theme}-${now.getFullYear()}`, until: day }
  }
  return undefined
}

/** The themes to offer today: every everyday theme, and a holiday's only while it lasts. */
export function themesNow(now = today()): ThemeInfo[] {
  if (allThemesOn()) return THEMES
  const season = activeSeason(now)
  return THEMES.filter((t) => !t.seasonal || t.id === season?.theme)
}

/** The theme to show: the holiday's while it lasts (unless turned off), else the player's, with "system" resolved. */
export function effectiveTheme(
  s: { theme: string; seasonalThemes?: boolean; seasonOff?: string; customThemes?: { id: string }[] },
  prefersLight: boolean,
  now = today()
): string {
  const season = activeSeason(now)
  if (season && s.seasonalThemes !== false && s.seasonOff !== season.key) return season.theme
  if (s.theme === 'system') return prefersLight ? 'light' : 'dark'
  // The player's own themes (customTheme.ts); a deleted one falls back to dark.
  if (s.theme.startsWith('custom:')) return s.customThemes?.some((c) => `custom:${c.id}` === s.theme) ? s.theme : 'dark'
  // A holiday theme picked during the holiday ends with it.
  return themesNow(now).some((t) => t.id === s.theme) ? s.theme : 'dark'
}
