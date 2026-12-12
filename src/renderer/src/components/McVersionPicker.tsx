// A pick list of Minecraft releases, as Modrinth's upload form has: the picked ones as chips, and a panel with
// a search box and the releases grouped by line (1.21, 1.20, 26.1…), where a line's header picks all of it.
import { useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { t } from '../i18n'

/** "1.21" for "1.21.4", "26.1" for "26.1.2". */
export const lineOf = (v: string) => v.split('.').slice(0, 2).join('.')

/** Compares two release numbers ("1.21.4" < "1.21.10" < "26.1"). */
export function cmpMc(a: string, b: string): number {
  const x = a.split('.').map((n) => parseInt(n, 10) || 0)
  const y = b.split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0)
    if (d) return d
  }
  return 0
}

/** The picked versions in short: "1.21 – 1.21.8 (9)" for a long list, oldest first as players read it. */
export function mcSummary(mc: string[]): string {
  const sorted = [...mc].sort(cmpMc)
  if (sorted.length <= 3) return sorted.join(', ')
  return `${sorted[0]} – ${sorted[sorted.length - 1]} (${mc.length})`
}

export function McVersionPicker({ value, onChange, releases, max = 40 }: { value: string[]; onChange: (v: string[]) => void; releases: string[]; max?: number }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const picked = useMemo(() => new Set(value), [value])
  const lines = useMemo(() => {
    const out: [string, string[]][] = []
    for (const r of releases) {
      if (q && !r.includes(q.trim())) continue
      const l = lineOf(r)
      const last = out[out.length - 1]
      if (last && last[0] === l) last[1].push(r)
      else out.push([l, [r]])
    }
    return out
  }, [releases, q])
  // Kept in the releases' order (newest first), whatever order they were picked in.
  const set = (next: Set<string>) => onChange(releases.filter((r) => next.has(r)).concat(value.filter((v) => !releases.includes(v) && next.has(v))).slice(0, max))
  const toggle = (v: string) => {
    const next = new Set(picked)
    if (next.has(v)) next.delete(v)
    else next.add(v)
    set(next)
  }
  const toggleLine = (list: string[]) => {
    const next = new Set(picked)
    const all = list.every((v) => next.has(v))
    for (const v of list) {
      if (all) next.delete(v)
      else next.add(v)
    }
    set(next)
  }
  return (
    <div className="mcp">
      <div className="mcp-chips">
        {value.length === 0 && <span className="hint">{t('community.files.mcNone')}</span>}
        {value.map((v) => (
          <span key={v} className="mcp-chip">
            {v}
            <button type="button" onClick={() => toggle(v)} aria-label={t('community.files.mcRemove', { version: v })} title={t('community.files.mcRemove', { version: v })}>
              <X />
            </button>
          </span>
        ))}
        <button type="button" className="btn ghost sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <Plus /> {t('community.files.mcAdd')}
        </button>
      </div>
      {open && (
        <div className="mcp-panel">
          <div className="row">
            <input className="input grow" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('community.files.mcSearch')} aria-label={t('community.files.mcSearch')} />
            <button type="button" className="btn ghost sm" onClick={() => onChange([])} disabled={value.length === 0}>
              {t('community.files.mcClear')}
            </button>
            <button type="button" className="btn sm" onClick={() => setOpen(false)}>
              {t('community.files.mcDone')}
            </button>
          </div>
          <div className="mcp-lines">
            {lines.map(([line, list]) => {
              const all = list.every((v) => picked.has(v))
              return (
                <div key={line} className="mcp-line">
                  {list.length > 1 ? (
                    <button type="button" className={`mcp-head ${all ? 'on' : ''}`} aria-pressed={all} onClick={() => toggleLine(list)}>
                      {t('community.files.mcLine', { line: `${line}.x` })}
                    </button>
                  ) : (
                    <span />
                  )}
                  <div className="cp-cats">
                    {list.map((v) => (
                      <button key={v} type="button" className={`chip-toggle ${picked.has(v) ? 'on' : ''}`} aria-pressed={picked.has(v)} onClick={() => toggle(v)}>
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
