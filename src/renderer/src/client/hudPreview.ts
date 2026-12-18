// The HUD layout preview's drawing (pages/Client.tsx): the game's screen at 1920 × 1080 and GUI scale 4, a field
// under a day sky, the vanilla HUD (hotbar, hearts, hunger, armour, XP bar, crosshair) and Resin HUD's elements laid
// out the way the mod lays them out (resin-hud core/element/*.java: sizes, padding, line height, colours, text
// shadow), so a box here is the size the game draws it. Everything is pixel art drawn here in code (the font in
// pixelFont.ts, items and icons below); nothing comes from the game's own files.
import { glyph, textWidth } from './pixelFont'

/** The screen in GUI pixels. */
export const SW = 480
export const SH = 270

// ---------- drawing in GUI pixels ----------

/** "#AARRGGBB" or "#RRGGBB" as an ARGB number. */
export function argb(hex: string): number {
  const h = hex.replace('#', '')
  if (h.length === 6) return (0xff000000 | parseInt(h, 16)) >>> 0
  if (h.length === 8) return parseInt(h, 16) >>> 0
  return 0xffffffff
}

function css(c: number): string {
  return `rgba(${(c >>> 16) & 255},${(c >>> 8) & 255},${c & 255},${(((c >>> 24) & 255) / 255).toFixed(3)})`
}

/** Blends two ARGB colours channel by channel (Resin HUD's Keystrokes.mix). */
function mix(a: number, b: number, t: number): number {
  if (t <= 0) return a
  if (t >= 1) return b
  let r = 0
  for (let sh = 0; sh < 32; sh += 8) {
    const ca = (a >>> sh) & 255
    const cb = (b >>> sh) & 255
    r |= Math.round(ca + (cb - ca) * t) << sh
  }
  return r >>> 0
}

/**
 * The calls Resin HUD's elements draw with (its Canvas), on a 2D canvas: every edge lands on a whole device pixel,
 * so the pixel art stays sharp at any size.
 */
export class Px {
  private ox = 0
  private oy = 0
  private s = 1
  private stack: [number, number, number][] = []
  constructor(
    readonly ctx: CanvasRenderingContext2D,
    /** Device pixels per GUI pixel. */
    readonly f: number
  ) {}

  rect(x0: number, y0: number, x1: number, y1: number, style: string) {
    const f = this.f
    const X0 = Math.round((this.ox + x0 * this.s) * f)
    const Y0 = Math.round((this.oy + y0 * this.s) * f)
    const X1 = Math.round((this.ox + x1 * this.s) * f)
    const Y1 = Math.round((this.oy + y1 * this.s) * f)
    if (X1 <= X0 || Y1 <= Y0) return
    this.ctx.fillStyle = style
    this.ctx.fillRect(X0, Y0, X1 - X0, Y1 - Y0)
  }

  fill(x0: number, y0: number, x1: number, y1: number, c: number) {
    if (c >>> 24 !== 0) this.rect(x0, y0, x1, y1, css(c))
  }

  private glyphs(s: string, x: number, y: number, style: string) {
    let cx = x
    for (const ch of s) {
      const g = glyph(ch)
      for (const [gx, gy] of g.px) this.rect(cx + gx, y + gy, cx + gx + 1, y + gy + 1, style)
      cx += g.advance
    }
  }

  /** Text as the game draws it, its shadow one pixel down and right at a quarter of the brightness. */
  text(s: string, x: number, y: number, c: number, shadow: boolean) {
    if (!s) return
    if (shadow) this.glyphs(s, x + 1, y + 1, css(((((c & 0xfcfcfc) >>> 2) | (c & 0xff000000)) >>> 0) as number))
    this.glyphs(s, x, y, css(c))
  }

  width(s: string) {
    return textWidth(s)
  }

  sprite(sp: Sprite, x: number, y: number, scale = 1) {
    sp.rows.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx++) {
        const col = sp.pal[row[rx]]
        if (col) this.rect(x + rx * scale, y + ry * scale, x + (rx + 1) * scale, y + (ry + 1) * scale, col)
      }
    })
  }

  push(x: number, y: number, scale: number) {
    this.stack.push([this.ox, this.oy, this.s])
    this.ox += x * this.s
    this.oy += y * this.s
    this.s *= scale
  }

  pop() {
    const t = this.stack.pop()
    if (t) [this.ox, this.oy, this.s] = t
  }
}

// ---------- pixel art ----------

export interface Sprite {
  rows: string[]
  pal: Record<string, string>
}

