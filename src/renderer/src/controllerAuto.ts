// Controller detection and controller mods. When a game starts with a controller connected (Settings → "Add a
// controller mod by itself", on by default; with it off, only in controller mode), it gets a controller mod: the one it has is turned on, or one made for its version and loader is added
// (components/ControllerSupport.tsx). The instances this turned on are remembered, and their mod is turned off again
// once no controller is connected: when the last one disconnects, or at a start without one. While that game runs,
// the engine turns the file off as the game closes. An instance whose switch the player set by hand is left alone.
// "Connected" asks the system too (game/gamepad.rs): the window only sees a controller after one of its buttons was
// pressed while the launcher had focus, so a pad plugged in and never touched would be missed.
import type { Instance } from '@shared/types'
import { api } from './api'
import { isBigScreen } from './bigScreen'
import { installedControllerMod, turnControllerModOn } from './components/ControllerSupport'
import { t } from './i18n'
import { playSound } from './sounds'

const KEY = 'resincraft.autoController'

function autoIds(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

function saveIds(ids: Set<string>) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...ids]))
  } catch {
    // Storage can be unavailable: then nothing is turned off by itself later.
  }
}

/** The player set this instance's controller switch: it isn't turned on or off by itself any more. */
export function forgetAutoController(id: string) {
  const ids = autoIds()
  if (ids.delete(id)) saveIds(ids)
}

/** Whether the window sees a connected controller now (only after one of its buttons was pressed). */
export function padConnected(): boolean {
  if (typeof navigator.getGamepads !== 'function') return false
  return [...navigator.getGamepads()].some((p) => p?.connected)
}

/** Whether a controller is plugged in: the window's list, else the system's (pads never touched count too). */
export async function padPluggedIn(): Promise<boolean> {
  if (padConnected()) return true
  try {
    return (await api.gamepad.connected()) === true
  } catch {
    return false
  }
}

/** Turns off the controller mod this turned on for the instance; what to tell the player, if anything. */
async function turnOffAuto(id: string): Promise<string | undefined> {
  const ids = autoIds()
  if (!ids.has(id)) return undefined
  ids.delete(id)
  saveIds(ids)
  const mod = await installedControllerMod({ id })
  if (!mod?.enabled) return undefined
  const filename = mod.filename
  await api.content.toggle(id, 'mod', filename)
  return t('controller.autoOff', { name: mod.title ?? mod.filename })
}

/**
 * Before a game starts: in big screen mode with a controller connected, its controller mod is turned on (added if it
 * has none); without a controller, the one this turned on earlier is turned off. What to tell the player, if anything.
 * Never stops the start: a failure is only told.
 */
export async function controllerBeforeLaunch(id: string): Promise<{ text: string; error?: boolean } | undefined> {
  try {
    if (!(await padPluggedIn())) {
      const text = await turnOffAuto(id)
      return text ? { text } : undefined
    }
    if (!isBigScreen() && (await api.settings.get()).autoController === false) return undefined
    const inst: Instance | undefined = (await api.instances.list()).find((i) => i.id === id)
    if (!inst || inst.loader === 'vanilla' || inst.loader === 'horizon') return undefined
    // An instance whose switch the player turned off by hand stays off.
    const mod = await installedControllerMod(inst)
    if (mod && !mod.enabled && !autoIds().has(id) && hasChosen(id)) return undefined
    const done = await turnControllerModOn(inst)
    if (!done) return { text: t('controller.autoNone'), error: true }
    if (!done.wasOff) return undefined
    const ids = autoIds()
    ids.add(id)
    saveIds(ids)
    return { text: t(done.added ? 'controller.autoAdded' : 'controller.autoOn', { name: done.name }) }
  } catch (e) {
    return { text: (e as Error).message, error: true }
  }
}

const CHOSEN = 'resincraft.controllerChosen'

/** Whether the player set this instance's controller switch by hand (then controller mode doesn't touch it). */
function hasChosen(id: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(CHOSEN) ?? '[]') as string[]).includes(id)
  } catch {
    return false
  }
}

/** Remembers that the player set this instance's controller switch by hand. */
export function markControllerChosen(id: string) {
  forgetAutoController(id)
  try {
    const list = JSON.parse(localStorage.getItem(CHOSEN) ?? '[]') as string[]
    if (!list.includes(id)) localStorage.setItem(CHOSEN, JSON.stringify([...list, id]))
  } catch {
    // Storage can be unavailable.
  }
}

/** When the last controller disconnects, every controller mod this turned on is turned off; `tell` shows each. */
export function watchControllerDisconnect(tell: (text: string) => void): () => void {
  const gone = async () => {
    playSound('controller-disconnected')
    // Windows can list the unplugged pad for a moment after the window hears it's gone.
    await new Promise((r) => setTimeout(r, 1000))
    if (await padPluggedIn()) return
    for (const id of autoIds()) void turnOffAuto(id).then((text) => text && tell(text)).catch(() => {})
  }
  window.addEventListener('gamepaddisconnected', gone)
  return () => window.removeEventListener('gamepaddisconnected', gone)
}
