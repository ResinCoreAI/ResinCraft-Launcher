// Mod settings' form editor (components/ModSettings.tsx): small parsers for json/json5, toml, properties/cfg/ini/txt
// and yaml that find every setting and where its value's text sits in the file. Saving replaces that one span and
// nothing else, so comments, spacing, key order and line endings stay exactly as the mod (or the player) wrote them.
// The whole file is never written back from a parsed model.
//
// Tests: npx tsx tools/modconfig-test.ts

export type ConfigFormat = 'json' | 'toml' | 'properties' | 'ini' | 'yaml'
export type Scalar = boolean | number | string
export type ItemKind = 'bool' | 'number' | 'string'
/** 'other' is a value the form doesn't edit (a table in an array, a multi-line string, null…): the Raw file view does. */
export type ValueKind = ItemKind | 'list' | 'other'

export interface ConfigEntry {
  /** Its place in the file's order; stays the same while only values change. */
  id: number
  /** The tables, objects or sections it is in. */
  section: string[]
  key: string
  kind: ValueKind
  /** The value: a list's items for 'list', the raw text for 'other'. */
  value: Scalar | Scalar[]
  /** For a list: what its items are, and each item's text (an item kept keeps its quotes). */
  items?: ItemKind
  itemRaws?: string[]
  /** The value's text in the file, [start, end). */
  start: number
  end: number
  /** That text, which saving copies the style of (quotes, a decimal point, true or True…). */
  raw: string
  /** The comments next to the key. */
  help?: string
  /** The values it can take (a Forge config's "Allowed Values"). */
  options?: string[]
  min?: number
  max?: number
}

export interface ParsedConfig {
  format: ConfigFormat
  entries: ConfigEntry[]
  /** Set when the file couldn't be read as its format: then only the Raw file view edits it. */
  error?: string
}

/** The form editor's format for a file name, or null when it has none. */
export function formatOf(path: string): ConfigFormat | null {
  const ext = path.toLowerCase().split('.').pop() ?? ''
  if (ext === 'json' || ext === 'json5') return 'json'
  if (ext === 'toml') return 'toml'
  if (ext === 'properties' || ext === 'txt') return 'properties'
  if (ext === 'cfg' || ext === 'ini') return 'ini'
  if (ext === 'yml' || ext === 'yaml') return 'yaml'
  return null
}

class ParseError extends Error {
  constructor(message: string, at: number) {
    super(`${message} (at character ${at + 1})`)
  }
}

// ---------- shared ----------

const NUMBER = /^[+-]?(\d[\d_]*\.?[\d_]*|\.\d[\d_]*)([eE][+-]?\d+)?$/
const isNumberText = (s: string) => NUMBER.test(s) && !/__|_$|^_/.test(s)

/** Comments right above a key become its help, with a Forge config's "Range:" and "Allowed Values:" read out. */
function helpOf(lines: string[]): Pick<ConfigEntry, 'help' | 'options' | 'min' | 'max'> {
  const out: Pick<ConfigEntry, 'help' | 'options' | 'min' | 'max'> = {}
  const kept: string[] = []
  for (const line of lines) {
    const allowed = /^Allowed Values:\s*(.+)$/i.exec(line)
    const range = /^Range:\s*(.+)$/i.exec(line)
    if (allowed) {
      out.options = allowed[1]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    } else if (range) {
      const r = range[1]
      const between = /^(-?[\d.eE+-]+)\s*~\s*(-?[\d.eE+-]+)$/.exec(r)
      const above = /^>\s*(-?[\d.eE+-]+)$/.exec(r)
      const below = /^<\s*(-?[\d.eE+-]+)$/.exec(r)
      if (between) {
        out.min = Number(between[1])
        out.max = Number(between[2])
      } else if (above) out.min = Number(above[1])
      else if (below) out.max = Number(below[1])
      if (!between && !above && !below) kept.push(line)
    } else kept.push(line)
  }
  const help = kept.join('\n').trim()
  if (help) out.help = help
  return out
}

/** A number written the way the file had it: a value with a decimal point keeps one, so 2 stays "2.0". */
function numberText(n: number, raw: string): string {
  const float = /[.eE]/.test(raw) && !/^[+-]?0x/i.test(raw)
  if (float && Number.isInteger(n) && Math.abs(n) < 1e21) return n.toFixed(1)
  return String(n)
}

/** true/false in the file's own spelling: True, TRUE, yes, on… */
function boolText(b: boolean, raw: string): string {
  const r = raw.trim()
  const lower = r.toLowerCase()
  const word = lower === 'yes' || lower === 'no' ? (b ? 'yes' : 'no') : lower === 'on' || lower === 'off' ? (b ? 'on' : 'off') : b ? 'true' : 'false'
  if (r && r === r.toUpperCase() && r !== r.toLowerCase()) return word.toUpperCase()
  if (r && r[0] === r[0].toUpperCase() && r[0] !== r[0].toLowerCase()) return word[0].toUpperCase() + word.slice(1)
  return word
}

