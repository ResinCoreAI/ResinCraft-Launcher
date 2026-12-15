// A FreeMcHosting server's files through ResinCraft Relay (Servers → an FMCH server → Files, and the Mods/Plugins tab's
// folder), laid out like the File manager of this PC's servers (FileManager.tsx, files.css): breadcrumbs, folders
// first, open and edit text files in the same editor, download, upload, new folder, rename. Deleting is shown but off
// while FMCH doesn't offer it (`fileDelete`). Text files are read and written up to 2 MB; uploads go up to 100 MB and
// downloads up to 256 MB, streamed by the engine from and to a file the player picks.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUp,
  ChevronRight,
  Database,
  Download,
  File,
  FileArchive,
  FileCode,
  FileCog,
  FileImage,
  FileJson,
  FileText,
  Folder,
  FolderPlus,
  HardDrive,
  Loader2,
  Pencil,
  RefreshCw,
  Save,
  ScrollText,
  Search,
  TextCursorInput,
  Trash2,
  Upload
} from 'lucide-react'
import type { FmchFileEntry, FmchServer } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { bytes, timeAgo } from '../util'
import { rich, t } from '../i18n'
import { fmchMessage, isFmchCode, useFmch } from '../fmchState'
import { ConfirmModal, Empty, Modal, MoreButton, openContextMenu, type ContextEntry } from './ui'
import { validName } from './FileManager'
import type { CodeEditorHandle } from './CodeEditor'
import '../files.css'
import '../fmch-tools.css'

const CodeEditor = lazy(() => import('./CodeEditor'))

/** Entries a page; the relay gives up to 500. */
const PER_PAGE = 200
/** What the relay reads and writes as text. */
const TEXT_MAX = 2 * 1024 * 1024

const parentOf = (p: string) => (p.lastIndexOf('/') <= 0 ? '/' : p.slice(0, p.lastIndexOf('/')))
const baseName = (p: string) => p.split('/').pop() || p
export const joinPath = (dir: string, name: string) => (dir === '/' ? `/${name}` : `${dir}/${name}`)
/** A name the relay takes: the File manager's rules, and never `..` inside it. */
export const fmchNameOk = (name: string) => validName(name) && !name.includes('..')

const ICONS: [RegExp, ReactNode][] = [
  [/\.(json5?|mcmeta)$/i, <FileJson key="j" />],
  [/\.(properties|toml|ya?ml|cfg|conf|ini|env)$/i, <FileCog key="c" />],
  [/\.(js|mjs|zs|snbt|sh|bat|cmd|ps1|mcfunction)$/i, <FileCode key="s" />],
  [/\.(log|log\.gz)$/i, <ScrollText key="l" />],
  [/\.(jar|zip|mrpack|gz|7z|rar|tar|disabled)$/i, <FileArchive key="a" />],
  [/\.(png|jpe?g|gif|webp|bmp|ico)$/i, <FileImage key="i" />],
  [/\.(dat|dat_old|mca|mcr|nbt|mcc)$/i, <Database key="d" />],
  [/\.(txt|md|lang)$/i, <FileText key="t" />]
]
const BINARY = /\.(jar|zip|mrpack|gz|7z|rar|tar|disabled|png|jpe?g|gif|webp|bmp|ico|dat|dat_old|mca|mcr|nbt|mcc|db|sqlite|so|dll|exe|class|ogg|mp3|wav)$/i

function EntryIcon({ e }: { e: Pick<FmchFileEntry, 'name' | 'dir'> }) {
  if (e.dir) return <Folder />
  return <>{ICONS.find(([re]) => re.test(e.name))?.[1] ?? <File />}</>
}

/** Whether the editor can open it: not a known binary type, not marked as one, and small enough for the relay. */
function textLike(e: FmchFileEntry): boolean {
  if (e.dir || BINARY.test(e.name)) return false
  if (e.size != null && e.size > TEXT_MAX) return false
  const mime = e.mime ?? ''
  return !mime || mime.startsWith('text/') || /json|xml|yaml|toml|javascript|x-sh|properties|empty/.test(mime)
}

interface Props {
  s: FmchServer
  /** The folder it starts in and can't go above ('/' for the whole server). */
  root?: string
  /** The breadcrumb's first part. */
  rootLabel?: string
  /** Uploads offer only .jar files (the Mods/Plugins tab). */
  jars?: boolean
  /** Shown when `root` doesn't exist on the server, with a way to make it. */
  missing?: ReactNode
}

