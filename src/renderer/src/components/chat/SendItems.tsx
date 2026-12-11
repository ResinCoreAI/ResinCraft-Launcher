// Choosing what of an instance goes to a chat, and looking over what came in before anything is added
// (content/send.rs).
// - SendPicker: the instance's things by category (mods, resource packs, shaders, worlds, configs and options),
//   each category and each item with its own checkbox. Sending a whole instance shows it under Advanced (everything
//   ticked but worlds); sending chosen things shows their categories with those ticked.
// - ReceiveModal: what was sent (a mod's version link, a .jar, .resinrp, .resinshader or .rcworld), with names,
//   versions, sizes and what doesn't fit the instance picked; Add puts the ticked ones in, Decline adds nothing.
// - PackReviewModal: the same look over a whole instance (.resinpack) before it's added to the Library.
import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight, Loader2, Package } from 'lucide-react'
import type { ChatFile, SendCategory, SendIncoming, SendItem, SendReceived, SendSelection, BackupInfo } from '@shared/types'
import { api } from '../../api'
import { useStore } from '../../store'
import { t } from '../../i18n'
import { Modal } from '../ui'

export const CATEGORIES: SendCategory[] = ['mods', 'resourcepacks', 'shaders', 'worlds', 'config']
const CATEGORY_LABEL: Record<SendCategory, () => string> = {
  mods: () => t('chat.send.cat.mods'),
  resourcepacks: () => t('chat.send.cat.resourcepacks'),
  shaders: () => t('chat.send.cat.shaders'),
  worlds: () => t('chat.send.cat.worlds'),
  config: () => t('chat.send.cat.config')
}
export const categoryLabel = (c: SendCategory) => CATEGORY_LABEL[c]()

/** A loader's name as players know it ("neoforge" → "NeoForge"). */
const LOADER_NAME: Record<string, string> = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge', liteloader: 'LiteLoader', vanilla: 'Vanilla', horizon: 'Horizon', legacyfabric: 'Legacy Fabric', ornithe: 'Ornithe' }
export const loaderName = (l: string) => LOADER_NAME[l.toLowerCase()] ?? l

export const bytesText = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : n >= 1000 ? `${Math.round(n / 1000)} KB` : `${n} B`)