/** A flow list (`[a, b]`) laid out like the one it replaces: on one line, or one item per line with its indent. */
function flowList(raw: string, items: string[]): string {
  if (items.length === 0) return '[]'
  if (!raw.includes('\n')) {
    const spaced = /^\[[ \t]/.test(raw) && /[ \t]\]$/.test(raw)
    const tight = /,\S/.test(raw) && !/,\s/.test(raw)
    const body = items.join(tight ? ',' : ', ')
    return spaced ? `[ ${body} ]` : `[${body}]`
  }
  const nl = raw.includes('\r\n') ? '\r\n' : '\n'
  const lines = raw.split(/\r?\n/)
  const first = lines.slice(1).find((l) => l.trim() !== '' && !/^\s*\]/.test(l)) ?? '  '
  const indent = /^\s*/.exec(first)![0] || '  '
  const close = /^\s*/.exec(lines[lines.length - 1])![0]
  // A trailing comma after the last item stays (json5 and toml allow one).
  const trailing = /,\s*(?:(?:\/\/|#)[^\n]*\s*)?\]$/.test(raw)
  return `[${nl}${items.map((it, k) => indent + it + (k < items.length - 1 || trailing ? ',' : '')).join(nl)}${nl}${close}]`
}

function itemKindOf(values: Scalar[]): ItemKind | null {
  if (values.length === 0) return 'string'
  const kinds = new Set(values.map((v) => typeof v))
  if (kinds.size !== 1) return null
  const k = [...kinds][0]
  return k === 'boolean' ? 'bool' : k === 'number' ? 'number' : 'string'
}

/** Comments collected while skipping space; a blank line lets go of them (they were about something else). */
class Comments {
  lines: string[] = []
  add(text: string) {
    for (const l of text.split(/\r?\n/)) this.lines.push(l.replace(/^\s*\*?\s?/, '').trimEnd())
  }
  take(): string[] {
    const out = this.lines
    this.lines = []
    return out
  }
  clear() {
    this.lines = []
  }
}

// ---------- json / json5 ----------

type JNode =
  | { t: 'obj'; start: number; end: number; members: { key: string; value: JNode; help: string[] }[] }
  | { t: 'arr'; start: number; end: number; items: JNode[] }
  | { t: 'val'; start: number; end: number; kind: ItemKind | 'null'; value: Scalar }

function parseJson(text: string): ConfigEntry[] {
  const n = text.length
  let i = 0
  const comments = new Comments()
  /** A comment after a value on its line belongs to that value, not to the next key. */
  let skipAt = -1

  const space = () => {
    let newlines = 0
    while (i < n) {
      const c = text[i]
      if (c === '\n') {
        newlines++
        if (newlines >= 2) comments.clear()
        i++
      } else if (c === ' ' || c === '\t' || c === '\r' || c === '\uFEFF' || c === '\u00A0') i++
      else if (text.startsWith('//', i)) {
        const e = text.indexOf('\n', i)
        const end = e < 0 ? n : e
        if (i !== skipAt) comments.add(text.slice(i + 2, end).trim())
        newlines = 0
        i = end
      } else if (text.startsWith('/*', i)) {
        const e = text.indexOf('*/', i + 2)
        if (e < 0) throw new ParseError('Unclosed comment', i)
        if (i !== skipAt) comments.add(text.slice(i + 2, e).trim())
        newlines = 0
        i = e + 2
      } else break
    }
  }

  const string = (): string => {
    const q = text[i]
    let out = ''
    const start = i
    i++
    while (i < n && text[i] !== q) {
      const c = text[i]
      if (c === '\n') throw new ParseError('Unclosed string', start)
      if (c === '\\') {
        const e = text[i + 1]
        i += 2
        if (e === 'n') out += '\n'
        else if (e === 't') out += '\t'
        else if (e === 'r') out += '\r'
        else if (e === 'b') out += '\b'
        else if (e === 'f') out += '\f'
        else if (e === '0') out += '\0'
        else if (e === 'u') {
          out += String.fromCharCode(parseInt(text.slice(i, i + 4), 16))
          i += 4
        } else if (e === '\r' || e === '\n') {
          if (e === '\r' && text[i] === '\n') i++
        } else out += e
      } else {
        out += c
        i++
      }
    }
    if (i >= n) throw new ParseError('Unclosed string', start)
    i++
    return out
  }

  const value = (): JNode => {
    space()
    const start = i
    const c = text[i]
    if (c === '{') {
      i++
      const members: { key: string; value: JNode; help: string[] }[] = []
      comments.clear()
      for (;;) {
        space()
        if (text[i] === '}') {
          i++
          break
        }
        const help = comments.take()
        let key: string
        if (text[i] === '"' || text[i] === "'") key = string()
        else {
          const m = /^[A-Za-z_$][\w$-]*/.exec(text.slice(i, i + 256))
          if (!m) throw new ParseError('Expected a key', i)
          key = m[0]
          i += key.length
        }
        space()
        if (text[i] !== ':') throw new ParseError('Expected ":"', i)
        i++
        const v = value()
        // A comment on the same line after the value (and its comma) is about this key.
        const tail = /^[ \t]*,?[ \t]*(\/\/[^\r\n]*|\/\*.*?\*\/)/.exec(text.slice(i, i + 4096))
        if (tail) {
          skipAt = i + tail[0].length - tail[1].length
          if (help.length === 0) help.push(tail[1].startsWith('//') ? tail[1].slice(2).trim() : tail[1].slice(2, -2).trim())
        }
        members.push({ key, value: v, help })
        space()
        if (text[i] === ',') i++
        else if (text[i] !== '}') throw new ParseError('Expected "," or "}"', i)
      }
      return { t: 'obj', start, end: i, members }
    }
    if (c === '[') {
      i++
      const items: JNode[] = []
      for (;;) {
        space()
        if (text[i] === ']') {
          i++
          break
        }
        items.push(value())
        space()
        if (text[i] === ',') i++
        else if (text[i] !== ']') throw new ParseError('Expected "," or "]"', i)
      }
      comments.clear()
      return { t: 'arr', start, end: i, items }
    }
    if (c === '"' || c === "'") {
      const s = string()
      return { t: 'val', start, end: i, kind: 'string', value: s }
    }
    const m = /^[+-]?(Infinity|NaN|0[xX][0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)|^(true|false|null)\b/.exec(text.slice(i, i + 64))
    if (!m) throw new ParseError('Unexpected character', i)
    i += m[0].length
    const raw = m[0]
    if (raw === 'true' || raw === 'false') return { t: 'val', start, end: i, kind: 'bool', value: raw === 'true' }
    if (raw === 'null') return { t: 'val', start, end: i, kind: 'null', value: raw }
    const num = /0x/i.test(raw) ? (raw.startsWith('-') ? -1 : 1) * parseInt(raw.replace(/^[+-]/, ''), 16) : Number(raw)
    return { t: 'val', start, end: i, kind: Number.isFinite(num) ? 'number' : 'null', value: Number.isFinite(num) ? num : raw }
  }

  const root = value()
  space()
  if (i < n) throw new ParseError('Unexpected text after the end', i)

  const out: ConfigEntry[] = []
  const walk = (node: JNode, section: string[]) => {
    if (node.t !== 'obj') return
    for (const m of node.members) {
      const v = m.value
      const base = { id: out.length, section, key: m.key, start: v.start, end: v.end, raw: text.slice(v.start, v.end), ...helpOf(m.help) }
      if (v.t === 'obj') {
        walk(v, [...section, m.key])
      } else if (v.t === 'arr') {
        const vals = v.items.every((x) => x.t === 'val' && x.kind !== 'null') ? v.items.map((x) => (x as { value: Scalar }).value) : null
        const items = vals && itemKindOf(vals)
        const itemRaws = v.items.map((x) => text.slice(x.start, x.end))
        out.push(items && vals ? { ...base, kind: 'list', items, itemRaws, value: vals } : { ...base, kind: 'other', value: base.raw })
      } else {
        out.push(v.kind === 'null' ? { ...base, kind: 'other', value: base.raw } : { ...base, kind: v.kind, value: v.value })
      }
    }
  }
  walk(root, [])
  return out
}

function jsonString(s: string, raw: string): string {
  if (raw.startsWith("'")) return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}'`
  return JSON.stringify(s)
}

// ---------- toml ----------

function parseToml(text: string): ConfigEntry[] {
  const n = text.length
  let i = 0
  const comments = new Comments()
  const out: ConfigEntry[] = []
  let section: string[] = []
  const arrayTables = new Map<string, number>()

  const spaceInline = () => {
    while (i < n && (text[i] === ' ' || text[i] === '\t')) i++
  }
  const space = () => {
    let newlines = 0
    while (i < n) {
      const c = text[i]
      if (c === '\n') {
        newlines++
        if (newlines >= 2) comments.clear()
        i++
      } else if (c === ' ' || c === '\t' || c === '\r' || c === '\uFEFF') i++
      else if (c === '#') {
        const e = text.indexOf('\n', i)
        const end = e < 0 ? n : e
        comments.add(text.slice(i + 1, end).trim())
        newlines = 0
        i = end
      } else break
    }
  }
  /** Inside an array: space, newlines and comments, all skipped. */
  const spaceAll = () => {
    while (i < n) {
      const c = text[i]
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n') i++
      else if (c === '#') {
        const e = text.indexOf('\n', i)
        i = e < 0 ? n : e
      } else break
    }
  }

  const basic = (): string => {
    const start = i
    let out = ''
    i++
    while (i < n && text[i] !== '"') {
      const c = text[i]
      if (c === '\n') throw new ParseError('Unclosed string', start)
      if (c === '\\') {
        const e = text[i + 1]
        i += 2
        if (e === 'n') out += '\n'
        else if (e === 't') out += '\t'
        else if (e === 'r') out += '\r'
        else if (e === 'b') out += '\b'
        else if (e === 'f') out += '\f'
        else if (e === 'u' || e === 'U') {
          const len = e === 'u' ? 4 : 8
          out += String.fromCodePoint(parseInt(text.slice(i, i + len), 16))
          i += len
        } else out += e
      } else {
        out += c
        i++
      }
    }
    if (i >= n) throw new ParseError('Unclosed string', start)
    i++
    return out
  }
  const literal = (): string => {
    const start = i
    const e = text.indexOf("'", i + 1)
    const nl = text.indexOf('\n', i + 1)
    if (e < 0 || (nl >= 0 && nl < e)) throw new ParseError('Unclosed string', start)
    i = e + 1
    return text.slice(start + 1, e)
  }

  const keyPart = (): string => {
    if (text[i] === '"') return basic()
    if (text[i] === "'") return literal()
    const m = /^[A-Za-z0-9_-]+/.exec(text.slice(i, i + 256))
    if (!m) throw new ParseError('Expected a key', i)
    i += m[0].length
    return m[0]
  }
  const keyPath = (): string[] => {
    const parts = [keyPart()]
    for (;;) {
      spaceInline()
      if (text[i] !== '.') return parts
      i++
      spaceInline()
      parts.push(keyPart())
    }
  }

  type TVal = { kind: ItemKind | 'list' | 'other'; value: Scalar | Scalar[]; items?: ItemKind; itemRaws?: string[] }
  const value = (): TVal => {
    const c = text[i]
    if (text.startsWith('"""', i) || text.startsWith("'''", i)) {
      const q = text.slice(i, i + 3)
      let e = text.indexOf(q, i + 3)
      while (q === '"""' && e > 0 && text[e - 1] === '\\') e = text.indexOf(q, e + 1)
      if (e < 0) throw new ParseError('Unclosed string', i)
      i = e + 3
      while (text[i] === q[0]) i++
      return { kind: 'other', value: '' }
    }
    if (c === '"') return { kind: 'string', value: basic() }
    if (c === "'") return { kind: 'string', value: literal() }
    if (c === '[') {
      i++
      const vals: TVal[] = []
      const raws: string[] = []
      for (;;) {
        spaceAll()
        if (text[i] === ']') {
          i++
          break
        }
        if (i >= n) throw new ParseError('Unclosed array', i)
        const from = i
        vals.push(value())
        raws.push(text.slice(from, i))
        spaceAll()
        if (text[i] === ',') i++
        else if (text[i] !== ']') throw new ParseError('Expected "," or "]"', i)
      }
      const scalars = vals.every((v) => v.kind !== 'other' && !Array.isArray(v.value)) ? vals.map((v) => v.value as Scalar) : null
      const items = scalars && itemKindOf(scalars)
      return items && scalars ? { kind: 'list', value: scalars, items, itemRaws: raws } : { kind: 'other', value: '' }
    }
    if (c === '{') {
      let depth = 0
      for (; i < n; i++) {
        const ch = text[i]
        if (ch === '"') {
          basic()
          i--
        } else if (ch === "'") {
          literal()
          i--
        } else if (ch === '{') depth++
        else if (ch === '}' && --depth === 0) {
          i++
          return { kind: 'other', value: '' }
        } else if (ch === '\n') throw new ParseError('Unclosed inline table', i)
      }
      throw new ParseError('Unclosed inline table', i)
    }
    const m = /^[^\s,\]}#]+(?: \d\d:\d\d[^\s,\]}#]*)?/.exec(text.slice(i, i + 128))
    if (!m) throw new ParseError('Expected a value', i)
    i += m[0].length
    const raw = m[0]
    if (raw === 'true' || raw === 'false') return { kind: 'bool', value: raw === 'true' }
    if (/^[+-]?0x[0-9a-fA-F_]+$/.test(raw))
      return { kind: 'number', value: parseInt(raw.replace(/_/g, '').replace(/^[+-]?0x/i, ''), 16) * (raw.startsWith('-') ? -1 : 1) }
    if (isNumberText(raw)) return { kind: 'number', value: Number(raw.replace(/_/g, '')) }
    return { kind: 'other', value: raw }
  }

  for (;;) {
    space()
    if (i >= n) break
    if (text[i] === '[') {
      const double = text[i + 1] === '['
      i += double ? 2 : 1
      spaceInline()
      const path = keyPath()
      spaceInline()
      if (!text.startsWith(double ? ']]' : ']', i)) throw new ParseError('Expected "]"', i)
      i += double ? 2 : 1
      if (double) {
        const k = path.join('.')
        const count = (arrayTables.get(k) ?? 0) + 1
        arrayTables.set(k, count)
        section = [...path.slice(0, -1), `${path[path.length - 1]} #${count}`]
      } else section = path
      comments.clear()
      continue
    }
    const help = comments.take()
    const path = keyPath()
    spaceInline()
    if (text[i] !== '=') throw new ParseError('Expected "="', i)
    i++
    spaceInline()
    const start = i
    const v = value()
    const end = i
    spaceInline()
    if (text[i] === '#') {
      const e = text.indexOf('\n', i)
      const tail = text.slice(i + 1, e < 0 ? n : e).trim()
      if (help.length === 0 && tail) help.push(tail)
      i = e < 0 ? n : e
    } else if (i < n && text[i] !== '\n' && text[i] !== '\r') throw new ParseError('Expected the end of the line', i)
    const raw = text.slice(start, end)
    out.push({
      id: out.length,
      section: [...section, ...path.slice(0, -1)],
      key: path[path.length - 1],
      kind: v.kind,
      value: v.kind === 'other' ? raw : v.value,
      items: v.items,
      itemRaws: v.itemRaws,
      start,
      end,
      raw,
      ...helpOf(help)
    })
  }
  return out
}

