// The cape designer (Accounts → Manage → Cape → New cape): the 64×32 cape texture drawn large, each part marked, and
// the player wearing it in 3D beside it, updated with every stroke. Pencil, eraser, fill and colour picker as in the
// skin editor, plus mirroring the front onto the back, importing a picture, undo/redo and zoom. The layout and the
// picture work are in ../capeLayout.ts. three.js comes with skinview3d, so this file loads only when it opens.
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { ArrowLeft, Eraser, FlipHorizontal2, ImageUp, Loader2, PaintBucket, Paintbrush, Pipette, Redo2, RotateCcw, Save, Shirt, Undo2, ZoomIn, ZoomOut } from 'lucide-react'
import { SkinViewer } from 'skinview3d'
import type { SkinVariant } from '@shared/types'
import { t, type Key } from '../i18n'
import { CAPE_H, CAPE_PARTS, CAPE_W, ELYTRA_PARTS, fitImport, floodFill, mirrorCape, partAt, plainCape, type CapePart, type ImportKind, type Pixels, type Rect } from '../capeLayout'
import { ConfirmModal, Switch } from './ui'
import { blankSkin } from './SkinPreview'
import type { Tool } from './SkinEditor'
import '../capes.css'

const PALETTE = ['#000000', '#3b3b44', '#7a7a85', '#c4c4cc', '#ffffff', '#7f1d1d', '#e11d48', '#f97316', '#facc15', '#22c55e', '#065f46', '#06b6d4', '#3b82f6', '#1e3a8a', '#8b5cf6', '#4c1d95']
const ZOOMS = [6, 8, 10, 12, 16]
const HISTORY = 80
/** Each part's outline colour on the texture, and its dot in the legend. */
const PART_COLOR: Record<CapePart, string> = {
  front: '#b26bff',
  back: '#38bdf8',
  left: '#f59e0b',
  right: '#f59e0b',
  top: '#34d399',
  bottom: '#34d399',
  elytra: '#f472b6'
}
const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`
const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))

/** A picture (data: or https: URL) as RGBA pixels; very large ones are first drawn smaller, which is all a 64×32 cape needs. */
export function loadPixels(url: string, max = 1024): Promise<Pixels> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onerror = () => reject(new Error('image'))
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
      const w = Math.max(1, Math.round(img.naturalWidth * k))
      const h = Math.max(1, Math.round(img.naturalHeight * k))
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const g = c.getContext('2d')!
      g.imageSmoothingEnabled = k < 1
      g.drawImage(img, 0, 0, w, h)
      resolve({ w, h, data: g.getImageData(0, 0, w, h).data })
    }
    img.src = url
  })
}

export interface CapeDesignerProps {
  /** A picture to start from (a cape to copy, or a file the player picked); none starts with a plain cape. */
  source?: string
  /** The player's skin for the 3D figure. */
  skinUrl?: string
  variant: SkinVariant
  defaultName: string
  /** Saves (uploads) the cape; resolves true when it worked, which closes the designer. */
  onSave: (name: string, png: string, wear: boolean) => Promise<boolean>
  onClose: () => void
}

export default function CapeDesigner({ source, skinUrl, variant, defaultName, onSave, onClose }: CapeDesignerProps) {
  const doc = useRef<HTMLCanvasElement>(undefined)
  const flat = useRef<HTMLCanvasElement>(null)
  const canvas3d = useRef<HTMLCanvasElement>(null)
  const viewer = useRef<SkinViewer>(undefined)
  const undo = useRef<ImageData[]>([])
  const redo = useRef<ImageData[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const [tool, setTool] = useState<Tool>('pencil')
  const [color, setColor] = useState('#b26bff')
  const [zoom, setZoom] = useState(8)
  const [labels, setLabels] = useState(true)
  const [elytra, setElytra] = useState(false)
  const [hover, setHover] = useState<{ part?: Rect; x: number; y: number }>()
  const [name, setName] = useState(defaultName)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string>()
  const [dirty, setDirty] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [, setTick] = useState(0)

  if (!doc.current && typeof document !== 'undefined') {
    const c = document.createElement('canvas')
    c.width = CAPE_W
    c.height = CAPE_H
    doc.current = c
  }
  const ctx = () => doc.current!.getContext('2d', { willReadFrequently: true })!
  const pixels = (): Pixels => ({ w: CAPE_W, h: CAPE_H, data: ctx().getImageData(0, 0, CAPE_W, CAPE_H).data })
  const put = (p: Pixels) => ctx().putImageData(new ImageData(new Uint8ClampedArray(p.data), CAPE_W, CAPE_H), 0, 0)
  const parts = elytra ? [...CAPE_PARTS, ...ELYTRA_PARTS] : CAPE_PARTS

  // ---------- Drawing the flat texture ----------
  const drawFlat = useCallback(() => {
    const c = flat.current
    if (!c || !doc.current) return
    const g = c.getContext('2d')!
    const S = zoom
    g.imageSmoothingEnabled = false
    g.fillStyle = '#0d0d10'
    g.fillRect(0, 0, c.width, c.height)
    // A checker under the parts the game uses (and dims the elytra's when it's off).
    for (const r of [...CAPE_PARTS, ...ELYTRA_PARTS])
      for (let y = 0; y < r.h; y++)
        for (let x = 0; x < r.w; x++) {
          g.fillStyle = (r.x + x + r.y + y) % 2 ? '#26262e' : '#1e1e25'
          g.fillRect((r.x + x) * S, (r.y + y) * S, S, S)
        }
    g.drawImage(doc.current, 0, 0, CAPE_W * S, CAPE_H * S)
    if (!elytra) {
      g.fillStyle = 'rgba(10,10,14,0.6)'
      for (const r of ELYTRA_PARTS) g.fillRect(r.x * S, r.y * S, r.w * S, r.h * S)
    }
    g.strokeStyle = 'rgba(255,255,255,0.05)'
    g.lineWidth = 1
    g.beginPath()
    for (let i = 1; i < CAPE_W; i++) {
      g.moveTo(i * S + 0.5, 0)
      g.lineTo(i * S + 0.5, CAPE_H * S)
    }
    for (let i = 1; i < CAPE_H; i++) {
      g.moveTo(0, i * S + 0.5)
      g.lineTo(CAPE_W * S, i * S + 0.5)
    }
    g.stroke()
    // Each part's outline, in its legend colour.
    g.lineWidth = 2
    for (const r of parts) {
      g.strokeStyle = PART_COLOR[r.part]
      g.globalAlpha = 0.75
      g.strokeRect(r.x * S + 1, r.y * S + 1, r.w * S - 2, r.h * S - 2)
    }
    g.globalAlpha = 1
    g.lineWidth = 1
    if (hover) {
      if (hover.part) {
        g.strokeStyle = '#ffffff'
        g.strokeRect(hover.part.x * S + 0.5, hover.part.y * S + 0.5, hover.part.w * S - 1, hover.part.h * S - 1)
      }
      g.strokeStyle = '#ffffff'
      g.strokeRect(hover.x * S + 0.5, hover.y * S + 0.5, S - 1, S - 1)
    }
  }, [zoom, elytra, hover, parts])

  // ---------- The 3D figure ----------
  const sync3d = useCallback(() => {
    const v = viewer.current
    if (!v || !doc.current) return
    v.loadCape(doc.current, { backEquipment: elytra ? 'elytra' : 'cape' })
  }, [elytra])

  const redraw = useCallback(() => {
    drawFlat()
    sync3d()
  }, [drawFlat, sync3d])

  useEffect(() => {
    if (!canvas3d.current) return
    const v = new SkinViewer({ canvas: canvas3d.current, width: 260, height: 340 })
    v.zoom = 0.85
    v.fov = 40
    v.autoRotate = false
    v.controls.enablePan = false
    v.controls.enableZoom = true
    // From behind and a little to the side: the cape is what's being made.
    v.playerObject.rotation.y = Math.PI * 0.82
    viewer.current = v
    return () => {
      const el = v.renderer.domElement
      v.dispose()
      setTimeout(() => !el.isConnected && v.renderer.forceContextLoss(), 0)
      viewer.current = undefined
    }
  }, [])
  useEffect(() => {
    const v = viewer.current
    if (!v) return
    // Without a skin (Minecraft's default), a plain figure, so the cape isn't shown on nobody.
    const url = skinUrl ?? blankSkin()
    if (url) void v.loadSkin(url, { model: variant === 'slim' ? 'slim' : 'default' }).catch(() => v.loadSkin(null))
    else v.loadSkin(null)
  }, [skinUrl, variant])

  // The starting picture.
  useEffect(() => {
    let live = true
    const start = async () => {
      let p = plainCape(rgb('#5b3fa0'))
      if (source) {
        try {
          p = fitImport(await loadPixels(source)).cape
        } catch {
          setNote(t('capes.fileOpenFailed'))
        }
      }
      if (!live) return
      put(p)
      undo.current = []
      redo.current = []
      setTick((n) => n + 1)
      redraw()
    }
    void start()
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source])

  useEffect(redraw, [redraw])

  // ---------- Painting ----------
  const remember = () => {
    undo.current.push(ctx().getImageData(0, 0, CAPE_W, CAPE_H))
    if (undo.current.length > HISTORY) undo.current.shift()
    redo.current = []
  }
  const changed = () => {
    setDirty(true)
    setTick((n) => n + 1)
    redraw()
  }
  /** A whole-picture change (mirror, import, start over), as one undo step. */
  const change = (f: (p: Pixels) => void) => {
    remember()
    const p = pixels()
    f(p)
    put(p)
    changed()
  }

  const apply = (x: number, y: number, using: Tool): boolean => {
    const r = partAt(x, y, true)
    if (!r) return false
    const g = ctx()
    if (using === 'picker') {
      const [cr, cg, cb, a] = g.getImageData(x, y, 1, 1).data
      if (a) setColor(hex(cr, cg, cb))
      setTool('pencil')
      return false
    }
    if (using === 'eraser') {
      g.clearRect(x, y, 1, 1)
      return true
    }
    if (using === 'fill') {
      const p = pixels()
      if (!floodFill(p, r, x, y, [...rgb(color), 255])) return false
      put(p)
      return true
    }
    g.fillStyle = color
    g.clearRect(x, y, 1, 1)
    g.fillRect(x, y, 1, 1)
    return true
  }

  const stroke = useRef<{ x: number; y: number; changed: boolean; tool: Tool } | null>(null)
  const begin = (x: number, y: number, using: Tool) => {
    if (using !== 'picker') remember()
    const did = apply(x, y, using)
    stroke.current = { x, y, changed: did, tool: using }
    if (did) redraw()
  }
  const extend = (x: number, y: number) => {
    const s = stroke.current
    if (!s || s.tool === 'fill' || s.tool === 'picker' || (x === s.x && y === s.y)) return
    let [x0, y0] = [s.x, s.y]
    const dx = Math.abs(x - x0)
    const dy = -Math.abs(y - y0)
    const sx = x0 < x ? 1 : -1
    const sy = y0 < y ? 1 : -1
    let err = dx + dy
    for (;;) {
      if (apply(x0, y0, s.tool)) s.changed = true
      if (x0 === x && y0 === y) break
      const e2 = 2 * err
      if (e2 >= dy) {
        err += dy
        x0 += sx
      }
      if (e2 <= dx) {
        err += dx
        y0 += sy
      }
    }
    s.x = x
    s.y = y
    redraw()
  }
  const end = () => {
    const s = stroke.current
    stroke.current = null
    if (!s) return
    if (s.changed) changed()
    else if (s.tool !== 'picker') undo.current.pop()
  }
  const step = (from: typeof undo, to: typeof undo) => {
    const img = from.current.pop()
    if (!img) return
    to.current.push(ctx().getImageData(0, 0, CAPE_W, CAPE_H))
    ctx().putImageData(img, 0, 0)
    changed()
  }
  const doUndo = () => step(undo, redo)
  const doRedo = () => step(redo, undo)
  const toolFor = (e: ReactPointerEvent): Tool => (e.altKey || e.button === 2 ? 'picker' : tool)
  const flatPixel = (e: ReactPointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    return {
      x: Math.min(CAPE_W - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * CAPE_W))),
      y: Math.min(CAPE_H - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * CAPE_H)))
    }
  }

  const importFile = async (file: File) => {
    if (file.type && !file.type.startsWith('image/')) return setNote(t('capes.fileType'))
    const url = URL.createObjectURL(file)
    try {
      const { kind, cape } = fitImport(await loadPixels(url))
      change((p) => p.data.set(cape.data))
      if (kind !== 'texture' && kind !== 'optifine') setElytra(kind === 'picture' ? elytra : false)
      setNote(t(`capes.designer.imported.${kind satisfies ImportKind}` as Key))
    } catch {
      setNote(t('capes.fileOpenFailed'))
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  // Keys: B pencil, E eraser, G fill, I pick, M mirror, Ctrl+Z / Ctrl+Y, + and − zoom.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable]')) return
      const k = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault()
        return e.shiftKey ? doRedo() : doUndo()
      }
      if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault()
        return doRedo()
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (k === '+' || k === '=') return setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + 1)])
      if (k === '-') return setZoom((z) => ZOOMS[Math.max(0, ZOOMS.indexOf(z) - 1)])
      if (k === 'm') return change((p) => mirrorCape(p, 'front'))
      const next: Tool | undefined = k === 'b' ? 'pencil' : k === 'e' ? 'eraser' : k === 'g' ? 'fill' : k === 'i' ? 'picker' : undefined
      if (next) setTool(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const save = async (wear: boolean) => {
    setBusy(true)
    const ok = await onSave(name.trim() || defaultName, doc.current!.toDataURL('image/png'), wear)
    setBusy(false)
    if (ok) setDirty(false)
  }

  const TOOLS: { id: Tool; icon: ReactNode; label: Key; key: string }[] = [
    { id: 'pencil', icon: <Paintbrush />, label: 'skinEditor.tool.pencil', key: 'B' },
    { id: 'eraser', icon: <Eraser />, label: 'skinEditor.tool.eraser', key: 'E' },
    { id: 'fill', icon: <PaintBucket />, label: 'skinEditor.tool.fill', key: 'G' },
    { id: 'picker', icon: <Pipette />, label: 'skinEditor.tool.picker', key: 'I' }
  ]
  const partName = (r: Rect) => t(`capes.designer.part.${r.part}` as Key)
  const where = !hover
    ? t('capes.designer.whereNone')
    : hover.part
      ? t('capes.designer.where', { part: partName(hover.part), x: hover.x, y: hover.y })
      : t('capes.designer.unused', { x: hover.x, y: hover.y })
  // The big parts get their names written over them.
  const LABELS: { part: CapePart; x: number; y: number; w: number; h: number }[] = [
    { part: 'front', x: 1, y: 1, w: 10, h: 16 },
    { part: 'back', x: 12, y: 1, w: 10, h: 16 },
    ...(elytra ? [{ part: 'elytra' as const, x: 24, y: 2, w: 10, h: 20 }] : [])
  ]
  const legend: CapePart[] = ['front', 'back', 'left', 'top', ...(elytra ? (['elytra'] as const) : [])]

  return (
    <div className="cd" onContextMenu={(e) => e.preventDefault()}>
      <div className="cd-head">
        <button className="btn ghost sm" onClick={() => (dirty ? setLeaving(true) : onClose())}>
          <ArrowLeft /> {t('capes.designer.back')}
        </button>
        <b className="grow">{t('capes.designer.title')}</b>
        <label className="cd-name">
          <span className="hint">{t('capes.name')}</span>
          <input className="input sm" value={name} maxLength={32} onChange={(e) => setName(e.target.value)} />
        </label>
        <button className="btn sm" disabled={busy} onClick={() => void save(false)}>
          {busy ? <Loader2 className="spin" /> : <Save />} {t('capes.designer.save')}
        </button>
        <button className="btn sm primary" disabled={busy} onClick={() => void save(true)}>
          <Shirt /> {t('capes.designer.saveAndWear')}
        </button>
      </div>

      <div className="cd-body">
        <div className="se-rail" role="toolbar" aria-label={t('skinEditor.tools')}>
          {TOOLS.map((x) => (
            <button key={x.id} className={`se-tool ${tool === x.id ? 'on' : ''}`} aria-pressed={tool === x.id} title={`${t(x.label)} (${x.key})`} aria-label={t(x.label)} onClick={() => setTool(x.id)}>
              {x.icon}
            </button>
          ))}
          <span className="se-rail-gap" />
          <button className="se-tool" title={`${t('skinEditor.undo')} (Ctrl+Z)`} aria-label={t('skinEditor.undo')} disabled={!undo.current.length} onClick={doUndo}>
            <Undo2 />
          </button>
          <button className="se-tool" title={`${t('skinEditor.redo')} (Ctrl+Y)`} aria-label={t('skinEditor.redo')} disabled={!redo.current.length} onClick={doRedo}>
            <Redo2 />
          </button>
          <span className="se-rail-gap" />
          <button className="se-tool" title={`${t('capes.designer.zoomIn')} (+)`} aria-label={t('capes.designer.zoomIn')} disabled={zoom === ZOOMS[ZOOMS.length - 1]} onClick={() => setZoom(ZOOMS[ZOOMS.indexOf(zoom) + 1])}>
            <ZoomIn />
          </button>
          <button className="se-tool" title={`${t('capes.designer.zoomOut')} (−)`} aria-label={t('capes.designer.zoomOut')} disabled={zoom === ZOOMS[0]} onClick={() => setZoom(ZOOMS[ZOOMS.indexOf(zoom) - 1])}>
            <ZoomOut />
          </button>
        </div>

        <div className="cd-views">
          <div className="se-view cd-flat-view">
            <div className="cd-flat-scroll">
              <div className="cd-flat-wrap" style={{ width: CAPE_W * zoom, height: CAPE_H * zoom }}>
                <canvas
                  ref={flat}
                  className="se-flat cd-flat"
                  width={CAPE_W * zoom}
                  height={CAPE_H * zoom}
                  role="img"
                  aria-label={t('capes.designer.flatLabel')}
                  onPointerDown={(e) => {
                    const p = flatPixel(e)
                    e.currentTarget.setPointerCapture(e.pointerId)
                    begin(p.x, p.y, toolFor(e))
                  }}
                  onPointerMove={(e) => {
                    const p = flatPixel(e)
                    setHover({ part: partAt(p.x, p.y, elytra), x: p.x, y: p.y })
                    if (stroke.current) extend(p.x, p.y)
                  }}
                  onPointerUp={end}
                  onPointerCancel={end}
                  onPointerLeave={() => setHover(undefined)}
                />
                {labels &&
                  LABELS.map((l) => (
                    <span
                      key={l.part}
                      className="cd-label"
                      style={{ left: l.x * zoom, top: l.y * zoom, width: l.w * zoom, height: l.h * zoom, borderColor: PART_COLOR[l.part], color: PART_COLOR[l.part] }}
                      aria-hidden
                    >
                      {t(`capes.designer.short.${l.part as 'front' | 'back' | 'elytra'}`)}
                    </span>
                  ))}
              </div>
            </div>
            <span className="se-caption">{t('capes.designer.flat')}</span>
          </div>
          <div className="se-view">
            <div className="se-3d cd-3d">
              <canvas ref={canvas3d} role="img" aria-label={t('capes.designer.figureLabel')} />
            </div>
            <span className="se-caption">{t('capes.designer.figure')}</span>
          </div>
        </div>
      </div>

      <div className="se-where hint" aria-live="polite">
        {where}
      </div>

      <div className="cd-legend">
        {legend.map((p) => (
          <span key={p} className="cd-legend-item">
            <i style={{ background: PART_COLOR[p] }} />
            {p === 'left' ? `${t('capes.designer.part.left')} / ${t('capes.designer.part.right')}` : p === 'top' ? `${t('capes.designer.part.top')} / ${t('capes.designer.part.bottom')}` : t(`capes.designer.part.${p}`)}
          </span>
        ))}
        <span className="grow" />
        <label className="se-toggle">
          <span>{t('capes.designer.labels')}</span>
          <Switch on={labels} onChange={setLabels} label={t('capes.designer.labels')} />
        </label>
        <label className="se-toggle">
          <span>{t('capes.elytra')}</span>
          <Switch on={elytra} onChange={setElytra} label={t('capes.elytra')} />
        </label>
      </div>

      <div className="se-bar se-colors">
        <label className="se-color" title={t('skinEditor.color')}>
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label={t('skinEditor.color')} />
          <span className="mono">{color.toUpperCase()}</span>
        </label>
        <div className="se-swatches" role="listbox" aria-label={t('skinEditor.palette')}>
          {PALETTE.map((c) => (
            <button
              key={c}
              role="option"
              aria-selected={c === color}
              className={`se-swatch ${c === color ? 'on' : ''}`}
              style={{ background: c }}
              title={c.toUpperCase()}
              onClick={() => {
                setColor(c)
                if (tool === 'eraser' || tool === 'picker') setTool('pencil')
              }}
            />
          ))}
        </div>
      </div>

      <div className="se-bar cd-actions">
        <button className="btn sm" title={`${t('capes.designer.mirrorHint')} (M)`} onClick={() => change((p) => mirrorCape(p, 'front'))}>
          <FlipHorizontal2 /> {t('capes.designer.mirrorToBack')}
        </button>
        <button className="btn sm" title={t('capes.designer.mirrorHint')} onClick={() => change((p) => mirrorCape(p, 'back'))}>
          <FlipHorizontal2 /> {t('capes.designer.mirrorToFront')}
        </button>
        <button className="btn sm" title={t('capes.uploadHint')} onClick={() => fileInput.current?.click()}>
          <ImageUp /> {t('capes.designer.import')}
        </button>
        <button className="btn sm" title={t('capes.designer.clearHint')} onClick={() => change((p) => p.data.set(plainCape(rgb(color)).data))}>
          <RotateCcw /> {t('capes.designer.clear')}
        </button>
        <span className="grow" />
        {note && <span className="hint">{note}</span>}
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void importFile(f)
          }}
        />
      </div>

      {leaving && (
        <ConfirmModal
          title={t('capes.designer.leaveTitle')}
          body={t('capes.designer.leaveBody')}
          confirm={t('capes.designer.leave')}
          onConfirm={onClose}
          onClose={() => setLeaving(false)}
        />
      )}
    </div>
  )
}