export default function FmchFiles({ s, root = '/', rootLabel, jars, missing }: Props) {
  const f = useFmch()
  const { toast } = useStore()
  const [dir, setDir] = useState(root)
  const [entries, setEntries] = useState<FmchFileEntry[]>()
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [loadError, setLoadError] = useState<string>()
  const [notFound, setNotFound] = useState(false)
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState<string>()
  const [open, setOpen] = useState<FmchFileEntry>()
  const [naming, setNaming] = useState<{ kind: 'folder' } | { kind: 'rename'; entry: FmchFileEntry }>()
  const [deleting, setDeleting] = useState<FmchFileEntry>()
  const canDelete = f.has('fileDelete')
  const label = rootLabel ?? t('files.root.server')

  const load = useCallback(
    async (d: string, p = 1) => {
      try {
        const list = await api.fmch.files(s.id, d, p, PER_PAGE)
        setEntries((old) => (p === 1 ? list.entries : [...(old ?? []), ...list.entries]))
        setPage(p)
        setMore(list.hasMore)
        setLoadError(undefined)
        setNotFound(false)
      } catch (e) {
        if (p === 1) setEntries([])
        if (isFmchCode(e, 'notFound') && d === root) setNotFound(true)
        else setLoadError(fmchMessage(e))
        if (isFmchCode(e, 'bannedIp') || isFmchCode(e, 'notAvailableYet')) f.fail(e)
      }
    },
    [s.id, root, f.fail]
  )

  useEffect(() => {
    setEntries(undefined)
    setFilter('')
    void load(dir)
  }, [dir, load])

  // Folders first, then by name (the relay sorts by name only).
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return (entries ?? [])
      .filter((e) => !q || e.name.toLowerCase().includes(q))
      .sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })))
  }, [entries, filter])

  const fail = (e: unknown) => toast(fmchMessage(e), 'error')

  const upload = async () => {
    setBusy('upload')
    try {
      const done = await api.fmch.upload(s.id, dir, t(jars ? 'servers.fmch.files.uploadJarTitle' : 'servers.fmch.files.uploadTitle'), jars)
      if (done) {
        toast(t('servers.fmch.files.uploaded', { name: done.name, size: bytes(done.bytes) }), 'success')
        await load(dir)
      }
    } catch (e) {
      fail(e)
    } finally {
      setBusy(undefined)
    }
  }

  const download = async (e: FmchFileEntry) => {
    setBusy(e.path)
    try {
      const where = await api.fmch.download(s.id, e.path, t('servers.fmch.files.downloadTitle'))
      if (where) toast(t('servers.fmch.files.downloaded', { name: e.name }), 'success')
    } catch (err) {
      fail(err)
    } finally {
      setBusy(undefined)
    }
  }

  const openEntry = (e: FmchFileEntry) => (e.dir ? setDir(e.path) : setOpen(e))

  const menu = (e: FmchFileEntry): ContextEntry[] => [
    { label: e.dir ? t('files.open') : t('files.edit'), icon: e.dir ? <Folder /> : <Pencil />, onSelect: () => openEntry(e) },
    !e.dir && { label: t('servers.fmch.files.download'), icon: <Download />, onSelect: () => void download(e) },
    { label: t('menu.rename'), icon: <TextCursorInput />, onSelect: () => setNaming({ kind: 'rename', entry: e }) },
    '-',
    { label: t('common.delete'), icon: <Trash2 />, danger: true, disabled: !canDelete, hint: canDelete ? undefined : t('servers.fmch.notYet'), onSelect: () => setDeleting(e) }
  ]

  if (open)
    return (
      <FmchEditor
        s={s}
        entry={open}
        rootLabel={label}
        root={root}
        onClose={(changed) => {
          setOpen(undefined)
          if (changed) void load(dir)
        }}
        onCrumb={(d) => {
          setOpen(undefined)
          setDir(d)
        }}
        onDownload={() => void download(open)}
      />
    )

  if (notFound && missing) return <>{missing}</>

  const below = dir === root ? [] : dir.slice(root === '/' ? 1 : root.length + 1).split('/')
  return (
    <div className="fm fmch-fm">
      <div className="toolbar fm-bar">
        <nav className="fm-crumbs" aria-label={t('files.path')}>
          <button onClick={() => setDir(root)}>
            <HardDrive /> {label}
          </button>
          {below.map((c, i) => {
            const path = joinPath(root, below.slice(0, i + 1).join('/'))
            return (
              <span key={path} className="fm-crumb">
                <ChevronRight />
                {i === below.length - 1 ? <b>{c}</b> : <button onClick={() => setDir(path)}>{c}</button>}
              </span>
            )
          })}
        </nav>
        <div className="grow" />
        <div className="search fm-filter">
          <Search />
          <input className="input" placeholder={t('files.filter')} value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        <button className="btn icon" title={t('files.newFolder')} aria-label={t('files.newFolder')} onClick={() => setNaming({ kind: 'folder' })}>
          <FolderPlus />
        </button>
        <button className="btn" disabled={busy === 'upload'} onClick={() => void upload()}>
          {busy === 'upload' ? <Loader2 className="spin" /> : <Upload />} {jars ? t('servers.fmch.files.uploadJar') : t('servers.fmch.files.upload')}
        </button>
        <div className="toolbar-divider" />
        <button className="btn icon" title={t('common.refresh')} aria-label={t('common.refresh')} onClick={() => void load(dir)}>
          <RefreshCw />
        </button>
      </div>

      <div className="fm-list" role="grid" aria-label={t('files.label')}>
        <div className="fm-head" role="row">
          <span className="fm-ico" />
          <span className="fmch-fm-col">{t('files.col.name')}</span>
          <span className="fmch-fm-col">{t('files.col.size')}</span>
          <span className="fmch-fm-col">{t('files.col.modified')}</span>
          <span />
        </div>
        {dir !== root && (
          <div className="fm-row up" role="row" onClick={() => setDir(parentOf(dir))}>
            <span className="fm-ico">
              <ArrowUp />
            </span>
            <span className="fm-name">..</span>
          </div>
        )}
        {!entries && (
          <div className="fm-empty">
            <Loader2 className="spin" />
          </div>
        )}
        {loadError && (
          <div className="callout danger fm-callout">
            <AlertTriangle />
            <span className="grow">{loadError}</span>
            <button className="btn sm" onClick={() => void load(dir)}>
              <RefreshCw /> {t('common.retry')}
            </button>
          </div>
        )}
        {entries && !loadError && !shown.length && <Empty icon={<HardDrive />} title={filter ? t('files.noMatch') : t('files.emptyFolder')} />}
        {shown.map((e) => (
          <div
            key={e.path}
            className="fm-row"
            role="row"
            tabIndex={0}
            onDoubleClick={() => openEntry(e)}
            onClick={() => e.dir && setDir(e.path)}
            onKeyDown={(ev) => ev.key === 'Enter' && ev.target === ev.currentTarget && openEntry(e)}
            onContextMenu={(ev) => openContextMenu(ev, menu(e))}
          >
            <span className={`fm-ico ${e.dir ? 'dir' : ''}`}>{busy === e.path ? <Loader2 className="spin" /> : <EntryIcon e={e} />}</span>
            <span className="fm-name ellipsis" title={e.name}>
              {e.name}
            </span>
            <span className="fm-size">{e.dir || e.size == null ? '' : bytes(e.size)}</span>
            <span className="fm-time" title={e.modified ? new Date(e.modified * 1000).toLocaleString() : undefined}>
              {e.modified ? timeAgo(e.modified * 1000) : ''}
            </span>
            <MoreButton className="sm ghost fmch-fm-more" items={() => menu(e)} title={e.name} />
          </div>
        ))}
        {more && (
          <div className="fmch-fm-more-row">
            <button className="btn sm" onClick={() => void load(dir, page + 1)}>
              {t('servers.fmch.files.loadMore')}
            </button>
          </div>
        )}
      </div>
      <p className="hint fm-hint">{t('servers.fmch.files.hint')}</p>

      {naming && (
        <NameModal
          title={naming.kind === 'folder' ? t('files.newFolder') : t('servers.fmch.files.renameTitle', { name: naming.entry.name })}
          initial={naming.kind === 'rename' ? naming.entry.name : ''}
          confirm={naming.kind === 'folder' ? t('files.create') : t('common.rename')}
          taken={(n) => !!entries?.some((e) => e.name.toLowerCase() === n.toLowerCase() && (naming.kind === 'folder' || e.path !== naming.entry.path))}
          onClose={() => setNaming(undefined)}
          onDone={async (name) => {
            if (naming.kind === 'folder') await api.fmch.mkdir(s.id, dir, name)
            else if (name !== naming.entry.name) await api.fmch.rename(s.id, dir, naming.entry.name, name)
            await load(dir)
          }}
        />
      )}
      {deleting && (
        <ConfirmModal
          title={t('files.trash.titleOne')}
          body={rich('servers.fmch.files.deleteBody', { file: (x) => <b className="mono">{x}</b> }, { name: deleting.name })}
          confirm={t('common.delete')}
          onConfirm={async () => {
            try {
              await api.fmch.deleteFiles(s.id, dir, [deleting.name])
            } catch (e) {
              f.fail(e)
            }
            await load(dir)
          }}
          onClose={() => setDeleting(undefined)}
        />
      )}
    </div>
  )
}