function tomlString(s: string, raw: string): string {
  if (raw.startsWith("'") && !/['\r\n]/.test(s)) return `'${s}'`
  return JSON.stringify(s)
}

// ---------- properties, ini, cfg, txt ----------

interface Line {
  /** Where the line starts in the file. */
  at: number
  /** Without its line break. */
  text: string
}

function linesOf(text: string): Line[] {
  const out: Line[] = []
  let at = 0
  while (at <= text.length) {
    const e = text.indexOf('\n', at)
    const end = e < 0 ? text.length : e
    const body = text.slice(at, end)
    out.push({ at, text: body.endsWith('\r') ? body.slice(0, -1) : body })
    if (e < 0) break
    at = e + 1
  }
  return out
}

function unescapeProperties(s: string): string {
  return s.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, e: string) =>
    e[0] === 'u' && e.length === 5
      ? String.fromCharCode(parseInt(e.slice(1), 16))
      : e === 'n'
        ? '\n'
        : e === 't'
          ? '\t'
          : e === 'r'
            ? '\r'
            : e === 'f'
              ? '\f'
              : e
  )
}
function escapeProperties(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t').replace(/^ /, '\\ ')
}

function scalarOf(raw: string, hint?: string): { kind: ItemKind; value: Scalar } {
  if (hint === 'S') return { kind: 'string', value: raw }
  if (/^(true|false)$/i.test(raw)) return { kind: 'bool', value: raw.toLowerCase() === 'true' }
  if (hint !== 'S' && isNumberText(raw) && !/_/.test(raw)) return { kind: 'number', value: Number(raw) }
  return { kind: 'string', value: raw }
}

