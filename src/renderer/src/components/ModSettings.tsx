// Mod settings: the instance's mods that have config files, each file as a form (a switch, number box, text box or
// list per setting, with the comments next to a key as its help) or as the raw file. On the instance page's Mod
// settings tab and in the in-game overlay (pages/Overlay.tsx).
//
// Saving changes only the text of the values that changed (modconfig.ts): comments, spacing and order stay as they
// were. Like the File manager's editor, a save fails when the file changed on disk since it was read (the game saves
// configs too), and a byte order mark and CRLF line ends are kept.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, FileCode2, FileCog, Loader2, Plus, RotateCcw, RotateCw, Save, Search, Trash2, Zap } from 'lucide-react'
import type { FileRoot, Instance, ModConfigs, TextFile } from '@shared/types'
import { api } from '../api'
import { isLive, useStore } from '../store'
import { rich, t } from '../i18n'
import { bytes } from '../util'
import { ConfirmModal, Empty, Segmented, Switch } from './ui'
import type { CodeEditorHandle } from './CodeEditor'
import { formatOf, labelOf, parseConfig, setValue, type ConfigEntry, type ConfigFormat, type ItemKind, type Scalar } from '../modconfig'
import '../files.css'
import '../modsettings.css'

const CodeEditor = lazy(() => import('./CodeEditor'))

/** Our own mods: they reload their config while the game runs, so a saved change applies at once. */
export const LIVE_CONFIG_MODS = ['resinhud', 'resintweaks', 'resinskyblock']

const FORMAT_NAME: Record<ConfigFormat, string> = { json: 'JSON', toml: 'TOML', properties: 'properties', ini: 'INI', yaml: 'YAML' }

interface Group {
  key: string
  title: string
  ids: string[]
  enabled: boolean
  files: string[]
  live: boolean
}

