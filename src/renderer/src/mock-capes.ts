// Preview stand-in for custom capes (src-tauri/src/player/capes.rs and the relay's capes.rs): the Microsoft account
// and the Resin Account each have capes, SteveMines and Alex have some too, and one of Alex's has been reported, so
// the Admin page's Capes screen has something to show. `?capes=blocked` blocks uploads; `?capes=none` starts empty.
import type { CapesApi, CapesMine, CustomCape } from '@shared/capes'
import { CAPE_H, CAPE_W, mirrorCape, partRect, plainCape, setPixel, type Pixels } from './capeLayout'

interface Cape {
  id: string
  owner: string
  ownerName: string
  name: string
  hash: string
  url: string
  createdAt: number
  bytes: number
}
interface Report {
  at: number
  by: string
  byName: string
  game: string
  hash: string
  reason: string
}

const now = () => Math.floor(Date.now() / 1000)
const wait = <T>(v: T, ms = 220) => new Promise<T>((r) => setTimeout(() => r(v), ms))
const OWNERS: Record<string, { uuid: string; name: string }> = {
  a1: { uuid: '069a79f444e94726a5befca90e38aaf5', name: 'Puirkle' },
  a4: { uuid: '1f0c3a2b9d4e8a11b2c30123456789ab', name: 'Sprout_R' }
}
const STEVE = '1f2e3d4c5b6a49788796a5b4c3d2e1f0'
const ALEX = '2a3b4c5d6e7f40818293a4b5c6d7e8f9'
const mode = () => new URLSearchParams(location.search).get('capes')

let capes: Cape[] | undefined
const wearing = new Map<string, { cape: string | null; elytra: boolean }>()
const hidden = new Map<string, { note: string; by: string; at: number }>()
const blocked = new Map<string, { name: string; reason: string; by: string; at: number }>()
let reports: Report[] = []
let seq = 0

/** A made-up cape: a colour, with stripes (or a diamond) on the front, mirrored onto the inside. */
function art(rgb: [number, number, number], accent: [number, number, number], kind: 'stripes' | 'diamond' | 'band'): string {
  const p: Pixels = plainCape(rgb)
  const f = partRect('front')
  for (let y = 0; y < f.h; y++)
    for (let x = 0; x < f.w; x++) {
      const on = kind === 'stripes' ? (x + y) % 4 < 2 : kind === 'diamond' ? Math.abs(x - 4.5) + Math.abs(y - 7.5) < 4 : y > 10 && y < 13
      if (on) setPixel(p, f.x + x, f.y + y, [...accent, 255])
    }
  mirrorCape(p, 'front')
  const c = document.createElement('canvas')
  c.width = CAPE_W
  c.height = CAPE_H
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.data), CAPE_W, CAPE_H), 0, 0)
  return c.toDataURL('image/png')
}

/** A stand-in for the SHA-1 of the picture: the same picture gets the same one. */
function hashOf(url: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < url.length; i++) {
    h1 = Math.imul(h1 ^ url.charCodeAt(i), 16777619) >>> 0
    h2 = Math.imul(h2 + url.charCodeAt(i), 2246822519) >>> 0
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).repeat(3).slice(0, 40)
}
const newId = () => (Date.now().toString(16) + (seq++).toString(16)).padStart(16, '0').slice(-16)

function all(): Cape[] {
  if (capes) return capes
  const t = now()
  const make = (owner: string, ownerName: string, name: string, url: string, ago: number): Cape => ({ id: newId(), owner, ownerName, name, hash: hashOf(url), url, createdAt: t - ago, bytes: Math.round(url.length * 0.75) })
  const empty = mode() === 'none'
  capes = [
    ...(empty
      ? []
      : [
          make(OWNERS.a1.uuid, 'Puirkle', 'Resin purple', art([91, 63, 160], [178, 107, 255], 'stripes'), 86400 * 3),
          make(OWNERS.a1.uuid, 'Puirkle', 'Night sky', art([20, 24, 48], [250, 204, 21], 'diamond'), 86400),
          make(OWNERS.a4.uuid, 'Sprout_R', 'Leafy', art([34, 120, 60], [190, 242, 100], 'band'), 3600 * 5)
        ]),
    make(STEVE, 'SteveMines', 'Redstone', art([127, 29, 29], [239, 68, 68], 'stripes'), 3600 * 9),
    make(ALEX, 'Alex', 'LOUD', art([250, 204, 21], [225, 29, 72], 'diamond'), 3600 * 2)
  ]
  if (!empty) wearing.set(OWNERS.a1.uuid, { cape: capes[0].id, elytra: true })
  wearing.set(ALEX, { cape: capes[capes.length - 1].id, elytra: false })
  reports = [
    { at: t - 1800, by: STEVE, byName: 'SteveMines', game: ALEX, hash: capes[capes.length - 1].hash, reason: 'Flashing colours, hard to look at' },
    { at: t - 600, by: OWNERS.a1.uuid, byName: 'Puirkle', game: ALEX, hash: capes[capes.length - 1].hash, reason: 'Rude words on the inside' }
  ]
  if (mode() === 'blocked') blocked.set(OWNERS.a1.uuid, { name: 'Puirkle', reason: 'Testing', by: 'Admin', at: t - 60 })
  return capes
}