/** Netherite: near-black with a dark plum sheen. */
const NETHERITE = { k: '#141215', d: '#2b262c', m: '#3f3841', l: '#574e5a', p: '#6a5574', h: '#8b7b93' }
const WOOD = { b: '#6b4a24', B: '#8f6433', w: '#b88a4e' }

const HELMET: Sprite = {
  pal: NETHERITE,
  rows: [
    '................',
    '................',
    '................',
    '....kkkkkkkk....',
    '...kmmllllmmk...',
    '..kmllhhhhllmk..',
    '..kmlhppppphmk..',
    '..kmlpmmmmplmk..',
    '..kmmkkkkkkmmk..',
    '..kmk......kmk..',
    '..kdk......kdk..',
    '..kkk......kkk..'
  ]
}
const CHESTPLATE: Sprite = {
  pal: NETHERITE,
  rows: [
    '................',
    '..kkk......kkk..',
    '.kmlmkkkkkkmlmk.',
    '.kmllmmmmmmllmk.',
    '.kmlhpllllphlmk.',
    '.kkmlpmllmplmkk.',
    '...kmlmhhmlmk...',
    '...kmlmppmlmk...',
    '...kmllmmllmk...',
    '...kmllllllmk...',
    '...kmmlllllmk...',
    '...kdmmmmmmdk...',
    '...kkkkkkkkkk...'
  ]
}
const LEGGINGS: Sprite = {
  pal: NETHERITE,
  rows: [
    '................',
    '................',
    '...kkkkkkkkkk...',
    '...kmllhhllmk...',
    '...kmlpmmplmk...',
    '...kmlmkkmlmk...',
    '...kmlk..klmk...',
    '...kmlk..klmk...',
    '...kplk..klpk...',
    '...kmlk..klmk...',
    '...kmlk..klmk...',
    '...kdmk..kmdk...',
    '...kkkk..kkkk...'
  ]
}
const BOOTS: Sprite = {
  pal: NETHERITE,
  rows: [
    '................',
    '................',
    '................',
    '................',
    '................',
    '...kkk....kkk...',
    '...kmk....kmk...',
    '...klk....klk...',
    '...kpk....kpk...',
    '..kmlk....klmk..',
    '.kmlhk....khlmk.',
    '.kmppk....kppmk.',
    '.kddkk....kkddk.',
    '.kkkk......kkkk.'
  ]
}
const SWORD: Sprite = {
  pal: NETHERITE,
  rows: [
    '................',
    '.............kk.',
    '............khlk',
    '...........khlk.',
    '..........khlk..',
    '.........khlk...',
    '........khlk....',
    '.......khlk.....',
    '..kk..khlk......',
    '..kpkkhlk.......',
    '...kpmlk........',
    '....kpmk........',
    '...kmkkpk.......',
    '..kmk..kpk......',
    '.kmk....kk......',
    '.kk.............'
  ]
}
const PICKAXE: Sprite = {
  pal: { ...NETHERITE, ...WOOD },
  rows: [
    '................',
    '....kkkkkk......',
    '...kmllhhlkk....',
    '....kkkkplmhk...',
    '.......kBplmk...',
    '......kBbkplk...',
    '.....kBbk.kpk...',
    '....kBbk..kmk...',
    '...kBbk....kk...',
    '..kBbk..........',
    '.kBbk...........',
    '.kbk............',
    '..k.............'
  ]
}
const BOW: Sprite = {
  pal: { ...WOOD, k: '#2a1c0c', s: '#e8e8e8' },
  rows: [
    '................',
    '.........kkkk...',
    '........kwBBbk..',
    '.......ks...kbk.',
    '......ks.....kbk',
    '.....ks......kbk',
    '....ks.......kBk',
    '...ks.......kBk.',
    '..ks.......kBk..',
    '.kks......kBk...',
    'kBkks....kBk....',
    'kbk.kskkBk......',
    '.kbk.kkBk.......',
    '..kbbBk.........',
    '...kkk..........'
  ]
}
const GOLDEN_APPLE: Sprite = {
  pal: { k: '#3a2a05', o: '#c88a00', y: '#f4c430', w: '#fff3a8', g: '#3f8a2a', b: '#5a3a14' },
  rows: [
    '................',
    '.......kk.......',
    '.......kbkkk....',
    '....kkkbkggk....',
    '...koyykkkk.....',
    '..koyywwyyyk....',
    '..koywwyyyyok...',
    '..koyyyyyyyok...',
    '..kooyyyyyook...',
    '..kooyyyyyook...',
    '...koooyyook....',
    '....kooooook....',
    '.....kk..kk.....'
  ]
}
const ENDER_PEARL: Sprite = {
  pal: { k: '#06201c', d: '#0b4a40', m: '#13705f', l: '#2fa58d', w: '#9fe8d6' },
  rows: [
    '................',
    '................',
    '................',
    '.....kkkkkk.....',
    '....kmmmllmk....',
    '...kmmmlwwlmk...',
    '...kdmmmlwlmk...',
    '...kddmmmmlmk...',
    '...kdddmmmmmk...',
    '...kdddddmmmk...',
    '....kddddddk....',
    '.....kkkkkk.....'
  ]
}
const PLANKS: Sprite = {
  pal: { k: '#3d2a12', d: '#7a5a30', m: '#9c7442', l: '#b38a52' },
  rows: [
    '................',
    '.kkkkkkkkkkkkkk.',
    '.kllmllllmlllmk.',
    '.kmmmmmmmmmmmmk.',
    '.kddddddddddddk.',
    '.klmlllmllllmlk.',
    '.kmmmmmmmmmmmmk.',
    '.kddddddddddddk.',
    '.kllllmlllmlllk.',
    '.kmmmmmmmmmmmmk.',
    '.kddddddddddddk.',
    '.klmllllmllmllk.',
    '.kmmmmmmmmmmmmk.',
    '.kddddddddddddk.',
    '.kkkkkkkkkkkkkk.'
  ]
}
const BREAD: Sprite = {
  pal: { k: '#4a2a0a', d: '#9a5a1c', m: '#c88334', l: '#e8b060' },
  rows: [
    '................',
    '................',
    '................',
    '................',
    '.......kkkkkk...',
    '.....kklmlmlkk..',
    '....klmldlmldmk.',
    '...klmmmmmmmmdk.',
    '..klmdlmldlmdk..',
    '.kmmmmmmmmmmdk..',
    '.kdmmmmmmmddk...',
    '..kddddddddk....',
    '...kkkkkkkk.....'
  ]
}
const ARROW: Sprite = {
  pal: { k: '#1c1c1c', g: '#8a8a8a', l: '#c8c8c8', b: '#6b4a24', w: '#f0f0f0' },
  rows: [
    '................',
    '..........kkk...',
    '.........klgk...',
    '..........kgk...',
    '.........kbk....',
    '........kbk.....',
    '.......kbk......',
    '......kbk.......',
    '.....kbk........',
    '..kkkbk.........',
    '.kwwbk..........',
    '.kwkk...........',
    '..kk............'
  ]
}
const TORCH: Sprite = {
  pal: { k: '#2a1c0c', y: '#ffd84a', o: '#ff9a1a', w: '#fff6c0', b: '#6b4a24', B: '#8f6433' },
  rows: [
    '................',
    '................',
    '.......kk.......',
    '......kwyk......',
    '......kyok......',
    '......koyk......',
    '.......kk.......',
    '......kBbk......',
    '......kBbk......',
    '......kBbk......',
    '......kBbk......',
    '......kBbk......',
    '......kBbk......',
    '.......kk.......'
  ]
}