/** A name for a new folder or a rename, checked as the relay will. */
function NameModal({ title, initial, confirm, taken, onDone, onClose }: { title: string; initial: string; confirm: string; taken: (name: string) => boolean; onDone: (name: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    const dot = initial.lastIndexOf('.')
    el.setSelectionRange(0, dot > 0 ? dot : initial.length)
  }, [initial])
  const trimmed = name.trim()
  const problem = !trimmed ? undefined : !fmchNameOk(trimmed) ? t('files.badName', { name: trimmed }) : trimmed !== initial && taken(trimmed) ? t('files.taken', { name: trimmed }) : undefined
  const submit = async () => {
    if (!trimmed || problem || busy) return
    setBusy(true)
    try {
      await onDone(trimmed)
      onClose()
    } catch (e) {
      setError(fmchMessage(e))
      setBusy(false)
    }
  }
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!trimmed || !!problem || busy} onClick={() => void submit()}>
            {busy && <Loader2 className="spin" />} {confirm}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="label">{t('files.name')}</span>
        <input
          ref={ref}
          className="input"
          value={name}
          placeholder={t('files.folderPlaceholder')}
          onChange={(e) => {
            setName(e.target.value)
            setError(undefined)
          }}
          onKeyDown={(e) => e.key === 'Enter' && void submit()}
        />
      </label>
      {(problem || error) && <p className="fm-error">{problem ?? error}</p>}
    </Modal>
  )
}

