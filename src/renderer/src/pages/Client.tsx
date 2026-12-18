// The Client page: ResinCraft Client, our own client mods set up once for every game (src-tauri/src/client). The
// switch at the top puts Resin HUD and Resin Tweaks into every Fabric, Quilt, Forge and NeoForge game when it starts
// (an instance can opt out in its Settings). Below it:
// - Modules: a card per HUD element and tweak, each with its switch and a drawer of its settings (client/modules.ts).
// - HUD layout: the game's screen at 16:9 as the game draws it (client/hudPreview.ts: a pixel-art field, the vanilla
//   hotbar, hearts, hunger, XP bar and crosshair, and each element laid out as Resin HUD lays it out, in a pixel
//   font), where elements are dragged into place and snap to Resin HUD's nine anchors, resized by their corner, with
//   each one's size, background and label, and the HUD's colours.
// Changes are saved for every game and reach games already running within a second; what the player changes in game
// (Right Shift in Resin HUD) comes back here when the game closes.
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { Gauge, LayoutTemplate, Move, RotateCcw, Search, SlidersHorizontal } from 'lucide-react'
import type { ClientProfile, ClientValue } from '@shared/types'
import { api } from '../api'
import { t, type Key } from '../i18n'
import { useStore } from '../store'
import { Segmented, Switch } from '../components/ui'
import { ANCHORS, ANCHOR_AT, HUD_ELEMENTS, HUD_GLOBAL, MAX_SCALE, MIN_SCALE, TWEAKS, el, valueOf, type Anchor, type HudElement, type Opt, type TweakCategory } from '../client/modules'
import { Px, SH, SW, argb, element, scene, vanillaHud, type Drawn, type HudLook } from '../client/hudPreview'
import '../client.css'

type Part = 'hud' | 'tweaks'
type Patch = Record<string, ClientValue | null>

/** The profile, changed here at once and sent a moment later (several quick changes go as one). */
function useClient() {
  const { toast } = useStore()
  const [p, setP] = useState<ClientProfile>()
  const pending = useRef<{ hud: Patch; tweaks: Patch }>({ hud: {}, tweaks: {} })
  const timer = useRef<number | undefined>(undefined)
  const load = useCallback(() => void api.client.get().then(setP, (e) => toast((e as Error).message, 'error')), [toast])
  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    const patch = pending.current
    if (!Object.keys(patch.hud).length && !Object.keys(patch.tweaks).length) return
    pending.current = { hud: {}, tweaks: {} }
    api.client.set(patch).catch((e) => toast((e as Error).message, 'error'))
  }, [toast])
  useEffect(() => {
    load()
    const off = api.on.listChanged((what) => what === 'client' && load())
    return () => {
      off()
      flush()
    }
  }, [load, flush])
  const change = useCallback(
    (part: Part, values: Patch) => {
      setP((cur) => {
        if (!cur) return cur
        const next = { ...cur[part] }
        for (const [k, v] of Object.entries(values)) {
          if (v === null) delete next[k]
          else next[k] = v
        }
        return { ...cur, [part]: next }
      })
      Object.assign(pending.current[part], values)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(flush, 300)
    },
    [flush]
  )
  const setEnabled = (on: boolean) => {
    setP((cur) => (cur ? { ...cur, enabled: on } : cur))
    api.client.set({ enabled: on }).then(
      () => toast(t(on ? 'client.turnedOn' : 'client.turnedOff'), 'success'),
      (e) => toast((e as Error).message, 'error')
    )
  }
  return { p, change, setEnabled }
}

