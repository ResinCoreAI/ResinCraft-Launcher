// The cape texture's layout (64×32, as Minecraft lays it out) and the cape designer's pure picture work: which part
// a pixel belongs to, mirroring the front onto the back, and fitting an imported picture to the layout. Plain RGBA
// arrays only (no canvas), so tools/capes-test.ts can test it in Node.

export const CAPE_W = 64
export const CAPE_H = 32

export type CapePart = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom' | 'elytra'
export interface Rect {
  part: CapePart
  x: number
  y: number
  w: number
  h: number
}

/**
 * The cape: a 10×16×1 box from (0, 0). The front (what other players see, behind you) is at (1, 1), the back (the
 * inside, against your back) at (12, 1); a one-pixel side on each edge, and a top and bottom row.
 */
export const CAPE_PARTS: Rect[] = [
  { part: 'top', x: 1, y: 0, w: 10, h: 1 },
  { part: 'bottom', x: 11, y: 0, w: 10, h: 1 },
  { part: 'right', x: 0, y: 1, w: 1, h: 16 },
  { part: 'front', x: 1, y: 1, w: 10, h: 16 },
  { part: 'left', x: 11, y: 1, w: 1, h: 16 },
  { part: 'back', x: 12, y: 1, w: 10, h: 16 }
]

/** The elytra's wing: a 10×20×2 box from (22, 0); both wings use it (one mirrored). */
export const ELYTRA_BOX = { x: 22, y: 0, w: 10, h: 20, d: 2 }
export const ELYTRA_PARTS: Rect[] = [
  { part: 'elytra', x: 24, y: 0, w: 20, h: 2 },
  { part: 'elytra', x: 22, y: 2, w: 2, h: 20 },
  { part: 'elytra', x: 24, y: 2, w: 10, h: 20 },
  { part: 'elytra', x: 34, y: 2, w: 2, h: 20 },
  { part: 'elytra', x: 36, y: 2, w: 10, h: 20 }
]
/** The elytra wing's two big faces (front, back), for imports. */
const ELYTRA_FRONT: Rect = { part: 'elytra', x: 24, y: 2, w: 10, h: 20 }
const ELYTRA_BACK: Rect = { part: 'elytra', x: 36, y: 2, w: 10, h: 20 }

export const partRect = (part: Exclude<CapePart, 'elytra'>): Rect => CAPE_PARTS.find((p) => p.part === part)!

