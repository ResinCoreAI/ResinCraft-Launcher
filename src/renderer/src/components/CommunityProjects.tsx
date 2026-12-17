// Discover → My projects: what the player posts to ResinCraft Relay for Discover's ResinCraft source (relay
// community.rs). A project starts as a draft, gets its files (from this PC, or a modpack straight from one of the
// player's instances, packed as a .resinpack) and a picture, and goes to the admins for review; nothing shows in
// Discover before they approve it, and the answer comes in the Inbox (Team). A plugin is a .jar for server platforms
// (Paper, Velocity…) instead of mod loaders; players put it on their servers, never in an instance.
import { useEffect, useState } from 'react'
import { ArrowLeft, FileUp, ImagePlus, Loader2, Package, Plus, Send, Trash2, Upload, X } from 'lucide-react'
import type { CommunityFileInfo, CommunityKind, CommunityMine, CommunityProject, CommunityVersion } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t, type Key } from '../i18n'
import { compact, timeAgo } from '../util'
import { ConfirmModal, Modal } from './ui'
import { McVersionPicker, mcSummary } from './McVersionPicker'
import '../community.css'

const KINDS: { value: CommunityKind; key: Key }[] = [
  { value: 'modpack', key: 'community.kind.modpack' },
  { value: 'mod', key: 'community.kind.mod' },
  { value: 'resourcepack', key: 'community.kind.resourcepack' },
  { value: 'shader', key: 'community.kind.shader' },
  { value: 'plugin', key: 'community.kind.plugin' }
]
const MOD_LOADERS: [string, string][] = [
  ['fabric', 'Fabric'],
  ['quilt', 'Quilt'],
  ['forge', 'Forge'],
  ['neoforge', 'NeoForge'],
  ['legacyfabric', 'Legacy Fabric'],
  ['ornithe', 'Ornithe'],
  ['liteloader', 'LiteLoader']
]
const SHADER_LOADERS: [string, string][] = [
  ['iris', 'Iris'],
  ['optifine', 'OptiFine'],
  ['canvas', 'Canvas']
]
/** The server platforms a plugin can run on (Modrinth's names; the engine sends them as the relay's loaders). */
export const PLUGIN_PLATFORMS: [string, string][] = [
  ['paper', 'Paper'],
  ['spigot', 'Spigot'],
  ['bukkit', 'Bukkit'],
  ['purpur', 'Purpur'],
  ['folia', 'Folia'],
  ['velocity', 'Velocity'],
  ['bungeecord', 'BungeeCord'],
  ['waterfall', 'Waterfall']
]
const MAX_CATEGORIES = 5
/** Kinds whose files must say what they run on. */
const NEEDS_LOADERS: CommunityKind[] = ['mod', 'plugin']