export default function Client() {
  const { p, change, setEnabled } = useClient()
  const [view, setView] = useState<'modules' | 'layout'>('modules')
  if (!p) return <div className="page client-page" />
  return (
    <div className={`page client-page ${p.enabled ? '' : 'client-off'}`}>
      <div className="page-head">
        <div>
          <h1>{t('client.title')}</h1>
          <p>{t('client.subtitle')}</p>
        </div>
      </div>
      <div className={`client-master ${p.enabled ? 'on' : ''}`}>
        <span className="client-master-ico">
          <Gauge />
        </span>
        <div className="grow">
          <b>{t('client.master')}</b>
          <span>{t(p.enabled ? 'client.master.on' : 'client.master.off')}</span>
        </div>
        <Switch on={p.enabled} onChange={setEnabled} label={t('client.master')} />
      </div>
      <div className="client-views">
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'modules', label: <><SlidersHorizontal size={15} /> {t('client.view.modules')}</> },
            { value: 'layout', label: <><LayoutTemplate size={15} /> {t('client.view.layout')}</> }
          ]}
        />
        <span className="hint">{t('client.liveHint')}</span>
      </div>
      <div className="client-body">{view === 'modules' ? <Modules p={p} change={change} onLayout={() => setView('layout')} /> : <Layout p={p} change={change} />}</div>
    </div>
  )
}

// ---------- Modules ----------

type Cat = 'all' | 'hud' | TweakCategory
const CATS: { value: Cat; label: Key }[] = [
  { value: 'all', label: 'client.cat.all' },
  { value: 'hud', label: 'client.cat.hud' },
  { value: 'movement', label: 'client.cat.movement' },
  { value: 'visual', label: 'client.cat.visual' },
  { value: 'chat', label: 'client.cat.chat' },
  { value: 'screenshots', label: 'client.cat.screenshots' }
]

/** A module card's data, the same for HUD elements and tweaks. */
interface Card {
  id: string
  part: Part
  name: Key
  desc: Key
  cat: Exclude<Cat, 'all'>
  enabledKey?: string
  enabledDef?: boolean
  options: Opt[]
  note?: Key
}

const CARDS: Card[] = [
  ...HUD_ELEMENTS.map(
    (e): Card => ({
      id: e.id,
      part: 'hud',
      name: e.name,
      desc: e.desc,
      cat: 'hud',
      enabledKey: el(e.id, 'enabled'),
      enabledDef: e.on,
      options: [...e.options.map((o) => ({ ...o, key: el(e.id, o.key) })), { key: el(e.id, 'background'), label: 'client.opt.background', kind: 'bool', def: true }],
      note: e.note
    })
  ),
  ...TWEAKS.map((w): Card => ({ id: w.id, part: 'tweaks', name: w.name, desc: w.desc, cat: w.category, enabledKey: w.enabledKey, enabledDef: w.enabledDef, options: w.options, note: w.note }))
]