function parseLines(text: string, format: 'properties' | 'ini'): ConfigEntry[] {
  const lines = linesOf(text)
  const comments = new Comments()
  const out: ConfigEntry[] = []
  const section: string[] = []
  for (let li = 0; li < lines.length; li++) {
    const { at, text: line } = lines[li]
    const trimmed = line.trim().replace(/^\uFEFF/, '')
    if (trimmed === '') {
      comments.clear()
      continue
    }
    if (trimmed.startsWith('#') || trimmed.startsWith(';') || trimmed.startsWith('//') || (format === 'properties' && trimmed.startsWith('!'))) {
      comments.add(trimmed.replace(/^(#+|;+|\/\/|!)/, '').trim())
      continue
    }
    if (format === 'ini') {
      const head = /^\[([^\]]+)\]\s*([;#].*)?$/.exec(trimmed)
      if (head) {
        section.splice(0, section.length, head[1].trim())
        comments.clear()
        continue
      }
      // Forge 1.12's .cfg: `general {` … `}`.
      const open = /^("?)([^"={]+)\1\s*\{$/.exec(trimmed)
      if (open) {
        section.push(open[2].trim())
        comments.clear()
        continue
      }
      if (trimmed === '}') {
        section.pop()
        comments.clear()
        continue
      }
    }
    // The key ends at the first unescaped '=' (or ':'); properties also allow a space.
    const indent = line.length - line.trimStart().length
    let sep = -1
    for (let k = indent; k < line.length; k++) {
      const c = line[k]
      if (c === '\\' && format === 'properties') {
        k++
        continue
      }
      if (c === '=' || c === ':') {
        sep = k
        break
      }
    }
    // A Forge .cfg key carries its type: B:name=true, I:name=3, D:name=0.5, S:name=text.
    let keyText = (sep < 0 ? '' : line.slice(indent, sep)).trim()
    let hint: string | undefined
    if (format === 'ini' && sep >= 0 && line[sep] === ':' && /^[BIDS]$/.test(keyText)) {
      hint = keyText
      const rest = line.indexOf('=', sep + 1)
      const listOpen = /^[^=]*<\s*$/.test(line.slice(sep + 1))
      if (listOpen) {
        // S:list < … >: a list the form leaves to the Raw file view.
        const name = line
          .slice(sep + 1)
          .replace(/<\s*$/, '')
          .trim()
          .replace(/^"|"$/g, '')
        let last = li
        while (last + 1 < lines.length && lines[last + 1].text.trim() !== '>') last++
        const start = at + line.length - line.trimStart().length
        const end = last + 1 < lines.length ? lines[last + 1].at + lines[last + 1].text.length : text.length
        out.push({
          id: out.length,
          section: [...section],
          key: name,
          kind: 'other',
          value: text.slice(start, end),
          start,
          end,
          raw: text.slice(start, end),
          ...helpOf(comments.take())
        })
        li = last + 1
        continue
      }
      if (rest < 0) continue
      keyText = line.slice(sep + 1, rest).trim()
      sep = rest
    }
    if (sep < 0 && format === 'properties') {
      const m = /^(\S+)[ \t]+/.exec(line.slice(indent))
      if (m) {
        keyText = m[1]
        sep = indent + m[0].length - 1
      }
    }
    if (sep < 0 || !keyText) {
      comments.clear()
      continue
    }
    let vs = sep + 1
    while (vs < line.length && (line[vs] === ' ' || line[vs] === '\t')) vs++
    let ve = line.length
    while (ve > vs && (line[ve - 1] === ' ' || line[ve - 1] === '\t')) ve--
    const key = format === 'properties' ? unescapeProperties(keyText) : keyText.replace(/^"(.*)"$/, '$1')
    const help = helpOf(comments.take())
    const raw = line.slice(vs, ve)
    // A properties value that goes on to the next line (ends in a lone backslash): left to the Raw file view.
    if (format === 'properties' && /(^|[^\\])(\\\\)*\\$/.test(raw)) {
      let last = li
      while (last + 1 < lines.length && /(^|[^\\])(\\\\)*\\$/.test(lines[last].text)) last++
      const end = lines[last].at + lines[last].text.length
      out.push({
        id: out.length,
        section: [...section],
        key,
        kind: 'other',
        value: text.slice(at + vs, end),
        start: at + vs,
        end,
        raw: text.slice(at + vs, end),
        ...help
      })
      li = last
      continue
    }
    const s = scalarOf(format === 'properties' ? unescapeProperties(raw) : raw, hint)
    out.push({ id: out.length, section: [...section], key, kind: s.kind, value: s.value, start: at + vs, end: at + ve, raw, ...help })
  }
  return out
}

// ---------- yaml ----------

const YAML_KEY = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#'"[\]{},&*!|>%@`-][^#]*?|-[^\s#][^#]*?)[ \t]*:(?=[ \t]|$)/

function yamlKey(k: string): string {
  if (k.startsWith('"')) {
    try {
      return JSON.parse(k) as string
    } catch {
      return k.slice(1, -1)
    }
  }
  if (k.startsWith("'")) return k.slice(1, -1).replace(/''/g, "'")
  return k
}

/** One yaml scalar from `s` (a whole value, any comment already cut off). Null when the form can't edit it. */
function yamlScalar(s: string): { kind: ItemKind; value: Scalar } | null {
  if (s.startsWith('"')) {
    try {
      return { kind: 'string', value: JSON.parse(s.replace(/\\\//g, '/')) as string }
    } catch {
      return null
    }
  }
  if (s.startsWith("'")) return /^'(?:[^']|'')*'$/.test(s) ? { kind: 'string', value: s.slice(1, -1).replace(/''/g, "'") } : null
  if (s === '' || /^[&*!|>{[]/.test(s) || /^(~|null|Null|NULL)$/.test(s)) return null
  if (/^(true|false|yes|no|on|off)$/i.test(s)) return { kind: 'bool', value: /^(true|yes|on)$/i.test(s) }
  if (isNumberText(s) && !/_/.test(s)) return { kind: 'number', value: Number(s) }
  return { kind: 'string', value: s }
}

/** Where a plain or quoted value ends: before a ` #` comment, trailing space cut. */
function yamlValueEnd(line: string, from: number): number {
  let end = line.length
  const c = line[from]
  if (c === '"' || c === "'") {
    let k = from + 1
    for (; k < line.length; k++) {
      if (c === '"' && line[k] === '\\') k++
      else if (line[k] === c) {
        if (c === "'" && line[k + 1] === "'") k++
        else break
      }
    }
    end = Math.min(line.length, k + 1)
  } else if (c === '[') {
    let depth = 0
    let q = ''
    for (let k = from; k < line.length; k++) {
      const ch = line[k]
      if (q) {
        if (ch === q) q = ''
      } else if (ch === '"' || ch === "'") q = ch
      else if (ch === '[') depth++
      else if (ch === ']' && --depth === 0) {
        end = k + 1
        break
      }
    }
  } else {
    const hash = line.slice(from).search(/[ \t]#/)
    if (hash >= 0) end = from + hash
  }
  while (end > from && (line[end - 1] === ' ' || line[end - 1] === '\t')) end--
  return end
}

/** The items of a one-line flow list `[a, "b", 3]`; null when it holds anything else. */
function yamlFlow(s: string): { values: Scalar[]; raws: string[] } | null {
  if (!s.startsWith('[') || !s.endsWith(']')) return null
  const body = s.slice(1, -1).trim()
  if (body === '') return { values: [], raws: [] }
  const parts: string[] = []
  let q = ''
  let cur = ''
  for (const ch of body) {
    if (q) {
      cur += ch
      if (ch === q) q = ''
    } else if (ch === '"' || ch === "'") {
      q = ch
      cur += ch
    } else if (ch === '[' || ch === '{') return null
    else if (ch === ',') {
      parts.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  if (cur.trim()) parts.push(cur.trim())
  const vals = parts.map(yamlScalar)
  return vals.every((v) => v) ? { values: vals.map((v) => v!.value), raws: parts } : null
}

function parseYaml(text: string): ConfigEntry[] {
  const lines = linesOf(text)
  const comments = new Comments()
  const out: ConfigEntry[] = []
  const stack: { indent: number; key: string }[] = []
  const indentOf = (s: string) => s.length - s.trimStart().length
  /** Lines deeper than this belong to something the form skips. */
  let skipDeeper = -1
  for (let li = 0; li < lines.length; li++) {
    const { at, text: line } = lines[li]
    const trimmed = line.trim()
    if (trimmed === '') {
      comments.clear()
      continue
    }
    if (trimmed.startsWith('#')) {
      comments.add(trimmed.replace(/^#+/, '').trim())
      continue
    }
    if (line.startsWith('\t')) throw new ParseError('Tabs can’t indent yaml', at)
    const indent = indentOf(line)
    if (skipDeeper >= 0) {
      if (indent > skipDeeper || (indent === skipDeeper && trimmed.startsWith('-'))) continue
      skipDeeper = -1
    }
    if (/^(---|\.\.\.)(\s|$)/.test(trimmed) || trimmed.startsWith('%')) {
      stack.length = 0
      continue
    }
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop()
    if (trimmed === '-' || trimmed.startsWith('- ')) {
      // A list item no key above collected (a list of tables): left to the Raw file view.
      skipDeeper = indent
      comments.clear()
      continue
    }
    const m = YAML_KEY.exec(line.slice(indent))
    if (!m) {
      comments.clear()
      continue
    }
    const key = yamlKey(m[1])
    const section = stack.map((s) => s.key)
    let vs = indent + m[0].length
    while (vs < line.length && (line[vs] === ' ' || line[vs] === '\t')) vs++
    const help = helpOf(comments.take())
    if (vs >= line.length || line[vs] === '#') {
      // A table, or a block list right below.
      let next = li + 1
      while (next < lines.length && (lines[next].text.trim() === '' || lines[next].text.trim().startsWith('#'))) next++
      const nl = lines[next]
      const nIndent = nl ? indentOf(nl.text) : -1
      if (nl && nIndent > indent && nl.text.trim().startsWith('[')) {
        // A flow list on the line below the key.
        const fs = nIndent
        const fe = yamlValueEnd(nl.text, fs)
        const raw = nl.text.slice(fs, fe)
        const flow = yamlFlow(raw)
        const items = flow && itemKindOf(flow.values)
        const start = nl.at + fs
        const end = nl.at + fe
        out.push(
          items && flow
            ? { id: out.length, section, key, kind: 'list', items, value: flow.values, itemRaws: flow.raws, start, end, raw, ...help }
            : { id: out.length, section, key, kind: 'other', value: raw, start, end, raw, ...help }
        )
        li = next
        continue
      }
      if (nl && nIndent >= indent && /^-(\s|$)/.test(nl.text.trim())) {
        // Consecutive "- item" lines at one indent, each a plain scalar.
        const items: Scalar[] = []
        const itemRaws: string[] = []
        let last = next
        let ok = true
        for (let k = next; k < lines.length; k++) {
          const l = lines[k].text
          const tt = l.trim()
          if (tt === '') break
          if (indentOf(l) < nIndent || (indentOf(l) === nIndent && !/^-(\s|$)/.test(tt))) break
          if (indentOf(l) > nIndent || tt.startsWith('#')) {
            ok = false
            last = k
            continue
          }
          const body = tt.replace(/^-\s*/, '')
          const itemRaw = body.slice(0, yamlValueEnd(body, 0))
          const v = yamlScalar(itemRaw)
          if (!v || YAML_KEY.test(body)) ok = false
          else {
            items.push(v.value)
            itemRaws.push(itemRaw)
          }
          last = k
        }
        const start = lines[next].at
        const end = lines[last].at + lines[last].text.length
        const raw = text.slice(start, end)
        const kinds = ok ? itemKindOf(items) : null
        out.push(
          kinds
            ? { id: out.length, section, key, kind: 'list', items: kinds, value: items, itemRaws, start, end, raw, ...help }
            : { id: out.length, section, key, kind: 'other', value: raw, start, end, raw, ...help }
        )
        li = last
        continue
      }
      stack.push({ indent, key })
      continue
    }
    const ve = yamlValueEnd(line, vs)
    const raw = line.slice(vs, ve)
    const start = at + vs
    const end = at + ve
    if (raw.startsWith('|') || raw.startsWith('>')) {
      // A block of text over the next lines.
      let last = li
      while (last + 1 < lines.length && (lines[last + 1].text.trim() === '' || indentOf(lines[last + 1].text) > indent)) last++
      while (last > li && lines[last].text.trim() === '') last--
      const bEnd = lines[last].at + lines[last].text.length
      out.push({ id: out.length, section, key, kind: 'other', value: text.slice(start, bEnd), start, end: bEnd, raw: text.slice(start, bEnd), ...help })
      li = last
      continue
    }
    if (raw.startsWith('[')) {
      const flow = yamlFlow(raw)
      const items = flow && itemKindOf(flow.values)
      out.push(
        items && flow
          ? { id: out.length, section, key, kind: 'list', items, value: flow.values, itemRaws: flow.raws, start, end, raw, ...help }
          : { id: out.length, section, key, kind: 'other', value: raw, start, end, raw, ...help }
      )
      continue
    }
    const v = yamlScalar(raw)
    out.push(
      v
        ? { id: out.length, section, key, kind: v.kind, value: v.value, start, end, raw, ...help }
        : { id: out.length, section, key, kind: 'other', value: raw, start, end, raw, ...help }
    )
    // Whatever is indented under a value it couldn't read (a multi-line string…) is skipped.
    if (!v) skipDeeper = indent
  }
  return out
}

const YAML_WORD = /^(true|false|yes|no|on|off|y|n|null|~)$/i
function yamlString(s: string, raw: string): string {
  if (raw.startsWith("'") && !/[\r\n]/.test(s)) return `'${s.replace(/'/g, "''")}'`
  if (raw.startsWith('"')) return JSON.stringify(s)
  const plain =
    s !== '' &&
    !/^\s|\s$/.test(s) &&
    !/^[-?:,[\]{}#&*!|>'"%@`]/.test(s) &&
    !/: |\s#|:$/.test(s) &&
    !/[\r\n\t]/.test(s) &&
    !YAML_WORD.test(s) &&
    !isNumberText(s)
  return plain ? s : JSON.stringify(s)
}

// ---------- reading and writing ----------

export function parseConfig(text: string, format: ConfigFormat): ParsedConfig {
  try {
    const entries = format === 'json' ? parseJson(text) : format === 'toml' ? parseToml(text) : format === 'yaml' ? parseYaml(text) : parseLines(text, format)
    return { format, entries }
  } catch (e) {
    return { format, entries: [], error: (e as Error).message }
  }
}

/** A value's text for the file, in the format and in the style of the text it replaces. */
export function encodeValue(format: ConfigFormat, entry: ConfigEntry, value: Scalar | Scalar[]): string {
  const raw = entry.raw
  const one = (v: Scalar, kind: ItemKind, like: string): string => {
    if (kind === 'bool') return format === 'json' || format === 'toml' ? String(!!v) : boolText(!!v, like)
    if (kind === 'number') return numberText(Number(v), like)
    const s = String(v)
    if (format === 'json') return jsonString(s, like)
    if (format === 'toml') return tomlString(s, like)
    if (format === 'yaml') return yamlString(s, like)
    if (format === 'properties') return escapeProperties(s)
    return s.replace(/[\r\n]+/g, ' ')
  }
  if (entry.kind === 'list') {
    const kind = entry.items ?? 'string'
    // An item that was there keeps its text; a new one copies the list's decimal points or the first item's quotes.
    const before = entry.value as Scalar[]
    const items = (value as Scalar[]).map((v) => {
      const k = before.indexOf(v)
      return k >= 0 && entry.itemRaws?.[k] != null ? entry.itemRaws[k] : one(v, kind, kind === 'number' ? entry.raw : firstItemRaw(entry))
    })
    if (format === 'yaml' && !raw.startsWith('[')) {
      // A block list: one "- item" line each, at the indent of the first.
      const nl = raw.includes('\r\n') ? '\r\n' : '\n'
      const first = raw.split(/\r?\n/)[0]
      const indent = /^\s*/.exec(first)![0]
      const dash = /^\s*-\s*/.exec(first)![0].slice(indent.length)
      // Emptied: "[]" on the line below the key, indented under it (the parser reads that back as a flow list).
      if (items.length === 0) return `${indent}  []`
      return items.map((it) => indent + dash + it).join(nl)
    }
    return flowList(raw, items)
  }
  if (entry.kind === 'other') return String(value)
  return one(value as Scalar, entry.kind, raw)
}

/** The text of a list's first item, whose quoting new items copy. */
function firstItemRaw(entry: ConfigEntry): string {
  const m = /^\s*(?:\[\s*|-\s+)?(["'])/.exec(entry.raw)
  return m ? m[1] : ''
}

/**
 * The file with one setting changed: only the value's own text is replaced. Returns the new text, which parses to
 * the same entries (same ids) with this one's value changed.
 */
export function setValue(text: string, format: ConfigFormat, entry: ConfigEntry, value: Scalar | Scalar[]): string {
  return text.slice(0, entry.start) + encodeValue(format, entry, value) + text.slice(entry.end)
}

/** Whether a value equals another, for lists too. */
export function sameValue(a: Scalar | Scalar[], b: Scalar | Scalar[]): boolean {
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, k) => v === b[k])
  return a === b
}

/** A key as a label: `enableTooltips` → "Enable tooltips", `chunk_builder_threads` → "Chunk builder threads". */
export function labelOf(key: string): string {
  const words = key
    .replace(/[_.-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .trim()
    .toLowerCase()
  return words ? words[0].toUpperCase() + words.slice(1) : key
}