export const inRect = (r: Rect, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h

/** The part a pixel belongs to (the elytra's only when it's shown); undefined for pixels the game never uses. */
export function partAt(x: number, y: number, elytra: boolean): Rect | undefined {
  return CAPE_PARTS.find((r) => inRect(r, x, y)) ?? (elytra ? ELYTRA_PARTS.find((r) => inRect(r, x, y)) : undefined)
}

/** RGBA pixels, row by row. */
export interface Pixels {
  w: number
  h: number
  data: Uint8ClampedArray
}

export const blank = (w = CAPE_W, h = CAPE_H): Pixels => ({ w, h, data: new Uint8ClampedArray(w * h * 4) })

function at(p: Pixels, x: number, y: number) {
  return (y * p.w + x) * 4
}

export function getPixel(p: Pixels, x: number, y: number): [number, number, number, number] {
  const i = at(p, x, y)
  return [p.data[i], p.data[i + 1], p.data[i + 2], p.data[i + 3]]
}

export function setPixel(p: Pixels, x: number, y: number, c: readonly number[]) {
  p.data.set(c.slice(0, 4), at(p, x, y))
}

/** Copies `from` onto `to` (the same size), flipped left to right: the back then looks like the front seen from
 *  behind it, as a real cloth would. */
export function mirrorInto(p: Pixels, from: Rect, to: Rect) {
  const copy = new Uint8ClampedArray(from.w * from.h * 4)
  for (let y = 0; y < from.h; y++) for (let x = 0; x < from.w; x++) copy.set(getPixel(p, from.x + x, from.y + y), (y * from.w + x) * 4)
  for (let y = 0; y < to.h; y++)
    for (let x = 0; x < to.w; x++) {
      const sx = from.w - 1 - Math.min(x, from.w - 1)
      const sy = Math.min(y, from.h - 1)
      setPixel(p, to.x + x, to.y + y, copy.subarray((sy * from.w + sx) * 4, (sy * from.w + sx) * 4 + 4) as unknown as number[])
    }
}

/** Front onto back (`front`) or back onto front (`back`), mirrored. */
export function mirrorCape(p: Pixels, source: 'front' | 'back') {
  const [from, to] = source === 'front' ? [partRect('front'), partRect('back')] : [partRect('back'), partRect('front')]
  mirrorInto(p, from, to)
}

/**
 * A picture resized to `w`×`h`: each new pixel is the average of the old ones it covers (colours weighed by how
 * opaque they are), so shrinking a photo keeps its look; growing repeats pixels (pixel art stays sharp).
 */
export function resize(src: Pixels, w: number, h: number): Pixels {
  const out = blank(w, h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * src.h) / h)
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * src.h) / h))
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * src.w) / w)
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * src.w) / w))
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      let n = 0
      for (let sy = y0; sy < y1; sy++)
        for (let sx = x0; sx < x1; sx++) {
          const i = at(src, sx, sy)
          const al = src.data[i + 3]
          r += src.data[i] * al
          g += src.data[i + 1] * al
          b += src.data[i + 2] * al
          a += al
          n++
        }
      setPixel(out, x, y, a ? [Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(a / n)] : [0, 0, 0, 0])
    }
  }
  return out
}

/** The middle of a picture with the shape `w`:`h`, as large as fits (the rest is cut off at both sides). */
export function coverCrop(src: Pixels, w: number, h: number): Pixels {
  let cw = src.w
  let ch = Math.round((src.w * h) / w)
  if (ch > src.h) {
    ch = src.h
    cw = Math.round((src.h * w) / h)
  }
  const ox = Math.floor((src.w - cw) / 2)
  const oy = Math.floor((src.h - ch) / 2)
  const out = blank(cw, ch)
  for (let y = 0; y < ch; y++) out.data.set(src.data.subarray(at(src, ox, oy + y), at(src, ox, oy + y) + cw * 4), y * cw * 4)
  return out
}

/** `src` drawn into `dst` at (x, y), every pixel replaced. */
function paste(dst: Pixels, src: Pixels, x: number, y: number) {
  for (let sy = 0; sy < src.h; sy++) for (let sx = 0; sx < src.w; sx++) setPixel(dst, x + sx, y + sy, getPixel(src, sx, sy))
}

/** Every see-through pixel laid over `bg` (capes have no holes in game). */
function flatten(p: Pixels, bg: readonly number[]) {
  for (let i = 0; i < p.data.length; i += 4) {
    const a = p.data[i + 3] / 255
    for (let c = 0; c < 3; c++) p.data[i + c] = Math.round(p.data[i + c] * a + bg[c] * (1 - a))
    p.data[i + 3] = 255
  }
}

/** What an imported picture is taken as. */
export type ImportKind = 'texture' | 'legacy' | 'optifine' | 'picture'

/**
 * - `texture`: already a cape file (2:1, like 64×32 or an HD 512×256): scaled to 64×32.
 * - `legacy`: an old 22×17 cape (or a multiple of it): scaled to 22×17, top left.
 * - `optifine`: a 46×22 cape with its elytra (or a multiple): scaled to 46×22, top left.
 * - `picture`: anything else (a logo, a photo): fitted onto the front and, mirrored, the back.
 */
export function importKind(w: number, h: number): ImportKind {
  if (w === h * 2) return 'texture'
  if (w * 17 === h * 22) return 'legacy'
  if (w * 22 === h * 46) return 'optifine'
  return 'picture'
}

