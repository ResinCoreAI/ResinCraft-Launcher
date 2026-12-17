// What the Client page (pages/Client.tsx) can set in Resin HUD and Resin Tweaks: every key, default and range as the
// mods read them (resin-hud: core/element/*.java and config/HudConfig.java; resin-tweaks: config/TweaksConfig.java).
// Keep this in step with the mods: a key the mods don't know is written but ignored, and a wrong default shows the
// player a value their game doesn't use.
import type { ClientValue } from '@shared/types'
import type { Key } from '../i18n'

export type Opt =
  | { key: string; label: Key; kind: 'bool'; def: boolean }
  | { key: string; label: Key; kind: 'number'; def: number; min: number; max: number; step: number; unit?: Key }
  | { key: string; label: Key; kind: 'choice'; def: string; choices: { value: string; label: Key }[] }
  | { key: string; label: Key; kind: 'text'; def: string; hint?: Key }

/** The nine places an element is measured from, as Resin HUD names them. */
export const ANCHORS = ['top_left', 'top_center', 'top_right', 'center_left', 'center', 'center_right', 'bottom_left', 'bottom_center', 'bottom_right'] as const
export type Anchor = (typeof ANCHORS)[number]
/** How far across and down the screen each anchor sits (Resin HUD's Anchor.fx / fy). */
export const ANCHOR_AT: Record<Anchor, [number, number]> = {
  top_left: [0, 0],
  top_center: [0.5, 0],
  top_right: [1, 0],
  center_left: [0, 0.5],
  center: [0.5, 0.5],
  center_right: [1, 0.5],
  bottom_left: [0, 1],
  bottom_center: [0.5, 1],
  bottom_right: [1, 1]
}
export const MIN_SCALE = 0.5
export const MAX_SCALE = 4

export interface HudElement {
  id: string
  name: Key
  desc: Key
  on: boolean
  anchor: Anchor
  x: number
  y: number
  /** Text elements have a label ("FPS") the player can hide. */
  text: boolean
  options: Opt[]
  /** What the layout preview draws, line by line ("label|value"), and its size in GUI pixels before scaling. */
  sample: string[]
  size: [number, number]
}

const label = (): Opt => ({ key: 'showLabel', label: 'client.opt.showLabel', kind: 'bool', def: true })