export const ITEMS = { helmet: HELMET, chestplate: CHESTPLATE, leggings: LEGGINGS, boots: BOOTS, sword: SWORD, pickaxe: PICKAXE, bow: BOW, goldenApple: GOLDEN_APPLE, pearl: ENDER_PEARL, planks: PLANKS, bread: BREAD, arrow: ARROW, torch: TORCH }

const HEART: Sprite = {
  pal: { k: '#1a0505', r: '#d8141a', d: '#8f0a0a', w: '#ff9a9a' },
  rows: ['.kk...kk.', 'kwrk.krrk', 'kwrrkrrrk', 'krrrrrrdk', '.krrrrrk.', '..krrdk..', '...krk...', '....k....']
}
const FOOD: Sprite = {
  pal: { k: '#2a1405', m: '#b4652a', d: '#7a3a14', w: '#efe6d4' },
  rows: ['......kk.', '.....kwwk', '....kkwk.', '..kkmmk..', '.kmmmmk..', 'kmmmmdk..', 'kmmmdk...', '.kddk....', '..kk.....']
}
const ARMOR_ICON: Sprite = {
  pal: { k: '#1a1a1a', a: '#d8d8d8', s: '#a8a8a8' },
  rows: ['.kk...kk.', 'kaak.kaak', 'kaaakaaak', '.kaaaaak.', '.kaaaaak.', '.kaaaask.', '.ksaassk.', '.kkkkkkk.']
}
/** Potion timers' effect icons (8 × 8): Speed's chevrons, Night Vision's eye. */
export const EFFECT_ICONS: Record<string, Sprite> = {
  speed: {
    pal: { k: '#0e2a38', c: '#7cc7e6', w: '#d4f2ff' },
    rows: ['wk..wk..', 'cwk.cwk.', '.cwk.cwk', '..cwk.cw', '.cwk.cwk', 'cwk.cwk.', 'wk..wk..', '........']
  },
  nightVision: {
    pal: { k: '#0a0a3a', w: '#d6ddff', b: '#2f3fd8', p: '#0a0a3a' },
    rows: ['........', '..kkkk..', '.kwwwwk.', 'kwwbbwwk', 'kwbppbwk', '.kwbbwk.', '..kkkk..', '........']
  }
}