const shortPath = (p: string) => p.replace(/^config\//, '')

export default function ModSettings({ inst, onRestart }: { inst: Instance; onRestart?: () => void }) {
  const { runs, restart } = useStore()
  const root = useMemo<FileRoot>(() => ({ kind: 'instance', id: inst.id }), [inst.id])
  const [list, setList] = useState<ModConfigs | null>()
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<{ group: string; file?: string }>()
  const [dirty, setDirty] = useState(false)
  const [confirm, setConfirm] = useState<() => void>()

  useEffect(() => {
    let gone = false
    api.content.modConfigs(inst.id).then(
      (l) => !gone && setList(l),
      () => !gone && setList(null)
    )
    return () => {
      gone = true
    }
  }, [inst.id])

  const groups = useMemo<Group[]>(() => {
    if (!list) return []
    const out: Group[] = list.mods.map((m) => ({
      key: m.jar,
      title: m.title,
      ids: m.ids,
      enabled: m.enabled,
      files: m.files,
      live: m.ids.some((id) => LIVE_CONFIG_MODS.includes(id))
    }))
    if (list.other.length) out.push({ key: '', title: t('modSettings.other'), ids: [], enabled: true, files: list.other, live: false })
    return out
  }, [list])

  const q = query.trim().toLowerCase()
  const shown = q
    ? groups.filter((g) => g.title.toLowerCase().includes(q) || g.ids.some((id) => id.includes(q)) || g.files.some((f) => f.toLowerCase().includes(q)))
    : groups
  const group = groups.find((g) => g.key === picked?.group) ?? shown[0]
  const file = group && (picked?.file && group.files.includes(picked.file) ? picked.file : group.files[0])

  // Unsaved edits are dropped only when the player says so.
  const guard = (then: () => void) => (dirty ? setConfirm(() => () => (setDirty(false), then())) : then())

  const live = (runs[inst.id] ?? []).find(isLive)
  const restartGame = onRestart ?? (live ? () => void restart(inst.id, live.runId) : undefined)

  if (list === undefined)
    return (
      <div className="mset-empty">
        <Loader2 className="spin" /> {t('modSettings.loading')}
      </div>
    )
  if (!groups.length)
    return (
      <Empty icon={<FileCog />} title={t('modSettings.none.title')}>
        {t('modSettings.none.body')}
      </Empty>
    )

  return (
    <div className="mset">
      <aside className="mset-side">
        <div className="search">
          <Search />
          <input
            className="input"
            value={query}
            placeholder={t('modSettings.search')}
            aria-label={t('modSettings.search')}
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <nav className="mset-mods" aria-label={t('modSettings.tab')}>
          {shown.map((g) => (
            <button
              key={g.key || 'other'}
              className={`mset-mod ${g === group ? 'on' : ''} ${g.key === '' ? 'other' : ''}`}
              aria-current={g === group}
              onClick={() => g !== group && guard(() => setPicked({ group: g.key }))}
            >
              <b className="ellipsis">{g.title}</b>
              <span className="ellipsis">
                {g.live && <Zap aria-label={t('modSettings.appliesNow')} />}
                {t('modSettings.files', { count: g.files.length })}
                {!g.enabled && <> · {t('modSettings.off')}</>}
              </span>
            </button>
          ))}
          {!shown.length && <p className="hint mset-nomatch">{t('modSettings.noMods', { query })}</p>}
        </nav>
      </aside>
      <section className="mset-main">
        {group && file ? (
          <ConfigFile
            key={`${group.key}:${file}`}
            root={root}
            path={file}
            group={group}
            onPickFile={(f) => guard(() => setPicked({ group: group.key, file: f }))}
            restart={restartGame}
            onDirty={setDirty}
          />
        ) : (
          <p className="mset-empty">{t('modSettings.pick')}</p>
        )}
      </section>
      {confirm && (
        <ConfirmModal
          title={t('files.discard.title')}
          body={rich('files.discard.body', { file: (s) => <b className="mono">{s}</b> }, { name: (file ?? '').split('/').pop() ?? '' })}
          confirm={t('files.discard.confirm')}
          onConfirm={confirm}
          onClose={() => setConfirm(undefined)}
        />
      )}
    </div>
  )
}

// ---------- one file ----------

function ConfigFile({
  root,
  path,
  group,
  onPickFile,
  restart,
  onDirty
}: {
  root: FileRoot
  path: string
  group: Group
  onPickFile: (path: string) => void
  restart?: () => void
  onDirty: (dirty: boolean) => void
}) {
  const { toast } = useStore()
  const name = path.split('/').pop() ?? path
  const format = formatOf(path)
  /** undefined while reading; null when it's gone. */
  const [file, setFile] = useState<TextFile | null>()
  /** The text on disk, and the text with the form's changes. */
  const [saved, setSaved] = useState('')
  const [draft, setDraft] = useState('')
  const [view, setView] = useState<'form' | 'raw'>('form')
  const [rawDirty, setRawDirty] = useState(false)
  /** Bumped to start the raw editor again from the file (after reloading or undoing). */
  const [version, setVersion] = useState(0)
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [diskChanged, setDiskChanged] = useState(false)
  const [filter, setFilter] = useState('')
  const editor = useRef<CodeEditorHandle>(null)
  const crlf = /\r\n/.test(saved)

  const parsed = useMemo(() => (format ? parseConfig(draft, format) : null), [draft, format])
  const hasForm = !!parsed && !parsed.error && parsed.entries.length > 0
  const dirty = view === 'raw' ? rawDirty : draft !== saved

  useEffect(() => onDirty(dirty), [dirty, onDirty])
  useEffect(() => () => onDirty(false), [onDirty])

  const load = useCallback(async () => {
    try {
      const f = await api.files.readText(root, path)
      const text = f.text ?? ''
      setFile(f)
      setSaved(text)
      setDraft(text)
      setRawDirty(false)
      setDiskChanged(false)
      setVersion((v) => v + 1)
      // A file the form can't show opens as the raw file.
      const p = formatOf(path) && f.kind === 'text' ? parseConfig(text, formatOf(path)!) : null
      setView((v) => (p && !p.error && p.entries.length ? v : 'raw'))
    } catch {
      setFile(null)
    }
  }, [root, path])
  useEffect(() => {
    void load()
  }, [load])

  // Changes made on disk while it's open (the game saves configs too): checked when the window gets the focus and
  // every few seconds. Without edits here the new version just loads; with edits, the player picks.
  const state = useRef({ file, dirty, ignored: 0 })
  state.current = { ...state.current, file, dirty }
  useEffect(() => {
    let stop = false
    const check = async () => {
      const f = state.current.file
      if (!f || f.kind !== 'text' || document.hidden) return
      const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
      const entry = (await api.files.list(root, dir).catch(() => [])).find((e) => e.path === path)
      if (stop || !entry || entry.modified === state.current.file?.modified || entry.modified === state.current.ignored) return
      if (state.current.dirty) setDiskChanged(true)
      else {
        await load()
        toast(t('modSettings.disk.reloaded', { name }), 'info')
      }
    }
    const timer = setInterval(() => void check(), 4000)
    const onFocus = () => void check()
    window.addEventListener('focus', onFocus)
    return () => {
      stop = true
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [root, path, load, name, toast])

  /** The raw editor's text, with the file's own line ends. */
  const rawText = () => {
    const text = editor.current?.text() ?? draft
    return crlf ? text.replace(/\r?\n/g, '\r\n') : text
  }

  const switchView = (next: 'form' | 'raw') => {
    if (next === view) return
    if (next === 'form') {
      setDraft(rawText())
    } else {
      setRawDirty(draft !== saved)
      setVersion((v) => v + 1)
    }
    setView(next)
  }

  const save = async (force = false): Promise<boolean> => {
    if (!file || file.kind !== 'text' || saving) return false
    const text = view === 'raw' ? rawText() : draft
    setSaving(true)
    try {
      const out = await api.files.writeText(root, path, text, { expectModified: force ? undefined : file.modified, bom: file.bom })
      setFile({ ...file, ...out, text })
      setSaved(text)
      setDraft(text)
      editor.current?.markSaved()
      setRawDirty(false)
      setDiskChanged(false)
      toast(group.live ? t('modSettings.saved', { name }) : t('modSettings.savedRestart', { name }))
      return true
    } catch (e) {
      const key = (e as { key?: string }).key ?? ''
      if (key.endsWith('files.changedOnDisk')) setConflict(true)
      else toast((e as Error).message, 'error')
      return false
    } finally {
      setSaving(false)
    }
  }
  const saveRef = useRef(save)
  saveRef.current = save

  const revert = () => {
    setDraft(saved)
    setRawDirty(false)
    setVersion((v) => v + 1)
  }

  const change = (entry: ConfigEntry, value: Scalar | Scalar[]) => {
    if (!format) return
    // Against the current text, so the spans are this text's.
    setDraft((d) => {
      const now = parseConfig(d, format).entries[entry.id]
      return now && now.key === entry.key ? setValue(d, format, now, value) : d
    })
  }

  const q = filter.trim().toLowerCase()
  const sections = useMemo(() => {
    const out = new Map<string, ConfigEntry[]>()
    for (const e of parsed?.entries ?? []) {
      if (q && ![e.key, labelOf(e.key), e.help ?? '', ...e.section].some((s) => s.toLowerCase().includes(q))) continue
      const at = e.section.join(' › ')
      out.set(at, [...(out.get(at) ?? []), e])
    }
    return [...out]
  }, [parsed, q])

  const restartNow = restart && !group.live ? async () => (!dirty || (await saveRef.current())) && restart() : undefined

  return (
    <div className="mset-file">
      <div className="mset-head">
        <div className="mset-title">
          <h2 className="ellipsis">{group.title}</h2>
          <span className={`mset-badge ${group.live ? 'now' : ''}`} title={t(group.live ? 'modSettings.appliesNow.hint' : 'modSettings.appliesRestart.hint')}>
            {group.live ? <Zap /> : <RotateCw />}
            {t(group.live ? 'modSettings.appliesNow' : 'modSettings.appliesRestart')}
          </span>
        </div>
        <span className="grow" />
        {restartNow && (
          <button className="btn" title={t('modSettings.restart.hint')} disabled={saving} onClick={() => void restartNow()}>
            <RotateCw /> {t('modSettings.restart')}
          </button>
        )}
      </div>

      <div className="mset-bar">
        {group.files.length > 1 ? (
          <select className="select mset-pick mono" value={path} aria-label={t('modSettings.file')} onChange={(e) => onPickFile(e.target.value)}>
            {group.files.map((f) => (
              <option key={f} value={f}>
                {shortPath(f)}
              </option>
            ))}
          </select>
        ) : (
          <span className="mset-path mono ellipsis" title={path}>
            {shortPath(path)}
          </span>
        )}
        {file?.kind === 'text' && hasForm && view === 'form' && (
          <div className="search mset-filter">
            <Search />
            <input
              className="input"
              value={filter}
              placeholder={t('modSettings.searchSettings')}
              aria-label={t('modSettings.searchSettings')}
              spellCheck={false}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
        )}
        <span className="grow" />
        {file?.kind === 'text' && (
          <>
            {(hasForm || view === 'form') && (
              <Segmented
                value={view}
                onChange={switchView}
                options={[
                  { value: 'form', label: t('modSettings.view.form'), disabled: !hasForm && view !== 'form' },
                  { value: 'raw', label: t('modSettings.view.raw') }
                ]}
              />
            )}
            <button className="btn" disabled={!dirty || saving} onClick={revert}>
              <RotateCcw /> {t('modSettings.revert')}
            </button>
            <button className="btn primary" disabled={!dirty || saving} onClick={() => void save()}>
              {saving ? <Loader2 className="spin" /> : <Save />} {t('common.save')}
            </button>
          </>
        )}
      </div>

      {diskChanged && (
        <div className="callout mset-callout">
          <AlertTriangle />
          <span>{t('modSettings.disk.changed')}</span>
          <button className="btn sm" onClick={() => void load()}>
            {t('modSettings.disk.reload')}
          </button>
          <button
            className="btn sm ghost"
            onClick={() => {
              void api.files.list(root, path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '').then((l) => {
                state.current.ignored = l.find((e) => e.path === path)?.modified ?? 0
              })
              setDiskChanged(false)
            }}
          >
            {t('modSettings.disk.keep')}
          </button>
        </div>
      )}
      {file?.kind === 'text' && parsed?.error && (
        <div className="callout mset-callout">{t('modSettings.parseError', { format: FORMAT_NAME[parsed.format], error: parsed.error })}</div>
      )}
      {file?.kind === 'text' && !parsed?.error && !hasForm && <div className="callout mset-callout">{t('modSettings.noForm')}</div>}

      {file === undefined ? (
        <div className="mset-empty">
          <Loader2 className="spin" />
        </div>
      ) : file === null ? (
        <p className="mset-empty">{t('modSettings.missing')}</p>
      ) : file.kind !== 'text' ? (
        <p className="mset-empty">{file.kind === 'tooLarge' ? t('modSettings.tooLarge', { size: bytes(file.size) }) : t('modSettings.binary')}</p>
      ) : view === 'raw' ? (
        <div className="fm-code-wrap mset-code">
          <Suspense
            fallback={
              <div className="mset-empty">
                <Loader2 className="spin" />
              </div>
            }
          >
            <CodeEditor
              key={version}
              ref={editor}
              initial={saved}
              draft={draft !== saved ? draft : undefined}
              name={name}
              onDirty={setRawDirty}
              onSave={() => void saveRef.current()}
            />
          </Suspense>
        </div>
      ) : (
        <div className="mset-form">
          {sections.map(([section, entries]) => (
            <div key={section} className="mset-section">
              <h3 className="gopt-cat">{section || t('modSettings.general')}</h3>
              <div className="card gopt-list">
                {entries.map((e) => (
                  <Setting key={e.id} entry={e} onChange={(v) => change(e, v)} onRaw={() => switchView('raw')} />
                ))}
              </div>
            </div>
          ))}
          {!sections.length && <p className="hint mset-nomatch">{t('modSettings.noMatch', { query: filter })}</p>}
        </div>
      )}

      {conflict && (
        <ConfirmModal
          title={t('files.conflict.title')}
          body={rich('files.conflict.body', { file: (s) => <b className="mono">{s}</b> }, { name })}
          confirm={t('files.conflict.confirm')}
          onConfirm={async () => void (await save(true))}
          onClose={() => setConflict(false)}
        />
      )}
    </div>
  )
}

// ---------- one setting ----------

function Setting({ entry, onChange, onRaw }: { entry: ConfigEntry; onChange: (v: Scalar | Scalar[]) => void; onRaw: () => void }) {
  const name = labelOf(entry.key)
  let control
  if (entry.kind === 'bool') control = <Switch on={entry.value as boolean} onChange={onChange} label={name} />
  else if (entry.kind === 'number') control = <NumberField value={entry.value as number} entry={entry} label={name} onChange={onChange} />
  else if (entry.kind === 'string' && entry.options?.length) {
    const options = entry.options.includes(entry.value as string) ? entry.options : [entry.value as string, ...entry.options]
    control = (
      <select className="select" value={entry.value as string} aria-label={name} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    )
  } else if (entry.kind === 'string') control = <TextField value={entry.value as string} label={name} onChange={onChange} />
  else if (entry.kind === 'list') control = <ListField items={entry.value as Scalar[]} kind={entry.items ?? 'string'} label={name} onChange={onChange} />
  else
    control = (
      <button className="btn sm ghost" title={entry.raw.length > 300 ? `${entry.raw.slice(0, 300)}…` : entry.raw} onClick={onRaw}>
        <FileCode2 /> {t('modSettings.rawOnly')}
      </button>
    )
  return (
    <div className={`gopt-row mset-row ${entry.kind === 'list' ? 'tall' : ''}`}>
      <div className="gopt-name">
        <b>{name}</b>
        <span className="mono ellipsis">{entry.key}</span>
        {entry.help && <p className="mset-help">{entry.help}</p>}
        {entry.kind === 'number' && rangeHint(entry) && <p className="mset-help faint">{rangeHint(entry)}</p>}
      </div>
      <div className="gopt-control">{control}</div>
    </div>
  )
}

/** A text box that keeps what is typed (a trailing space, say) while it has the focus, whatever the file reads back. */
function TextField({ value, label, onChange }: { value: string; label: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value)
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(value)
  }, [value])
  return (
    <input
      className="input"
      value={text}
      aria-label={label}
      spellCheck={false}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false
        setText(value)
      }}
      onChange={(e) => {
        setText(e.target.value)
        onChange(e.target.value)
      }}
    />
  )
}