export const HUD_ELEMENTS: HudElement[] = [
  {
    id: 'keystrokes',
    name: 'client.hud.keystrokes',
    desc: 'client.hud.keystrokes.desc',
    on: true,
    anchor: 'top_left',
    x: 2,
    y: 2,
    text: false,
    options: [
      { key: 'showMouse', label: 'client.opt.showMouse', kind: 'bool', def: true },
      { key: 'showCps', label: 'client.opt.showCps', kind: 'bool', def: true },
      { key: 'showSpace', label: 'client.opt.showSpace', kind: 'bool', def: true }
    ],
    sample: [],
    size: [62, 80]
  },
  { id: 'fps', name: 'client.hud.fps', desc: 'client.hud.fps.desc', on: true, anchor: 'top_left', x: 2, y: 86, text: true, options: [label()], sample: ['FPS|144'], size: [46, 13] },
  {
    id: 'cps',
    name: 'client.hud.cps',
    desc: 'client.hud.cps.desc',
    on: true,
    anchor: 'top_left',
    x: 2,
    y: 103,
    text: true,
    options: [label(), { key: 'showRight', label: 'client.opt.showRight', kind: 'bool', def: true }],
    sample: ['CPS|9 | 2'],
    size: [56, 13]
  },
  {
    id: 'ping',
    name: 'client.hud.ping',
    desc: 'client.hud.ping.desc',
    on: true,
    anchor: 'top_left',
    x: 2,
    y: 120,
    text: true,
    options: [
      label(),
      { key: 'hideInSingleplayer', label: 'client.opt.hideInSingleplayer', kind: 'bool', def: true },
      { key: 'colored', label: 'client.opt.pingColored', kind: 'bool', def: true }
    ],
    sample: ['Ping|38 ms'],
    size: [62, 13]
  },
  {
    id: 'coords',
    name: 'client.hud.coords',
    desc: 'client.hud.coords.desc',
    on: true,
    anchor: 'top_left',
    x: 2,
    y: 137,
    text: true,
    options: [
      label(),
      { key: 'decimals', label: 'client.opt.decimals', kind: 'number', def: 1, min: 0, max: 3, step: 1 },
      {
        key: 'layout',
        label: 'client.opt.layout',
        kind: 'choice',
        def: 'lines',
        choices: [
          { value: 'lines', label: 'client.opt.layout.lines' },
          { value: 'row', label: 'client.opt.layout.row' }
        ]
      }
    ],
    sample: ['X|-212.4', 'Y|64.0', 'Z|318.9'],
    size: [62, 33]
  },
  {
    id: 'direction',
    name: 'client.hud.direction',
    desc: 'client.hud.direction.desc',
    on: true,
    anchor: 'top_left',
    x: 2,
    y: 174,
    text: true,
    options: [
      label(),
      { key: 'eightPoints', label: 'client.opt.eightPoints', kind: 'bool', def: false },
      { key: 'showAxis', label: 'client.opt.showAxis', kind: 'bool', def: true },
      { key: 'showAngle', label: 'client.opt.showAngle', kind: 'bool', def: false }
    ],
    sample: ['Facing|North (-Z)'],
    size: [86, 13]
  },
  {
    id: 'armor',
    name: 'client.hud.armor',
    desc: 'client.hud.armor.desc',
    on: true,
    anchor: 'center_right',
    x: -2,
    y: 0,
    text: false,
    options: [
      { key: 'showHand', label: 'client.opt.showHand', kind: 'bool', def: true },
      {
        key: 'durability',
        label: 'client.opt.durability',
        kind: 'choice',
        def: 'value',
        choices: [
          { value: 'value', label: 'client.opt.durability.value' },
          { value: 'percent', label: 'client.opt.durability.percent' },
          { value: 'none', label: 'client.opt.durability.none' }
        ]
      }
    ],
    sample: ['|363', '|528', '|495', '|429', '|1561'],
    size: [44, 86]
  },
  {
    id: 'potions',
    name: 'client.hud.potions',
    desc: 'client.hud.potions.desc',
    on: true,
    anchor: 'bottom_right',
    x: -2,
    y: -2,
    text: true,
    options: [
      label(),
      { key: 'colored', label: 'client.opt.potionColored', kind: 'bool', def: true },
      { key: 'blink', label: 'client.opt.blink', kind: 'bool', def: true }
    ],
    sample: ['Speed II|1:24', 'Night Vision|6:02'],
    size: [92, 23]
  },
  {
    id: 'combo',
    name: 'client.hud.combo',
    desc: 'client.hud.combo.desc',
    on: true,
    anchor: 'center',
    x: -46,
    y: 14,
    text: true,
    options: [label(), { key: 'showZero', label: 'client.opt.showZero', kind: 'bool', def: false }],
    sample: ['Combo|3'],
    size: [44, 13]
  },
  {
    id: 'reach',
    name: 'client.hud.reach',
    desc: 'client.hud.reach.desc',
    on: true,
    anchor: 'center',
    x: 46,
    y: 14,
    text: true,
    options: [
      label(),
      { key: 'decimals', label: 'client.opt.decimals', kind: 'number', def: 2, min: 0, max: 3, step: 1 },
      { key: 'hideAfter', label: 'client.opt.hideAfter', kind: 'number', def: 3, min: 0, max: 60, step: 1, unit: 'client.unit.seconds' }
    ],
    sample: ['Reach|2.87'],
    size: [54, 13]
  }
]

/** Resin HUD's settings for all elements. Colours are "#AARRGGBB". */
export const HUD_GLOBAL = {
  enabled: true,
  hideWithDebug: true,
  textShadow: true,
  textColor: '#FFFFFFFF',
  labelColor: '#FF8CB8FF',
  backgroundColor: '#66000000'
}

export type TweakCategory = 'movement' | 'visual' | 'chat' | 'screenshots'

export interface Tweak {
  id: string
  name: Key
  desc: Key
  category: TweakCategory
  /** The switch's path, when the tweak has one (chat's parts each have their own). */
  enabledKey?: string
  enabledDef?: boolean
  /** Full paths. */
  options: Opt[]
}