// ---------- Resin HUD's elements ----------

/** The HUD's own settings (HudConfig), as ARGB numbers. */
export interface HudLook {
  textColor: number
  labelColor: number
  backgroundColor: number
  textShadow: boolean
}

/** One element's settings, defaults already filled in: its options plus background and its anchor's side. */
export interface ElementLook {
  id: string
  opts: Record<string, boolean | number | string>
  background: boolean
  /** Pinned to the right edge: Resin HUD lines text up on the right (Ctx.alignRight). */
  right: boolean
}

export interface Drawn {
  w: number
  h: number
  draw(p: Px): void
}

const PAD = 3
const LINE = 10
const GREEN = 0xff55ff55
const YELLOW = 0xffffff55
const RED = 0xffff5555

interface Line {
  label?: string
  value: string
  color?: number
  icon?: Sprite
}

function fixed(v: number, d: number): string {
  return d <= 0 ? String(Math.floor(v)) : v.toFixed(d)
}

const two = (n: number) => String(n).padStart(2, '0')
function clock(h: number, m: number, s: number, twelve: boolean, secs: boolean): string {
  const hh = twelve ? String(h % 12 === 0 ? 12 : h % 12) : two(h)
  return `${hh}:${two(m)}${secs ? `:${two(s)}` : ''}${twelve ? (h < 12 ? ' AM' : ' PM') : ''}`
}

/** Some effect colours are too dark to read on the HUD box: lifted towards white (Potions.brighten). */
function brighten(rgb: number): number {
  let r = (rgb >> 16) & 255
  let g = (rgb >> 8) & 255
  let b = rgb & 255
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
  if (lum >= 140) return rgb & 0xffffff
  const t = ((140 - lum) / 140) * 0.75
  r += Math.round((255 - r) * t)
  g += Math.round((255 - g) * t)
  b += Math.round((255 - b) * t)
  return (r << 16) | (g << 8) | b
}

/** The sample lines each text element shows in the preview: the values the mod's own editor shows. */
function lines(e: ElementLook): Line[] | null {
  const o = e.opts
  switch (e.id) {
    case 'fps':
      return [{ label: 'FPS', value: '144' }]
    case 'cps':
      return [{ label: 'CPS', value: o.showRight ? '12 | 7' : '12' }]
    case 'ping':
      return [{ label: 'Ping', value: '42 ms', color: o.colored ? GREEN : 0 }]
    case 'coords': {
      const d = Number(o.decimals)
      const [x, y, z] = [128.5, 64, -301.2].map((v) => fixed(v, d))
      return o.layout === 'row' ? [{ label: 'XYZ', value: `${x} / ${y} / ${z}` }] : [{ label: 'X', value: x }, { label: 'Y', value: y }, { label: 'Z', value: z }]
    }
    case 'direction': {
      const name = 'North'
      let v = name
      if (o.showAxis) v += ' (-Z)'
      if (o.showAngle) v += ' -160.0'
      return [{ label: 'Facing', value: v }]
    }
    case 'potions':
      return [
        { value: 'Speed II 1:24', color: o.colored ? (0xff000000 | brighten(0x7cafc6)) >>> 0 : 0, icon: o.icons ? EFFECT_ICONS.speed : undefined },
        { value: 'Night Vision 6:02', color: o.colored ? (0xff000000 | brighten(0x1f1fa1)) >>> 0 : 0, icon: o.icons ? EFFECT_ICONS.nightVision : undefined }
      ]
    case 'combo':
      return [{ label: 'Combo', value: '4' }]
    case 'reach':
      return [{ label: 'Reach', value: fixed(2.87, Number(o.decimals)) }]
    case 'clock': {
      const now = new Date()
      return [{ label: 'Clock', value: clock(now.getHours(), now.getMinutes(), now.getSeconds(), o.format === '12h', !!o.showSeconds) }]
    }
    case 'gameTime': {
      const time = clock(13, 30, 0, o.format === '12h', false)
      return [{ label: 'Time', value: o.showDay ? `Day 12, ${time}` : time }]
    }
    case 'biome':
      return [{ label: 'Biome', value: 'Cherry Grove' }]
    case 'server':
      return [{ label: 'Server', value: 'play.example.net' }]
    case 'memory': {
      const v = o.style === 'percent' ? '41%' : o.style === 'used' ? '1.6 GB / 4.0 GB' : '41% 1.6 GB / 4.0 GB'
      return [{ label: 'Memory', value: v }]
    }
    case 'tps':
      return [{ label: 'TPS', value: '19.8', color: o.colored ? GREEN : 0 }]
    case 'light':
      return [{ label: 'Light', value: o.showSky ? '11 (sky 15)' : '11' }]
    case 'saturation':
      return o.showFood ? [{ label: 'Saturation', value: '7.2' }, { label: 'Food', value: '18 / 20' }] : [{ label: 'Saturation', value: '7.2' }]
    case 'session':
      return [{ label: 'Session', value: '42:17' }]
    case 'speed':
      return [{ label: 'Speed', value: `${fixed(5.61, Number(o.decimals))} b/s` }]
    default:
      return null
  }
}