function mine(owner: string): CapesMine {
  const list: CustomCape[] = all()
    .filter((c) => c.owner === owner)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((c) => ({ id: c.id, name: c.name, hash: c.hash, createdAt: c.createdAt, width: 64, height: 32, hidden: hidden.has(c.hash), url: c.url }))
  const w = wearing.get(owner) ?? { cape: null, elytra: true }
  return { capes: list, wearing: w.cape, elytra: w.elytra, max: 200, blocked: blocked.has(owner), maxBytes: 256 * 1024 }
}

function ownerOf(accountId: string) {
  const o = OWNERS[accountId]
  if (!o) throw new Error('Custom capes need a Microsoft account or a Resin Account.')
  return o
}

export function mockCapes(): CapesApi {
  return {
    mine: async (accountId) => wait(mine(ownerOf(accountId).uuid)),
    upload: async (accountId, name, png) => {
      const o = ownerOf(accountId)
      if (blocked.has(o.uuid)) throw new Error("The relay refused: you can't upload capes")
      if (!png.startsWith('data:image/png')) throw new Error('The relay refused: a cape must be a PNG')
      const hash = hashOf(png)
      if (hidden.has(hash)) throw new Error('The relay refused: this picture was taken down')
      const had = all().find((c) => c.owner === o.uuid && c.hash === hash)
      if (had) return wait({ id: had.id, hash, existing: true })
      const c: Cape = { id: newId(), owner: o.uuid, ownerName: o.name, name: name.trim().slice(0, 32) || 'Cape', hash, url: png, createdAt: now(), bytes: Math.round(png.length * 0.75) }
      capes = [c, ...all()]
      return wait({ id: c.id, hash }, 500)
    },
    rename: async (accountId, id, name) => {
      const o = ownerOf(accountId)
      capes = all().map((c) => (c.id === id && c.owner === o.uuid ? { ...c, name: name.trim().slice(0, 32) } : c))
      return wait({ ok: true })
    },
    delete: async (accountId, id) => {
      const o = ownerOf(accountId)
      capes = all().filter((c) => !(c.id === id && c.owner === o.uuid))
      const w = wearing.get(o.uuid)
      if (w?.cape === id) wearing.set(o.uuid, { ...w, cape: null })
      return wait({ ok: true })
    },
    wear: async (accountId, id, elytra) => {
      const o = ownerOf(accountId)
      const w = wearing.get(o.uuid) ?? { cape: null, elytra: true }
      if (id && !all().some((c) => c.id === id && c.owner === o.uuid)) throw new Error("The relay refused: that cape isn't yours")
      wearing.set(o.uuid, { cape: id, elytra: elytra ?? w.elytra })
      return wait(mine(o.uuid))
    },
    report: async (accountId, what) => {
      const o = ownerOf(accountId)
      const target = (what.name ?? what.uuid ?? '').toLowerCase().replace(/-/g, '')
      const worn = all().find((c) => (c.ownerName.toLowerCase() === target || c.owner === target) && wearing.get(c.owner)?.cape === c.id)
      const hash = what.hash ?? worn?.hash
      if (!hash) throw new Error("The relay refused: there's no such cape (the player may have taken it off)")
      reports = [...reports.filter((r) => !(r.by === o.uuid && r.hash === hash)), { at: now(), by: o.uuid, byName: o.name, game: worn?.owner ?? '', hash, reason: what.reason }]
      return wait({ ok: true, hash })
    }
  }
}

const dashed = (u: string) => (u.length === 32 ? `${u.slice(0, 8)}-${u.slice(8, 12)}-${u.slice(12, 16)}-${u.slice(16, 20)}-${u.slice(20)}` : u)