export const TWEAKS: Tweak[] = [
  {
    id: 'zoom',
    name: 'client.tw.zoom',
    desc: 'client.tw.zoom.desc',
    category: 'visual',
    enabledKey: 'zoom.enabled',
    enabledDef: true,
    options: [
      { key: 'zoom.level', label: 'client.opt.zoomLevel', kind: 'number', def: 4, min: 1.5, max: 50, step: 0.5, unit: 'client.unit.times' },
      { key: 'zoom.scroll', label: 'client.opt.zoomScroll', kind: 'bool', def: true },
      { key: 'zoom.min', label: 'client.opt.zoomMin', kind: 'number', def: 1.5, min: 1, max: 50, step: 0.5, unit: 'client.unit.times' },
      { key: 'zoom.max', label: 'client.opt.zoomMax', kind: 'number', def: 50, min: 1.5, max: 1000, step: 0.5, unit: 'client.unit.times' },
      { key: 'zoom.smooth', label: 'client.opt.zoomSmooth', kind: 'bool', def: true },
      { key: 'zoom.smoothSpeed', label: 'client.opt.zoomSmoothSpeed', kind: 'number', def: 12, min: 0.5, max: 100, step: 0.5 },
      { key: 'zoom.lowerSensitivity', label: 'client.opt.zoomLowerSensitivity', kind: 'bool', def: true },
      { key: 'zoom.resetLevel', label: 'client.opt.zoomResetLevel', kind: 'bool', def: true }
    ]
  },
  { id: 'toggleSprint', name: 'client.tw.toggleSprint', desc: 'client.tw.toggleSprint.desc', category: 'movement', enabledKey: 'toggleSprint.enabled', enabledDef: true, options: [] },
  { id: 'toggleSneak', name: 'client.tw.toggleSneak', desc: 'client.tw.toggleSneak.desc', category: 'movement', enabledKey: 'toggleSneak.enabled', enabledDef: false, options: [] },
  { id: 'toggleHud', name: 'client.tw.toggleHud', desc: 'client.tw.toggleHud.desc', category: 'movement', enabledKey: 'toggleHud.enabled', enabledDef: true, options: [] },
  { id: 'fullbright', name: 'client.tw.fullbright', desc: 'client.tw.fullbright.desc', category: 'visual', enabledKey: 'fullbright.enabled', enabledDef: false, options: [] },
  {
    id: 'chat',
    name: 'client.tw.chat',
    desc: 'client.tw.chat.desc',
    category: 'chat',
    options: [
      { key: 'chat.timestamps', label: 'client.opt.chatTimestamps', kind: 'bool', def: true },
      { key: 'chat.timestampFormat', label: 'client.opt.chatTimestampFormat', kind: 'text', def: 'HH:mm', hint: 'client.opt.chatTimestampFormat.hint' },
      { key: 'chat.clickToCopy', label: 'client.opt.chatClickToCopy', kind: 'bool', def: true },
      { key: 'chat.stackRepeats', label: 'client.opt.chatStackRepeats', kind: 'bool', def: true },
      { key: 'chat.history', label: 'client.opt.chatHistory', kind: 'number', def: 1000, min: 100, max: 32768, step: 100, unit: 'client.unit.lines' }
    ]
  },
  {
    id: 'screenshotToast',
    name: 'client.tw.screenshotToast',
    desc: 'client.tw.screenshotToast.desc',
    category: 'screenshots',
    enabledKey: 'screenshotToast.enabled',
    enabledDef: true,
    options: [{ key: 'screenshotToast.seconds', label: 'client.opt.screenshotSeconds', kind: 'number', def: 8, min: 1, max: 120, step: 1, unit: 'client.unit.seconds' }]
  }
]

/** A value from the profile, or the default when it isn't set (or has the wrong type). */
export function valueOf<T extends ClientValue>(map: Record<string, ClientValue>, key: string, def: T): T {
  const v = map[key]
  return (typeof v === typeof def ? v : def) as T
}

/** The path of an element's own setting in resinhud.json. */
export const el = (id: string, key: string) => `elements.${id}.${key}`