/** A text element: "Label value" lines in a box (TextElement.measure and draw). */
function textElement(e: ElementLook, look: HudLook, ls: Line[]): Drawn {
  const showLabel = e.opts.showLabel !== false
  const labelOf = (l: Line) => (l.label && showLabel ? `${l.label} ` : '')
  // Effect icons sit before the text, 9 pixels and a gap.
  const iconW = (l: Line) => (l.icon ? 10 : 0)
  let w = 0
  for (const l of ls) w = Math.max(w, iconW(l) + textWidth(labelOf(l)) + textWidth(l.value))
  w += PAD * 2
  const h = ls.length * LINE - 2 + PAD * 2
  return {
    w,
    h,
    draw(p) {
      if (e.background) p.fill(0, 0, w, h, look.backgroundColor)
      ls.forEach((l, i) => {
        const label = labelOf(l)
        const lw = textWidth(label)
        const tw = iconW(l) + lw + textWidth(l.value)
        const x = e.right ? w - PAD - tw : PAD
        const y = PAD + i * LINE
        if (l.icon) p.sprite(l.icon, x, y - 1, 9 / 8)
        const tx = x + iconW(l)
        if (label) p.text(label, tx, y, look.labelColor, look.textShadow)
        p.text(l.value, tx + lw, y, l.color || look.textColor, look.textShadow)
      })
    }
  }
}

interface IconRow {
  sprite?: Sprite
  text: string
  color: number
}

/** Rows of an item and a number (Armor, the item counter, low durability): the icon on the pinned side. */
function iconRows(e: ElementLook, look: HudLook, rows: IconRow[]): Drawn | null {
  if (rows.length === 0) return null
  const ROW = 17
  const textW = Math.max(...rows.map((r) => textWidth(r.text)))
  const w = PAD * 2 + 16 + (textW > 0 ? 2 + textW : 0)
  const h = PAD * 2 + rows.length * ROW - 1
  return {
    w,
    h,
    draw(p) {
      if (e.background) p.fill(0, 0, w, h, look.backgroundColor)
      rows.forEach((r, i) => {
        const y = PAD + i * ROW
        const iconX = e.right ? w - PAD - 16 : PAD
        if (r.sprite) p.sprite(r.sprite, iconX, y)
        else p.fill(iconX + 2, y + 2, iconX + 14, y + 14, 0x55ffffff)
        if (!r.text) return
        const tx = e.right ? iconX - 2 - textWidth(r.text) : iconX + 18
        p.text(r.text, tx, y + 4, r.color || look.textColor, look.textShadow)
      })
    }
  }
}

/** Green when fine, yellow when half gone, red when about to break (Armor.wear). */
const wear = (f: number) => (f > 0.5 ? GREEN : f > 0.2 ? YELLOW : RED)

/** A full netherite set and a netherite sword, worn a little: what's left, and the most each can have. */
const WORN: [Sprite, number, number][] = [
  [HELMET, 363, 407],
  [CHESTPLATE, 528, 592],
  [LEGGINGS, 495, 555],
  [BOOTS, 429, 481],
  [SWORD, 1561, 2031]
]