/** A file opened from the list: the editor for text, else what it is with Download. */
function FmchEditor({
  s,
  entry,
  root,
  rootLabel,
  onClose,
  onCrumb,
  onDownload
}: {
  s: FmchServer
  entry: FmchFileEntry
  root: string
  rootLabel: string
  onClose: (changed: boolean) => void
  onCrumb: (dir: string) => void
  onDownload: () => void
}) {
  const { toast } = useStore()
  const [text, setText] = useState<string>()
  const [why, setWhy] = useState<'binary' | 'tooLarge' | string>(textLike(entry) ? '' : entry.size != null && entry.size > TEXT_MAX ? 'tooLarge' : 'binary')
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmClose, setConfirmClose] = useState<() => void>()
  const changed = useRef(false)
  const editor = useRef<CodeEditorHandle>(null)
  const crlf = useMemo(() => /\r\n/.test(text ?? ''), [text])

  useEffect(() => {
    if (why) return
    let gone = false
    api.fmch.readFile(s.id, entry.path).then(
      (file) => {
        if (gone) return
        // Text with NUL characters isn't text.
        if (file.content.includes('\u0000')) setWhy('binary')
        else setText(file.content)
      },
      (e) => !gone && setWhy(isFmchCode(e, 'tooLarge') ? 'tooLarge' : fmchMessage(e))
    )
    return () => {
      gone = true
    }
  }, [s.id, entry.path])

  const save = async () => {
    if (!editor.current || saving) return
    let next = editor.current.text()
    if (crlf) next = next.replace(/\r?\n/g, '\r\n')
    setSaving(true)
    try {
      await api.fmch.writeFile(s.id, entry.path, next)
      editor.current?.markSaved()
      changed.current = true
      toast(t('files.saved', { name: entry.name }))
    } catch (e) {
      toast(fmchMessage(e), 'error')
    } finally {
      setSaving(false)
    }
  }
  const saveRef = useRef(save)
  saveRef.current = save
  const guard = (then: () => void) => (dirty ? setConfirmClose(() => then) : then())

  const dir = parentOf(entry.path)
  const below = dir === root ? [] : dir.slice(root === '/' ? 1 : root.length + 1).split('/')
  const running = s.status === 'online' || s.status === 'starting'
  return (
    <div className="fm fm-editor">
      <div className="toolbar fm-bar">
        <button className="btn icon" title={t('files.backToFiles')} aria-label={t('files.backToFiles')} onClick={() => guard(() => onClose(changed.current))}>
          <ArrowLeft />
        </button>
        <nav className="fm-crumbs" aria-label={t('files.path')}>
          <button onClick={() => guard(() => onCrumb(root))}>
            <HardDrive /> {rootLabel}
          </button>
          {below.map((c, i) => {
            const path = joinPath(root, below.slice(0, i + 1).join('/'))
            return (
              <span key={path} className="fm-crumb">
                <ChevronRight />
                <button onClick={() => guard(() => onCrumb(path))}>{c}</button>
              </span>
            )
          })}
          <span className="fm-crumb">
            <ChevronRight />
            <b>{entry.name}</b>
          </span>
        </nav>
        {dirty && (
          <span className="fm-dirty" title={t('files.editor.unsavedHint')}>
            <i /> {t('files.editor.unsaved')}
          </span>
        )}
        <div className="grow" />
        {text != null && (
          <button className="btn icon" title={t('files.editor.searchHint')} aria-label={t('files.editor.searchHint')} onClick={() => editor.current?.openSearch()}>
            <Search />
          </button>
        )}
        <button className="btn icon" title={t('servers.fmch.files.download')} aria-label={t('servers.fmch.files.download')} onClick={onDownload}>
          <Download />
        </button>
        {text != null && (
          <button className="btn primary" disabled={!dirty || saving} title={t('files.editor.saveHint')} onClick={() => void save()}>
            {saving ? <Loader2 className="spin" /> : <Save />} {t('common.save')}
          </button>
        )}
      </div>

      {running && text != null && (
        <div className="callout fm-callout">
          <AlertTriangle />
          <span>{entry.path === '/server.properties' ? t('files.notice.serverProperties') : t('files.notice.serverRunning')}</span>
        </div>
      )}

      {why ? (
        <div className="fm-info">
          <div className="fm-info-ico">
            <EntryIcon e={entry} />
          </div>
          <h3>{entry.name}</h3>
          <p className="muted">{why === 'binary' ? t('servers.fmch.files.binary') : why === 'tooLarge' ? t('servers.fmch.files.tooLarge') : why}</p>
          <dl>
            {entry.size != null && (
              <>
                <dt>{t('files.col.size')}</dt>
                <dd>{bytes(entry.size)}</dd>
              </>
            )}
            {entry.modified != null && (
              <>
                <dt>{t('files.col.modified')}</dt>
                <dd>{new Date(entry.modified * 1000).toLocaleString()}</dd>
              </>
            )}
            <dt>{t('files.path')}</dt>
            <dd className="mono">{entry.path}</dd>
          </dl>
          <button className="btn" onClick={onDownload}>
            <Download /> {t('servers.fmch.files.download')}
          </button>
        </div>
      ) : text == null ? (
        <div className="fm-empty">
          <Loader2 className="spin" />
        </div>
      ) : (
        <div className="fm-code-wrap">
          <Suspense
            fallback={
              <div className="fm-empty">
                <Loader2 className="spin" />
              </div>
            }
          >
            <CodeEditor ref={editor} initial={text} name={entry.name} onDirty={setDirty} onSave={() => void saveRef.current()} />
          </Suspense>
        </div>
      )}

      {confirmClose && (
        <ConfirmModal
          title={t('files.discard.title')}
          body={rich('files.discard.body', { file: (x) => <b className="mono">{x}</b> }, { name: entry.name })}
          confirm={t('files.discard.confirm')}
          onConfirm={confirmClose}
          onClose={() => setConfirmClose(undefined)}
        />
      )}
    </div>
  )
}