/** Admin → Capes (/api/capes-admin…), as the relay answers it. */
export function mockCapesAdmin(method: string, path: string, b: Record<string, unknown>): unknown {
  const [p, qs] = path.split('?')
  const q = new URLSearchParams(qs ?? '')
  const list = all()
  if (method === 'GET' && p === '/api/capes-admin/png') {
    const c = list.find((x) => x.hash === q.get('hash'))
    if (!c) throw new Error('The relay refused: no such picture')
    return { hash: c.hash, png: c.url }
  }
  if (method === 'POST' && p === '/api/capes-admin/hide') {
    const hash = String(b.hash)
    if (b.hidden) {
      hidden.set(hash, { note: String(b.note ?? ''), by: 'Admin', at: now() })
      reports = reports.filter((r) => r.hash !== hash)
    } else hidden.delete(hash)
    return { ok: true }
  }
  if (method === 'POST' && p === '/api/capes-admin/block') {
    let uuid = String(b.uuid ?? '').replace(/-/g, '').toLowerCase()
    if (!uuid && b.name) uuid = list.find((c) => c.ownerName.toLowerCase() === String(b.name).toLowerCase())?.owner ?? ''
    if (!/^[0-9a-f]{32}$/.test(uuid)) throw new Error('The relay refused: uuid (the player’s account) or name (of a player who has capes)')
    const name = list.find((c) => c.owner === uuid)?.ownerName ?? String(b.name ?? '')
    if (b.blocked === false) blocked.delete(uuid)
    else blocked.set(uuid, { name, reason: String(b.reason ?? ''), by: 'Admin', at: now() })
    return { ok: true, uuid: dashed(uuid), blocked: b.blocked !== false }
  }
  if (method === 'POST' && p === '/api/capes-admin/reports/dismiss') {
    reports = reports.filter((r) => r.hash !== b.hash)
    return { ok: true }
  }
  const filter = q.get('filter') ?? 'recent'
  const search = (q.get('q') ?? '').toLowerCase()
  const open = (hash: string) => reports.filter((r) => r.hash === hash)
  const worn = (id: string) => [...wearing.values()].filter((w) => w.cape === id).length
  const shown = list
    .filter((c) => (filter === 'reported' ? open(c.hash).length > 0 : filter === 'hidden' ? hidden.has(c.hash) : true))
    .filter((c) => !search || c.name.toLowerCase().includes(search) || c.ownerName.toLowerCase().includes(search) || c.owner.includes(search.replace(/-/g, '')) || c.hash.startsWith(search))
    .sort((a, b) => b.createdAt - a.createdAt)
  const hashes = [...new Set(reports.map((r) => r.hash))]
  return {
    capes: shown.map((c) => ({
      id: c.id,
      owner: dashed(c.owner),
      ownerName: c.ownerName,
      name: c.name,
      hash: c.hash,
      width: 64,
      height: 32,
      bytes: c.bytes,
      createdAt: c.createdAt,
      hidden: hidden.has(c.hash),
      worn: worn(c.id),
      reports: open(c.hash).length,
      ownerBlocked: blocked.has(c.owner)
    })),
    reports: hashes.map((hash) => {
      const rs = open(hash).sort((x, y) => y.at - x.at)
      return {
        hash,
        count: rs.length,
        lastAt: rs[0]?.at ?? 0,
        recent: rs.slice(0, 5).map((r) => ({ at: r.at, by: dashed(r.by), byName: r.byName, game: dashed(r.game), reason: r.reason })),
        capes: list.filter((c) => c.hash === hash).map((c) => ({ id: c.id, owner: dashed(c.owner), ownerName: c.ownerName, name: c.name })),
        hidden: hidden.has(hash)
      }
    }),
    blocked: [...blocked.entries()].map(([uuid, x]) => ({ uuid: dashed(uuid), ...x })),
    hidden: [...hidden.entries()].map(([hash, x]) => ({ hash, ...x })),
    totals: {
      capes: list.length,
      players: new Set(list.map((c) => c.owner)).size,
      worn: [...wearing.values()].filter((w) => w.cape).length,
      reported: hashes.length,
      hidden: hidden.size,
      blocked: blocked.size,
      bytes: list.reduce((n, c) => n + c.bytes, 0)
    },
    limits: { perPlayer: 200, pngKb: 256, uploadsPerHour: 30 }
  }
}