function armor(e: ElementLook, look: HudLook): Drawn | null {
  const mode = e.opts.durability
  const items = e.opts.showHand ? WORN : WORN.slice(0, 4)
  return iconRows(
    e,
    look,
    items.map(([sprite, left, max]) => ({
      sprite,
      text: mode === 'none' ? '' : mode === 'percent' ? `${Math.round((100 * left) / max)}%` : String(left),
      color: wear(left / max)
    }))
  )
}

/** Keystrokes: the movement keys, the mouse buttons with their CPS and the space bar (Keystrokes.java). */
function keystrokes(e: ElementLook, look: HudLook): Drawn {
  const K = 22
  const GAP = 2
  const WIDTH = K * 3 + GAP * 2
  const SPACE_H = 11
  let h = K * 2 + GAP
  if (e.opts.showMouse) h += GAP + K
  if (e.opts.showSpace) h += GAP + SPACE_H
  // W and the left button held down, to show how a pressed key lights up.
  const held: Record<string, number> = { W: 1, LMB: 1 }
  const keyColor = (g: number) => mix(e.background ? look.backgroundColor : 0, 0xd0ffffff, g)
  const small = (p: Px, s: string, cx: number, y: number, c: number, shadow: boolean) => {
    p.push(cx, y, 0.5)
    p.text(s, -textWidth(s) / 2, 0, c, shadow)
    p.pop()
  }
  const key = (p: Px, label: string, x: number, y: number, w: number, kh: number, sub?: string) => {
    const g = held[label] ?? 0
    p.fill(x, y, x + w, y + kh, keyColor(g))
    const text = mix(look.textColor, 0xff111111, g)
    const shadow = look.textShadow && g < 0.5
    const lw = textWidth(label)
    if (!sub) {
      p.text(label, x + Math.floor((w - lw) / 2), y + Math.floor((kh - 8) / 2), text, shadow)
    } else {
      p.text(label, x + Math.floor((w - lw) / 2), y + 4, text, shadow)
      small(p, sub, x + w / 2, y + 14.5, text, shadow)
    }
  }
  return {
    w: WIDTH,
    h,
    draw(p) {
      key(p, 'W', K + GAP, 0, K, K)
      key(p, 'A', 0, K + GAP, K, K)
      key(p, 'S', K + GAP, K + GAP, K, K)
      key(p, 'D', (K + GAP) * 2, K + GAP, K, K)
      let y = (K + GAP) * 2
      if (e.opts.showMouse) {
        const mw = Math.floor((WIDTH - GAP) / 2)
        const cps = !!e.opts.showCps
        key(p, 'LMB', 0, y, mw, K, cps ? '12 CPS' : undefined)
        key(p, 'RMB', mw + GAP, y, WIDTH - mw - GAP, K, cps ? '7 CPS' : undefined)
        y += K + GAP
      }
      if (e.opts.showSpace) {
        p.fill(0, y, WIDTH, y + SPACE_H, keyColor(0))
        p.fill(WIDTH / 2 - 12, y + Math.floor(SPACE_H / 2), WIDTH / 2 + 12, y + Math.floor(SPACE_H / 2) + 1, look.textColor)
      }
    }
  }
}

/** An element's size and drawing as the game would show it, with the mod's editor's sample values. */
export function element(e: ElementLook, look: HudLook): Drawn | null {
  switch (e.id) {
    case 'keystrokes':
      return keystrokes(e, look)
    case 'armor':
      return armor(e, look)
    case 'items': {
      const rows: IconRow[] = []
      if (e.opts.showHeld) rows.push({ sprite: PLANKS, text: '192', color: 0 })
      if (e.opts.showArrows) rows.push({ sprite: ARROW, text: '128', color: 0 })
      return iconRows(e, look, rows)
    }
    case 'durabilityWarning':
      return iconRows(e, look, [{ sprite: BOOTS, text: '6%', color: RED }])
    default: {
      const ls = lines(e)
      return ls ? textElement(e, look, ls) : null
    }
  }
}

// ---------- the vanilla HUD ----------

/** A hotbar slot's item and count (the durability bar for a worn tool). */
const HOTBAR: ({ sprite: Sprite; count?: number; wear?: number } | null)[] = [
  { sprite: SWORD, wear: 1561 / 2031 },
  { sprite: PICKAXE, wear: 0.62 },
  { sprite: BOW, wear: 0.9 },
  { sprite: GOLDEN_APPLE, count: 8 },
  { sprite: ENDER_PEARL, count: 16 },
  { sprite: PLANKS, count: 64 },
  { sprite: BREAD, count: 32 },
  { sprite: ARROW, count: 64 },
  { sprite: TORCH, count: 48 }
]