const kindLabel = (k: CommunityKind) => t(KINDS.find((x) => x.value === k)?.key ?? 'community.kind.mod')
const size = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`)

/** A project's or file's state, as a chip. */
function StateChip({ state }: { state?: string }) {
  const [cls, key]: [string, Key] =
    state === 'approved'
      ? ['success', 'community.state.approved']
      : state === 'pending'
        ? ['warn', 'community.state.pending']
        : state === 'rejected'
          ? ['danger', 'community.state.rejected']
          : state === 'removed'
            ? ['danger', 'community.state.removed']
            : ['', 'community.state.draft']
  return <span className={`chip ${cls}`}>{t(key)}</span>
}

export function CommunityProjects({
  onClose,
  categoryOptions,
  categoryLabel
}: {
  onClose: () => void
  /** Discover's Category filter choices by kind, and their names. */
  categoryOptions: Partial<Record<string, string[]>>
  categoryLabel: (c: string) => string
}) {
  const { toast } = useStore()
  const [data, setData] = useState<CommunityMine>()
  const [error, setError] = useState<string>()
  /** The project being edited: its id, or "new". */
  const [open, setOpen] = useState<string | null>(null)

  const load = async () => {
    try {
      setData(await api.community.mine())
      setError(undefined)
    } catch (e) {
      setError((e as Error).message)
    }
  }
  useEffect(() => {
    void load()
  }, [])

  const project = open && open !== 'new' ? data?.projects.find((p) => p.id === open) : undefined
  return (
    <Modal title={t('community.mine.title')} subtitle={t('community.mine.subtitle')} onClose={onClose} wide>
      {error && <div className="callout danger">{error}</div>}
      {!data && !error && <div className="skeleton" style={{ height: 120 }} />}
      {data && !data.on && <div className="callout">{t('community.mine.off')}</div>}
      {data && open ? (
        <ProjectEditor
          key={open}
          project={project}
          maxFile={data.maxFile}
          categoryOptions={categoryOptions}
          categoryLabel={categoryLabel}
          onBack={() => setOpen(null)}
          onChanged={async (id) => {
            await load()
            if (id) setOpen(id)
          }}
          onDeleted={async () => {
            setOpen(null)
            await load()
            toast(t('community.deleted'), 'success')
          }}
        />
      ) : (
        data && (
          <>
            <div className="row">
              <span className="hint grow">{t('community.mine.how')}</span>
              <button className="btn primary" disabled={!data.on} onClick={() => setOpen('new')}>
                <Plus /> {t('community.mine.new')}
              </button>
            </div>
            {data.projects.length === 0 ? (
              <div className="hint cp-empty">{t('community.mine.none')}</div>
            ) : (
              <div className="cp-list">
                {data.projects.map((p) => (
                  <button key={p.id} className="cp-row" onClick={() => setOpen(p.id)}>
                    {p.icon ? <img className="cp-icon" src={p.icon} alt="" /> : <span className="cp-icon cp-noicon"><Package /></span>}
                    <span className="grow cp-text">
                      <b className="ellipsis">{p.title}</b>
                      <span className="hint ellipsis">
                        {kindLabel(p.kind)} · {t('community.files', { count: p.versions.length })}
                        {p.downloads ? ` · ${t('community.downloads', { count: compact(p.downloads) })}` : ''}
                      </span>
                      {p.reason && (p.state === 'rejected' || p.state === 'removed') && <span className="hint bad ellipsis">{p.reason}</span>}
                    </span>
                    <StateChip state={p.state} />
                  </button>
                ))}
              </div>
            )}
          </>
        )
      )}
    </Modal>
  )
}

function ProjectEditor({
  project,
  maxFile,
  categoryOptions,
  categoryLabel,
  onBack,
  onChanged,
  onDeleted
}: {
  project?: CommunityProject
  maxFile: number
  categoryOptions: Partial<Record<string, string[]>>
  categoryLabel: (c: string) => string
  onBack: () => void
  onChanged: (id?: string) => Promise<void>
  onDeleted: () => Promise<void>
}) {
  const { toast } = useStore()
  const [kind, setKind] = useState<CommunityKind>(project?.kind ?? 'modpack')
  const [title, setTitle] = useState(project?.title ?? '')
  const [summary, setSummary] = useState(project?.summary ?? '')
  const [body, setBody] = useState(project?.body ?? '')
  const [categories, setCategories] = useState<string[]>(project?.categories ?? [])
  const [busy, setBusy] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const run = async (what: string, work: () => Promise<void>) => {
    setBusy(what)
    try {
      await work()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }
  const save = () =>
    run('save', async () => {
      const p = await api.community.save({ id: project?.id, kind: project ? undefined : kind, title: title.trim(), summary: summary.trim(), body, categories })
      toast(t(project ? 'community.saved' : 'community.created'), 'success')
      await onChanged(p.id)
    })
  const icon = () =>
    run('icon', async () => {
      const path = await api.community.pickIcon()
      if (!path || !project) return
      await api.community.uploadIcon(project.id, path)
      await onChanged(project.id)
    })
  const submit = () =>
    run('submit', async () => {
      await api.community.submit(project!.id)
      toast(t('community.submitted'), 'success')
      await onChanged(project!.id)
    })
  const options = categoryOptions[kind] ?? []
  const canSubmit = !!project && (project.state === 'draft' || project.state === 'rejected') && project.versions.some((v) => v.state !== 'rejected')
  const changed = !project || title !== project.title || summary !== project.summary || body !== project.body || categories.join() !== project.categories.join()
  const valid = title.trim().length >= 3 && summary.trim().length >= 10

  return (
    <div className="cp-editor">
      <div className="row">
        <button className="btn ghost sm" onClick={onBack}>
          <ArrowLeft /> {t('community.mine.back')}
        </button>
        <span className="grow" />
        {project && <StateChip state={project.state} />}
      </div>
      {project?.state === 'pending' && <div className="callout">{t('community.state.pendingHint')}</div>}
      {project?.state === 'approved' && <div className="callout">{t(project.reviewsUpdates ? 'community.state.approvedReview' : 'community.state.approvedTrusted')}</div>}
      {project?.state === 'rejected' && <div className="callout danger">{t('community.state.rejectedHint', { reason: project.reason ?? '' })}</div>}
      {project?.state === 'removed' && <div className="callout danger">{t('community.state.removedHint', { reason: project.reason ?? '' })}</div>}

      <div className="cp-head">
        <button className="cp-icon big" onClick={() => void icon()} disabled={!project || !!busy} title={project ? t('community.icon') : t('community.iconLater')}>
          {busy === 'icon' ? <Loader2 className="spin" /> : project?.icon ? <img src={project.icon} alt="" /> : <ImagePlus />}
        </button>
        <div className="grow cp-fields">
          {!project && (
            <label className="field">
              <span>{t('community.field.kind')}</span>
              <select className="select" value={kind} onChange={(e) => (setKind(e.target.value as CommunityKind), setCategories([]))}>
                {KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {t(k.key)}
                  </option>
                ))}
              </select>
              {kind === 'plugin' && <span className="hint">{t('community.kind.pluginHint')}</span>}
            </label>
          )}
          <label className="field">
            <span>{t('community.field.title')}</span>
            <input className="input" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder={t('community.field.titlePlaceholder')} />
          </label>
          <label className="field">
            <span>{t('community.field.summary')}</span>
            <input className="input" value={summary} maxLength={200} onChange={(e) => setSummary(e.target.value)} placeholder={t('community.field.summaryPlaceholder')} />
          </label>
        </div>
      </div>
      <label className="field">
        <span>{t('community.field.body')}</span>
        <textarea className="input cp-body" value={body} maxLength={20000} rows={8} onChange={(e) => setBody(e.target.value)} placeholder={t('community.field.bodyPlaceholder')} />
      </label>
      {options.length > 0 && (
        <div className="field">
          <span>{t('community.field.categories', { max: MAX_CATEGORIES })}</span>
          <div className="cp-cats">
            {options.map((c) => {
              const on = categories.includes(c)
              return (
                <button
                  key={c}
                  type="button"
                  className={`chip-toggle ${on ? 'on' : ''}`}
                  aria-pressed={on}
                  disabled={!on && categories.length >= MAX_CATEGORIES}
                  onClick={() => setCategories((l) => (on ? l.filter((x) => x !== c) : [...l, c]))}
                >
                  {categoryLabel(c)}
                </button>
              )
            })}
          </div>
        </div>
      )}
      <div className="row">
        {project && (
          <button className="btn ghost danger" onClick={() => setDeleting(true)} disabled={!!busy}>
            <Trash2 /> {t('community.delete')}
          </button>
        )}
        <span className="grow" />
        <button className="btn" disabled={!valid || !changed || !!busy || project?.state === 'removed'} onClick={() => void save()}>
          {busy === 'save' && <Loader2 className="spin" />} {t(project ? 'community.save' : 'community.create')}
        </button>
        {project && (
          <button className="btn primary" disabled={!canSubmit || changed || !!busy} title={canSubmit ? undefined : t('community.submitHint')} onClick={() => void submit()}>
            {busy === 'submit' ? <Loader2 className="spin" /> : <Send />} {t('community.submit')}
          </button>
        )}
      </div>

      {project && (
        <>
          <h3 className="cp-section">{t('community.files.title')}</h3>
          {project.versions.length === 0 && <div className="hint">{t('community.files.none')}</div>}
          {byName(project.versions).map(([name, list]) => (
            <div key={name} className={list.length > 1 ? 'cp-vgroup' : undefined}>
              {list.length > 1 && (
                <div className="row cp-vgroup-head">
                  <b>{name}</b>
                  <span className="hint">{t('community.files', { count: list.length })}</span>
                </div>
              )}
              {list.map((v) => (
                <VersionRow key={v.id} v={v} grouped={list.length > 1} onDelete={() => run('v' + v.id, async () => (await api.community.deleteVersion(v.id), await onChanged(project.id)))} busy={busy === 'v' + v.id} />
              ))}
            </div>
          ))}
          {project.state !== 'removed' && <AddFile project={project} maxFile={maxFile} onAdded={() => onChanged(project.id)} />}
        </>
      )}
      {deleting && project && (
        <ConfirmModal
          title={t('community.deleteTitle', { name: project.title })}
          body={t('community.deleteBody')}
          confirm={t('community.delete')}
          onConfirm={() => void run('delete', async () => (await api.community.delete(project.id), await onDeleted()))}
          onClose={() => setDeleting(false)}
        />
      )}
    </div>
  )
}

/** A project's files grouped by version name, in the order they came (newest first): one version, several files. */
function byName(versions: CommunityVersion[]): [string, CommunityVersion[]][] {
  const out: [string, CommunityVersion[]][] = []
  for (const v of versions) {
    const g = out.find(([n]) => n === v.name)
    if (g) g[1].push(v)
    else out.push([v.name, [v]])
  }
  return out
}

const loaderLabel = (l: string) => [...MOD_LOADERS, ...SHADER_LOADERS].find(([v]) => v === l)?.[1] ?? l

function VersionRow({ v, onDelete, busy, grouped }: { v: CommunityVersion; onDelete: () => void; busy: boolean; grouped?: boolean }) {
  return (
    <div className="cp-version">
      <div className="grow cp-text">
        <div className="row">
          <b>{grouped ? v.loaders.map(loaderLabel).join(', ') || v.fileName : v.name}</b>
          <StateChip state={v.state} />
        </div>
        <span className="hint ellipsis">
          {v.fileName} · {size(v.size)} · {mcSummary(v.mc)}
          {!grouped && v.loaders.length ? ` · ${v.loaders.map(loaderLabel).join(', ')}` : ''} · {timeAgo(v.created * 1000)}
        </span>
        {v.reason && <span className="hint bad">{v.reason}</span>}
      </div>
      <button className="btn ghost icon sm" onClick={onDelete} disabled={busy} aria-label={t('community.files.delete')} title={t('community.files.delete')}>
        {busy ? <Loader2 className="spin" /> : <Trash2 />}
      </button>
    </div>
  )
}

/** A file picked on this PC, read for what it says about itself, waiting to be posted. */
interface Draft {
  key: string
  path: string
  fileName: string
  version: string
  mc: string[]
  loaders: string[]
  note: CommunityFileInfo['note']
  reading: boolean
}
/** At most this many files are posted at once (the relay takes 20 uploads an hour). */
const MAX_DRAFTS = 20

/** New files for a project: several from this PC at once, each read for its version, Minecraft versions and loaders
 *  (as Modrinth does), or (a modpack) one of the player's instances packed as a .resinpack. */
function AddFile({ project, maxFile, onAdded }: { project: CommunityProject; maxFile: number; onAdded: () => Promise<void> }) {
  const { toast, instances } = useStore()
  const modpack = project.kind === 'modpack'
  const [from, setFrom] = useState<'instance' | 'file'>(modpack ? 'instance' : 'file')
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [instanceId, setInstanceId] = useState(instances[0]?.id ?? '')
  const [packVersion, setPackVersion] = useState('1.0.0')
  const [changelog, setChangelog] = useState('')
  const [busy, setBusy] = useState(false)
  const [releases, setReleases] = useState<string[]>([])
  useEffect(() => {
    api.versions
      .list()
      .then((v) => setReleases(v.filter((x) => x.type === 'release').map((x) => x.id)))
      .catch(() => {})
  }, [])
  const loaderChoices =
    project.kind === 'mod' || project.kind === 'modpack' ? MOD_LOADERS : project.kind === 'shader' ? SHADER_LOADERS : project.kind === 'plugin' ? PLUGIN_PLATFORMS : []
  const fromInstance = modpack && from === 'instance'
  const draftReady = (d: Draft) => !d.reading && !!d.version.trim() && d.mc.length > 0 && !(NEEDS_LOADERS.includes(project.kind) && d.loaders.length === 0)
  const ready = fromInstance ? !!packVersion.trim() && !!instanceId : drafts.length > 0 && drafts.every(draftReady)
  const patch = (key: string, p: Partial<Draft>) => setDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...p } : d)))
  const pick = async () => {
    const paths = await api.community.pickFiles(project.kind).catch((e) => (toast((e as Error).message, 'error'), [] as string[]))
    const fresh = paths.filter((p) => !drafts.some((d) => d.path === p))
    if (drafts.length + fresh.length > MAX_DRAFTS) toast(t('community.files.tooMany', { max: MAX_DRAFTS }), 'error')
    const added: Draft[] = fresh.slice(0, Math.max(0, MAX_DRAFTS - drafts.length)).map((path) => ({
      key: `${path}:${Date.now()}`,
      path,
      fileName: path.split(/[\\/]/).pop() ?? path,
      version: drafts[drafts.length - 1]?.version ?? '1.0.0',
      mc: [],
      loaders: [],
      note: null,
      reading: true
    }))
    setDrafts((list) => [...list, ...added])
    for (const d of added) {
      api.community
        .inspect(d.path, project.kind)
        .then((info) => {
          const loaders = info.loaders.filter((l) => loaderChoices.some(([v]) => v === l))
          patch(d.key, { reading: false, version: info.version ?? d.version, mc: info.mc, loaders, note: info.note })
        })
        .catch(() => patch(d.key, { reading: false, note: 'noInfo' }))
    }
  }
  const send = async () => {
    setBusy(true)
    let posted = 0
    try {
      if (fromInstance) {
        await api.community.uploadInstance(project.id, instanceId, packVersion.trim(), changelog.trim())
        posted = 1
      } else {
        // One at a time, so a failed one stops the rest and stays in the list.
        for (const d of drafts) {
          await api.community.upload(project.id, d.path, d.version.trim(), d.mc.join(','), d.loaders.join(','), changelog.trim())
          posted++
          setDrafts((list) => list.filter((x) => x.key !== d.key))
        }
      }
      setChangelog('')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
      if (posted > 0) {
        toast(t('community.files.addedMany', { count: posted }), 'success')
        await onAdded()
      }
    }
  }
  return (
    <div className="cp-add">
      <b>{t('community.files.add')}</b>
      {modpack && (
        <div className="row">
          <label className="row">
            <input type="radio" checked={from === 'instance'} onChange={() => setFrom('instance')} /> {t('community.files.fromInstance')}
          </label>
          <label className="row">
            <input type="radio" checked={from === 'file'} onChange={() => setFrom('file')} /> {t('community.files.fromFile')}
          </label>
        </div>
      )}
      {fromInstance ? (
        <>
          <label className="field">
            <span>{t('community.files.instance')}</span>
            <select className="select" value={instanceId} onChange={(e) => setInstanceId(e.target.value)}>
              {instances.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.mcVersion} {i.loader})
                </option>
              ))}
            </select>
            <span className="hint">{t('community.files.instanceHint')}</span>
          </label>
          <label className="field cp-meta">
            <span>{t('community.files.version')}</span>
            <input className="input" value={packVersion} maxLength={40} onChange={(e) => setPackVersion(e.target.value)} />
          </label>
        </>
      ) : (
        <>
          <div className="row">
            <button className="btn" onClick={() => void pick()} disabled={busy || drafts.length >= MAX_DRAFTS}>
              <FileUp /> {t('community.files.pickMany')}
            </button>
            <span className="hint grow">{t('community.files.pickManyHint', { max: size(maxFile) })}</span>
          </div>
          {drafts.map((d) => (
            <div key={d.key} className="cp-draft">
              <div className="row">
                <b className="ellipsis grow" title={d.path}>
                  {d.fileName}
                </b>
                {d.reading && (
                  <span className="hint row">
                    <Loader2 className="spin" /> {t('community.files.reading')}
                  </span>
                )}
                <button className="btn ghost icon sm" onClick={() => setDrafts((list) => list.filter((x) => x.key !== d.key))} disabled={busy} aria-label={t('community.files.remove')} title={t('community.files.remove')}>
                  <X />
                </button>
              </div>
              {d.note && <span className={`hint ${d.note === 'plugin' ? 'bad' : ''}`}>{t(`community.files.note.${d.note}` as Key, { max: 40 })}</span>}
              <div className="row wrap cp-meta">
                <label className="field">
                  <span>{t('community.files.version')}</span>
                  <input className="input" value={d.version} maxLength={40} onChange={(e) => patch(d.key, { version: e.target.value })} />
                </label>
                {loaderChoices.length > 0 && (
                  <div className="field grow">
                    <span>{t(project.kind === 'shader' ? 'community.files.shaderLoaders' : project.kind === 'plugin' ? 'community.files.platforms' : 'community.files.loaders')}</span>
                    <div className="cp-cats">
                      {loaderChoices.map(([v, l]) => {
                        const on = d.loaders.includes(v)
                        return (
                          <button key={v} type="button" className={`chip-toggle ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => patch(d.key, { loaders: on ? d.loaders.filter((y) => y !== v) : [...d.loaders, v] })}>
                            {l}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
              <div className="field">
                <span>{t('community.files.mc')}</span>
                <McVersionPicker value={d.mc} releases={releases} onChange={(mc) => patch(d.key, { mc })} />
                {project.kind === 'plugin' && <span className="hint">{t('community.files.mcPluginHint')}</span>}
              </div>
            </div>
          ))}
          {drafts.length > 1 && <span className="hint">{t('community.files.sameVersion')}</span>}
        </>
      )}
      <label className="field">
        <span>{t('community.files.changelog')}</span>
        <textarea className="input" rows={3} maxLength={5000} value={changelog} onChange={(e) => setChangelog(e.target.value)} placeholder={t('community.files.changelogPlaceholder')} />
      </label>
      <div className="row">
        <span className="hint grow">
          {!fromInstance && drafts.length > 0 && !ready && !drafts.some((d) => d.reading) ? t('community.files.needs') : t(project.state === 'approved' && !project.reviewsUpdates ? 'community.files.goesUp' : 'community.files.waits')}
        </span>
        <button className="btn primary" disabled={!ready || busy} onClick={() => void send()}>
          {busy ? <Loader2 className="spin" /> : <Upload />} {fromInstance || drafts.length === 0 ? t('community.files.send') : t('community.files.sendMany', { count: drafts.length })}
        </button>
      </div>
    </div>
  )
}