/** A number as the file writes it ("1.0" stays "1.0"), else plainly. */
const numberShown = (value: number, entry?: ConfigEntry) => (entry && Number(entry.raw.replace(/_/g, '')) === value ? entry.raw : String(value))

/** What a Forge config's "Range:" allows, as words. */
const rangeHint = ({ min, max }: Pick<ConfigEntry, 'min' | 'max'>) =>
  min != null && max != null
    ? t('modSettings.number.range', { min, max })
    : min != null
      ? t('modSettings.number.min', { min })
      : max != null
        ? t('modSettings.number.max', { max })
        : undefined

function NumberField({ value, entry, label, onChange }: { value: number; entry?: ConfigEntry; label: string; onChange: (v: number) => void }) {
  const [text, setText] = useState(numberShown(value, entry))
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(numberShown(value, entry))
  }, [value])
  const n = Number(text)
  const valid = text.trim() !== '' && Number.isFinite(n)
  const { min, max } = entry ?? {}
  const outside = valid && ((min != null && n < min) || (max != null && n > max))
  const hint = entry && rangeHint(entry)
  return (
    <input
      className={`input mset-number ${!valid || outside ? 'invalid' : ''}`}
      inputMode="decimal"
      value={text}
      aria-label={label}
      aria-invalid={!valid || outside}
      title={!valid ? t('modSettings.number.invalid') : hint}
      placeholder={hint}
      spellCheck={false}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false
        setText(numberShown(value, entry))
      }}
      onChange={(e) => {
        setText(e.target.value)
        const v = Number(e.target.value)
        if (e.target.value.trim() !== '' && Number.isFinite(v)) onChange(v)
      }}
    />
  )
}