function Modules({ p, change, onLayout }: { p: ClientProfile; change: (part: Part, v: Patch) => void; onLayout: () => void }) {
  const [cat, setCat] = useState<Cat>('all')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string>()
  const q = query.trim().toLowerCase()
  const shown = CARDS.filter((c) => (cat === 'all' || c.cat === cat) && (!q || t(c.name).toLowerCase().includes(q) || t(c.desc).toLowerCase().includes(q)))
  return (
    <>
      <div className="toolbar client-bar">
        <div className="search">
          <Search />
          <input className="input" placeholder={t('client.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="client-cats" role="tablist">
          {CATS.map((c) => (
            <button key={c.value} role="tab" aria-selected={cat === c.value} className={`chip ${cat === c.value ? 'on' : ''}`} onClick={() => setCat(c.value)}>
              {t(c.label)}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 && <p className="hint">{t('client.none')}</p>}
      <div className="client-grid">
        {shown.map((c) => {
          const map = p[c.part]
          const on = c.enabledKey ? valueOf(map, c.enabledKey, c.enabledDef ?? true) : true
          const set = (key: string, v: ClientValue | null) => change(c.part, { [key]: v })
          const isOpen = open === `${c.part}:${c.id}`
          const changed = [c.enabledKey, ...c.options.map((o) => o.key)].some((k) => k && k in map)
          return (
            <div key={`${c.part}:${c.id}`} className={`client-card ${on ? 'on' : ''} ${isOpen ? 'open' : ''}`}>
              <div className="client-card-head">
                <div className="grow">
                  <b>{t(c.name)}</b>
                  <span className="client-card-cat">{t(CATS.find((x) => x.value === c.cat)!.label)}</span>
                </div>
                {c.enabledKey && <Switch on={on} onChange={(v) => set(c.enabledKey!, v)} label={t(c.name)} />}
              </div>
              <p className="client-card-desc">{t(c.desc)}</p>
              {c.note && <p className="client-card-note">{t(c.note)}</p>}
              <div className="client-card-foot">
                {c.options.length > 0 && (
                  <button className="btn sm ghost" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? undefined : `${c.part}:${c.id}`)}>
                    <SlidersHorizontal /> {t('client.settings')}
                  </button>
                )}
                {c.part === 'hud' && (
                  <button className="btn sm ghost" onClick={onLayout}>
                    <Move /> {t('client.place')}
                  </button>
                )}
              </div>
              {isOpen && (
                <div className="client-drawer">
                  {c.options.map((o) => (
                    <OptRow key={o.key} opt={o} value={map[o.key]} onChange={(v) => set(o.key, v)} />
                  ))}
                  {changed && (
                    <button
                      className="btn sm ghost client-reset"
                      onClick={() => change(c.part, Object.fromEntries([c.enabledKey, ...c.options.map((o) => o.key)].filter(Boolean).map((k) => [k!, null])))}
                    >
                      <RotateCcw /> {t('client.reset')}
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}

/** One setting: a switch, a slider with its number, a choice or a text field. */
function OptRow({ opt, value, onChange }: { opt: Opt; value: ClientValue | undefined; onChange: (v: ClientValue) => void }) {
  const [text, setText] = useState<string>()
  if (opt.kind === 'bool') {
    const v = typeof value === 'boolean' ? value : opt.def
    return (
      <label className="client-opt">
        <span className="grow">{t(opt.label)}</span>
        <Switch on={v} onChange={onChange} label={t(opt.label)} />
      </label>
    )
  }
  if (opt.kind === 'choice') {
    const v = typeof value === 'string' ? value : opt.def
    return (
      <div className="client-opt">
        <span className="grow">{t(opt.label)}</span>
        <Segmented value={v} onChange={onChange} options={opt.choices.map((c) => ({ value: c.value, label: t(c.label) }))} />
      </div>
    )
  }
  if (opt.kind === 'text') {
    const v = typeof value === 'string' ? value : opt.def
    return (
      <div className="client-opt col">
        <span>{t(opt.label)}</span>
        <input
          className="input"
          value={text ?? v}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            if (text !== undefined && text.trim()) onChange(text.trim())
            setText(undefined)
          }}
        />
        {opt.hint && <span className="hint">{t(opt.hint)}</span>}
      </div>
    )
  }
  const v = typeof value === 'number' ? value : opt.def
  const clamp = (n: number) => Math.min(opt.max, Math.max(opt.min, Math.round(n / opt.step) * opt.step))
  return (
    <div className="client-opt col">
      <span className="row">
        <span className="grow">{t(opt.label)}</span>
        <input
          className="input client-num"
          type="number"
          min={opt.min}
          max={opt.max}
          step={opt.step}
          value={text ?? String(v)}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            const n = Number(text)
            if (text !== undefined && text.trim() !== '' && Number.isFinite(n)) onChange(clamp(n))
            setText(undefined)
          }}
          aria-label={t(opt.label)}
        />
        {opt.unit && <span className="faint">{t(opt.unit)}</span>}
      </span>
      <input type="range" min={opt.min} max={Math.min(opt.max, opt.min + opt.step * 400)} step={opt.step} value={v} onChange={(e) => onChange(clamp(Number(e.target.value)))} aria-label={t(opt.label)} />
    </div>
  )
}

// ---------- HUD layout ----------

/** The HUD's colours and shadow as the preview draws them. */
function hudLook(hud: Record<string, ClientValue>): HudLook {
  const g = <T extends ClientValue>(key: keyof typeof HUD_GLOBAL) => valueOf(hud, key, HUD_GLOBAL[key] as T)
  return { textColor: argb(g<string>('textColor')), labelColor: argb(g<string>('labelColor')), backgroundColor: argb(g<string>('backgroundColor')), textShadow: g<boolean>('textShadow') }
}

interface Placed {
  e: HudElement
  on: boolean
  anchor: Anchor
  x: number
  y: number
  scale: number
  background: boolean
  /** The element as the game draws it, unscaled; null when it would show nothing. */
  art: Drawn | null
  /** Where it is drawn: left, top, width, height in GUI pixels (kept on screen, as Resin HUD does). */
  rect: [number, number, number, number]
}

function place(hud: Record<string, ClientValue>, e: HudElement, look: HudLook): Placed {
  const anchor = valueOf(hud, el(e.id, 'anchor'), e.anchor as string) as Anchor
  const a = ANCHOR_AT[anchor] ? anchor : e.anchor
  const x = valueOf(hud, el(e.id, 'x'), e.x)
  const y = valueOf(hud, el(e.id, 'y'), e.y)
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, valueOf(hud, el(e.id, 'scale'), 1)))
  const background = valueOf(hud, el(e.id, 'background'), true)
  const opts: Record<string, boolean | number | string> = {}
  for (const o of e.options) opts[o.key] = valueOf(hud, el(e.id, o.key), o.def)
  const [fx, fy] = ANCHOR_AT[a]
  const art = element({ id: e.id, opts, background, right: fx === 1 }, look)
  const w = (art?.w ?? 40) * scale
  const h = (art?.h ?? 14) * scale
  // Resin HUD's Hud.place: from the anchor, then kept on screen, on whole pixels.
  const left = Math.round(Math.max(0, Math.min(SW - w, fx * (SW - w) + x)))
  const top = Math.round(Math.max(0, Math.min(SH - h, fy * (SH - h) + y)))
  return { e, on: valueOf(hud, el(e.id, 'enabled'), e.on), anchor: a, x, y, scale, background, art, rect: [left, top, w, h] }
}

/** Where a dropped element belongs: the anchor of the third of the screen its middle is in, and the offset from it. */
function settle(left: number, top: number, w: number, h: number): { anchor: Anchor; x: number; y: number } {
  const third = (v: number, size: number) => (v < size / 3 ? 0 : v < (size * 2) / 3 ? 0.5 : 1)
  const fx = third(left + w / 2, SW)
  const fy = third(top + h / 2, SH)
  const anchor = ANCHORS.find((k) => ANCHOR_AT[k][0] === fx && ANCHOR_AT[k][1] === fy)!
  const round = (v: number) => Math.round(v * 10) / 10
  return { anchor, x: round(left - fx * (SW - w)), y: round(top - fy * (SH - h)) }
}

/** A canvas drawn in GUI pixels: `paint` gets a Px with `k` CSS pixels per GUI pixel (sharp at any screen scale). */
function PixelCanvas({ width, height, k, paint, className }: { width: number; height: number; k: number; paint: (p: Px) => void; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1
  const cw = Math.max(1, Math.round(width * k * dpr))
  const ch = Math.max(1, Math.round(height * k * dpr))
  useEffect(() => {
    const c = ref.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.imageSmoothingEnabled = false
    paint(new Px(ctx, k * dpr))
  })
  return <canvas ref={ref} className={className} width={cw} height={ch} style={{ width: cw / dpr, height: ch / dpr }} aria-hidden />
}

/** The world behind the HUD, made once. */
let world: HTMLCanvasElement | undefined

function Layout({ p, change }: { p: ClientProfile; change: (part: Part, v: Patch) => void }) {
  const hud = p.hud
  const stage = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(800)
  const [selected, setSelected] = useState<string>()
  const [drag, setDrag] = useState<{ id: string; left: number; top: number }>()
  const [resize, setResize] = useState<{ id: string; scale: number }>()
  const start = useRef<{ px: number; py: number; left: number; top: number; w: number; scale: number } | undefined>(undefined)
  const [, setTick] = useState(0)
  useEffect(() => {
    const box = stage.current
    if (!box) return
    const ro = new ResizeObserver(() => setWidth(box.clientWidth))
    ro.observe(box)
    setWidth(box.clientWidth)
    return () => ro.disconnect()
  }, [])
  const k = width / SW
  const look = useMemo(() => hudLook(hud), [hud])
  const placed = useMemo(() => HUD_ELEMENTS.map((e) => place(hud, e, look)), [hud, look])
  const sel = placed.find((x) => x.e.id === selected)
  // The clock shows the real time: drawn again every second while it's on.
  const clockOn = placed.some((pl) => pl.e.id === 'clock' && pl.on)
  useEffect(() => {
    if (!clockOn) return
    const id = window.setInterval(() => setTick((n) => n + 1), 1000)
    return () => window.clearInterval(id)
  }, [clockOn])

  const down = (ev: ReactPointerEvent, pl: Placed) => {
    ev.preventDefault()
    setSelected(pl.e.id)
    ;(ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId)
    start.current = { px: ev.clientX, py: ev.clientY, left: pl.rect[0], top: pl.rect[1], w: pl.rect[2], scale: pl.scale }
    setDrag({ id: pl.e.id, left: pl.rect[0], top: pl.rect[1] })
  }
  const move = (ev: ReactPointerEvent, pl: Placed) => {
    const s = start.current
    if (!s || drag?.id !== pl.e.id) return
    const left = Math.max(0, Math.min(SW - pl.rect[2], s.left + (ev.clientX - s.px) / k))
    const top = Math.max(0, Math.min(SH - pl.rect[3], s.top + (ev.clientY - s.py) / k))
    setDrag({ id: pl.e.id, left, top })
  }
  const up = (pl: Placed) => {
    if (drag?.id === pl.e.id && (drag.left !== pl.rect[0] || drag.top !== pl.rect[1])) {
      const s = settle(drag.left, drag.top, pl.rect[2], pl.rect[3])
      change('hud', { [el(pl.e.id, 'anchor')]: s.anchor, [el(pl.e.id, 'x')]: s.x, [el(pl.e.id, 'y')]: s.y })
    }
    start.current = undefined
    setDrag(undefined)
  }
  // The corner handle: dragging it sizes the element, in Resin HUD's steps of 0.05.
  const resizeDown = (ev: ReactPointerEvent, pl: Placed) => {
    ev.preventDefault()
    ev.stopPropagation()
    ;(ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId)
    start.current = { px: ev.clientX, py: ev.clientY, left: pl.rect[0], top: pl.rect[1], w: pl.rect[2], scale: pl.scale }
    setResize({ id: pl.e.id, scale: pl.scale })
  }
  const resizeMove = (ev: ReactPointerEvent, pl: Placed) => {
    const s = start.current
    if (!s || resize?.id !== pl.e.id) return
    const grow = (s.w + (ev.clientX - s.px) / k) / s.w
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(s.scale * grow * 20) / 20))
    setResize({ id: pl.e.id, scale })
  }
  const resizeUp = (pl: Placed) => {
    if (resize?.id === pl.e.id && resize.scale !== pl.scale) change('hud', { [el(pl.e.id, 'scale')]: resize.scale })
    start.current = undefined
    setResize(undefined)
  }
  // Arrow keys move the chosen element a pixel (Shift: ten), as in Resin HUD's own editor.
  const key = (ev: KeyboardEvent) => {
    if (!sel) return
    const step = ev.shiftKey ? 10 : 1
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key]
    if (!d) return
    ev.preventDefault()
    change('hud', { [el(sel.e.id, 'x')]: sel.x + d[0], [el(sel.e.id, 'y')]: sel.y + d[1] })
  }
  const paintStage = useCallback((px: Px) => {
    world ??= scene()
    px.ctx.drawImage(world, 0, 0, px.ctx.canvas.width, px.ctx.canvas.height)
    vanillaHud(px)
  }, [])
  const hudOn = valueOf(hud, 'enabled', true)

  return (
    <div className="client-layout">
      <div className="client-stage-wrap">
        <div ref={stage} className={`client-stage ${hudOn ? '' : 'hud-off'}`} tabIndex={0} onKeyDown={key} onPointerDown={(ev) => ev.target === ev.currentTarget && setSelected(undefined)} aria-label={t('client.layout.stage')}>
          <PixelCanvas className="client-world" width={SW} height={SH} k={k} paint={paintStage} />
          <div className="client-guides" aria-hidden>
            <span style={{ left: '33.333%' }} />
            <span style={{ left: '66.666%' }} />
            <span className="h" style={{ top: '33.333%' }} />
            <span className="h" style={{ top: '66.666%' }} />
          </div>
          {placed
            .filter((pl) => pl.on && pl.art)
            .map((pl) => {
              const d = drag?.id === pl.e.id ? drag : undefined
              const r = resize?.id === pl.e.id ? resize.scale : undefined
              const scale = r ?? pl.scale
              const art = pl.art!
              const [left, top] = pl.rect
              const w = art.w * scale
              const h = art.h * scale
              const style: CSSProperties = { left: (d?.left ?? left) * k, top: (d?.top ?? top) * k, width: w * k, height: h * k }
              return (
                <div
                  key={pl.e.id}
                  className={`client-el ${selected === pl.e.id ? 'sel' : ''} ${d ? 'dragging' : ''}`}
                  style={style}
                  onPointerDown={(ev) => down(ev, pl)}
                  onPointerMove={(ev) => move(ev, pl)}
                  onPointerUp={() => up(pl)}
                  onPointerCancel={() => up(pl)}
                  title={t(pl.e.name)}
                >
                  <PixelCanvas width={art.w} height={art.h} k={k * scale} paint={(px) => art.draw(px)} />
                  {selected === pl.e.id && (
                    <span
                      className="client-el-resize"
                      title={t('client.layout.resize')}
                      onPointerDown={(ev) => resizeDown(ev, pl)}
                      onPointerMove={(ev) => resizeMove(ev, pl)}
                      onPointerUp={() => resizeUp(pl)}
                      onPointerCancel={() => resizeUp(pl)}
                    />
                  )}
                </div>
              )
            })}
        </div>
        <div className="client-el-list">
          {placed.map((pl) => (
            <button key={pl.e.id} className={`chip ${selected === pl.e.id ? 'on' : ''} ${pl.on ? '' : 'off'}`} onClick={() => setSelected(pl.e.id)}>
              {t(pl.e.name)}
            </button>
          ))}
        </div>
        <p className="hint">{t('client.layout.hint')}</p>
      </div>
      <aside className="client-side card">{sel ? <ElementPanel pl={sel} hud={hud} change={change} onClose={() => setSelected(undefined)} /> : <HudPanel hud={hud} change={change} />}</aside>
    </div>
  )
}

function ElementPanel({ pl, hud, change, onClose }: { pl: Placed; hud: Record<string, ClientValue>; change: (part: Part, v: Patch) => void; onClose: () => void }) {
  const id = pl.e.id
  const set = (key: string, v: ClientValue | null) => change('hud', { [el(id, key)]: v })
  return (
    <>
      <div className="client-side-head">
        <b className="grow">{t(pl.e.name)}</b>
        <Switch on={pl.on} onChange={(v) => set('enabled', v)} label={t(pl.e.name)} />
      </div>
      <p className="hint">{t(pl.e.desc)}</p>
      <div className="client-opt col">
        <span>{t('client.layout.anchor')}</span>
        <div className="client-anchors" role="radiogroup" aria-label={t('client.layout.anchor')}>
          {ANCHORS.map((a) => (
            <button
              key={a}
              role="radio"
              aria-checked={pl.anchor === a}
              className={pl.anchor === a ? 'on' : ''}
              title={t(`client.anchor.${a}` as Key)}
              onClick={() => change('hud', { [el(id, 'anchor')]: a, [el(id, 'x')]: 0, [el(id, 'y')]: 0 })}
            />
          ))}
        </div>
      </div>
      <OptRow opt={{ key: 'scale', label: 'client.layout.scale', kind: 'number', def: 1, min: MIN_SCALE, max: MAX_SCALE, step: 0.05, unit: 'client.unit.times' }} value={pl.scale} onChange={(v) => set('scale', v)} />
      <OptRow opt={{ key: 'background', label: 'client.opt.background', kind: 'bool', def: true }} value={pl.background} onChange={(v) => set('background', v)} />
      {pl.e.options.map((o) => (
        <OptRow key={o.key} opt={o} value={hud[el(id, o.key)]} onChange={(v) => set(o.key, v)} />
      ))}
      <div className="row client-side-foot">
        <button className="btn sm ghost" onClick={() => change('hud', Object.fromEntries(['anchor', 'x', 'y', 'scale'].map((k) => [el(id, k), null])))}>
          <RotateCcw /> {t('client.layout.resetPlace')}
        </button>
        <span className="grow" />
        <button className="btn sm" onClick={onClose}>
          {t('common.done')}
        </button>
      </div>
    </>
  )
}

/** The HUD's own settings: on, hidden with F3, text shadow and colours. */
function HudPanel({ hud, change }: { hud: Record<string, ClientValue>; change: (part: Part, v: Patch) => void }) {
  const color = (key: 'textColor' | 'labelColor' | 'backgroundColor') => valueOf(hud, key, HUD_GLOBAL[key])
  const rgb = (argb: string) => `#${argb.replace('#', '').slice(-6)}`
  const alpha = (argb: string) => (argb.replace('#', '').length === 8 ? parseInt(argb.replace('#', '').slice(0, 2), 16) : 255)
  const withRgb = (argb: string, hex: string) => `#${alpha(argb).toString(16).padStart(2, '0').toUpperCase()}${hex.replace('#', '').toUpperCase()}`
  const withAlpha = (argb: string, a: number) => `#${a.toString(16).padStart(2, '0').toUpperCase()}${argb.replace('#', '').slice(-6).toUpperCase()}`
  const bgc = color('backgroundColor')
  return (
    <>
      <div className="client-side-head">
        <b className="grow">{t('client.layout.hud')}</b>
        <Switch on={valueOf(hud, 'enabled', true)} onChange={(v) => change('hud', { enabled: v })} label={t('client.layout.hud')} />
      </div>
      <p className="hint">{t('client.layout.pick')}</p>
      <OptRow opt={{ key: 'hideWithDebug', label: 'client.opt.hideWithDebug', kind: 'bool', def: true }} value={hud.hideWithDebug} onChange={(v) => change('hud', { hideWithDebug: v })} />
      <OptRow opt={{ key: 'textShadow', label: 'client.opt.textShadow', kind: 'bool', def: true }} value={hud.textShadow} onChange={(v) => change('hud', { textShadow: v })} />
      {(['textColor', 'labelColor'] as const).map((k) => (
        <label key={k} className="client-opt">
          <span className="grow">{t(`client.opt.${k}` as Key)}</span>
          <input type="color" className="client-color" value={rgb(color(k))} onChange={(e) => change('hud', { [k]: withRgb(color(k), e.target.value) })} />
        </label>
      ))}
      <div className="client-opt col">
        <span className="row">
          <span className="grow">{t('client.opt.backgroundColor')}</span>
          <input type="color" className="client-color" value={rgb(bgc)} onChange={(e) => change('hud', { backgroundColor: withRgb(bgc, e.target.value) })} />
        </span>
        <span className="row">
          <span className="faint">{t('client.opt.opacity')}</span>
          <input className="grow" type="range" min={0} max={255} value={alpha(bgc)} onChange={(e) => change('hud', { backgroundColor: withAlpha(bgc, Number(e.target.value)) })} aria-label={t('client.opt.opacity')} />
          <span className="faint mono">{Math.round((alpha(bgc) / 255) * 100)}%</span>
        </span>
      </div>
      <button
        className="btn sm ghost client-reset"
        onClick={() => change('hud', Object.fromEntries(Object.keys(hud).map((k) => [k, null])))}
        disabled={Object.keys(hud).length === 0}
      >
        <RotateCcw /> {t('client.layout.resetAll')}
      </button>
    </>
  )
}
