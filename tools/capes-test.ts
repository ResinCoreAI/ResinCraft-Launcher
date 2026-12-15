// Tests for the cape designer's layout and image import (src/renderer/src/capeLayout.ts): which part each pixel is,
// mirroring front and back, and how an imported picture is fitted. Run: npx tsx tools/capes-test.ts
import assert from 'node:assert/strict'
import {
  blank,
  CAPE_H,
  CAPE_PARTS,
  CAPE_W,
  coverCrop,
  ELYTRA_PARTS,
  fitImport,
  floodFill,
  getPixel,
  importKind,
  inRect,
  mirrorCape,
  partAt,
  partRect,
  plainCape,
  resize,
  setPixel,
  type Pixels
} from '../src/renderer/src/capeLayout'

let failed = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    console.log(`ok   ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL ${name}\n${(e as Error).message}\n`)
  }
}

/** A picture of `w`×`h` where each pixel's colour comes from `f`. */
function picture(w: number, h: number, f: (x: number, y: number) => number[]): Pixels {
  const p = blank(w, h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) setPixel(p, x, y, f(x, y))
  return p
}

test('the cape parts sit where Minecraft reads them and never overlap', () => {
  assert.deepEqual(partRect('front'), { part: 'front', x: 1, y: 1, w: 10, h: 16 })
  assert.deepEqual(partRect('back'), { part: 'back', x: 12, y: 1, w: 10, h: 16 })
  assert.deepEqual([partRect('right').x, partRect('left').x, partRect('top').y, partRect('bottom').x], [0, 11, 0, 11])
  const all = [...CAPE_PARTS, ...ELYTRA_PARTS]
  let used = 0
  for (let y = 0; y < CAPE_H; y++)
    for (let x = 0; x < CAPE_W; x++) {
      const hits = all.filter((r) => inRect(r, x, y)).length
      assert.ok(hits <= 1, `pixel ${x},${y} is in ${hits} parts`)
      used += hits
    }
  // The cape box (22×17 less its two empty corners) and the elytra wing (24×22 less its two empty corners).
  assert.equal(used, 22 * 17 - 2 + (24 * 22 - 2 * 2 * 2))
})

test('each pixel is named by its part, the elytra only when shown', () => {
  assert.equal(partAt(1, 1, false)?.part, 'front')
  assert.equal(partAt(10, 16, false)?.part, 'front')
  assert.equal(partAt(12, 1, false)?.part, 'back')
  assert.equal(partAt(21, 16, false)?.part, 'back')
  assert.equal(partAt(0, 5, false)?.part, 'right')
  assert.equal(partAt(11, 5, false)?.part, 'left')
  assert.equal(partAt(5, 0, false)?.part, 'top')
  assert.equal(partAt(15, 0, false)?.part, 'bottom')
  assert.equal(partAt(0, 0, false), undefined, 'the empty corner')
  assert.equal(partAt(30, 10, false), undefined)
  assert.equal(partAt(30, 10, true)?.part, 'elytra')
  assert.equal(partAt(60, 30, true), undefined)
})

test('mirroring copies the front onto the back flipped left to right', () => {
  const p = blank()
  const f = partRect('front')
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) setPixel(p, f.x + x, f.y + y, [x * 20, y * 10, 7, 255])
  mirrorCape(p, 'front')
  const b = partRect('back')
  assert.deepEqual(getPixel(p, b.x, b.y), [9 * 20, 0, 7, 255], "the back's left is the front's right")
  assert.deepEqual(getPixel(p, b.x + 9, b.y + 15), [0, 150, 7, 255])
  // And back onto front, which undoes nothing but gives the same front again.
  mirrorCape(p, 'back')
  assert.deepEqual(getPixel(p, f.x + 3, f.y + 4), [60, 40, 7, 255])
})

test('imports are sorted by shape', () => {
  assert.equal(importKind(64, 32), 'texture')
  assert.equal(importKind(512, 256), 'texture')
  assert.equal(importKind(22, 17), 'legacy')
  assert.equal(importKind(44, 34), 'legacy')
  assert.equal(importKind(46, 22), 'optifine')
  assert.equal(importKind(92, 44), 'optifine')
  assert.equal(importKind(300, 300), 'picture')
  assert.equal(importKind(1920, 1080), 'picture')
})