/** Hue for how much is left, as item durability bars colour it: green, through yellow, to red. */
function wearBar(f: number): string {
  return `hsl(${Math.round(f * 120)}, 100%, 50%)`
}

function slot(p: Px, x: number, y: number) {
  p.rect(x, y, x + 20, y + 20, 'rgba(40, 40, 40, 0.62)')
  p.rect(x, y, x + 20, y + 1, 'rgba(10, 10, 10, 0.9)')
  p.rect(x, y, x + 1, y + 20, 'rgba(10, 10, 10, 0.9)')
  p.rect(x + 1, y + 19, x + 20, y + 20, 'rgba(150, 150, 150, 0.55)')
  p.rect(x + 19, y + 1, x + 20, y + 20, 'rgba(150, 150, 150, 0.55)')
}

/** A frame `t` pixels thick inside the rectangle. */
function ring(p: Px, x0: number, y0: number, x1: number, y1: number, t: number, color: string) {
  p.rect(x0, y0, x1, y0 + t, color)
  p.rect(x0, y1 - t, x1, y1, color)
  p.rect(x0, y0 + t, x0 + t, y1 - t, color)
  p.rect(x1 - t, y0 + t, x1, y1 - t, color)
}

/** The hotbar, hearts, hunger, armour bar, XP bar and crosshair, where the game puts them. */
export function vanillaHud(p: Px) {
  const cx = SW / 2
  const x0 = cx - 91
  const hy = SH - 22
  // Hotbar: nine slots in a frame, the chosen one in a thick light frame.
  p.rect(x0, hy, x0 + 182, hy + 22, 'rgba(0, 0, 0, 0.55)')
  p.rect(x0, hy, x0 + 182, hy + 1, 'rgba(120, 120, 120, 0.9)')
  p.rect(x0, hy + 21, x0 + 182, hy + 22, 'rgba(20, 20, 20, 0.9)')
  for (let i = 0; i < 9; i++) slot(p, x0 + 1 + i * 20, hy + 1)
  HOTBAR.forEach((it, i) => {
    if (!it) return
    const ix = x0 + 3 + i * 20
    const iy = hy + 3
    p.sprite(it.sprite, ix, iy)
    if (it.wear !== undefined && it.wear < 1) {
      p.rect(ix + 2, iy + 13, ix + 15, iy + 15, '#000')
      p.rect(ix + 2, iy + 13, ix + 2 + Math.round(13 * it.wear), iy + 14, wearBar(it.wear))
    }
    if (it.count && it.count > 1) {
      const s = String(it.count)
      p.text(s, ix + 19 - 2 - textWidth(s), iy + 9, 0xffffffff, true)
    }
  })
  const sel = 0
  const sx = x0 - 1 + sel * 20
  // A ring around the slot (it leaves the item inside alone): a dark edge, then two light pixels.
  ring(p, sx, hy - 1, sx + 24, hy + 23, 1, 'rgba(0, 0, 0, 0.85)')
  ring(p, sx + 1, hy, sx + 23, hy + 22, 2, '#e8e8e8')
  // XP bar with the level above it.
  const xy = SH - 29
  p.rect(x0, xy, x0 + 182, xy + 5, '#1d1d1d')
  p.rect(x0 + 1, xy + 1, x0 + 181, xy + 4, '#3a3a3a')
  p.rect(x0 + 1, xy + 1, x0 + 1 + Math.round(180 * 0.64), xy + 4, '#80ff20')
  p.rect(x0 + 1, xy + 1, x0 + 1 + Math.round(180 * 0.64), xy + 2, '#b8ff70')
  const lvl = '30'
  const lx = cx - textWidth(lvl) / 2
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) p.text(lvl, lx + dx, xy - 6 + dy, 0xff000000, false)
  p.text(lvl, lx, xy - 6, 0xff80ff20, false)
  // Hearts and armour on the left, hunger on the right, above the XP bar.
  for (let i = 0; i < 10; i++) {
    p.sprite(HEART, x0 + i * 8, SH - 39)
    p.sprite(ARMOR_ICON, x0 + i * 8, SH - 49)
    p.sprite(FOOD, cx + 91 - 9 - i * 8, SH - 39)
  }
  // Crosshair.
  p.rect(cx - 0.5, SH / 2 - 4.5, cx + 0.5, SH / 2 + 4.5, 'rgba(255, 255, 255, 0.9)')
  p.rect(cx - 4.5, SH / 2 - 0.5, cx + 4.5, SH / 2 + 0.5, 'rgba(255, 255, 255, 0.9)')
}

// ---------- the world behind it ----------