function ListField({ items, kind, label, onChange }: { items: Scalar[]; kind: ItemKind; label: string; onChange: (v: Scalar[]) => void }) {
  const set = (k: number, v: Scalar) => onChange(items.map((x, i) => (i === k ? v : x)))
  return (
    <div className="mset-list" role="group" aria-label={label}>
      {items.map((it, k) => (
        <div key={k} className="mset-item">
          {kind === 'bool' ? (
            <Switch on={!!it} onChange={(v) => set(k, v)} label={`${label} ${k + 1}`} />
          ) : kind === 'number' ? (
            <NumberField value={Number(it)} label={`${label} ${k + 1}`} onChange={(v) => set(k, v)} />
          ) : (
            <TextField value={String(it)} label={`${label} ${k + 1}`} onChange={(v) => set(k, v)} />
          )}
          <button
            className="btn ghost icon sm"
            title={t('modSettings.list.remove', { item: String(it) })}
            aria-label={t('modSettings.list.remove', { item: String(it) })}
            onClick={() => onChange(items.filter((_, i) => i !== k))}
          >
            <Trash2 />
          </button>
        </div>
      ))}
      {!items.length && <span className="hint">{t('modSettings.list.empty')}</span>}
      <button className="btn sm mset-add" onClick={() => onChange([...items, kind === 'bool' ? false : kind === 'number' ? 0 : ''])}>
        <Plus /> {t('modSettings.list.add')}
      </button>
    </div>
  )
}