test('a cape file is scaled to 64×32 as it is; old capes go top left', () => {
  const hd = picture(128, 64, (x, y) => [x < 64 ? 255 : 0, y < 32 ? 255 : 0, 0, 255])
  const { kind, cape } = fitImport(hd)
  assert.equal(kind, 'texture')
  assert.equal(cape.w * cape.h, CAPE_W * CAPE_H)
  assert.deepEqual(getPixel(cape, 0, 0), [255, 255, 0, 255])
  assert.deepEqual(getPixel(cape, 63, 31), [0, 0, 0, 255])
  const old = fitImport(picture(22, 17, () => [10, 20, 30, 255]))
  assert.equal(old.kind, 'legacy')
  assert.deepEqual(getPixel(old.cape, 21, 16), [10, 20, 30, 255])
  assert.deepEqual(getPixel(old.cape, 22, 0), [0, 0, 0, 0], 'nothing past 22×17')
})

test('a picture fills the front, the back mirrored, and the edges', () => {
  // Left half red, right half blue, 210×100: cropped to the middle at the front's 10:16 shape.
  const pic = picture(210, 100, (x) => (x < 105 ? [255, 0, 0, 255] : [0, 0, 255, 255]))
  const { kind, cape } = fitImport(pic)
  assert.equal(kind, 'picture')
  const f = partRect('front')
  const b = partRect('back')
  assert.deepEqual(getPixel(cape, f.x, f.y + 8), [255, 0, 0, 255])
  assert.deepEqual(getPixel(cape, f.x + 9, f.y + 8), [0, 0, 255, 255])
  assert.deepEqual(getPixel(cape, b.x, b.y + 8), [0, 0, 255, 255], 'mirrored')
  assert.deepEqual(getPixel(cape, 0, 8), [255, 0, 0, 255], "the right side takes the front's edge")
  assert.deepEqual(getPixel(cape, 11, 8), [0, 0, 255, 255])
  assert.equal(getPixel(cape, 5, 0)[3], 255, 'the top row is filled')
  assert.equal(getPixel(cape, 30, 10)[3], 255, 'the elytra wing too')
  // Every pixel the game uses is opaque: see-through parts are laid over the background.
  const holes = fitImport(picture(40, 64, (x) => (x % 2 ? [255, 255, 255, 0] : [255, 255, 255, 255])), [0, 0, 0])
  for (const r of CAPE_PARTS) for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) assert.equal(getPixel(holes.cape, r.x + x, r.y + y)[3], 255)
})

test('resizing averages when shrinking and repeats when growing', () => {
  const checker = picture(4, 4, (x, y) => ((x + y) % 2 ? [255, 255, 255, 255] : [0, 0, 0, 255]))
  assert.deepEqual(getPixel(resize(checker, 2, 2), 0, 0), [128, 128, 128, 255])
  const two = picture(2, 1, (x) => (x ? [0, 255, 0, 255] : [255, 0, 0, 255]))
  const big = resize(two, 8, 4)
  assert.deepEqual(getPixel(big, 3, 3), [255, 0, 0, 255])
  assert.deepEqual(getPixel(big, 4, 0), [0, 255, 0, 255])
  // Fully see-through pixels don't darken the average.
  const half = picture(2, 1, (x) => (x ? [0, 0, 0, 0] : [200, 100, 50, 255]))
  assert.deepEqual(getPixel(resize(half, 1, 1), 0, 0), [200, 100, 50, 128])
})

test('cropping keeps the middle at the asked shape', () => {
  const wide = picture(100, 40, (x) => [x, 0, 0, 255])
  const c = coverCrop(wide, 10, 16)
  assert.deepEqual([c.w, c.h], [25, 40])
  assert.equal(getPixel(c, 0, 0)[0], 37)
  const tall = coverCrop(picture(10, 100, () => [1, 1, 1, 255]), 10, 16)
  assert.deepEqual([tall.w, tall.h], [10, 16])
})

test('fill stays inside its part', () => {
  const p = plainCape([100, 0, 0])
  assert.ok(floodFill(p, partRect('front'), 5, 5, [0, 200, 0, 255]))
  assert.deepEqual(getPixel(p, 1, 1), [0, 200, 0, 255])
  assert.deepEqual(getPixel(p, 10, 16), [0, 200, 0, 255])
  assert.notDeepEqual(getPixel(p, 12, 1), [0, 200, 0, 255], 'the back is untouched')
  assert.equal(floodFill(p, partRect('front'), 5, 5, [0, 200, 0, 255]), false, 'same colour: nothing changes')
})

if (failed) {
  console.log(`\n${failed} failed`)
  process.exit(1)
}
console.log('\nall passed')