/** Files that go to an instance from the chat: mods, packs, shaders and worlds sent from a launcher. */
export const RECEIVABLE = /\.(jar|resinrp|resinshader|rcworld)$/i
/** A mod's link to one version: …/mod/<project>?v=<version>. */
const VERSION_LINK = /(?:https?:\/\/(?:[a-z0-9-]+\.)*rscraft\.resincore\.tech\/mod\/|resincraft:\/\/mod\/)([^\s<>"?#]+)\?v=([^\s<>"#&]+)/gi
export function versionLinks(text: string): { projectId: string; versionId: string }[] {
  const seen = new Set<string>()
  const out: { projectId: string; versionId: string }[] = []
  for (const m of text.replace(/```[\s\S]*?```/g, ' ').matchAll(VERSION_LINK)) {
    const projectId = decodeURIComponent(m[1])
    const versionId = decodeURIComponent(m[2]).replace(/[).,!]+$/, '')
    if (!projectId || !versionId || seen.has(`${projectId}@${versionId}`)) continue
    seen.add(`${projectId}@${versionId}`)
    out.push({ projectId, versionId })
  }
  return out
}

/** Picks per category and item. `categories`: which to show (default all that the instance has). */
export function SendPicker({ items, value, onChange, categories = CATEGORIES }: { items: SendItem[]; value: SendSelection; onChange: (v: SendSelection) => void; categories?: SendCategory[] }) {
  const [open, setOpen] = useState<Set<SendCategory>>(() => new Set(categories.length === 1 ? categories : []))
  const shown = categories.filter((c) => items.some((i) => i.category === c))
  const has = (c: SendCategory, key: string) => (value[c] ?? []).includes(key)
  const set = (c: SendCategory, keys: string[]) => onChange({ ...value, [c]: keys })
  if (shown.length === 0) return <p className="hint">{t('chat.send.nothingHere')}</p>
  return (
    <div className="send-picker">
      {shown.map((c) => {
        const list = items.filter((i) => i.category === c)
        const picked = list.filter((i) => has(c, i.key))
        const all = picked.length === list.length
        const expanded = open.has(c)
        return (
          <div key={c} className="send-cat">
            <div className="send-cat-head">
              <input
                type="checkbox"
                aria-label={categoryLabel(c)}
                checked={all}
                ref={(el) => {
                  if (el) el.indeterminate = picked.length > 0 && !all
                }}
                onChange={() => set(c, all ? [] : list.map((i) => i.key))}
              />
              <button className="send-cat-toggle" aria-expanded={expanded} onClick={() => setOpen((s) => (s.has(c) ? new Set([...s].filter((x) => x !== c)) : new Set([...s, c])))}>
                {expanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                <b>{categoryLabel(c)}</b>
                <span className="hint">{t('chat.send.catCount', { picked: picked.length, count: list.length })}</span>
                <span className="grow" />
                <span className="hint">{bytesText(picked.reduce((n, i) => n + i.bytes, 0))}</span>
              </button>
            </div>
            {expanded && (
              <div className="chat-pick-list send-cat-items">
                {list.map((i) => (
                  <label key={i.key} className="chat-pick-row">
                    <input type="checkbox" aria-label={i.name} checked={has(c, i.key)} onChange={() => set(c, has(c, i.key) ? (value[c] ?? []).filter((k) => k !== i.key) : [...(value[c] ?? []), i.key])} />
                    <span className="grow ellipsis" title={i.key}>
                      {i.name}
                    </span>
                    {i.version && <span className="hint ellipsis send-version">{i.version}</span>}
                    <span className="hint">{bytesText(i.bytes)}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** The ticked items of `items`, as the engine takes them. */
export const picksOf = (items: SendItem[], sel: SendSelection) => items.filter((i) => (sel[i.category] ?? []).includes(i.key)).map((i) => ({ category: i.category, key: i.key }))

/** Something received to look over: a mod's version link, or a chat file. */
export type ReceiveSource = { link: { projectId: string; versionId: string } } | { file: ChatFile }

function misfitText(r: SendReceived, m: SendReceived['misfits'][number]): string {
  const names = m.what === 'loader' ? m.madeFor.map(loaderName) : m.madeFor
  const made = names.slice(0, 4).join(', ') + (names.length > 4 ? '…' : '')
  if (m.what === 'loader') return t('chat.receive.misfitLoader', { made, loader: loaderName(m.instance) })
  return r.category === 'worlds' ? t('chat.receive.misfitWorld', { made, mc: m.instance }) : t('chat.receive.misfitMc', { made, mc: m.instance })
}

export function ReceiveModal({ sources, onClose }: { sources: ReceiveSource[]; onClose: () => void }) {
  const { instances, toast, go } = useStore()
  const usable = instances.filter((i) => i.loader !== 'horizon' || sources.every((s) => !('link' in s)))
  const [target, setTarget] = useState(() => [...usable].sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))[0]?.id ?? '')
  const [incoming, setIncoming] = useState<SendIncoming[]>()
  const [rows, setRows] = useState<SendReceived[]>()
  const [off, setOff] = useState<Set<number>>(new Set())
  const [adding, setAdding] = useState(false)
  const [failed, setFailed] = useState('')

  // Chat files come down to this PC first (only to read them: nothing is added yet).
  useEffect(() => {
    let live = true
    void Promise.all(
      sources.map(async (s): Promise<SendIncoming> => ('link' in s ? { type: 'link', ...s.link } : { type: 'file', path: await api.chat.fileLocal(s.file.id), name: s.file.name }))
    ).then(
      (list) => live && setIncoming(list),
      (e) => live && setFailed((e as Error).message)
    )
    return () => {
      live = false
    }
  }, [sources])

  useEffect(() => {
    if (!incoming) return
    let live = true
    setRows(undefined)
    void api.share.inspect(incoming, target || undefined).then(
      (r) => {
        if (!live) return
        setRows(r)
        setOff(new Set(r.flatMap((x, i) => (x.error ? [i] : []))))
      },
      (e) => live && setFailed((e as Error).message)
    )
    return () => {
      live = false
    }
  }, [incoming, target])

  const chosen = (rows ?? []).flatMap((r, i) => (off.has(i) || r.error || !incoming ? [] : [incoming[i]]))
  const inst = instances.find((i) => i.id === target)
  const add = async () => {
    if (!inst) return
    setAdding(true)
    try {
      const r = await api.share.accept(chosen, inst.id)
      onClose()
      if (r.added.length)
        toast(t('chat.receive.added', { count: r.added.length, instance: inst.name }), 'success', { label: t('chat.file.openInstance'), run: () => go({ page: 'instance', id: inst.id }) })
      for (const f of r.failed) toast(t('chat.receive.failed', { name: f.name, why: f.why }), 'error')
    } catch (e) {
      toast((e as Error).message, 'error')
      setAdding(false)
    }
  }

  return (
    <Modal
      title={t('chat.receive.title')}
      subtitle={t('chat.receive.hint')}
      onClose={onClose}
      footer={
        <>
          <div className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            {t('chat.receive.decline')}
          </button>
          <button className="btn primary" disabled={!inst || !rows || chosen.length === 0 || adding} onClick={() => void add()}>
            {adding ? <Loader2 className="spin" /> : <Package />} {t('chat.receive.add', { count: chosen.length })}
          </button>
        </>
      }
    >
      <div className="chat-gift">
        {usable.length === 0 ? (
          <p className="hint">{t('chat.receive.noInstances')}</p>
        ) : (
          <label className="field">
            <span>{t('chat.receive.instance')}</span>
            <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
              {usable.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} · {i.mcVersion} {loaderName(i.loader)}
                </option>
              ))}
            </select>
          </label>
        )}
        {failed ? (
          <p className="hint bad">{failed}</p>
        ) : !rows ? (
          <p className="hint">
            <Loader2 className="spin" size={14} /> {t('chat.receive.reading')}
          </p>
        ) : (
          <div className="chat-pick-list receive-list">
            {rows.map((r, i) => (
              <label key={i} className={`chat-pick-row receive-row ${r.error ? 'off' : ''}`}>
                <input type="checkbox" aria-label={r.name} disabled={!!r.error} checked={!off.has(i) && !r.error} onChange={() => setOff((s) => (s.has(i) ? new Set([...s].filter((x) => x !== i)) : new Set([...s, i])))} />
                <span className="receive-text">
                  <span className="receive-line">
                    <b className="ellipsis">{r.name}</b>
                    {r.version && <span className="hint ellipsis send-version">{r.version}</span>}
                    <span className="grow" />
                    <span className="hint">{categoryLabel(r.category)}</span>
                    {r.bytes > 0 && <span className="hint">{bytesText(r.bytes)}</span>}
                  </span>
                  {r.error && <span className="hint bad">{t('chat.receive.unreadable', { why: r.error })}</span>}
                  {r.misfits.map((m) => (
                    <span key={m.what} className="hint warn receive-misfit">
                      <AlertTriangle size={13} /> {misfitText(r, m)}
                    </span>
                  ))}
                </span>
              </label>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}

/** A whole instance sent in chat (.resinpack): what's in it, then Add instance or Decline. */
export function PackReviewModal({ file, onClose }: { file: ChatFile; onClose: () => void }) {
  const { toast, refreshInstances, go } = useStore()
  const [info, setInfo] = useState<{ path: string; info: BackupInfo }>()
  const [failed, setFailed] = useState('')
  const [adding, setAdding] = useState(false)
  useEffect(() => {
    let live = true
    void (async () => {
      const path = await api.chat.fileLocal(file.id)
      return { path, info: await api.backup.inspect(path) }
    })().then(
      (x) => live && setInfo(x),
      (e) => live && setFailed((e as Error).message)
    )
    return () => {
      live = false
    }
  }, [file.id])
  const name = info?.info.instances[0]?.name ?? file.name.replace(/\.resinpack$/i, '')
  const groups = useMemo(() => CATEGORIES.map((c) => ({ c, list: (info?.info.send?.items ?? []).filter((i) => i.category === c) })).filter((g) => g.list.length), [info])
  const add = async () => {
    if (!info) return
    setAdding(true)
    try {
      const added = await api.backup.importShare(info.path)
      await refreshInstances()
      onClose()
      toast(t('chat.file.instanceAdded', { name: added.name }), 'success', { label: t('chat.file.openInstance'), run: () => go({ page: 'instance', id: added.id }) })
    } catch (e) {
      toast((e as Error).message, 'error')
      setAdding(false)
    }
  }
  const send = info?.info.send
  return (
    <Modal
      title={t('chat.receive.packTitle', { name })}
      onClose={onClose}
      footer={
        <>
          <div className="spacer" />
          <button className="btn ghost" onClick={onClose}>
            {t('chat.receive.decline')}
          </button>
          <button className="btn primary" disabled={!info || adding} onClick={() => void add()}>
            {adding ? <Loader2 className="spin" /> : <Package />} {t('chat.file.addInstance')}
          </button>
        </>
      }
    >
      <div className="chat-gift">
        {failed ? (
          <p className="hint bad">{failed}</p>
        ) : !info ? (
          <p className="hint">
            <Loader2 className="spin" size={14} /> {t('chat.receive.reading')}
          </p>
        ) : send ? (
          <>
            <p className="hint">{t('chat.receive.packHint', { mc: send.mc, loader: loaderName(send.loader), size: bytesText(info.info.bytes) })}</p>
            <div className="chat-pick-list receive-list">
              {groups.map((g) => (
                <div key={g.c} className="receive-group">
                  <b>
                    {categoryLabel(g.c)} <span className="hint">{g.list.length}</span>
                  </b>
                  {g.list.map((i) => (
                    <span key={i.key} className="receive-line">
                      <span className="grow ellipsis">{i.name}</span>
                      {i.version && <span className="hint ellipsis send-version">{i.version}</span>}
                      <span className="hint">{bytesText(i.bytes)}</span>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="hint">{t('chat.receive.packUnknown', { size: bytesText(info.info.bytes) })}</p>
        )}
      </div>
    </Modal>
  )
}