/**
 * An imported picture as a 64×32 cape. A picture (not a cape file) fills the front, cropped to its shape, then the
 * back mirrored, the sides and edges with the front's own edge colours, and the elytra's wing the same way; see-through
 * parts are laid over `bg`.
 */
export function fitImport(src: Pixels, bg: readonly number[] = [32, 32, 36]): { kind: ImportKind; cape: Pixels } {
  const kind = importKind(src.w, src.h)
  const cape = blank()
  if (kind === 'texture') {
    paste(cape, resize(src, CAPE_W, CAPE_H), 0, 0)
    return { kind, cape }
  }
  if (kind === 'legacy' || kind === 'optifine') {
    const [w, h] = kind === 'legacy' ? [22, 17] : [46, 22]
    paste(cape, resize(src, w, h), 0, 0)
    return { kind, cape }
  }
  const fill = (face: Rect, back: Rect, edges: { side: Rect; col: number }[], top?: Rect, bottom?: Rect) => {
    const pic = resize(coverCrop(src, face.w, face.h), face.w, face.h)
    flatten(pic, bg)
    paste(cape, pic, face.x, face.y)
    mirrorInto(cape, face, back)
    for (const { side, col } of edges) for (let y = 0; y < side.h; y++) for (let x = 0; x < side.w; x++) setPixel(cape, side.x + x, side.y + y, getPixel(pic, col, Math.min(y, pic.h - 1)))
    if (top) for (let x = 0; x < top.w; x++) for (let y = 0; y < top.h; y++) setPixel(cape, top.x + x, top.y + y, getPixel(pic, x % pic.w, 0))
    if (bottom) for (let x = 0; x < bottom.w; x++) for (let y = 0; y < bottom.h; y++) setPixel(cape, bottom.x + x, bottom.y + y, getPixel(pic, x % pic.w, pic.h - 1))
  }
  fill(partRect('front'), partRect('back'), [
    { side: partRect('right'), col: 0 },
    { side: partRect('left'), col: 9 }
  ], partRect('top'), partRect('bottom'))
  fill(ELYTRA_FRONT, ELYTRA_BACK, [
    { side: { part: 'elytra', x: 22, y: 2, w: 2, h: 20 }, col: 0 },
    { side: { part: 'elytra', x: 34, y: 2, w: 2, h: 20 }, col: 9 }
  ], { part: 'elytra', x: 24, y: 0, w: 10, h: 2 }, { part: 'elytra', x: 34, y: 0, w: 10, h: 2 })
  return { kind, cape }
}

/** A starting cape: every part one colour, a slightly darker inside and edges. */
export function plainCape(rgb: readonly number[]): Pixels {
  const p = blank()
  const dark = rgb.map((c) => Math.round(c * 0.75))
  for (const r of [...CAPE_PARTS, ...ELYTRA_PARTS]) {
    const c = r.part === 'front' || r.part === 'elytra' ? rgb : dark
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) setPixel(p, r.x + x, r.y + y, [c[0], c[1], c[2], 255])
  }
  return p
}

/** Fills the touching pixels of one colour from (x, y), inside `r` only. False when nothing changed. */
export function floodFill(p: Pixels, r: Rect, x: number, y: number, c: readonly number[]): boolean {
  const want = getPixel(p, x, y)
  if (want.every((v, i) => v === (c[i] ?? 255))) return false
  const seen = new Uint8Array(r.w * r.h)
  const stack = [[x, y]]
  while (stack.length) {
    const [px, py] = stack.pop()!
    if (!inRect(r, px, py) || seen[(py - r.y) * r.w + (px - r.x)]) continue
    seen[(py - r.y) * r.w + (px - r.x)] = 1
    const here = getPixel(p, px, py)
    if (!here.every((v, i) => v === want[i])) continue
    setPixel(p, px, py, [c[0], c[1], c[2], c[3] ?? 255])
    stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1])
  }
  return true
}