/** A small fixed hash, so the field and trees come out the same every time. */
function hash(...n: number[]): number {
  let h = 2166136261
  for (const v of n) {
    h ^= v | 0
    h = Math.imul(h, 16777619)
    h ^= h >>> 13
  }
  return (h >>> 0) / 4294967296
}

const blend = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t))

/**
 * The scene at 320 × 180: a grass field in perspective under a blue day sky, a square sun, blocky clouds and a line
 * of trees on the horizon, in the game's look. Drawn once and scaled up without smoothing.
 */
export function scene(): HTMLCanvasElement {
  const W = 320
  const H = 180
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  const img = g.createImageData(W, H)
  const horizon = 92
  const skyTop = [96, 140, 236]
  const skyLow = [176, 206, 255]
  const fog = [194, 214, 246]
  const put = (x: number, y: number, rgb: number[]) => {
    const i = (y * W + x) * 4
    img.data[i] = rgb[0]
    img.data[i + 1] = rgb[1]
    img.data[i + 2] = rgb[2]
    img.data[i + 3] = 255
  }
  // Sky, darker overhead.
  for (let y = 0; y <= horizon; y++) {
    const rgb = blend(skyTop, skyLow, Math.pow(y / horizon, 1.4))
    for (let x = 0; x < W; x++) put(x, y, rgb)
  }
  // Ground: each row of pixels looks further down at the field; 16 × 16 texels a block.
  const grass = [
    [89, 145, 50],
    [101, 160, 58],
    [80, 133, 44],
    [112, 170, 66],
    [94, 152, 54]
  ]
  for (let y = horizon + 1; y < H; y++) {
    const z = (1.62 * 150) / (y - horizon)
    for (let x = 0; x < W; x++) {
      const wx = ((x - W / 2) * z) / 150 + 0.37
      const wz = z + 3.2
      const bx = Math.floor(wx)
      const bz = Math.floor(wz)
      const u = Math.floor((wx - bx) * 16)
      const v = Math.floor((wz - bz) * 16)
      const n = hash(bx, bz, u >> 1, v >> 1)
      let rgb = grass[Math.floor(n * grass.length)]
      const flower = hash(bx, bz, 7)
      if (flower > 0.93 && u >= 6 && u <= 8 && v >= 6 && v <= 8) rgb = flower > 0.965 ? [220, 40, 40] : [240, 210, 40]
      if (u === 0 || v === 0) rgb = rgb.map((c) => c - 10)
      const shade = 1 - Math.min(0.18, z / 400)
      rgb = rgb.map((c) => c * shade)
      const f = Math.min(1, Math.max(0, (z - 10) / 70))
      put(x, y, blend(rgb, fog, f))
    }
  }
  g.putImageData(img, 0, 0)
  // Sun, a soft square glow around it.
  g.fillStyle = 'rgba(255, 250, 210, 0.35)'
  g.fillRect(250, 14, 24, 24)
  g.fillStyle = '#fff6c4'
  g.fillRect(254, 18, 16, 16)
  g.fillStyle = '#fffdf0'
  g.fillRect(257, 21, 10, 10)
  // Clouds: flat blocky slabs.
  g.fillStyle = 'rgba(255, 255, 255, 0.92)'
  for (const [x, y, w, h] of [
    [18, 26, 46, 6],
    [30, 22, 22, 4],
    [118, 38, 34, 5],
    [196, 18, 40, 6],
    [206, 14, 18, 4],
    [292, 44, 28, 4]
  ])
    g.fillRect(x, y, w, h)
  // Hills and a line of trees along the horizon, faded by distance.
  for (let x = 0; x < W; x++) {
    const hill = Math.round(4 + 3 * Math.sin(x / 23) + 2 * Math.sin(x / 9 + 1.3))
    g.fillStyle = 'rgb(126, 170, 110)'
    g.fillRect(x, horizon - hill, 1, hill + 1)
  }
  for (let x = 4; x < W; x += 9 + Math.floor(hash(x) * 14)) {
    const size = 5 + Math.floor(hash(x, 1) * 4)
    const base = horizon - 4 - Math.round(3 * Math.sin(x / 23))
    g.fillStyle = 'rgb(104, 92, 70)'
    g.fillRect(x + Math.floor(size / 2), base - 3, 1, 4)
    g.fillStyle = hash(x, 2) > 0.5 ? 'rgb(72, 120, 62)' : 'rgb(82, 132, 70)'
    g.fillRect(x, base - 3 - size, size, size)
    g.fillStyle = 'rgba(160, 196, 150, 0.35)'
    g.fillRect(x, base - 3 - size, size, size)
  }
  return c
}
