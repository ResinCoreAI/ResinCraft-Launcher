// Game libraries, like Steam's library folders: more folders (on other drives) that hold instances. The main games
// folder is always library #1. Settings → Storage lists them (add, make default, remove); new instances, modpacks and
// imports pick one ("Install to"); Instance → Settings moves an instance to another one. The engine side is
// src-tauri/src/core/gamelib.rs.
import { useEffect, useReducer, useRef, useState } from 'react'
import { AlertTriangle, ArrowRightLeft, FolderOpen, FolderPlus, FolderSearch, HardDrive, Library, Loader2, Star, Trash2, Unplug, Usb } from 'lucide-react'
import type { GameLibrary, GameLibraryCheck, Instance, StorageDrive } from '@shared/types'
import { MAIN_LIBRARY } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t, tx } from '../i18n'
import { Modal } from './ui'
import { size } from './Storage'
import '../storage.css'

/** Rough sizes for the "Install to" warning, before anything is downloaded. */
export const ESTIMATE = {
  /** A new instance's own folder with its first world (the game's shared files are in the main library). */
  instance: 300 * (1 << 20),
  /** A modpack's mods, configs and resource packs: a typical one. */
  modpack: 2 * (1 << 30)
}

// ----- The list, shared by every picker -----

let cache: GameLibrary[] | undefined
let loading: Promise<GameLibrary[] | undefined> | undefined
const subs = new Set<() => void>()

/** Asks the engine again (free space changes, a disk was plugged in) and updates every picker. */
export function reloadLibraries(): Promise<GameLibrary[] | undefined> {
  loading ??= api.storage
    .libraries()
    .then(
      (l) => {
        cache = l
        subs.forEach((f) => f())
        return l
      },
      () => cache
    )
    .finally(() => (loading = undefined))
  return loading
}

function setLibraries(l: GameLibrary[]) {
  cache = l
  subs.forEach((f) => f())
}

/** The libraries (main first); fresh ones are asked for when a component using them appears. */
export function useLibraries(): GameLibrary[] | undefined {
  const [, force] = useReducer((x: number) => x + 1, 0)
  useEffect(() => {
    subs.add(force)
    void reloadLibraries()
    return () => void subs.delete(force)
  }, [])
  return cache
}

/** "Games (E:)", the main folder's name, or the folder itself. */
export function libraryName(lib: GameLibrary): string {
  if (lib.main) return t('gamelib.main')
  const drive = lib.drive.replace(/[\\/]+$/, '')
  return lib.label ? t('gamelib.onDrive', { label: lib.label, drive }) : t('gamelib.onDriveNoLabel', { drive })
}

/** Where an instance is: its library's name (main when unknown). */
export function instanceLibrary(inst: Instance, libs: GameLibrary[] | undefined): GameLibrary | undefined {
  return libs?.find((l) => l.id === (inst.library ?? MAIN_LIBRARY))
}

const usable = (libs: GameLibrary[] | undefined) => (libs ?? []).filter((l) => !l.missing)
const defaultOf = (libs: GameLibrary[] | undefined) => (libs?.find((l) => l.isDefault && !l.missing) ?? libs?.[0])?.id ?? MAIN_LIBRARY
const tooSmall = (lib: GameLibrary, need?: number) => need != null && lib.freeBytes != null && need > lib.freeBytes

// ----- "Install to" -----

/** The library a new instance goes to: the default one until the player picks another. */
export function useInstallTarget(): [string, (id: string) => void, GameLibrary[] | undefined] {
  const libs = useLibraries()
  const [picked, setPicked] = useState<string>()
  const value = picked && libs?.some((l) => l.id === picked && !l.missing) ? picked : defaultOf(libs)
  return [value, setPicked, libs]
}

/** The "Install to" rows, each with its free space; nothing when there is only one library. */
export function InstallTo({ value, onChange, needBytes, libs }: { value: string; onChange: (id: string) => void; needBytes?: number; libs?: GameLibrary[] }) {
  if (!libs || libs.length < 2) return null
  const chosen = libs.find((l) => l.id === value)
  return (
    <div className="install-to">
      <label className="storage-label">{t('gamelib.installTo')}</label>
      <div className="storage-list">
        {libs.map((l) => (
          <LibraryRow key={l.id} lib={l} on={l.id === value} needBytes={needBytes} onPick={() => onChange(l.id)} />
        ))}
      </div>
      {chosen && tooSmall(chosen, needBytes) && (
        <div className="storage-warn install-to-warn">
          <AlertTriangle size={14} /> {t('gamelib.tooSmall', { need: size(needBytes!), free: size(chosen.freeBytes!) })}
        </div>
      )}
    </div>
  )
}

function LibraryRow({ lib, on, needBytes, onPick, note }: { lib: GameLibrary; on: boolean; needBytes?: number; onPick: () => void; note?: string }) {
  const off = lib.missing
  const used = lib.totalBytes && lib.freeBytes != null ? 1 - lib.freeBytes / lib.totalBytes : 0
  return (
    <div
      className={`java-row storage-drive ${on ? 'on' : ''} ${off ? 'disabled' : ''}`}
      role="radio"
      aria-checked={on}
      aria-disabled={off}
      tabIndex={off ? -1 : 0}
      onClick={() => !off && onPick()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !off && (e.preventDefault(), onPick())}
    >
      <span className="radio" />
      <LibIcon lib={lib} />
      <div className="grow" style={{ minWidth: 0 }}>
        <b>{libraryName(lib)}</b>
        {lib.isDefault && <span className="chip storage-chip">{t('gamelib.default')}</span>}
        {note && <span className="chip storage-chip">{note}</span>}
        <div className="hint mono ellipsis" title={lib.path}>
          {lib.path}
        </div>
        {!off && (
          <div className="storage-bar" aria-hidden>
            <span style={{ width: `${Math.round(used * 100)}%` }} className={used > 0.9 || tooSmall(lib, needBytes) ? 'full' : ''} />
          </div>
        )}
      </div>
      <span className={`hint storage-free ${tooSmall(lib, needBytes) ? 'storage-short' : ''}`}>
        {off ? t('gamelib.notConnected') : lib.freeBytes != null ? t('gamelib.free', { free: size(lib.freeBytes) }) : ''}
      </span>
    </div>
  )
}

function LibIcon({ lib }: { lib: GameLibrary }) {
  if (lib.missing) return <Unplug size={18} className="faint" />
  if (lib.removable) return <Usb size={18} className="faint" />
  return <HardDrive size={18} className="faint" />
}

// ----- Asking where one-click installs go -----

type Ask = { needBytes?: number; name?: string; resolve: (id: string | null) => void }
let host: ((a: Ask | undefined) => void) | undefined

/**
 * Where a one-click install (a modpack from Discover, an imported file) goes. With one library: undefined at once
 * (the default). With more: asks; null when the player cancels.
 */
export async function chooseLibrary(opts: { needBytes?: number; name?: string } = {}): Promise<string | undefined | null> {
  const libs = cache ?? (await reloadLibraries())
  if (!host || !libs || libs.length < 2 || usable(libs).length < 1) return undefined
  return new Promise((resolve) => host!({ ...opts, resolve }))
}

/** Mounted once (App): shows chooseLibrary's dialog. */
export function LibraryChooserHost() {
  const [ask, setAsk] = useState<Ask>()
  useEffect(() => {
    host = setAsk
    return () => {
      host = undefined
    }
  }, [])
  if (!ask) return null
  const done = (id: string | null) => {
    setAsk(undefined)
    ask.resolve(id)
  }
  return <ChooseDialog ask={ask} onDone={done} />
}

function ChooseDialog({ ask, onDone }: { ask: Ask; onDone: (id: string | null) => void }) {
  const [value, setValue, libs] = useInstallTarget()
  const chosen = libs?.find((l) => l.id === value)
  return (
    <Modal
      title={ask.name ? t('gamelib.choose.titleNamed', { name: ask.name }) : t('gamelib.choose.title')}
      subtitle={ask.needBytes ? t('gamelib.choose.estimate', { size: size(ask.needBytes) }) : undefined}
      onClose={() => onDone(null)}
      footer={
        <>
          <button className="btn ghost" onClick={() => onDone(null)}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!chosen || chosen.missing} onClick={() => onDone(value)}>
            {t('gamelib.choose.install')}
          </button>
        </>
      }
    >
      <InstallTo value={value} onChange={setValue} needBytes={ask.needBytes} libs={libs} />
    </Modal>
  )
}

// ----- Settings → Storage -----

/** The libraries card in Settings → Storage. */
export function LibrariesCard() {
  const { toast, refreshInstances } = useStore()
  const libs = useLibraries()
  const [usage, setUsage] = useState<Record<string, number>>()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<GameLibrary>()

  useEffect(() => {
    void api.storage.libraryUsage().then(setUsage, () => {})
  }, [libs?.length])

  const run = async (work: () => Promise<GameLibrary[]>, done?: string) => {
    try {
      setLibraries(await work())
      await refreshInstances()
      if (done) toast(done, 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  if (!libs) return null
  return (
    <>
      <h4 className="storage-sub">
        <Library size={15} /> {t('gamelib.title')}
      </h4>
      <p className="hint">{t('gamelib.lead')}</p>
      <div className="card">
        {libs.map((l, i) => (
          <div key={l.id} className={`setting gamelib-row ${l.missing ? 'is-missing' : ''}`}>
            <LibIcon lib={l} />
            <div className="text">
              <b>
                {t('gamelib.number', { n: i + 1 })} · {libraryName(l)}
                {l.isDefault && (
                  <span className="chip storage-chip">
                    <Star size={11} /> {t('gamelib.default')}
                  </span>
                )}
                {l.missing && <span className="chip warn storage-chip">{t('gamelib.notConnected')}</span>}
              </b>
              <div className="mono ellipsis storage-folder" title={l.path}>
                {l.path}
              </div>
              {l.missing ? (
                <div className="hint">{t('gamelib.missingHint', { count: l.instances })}</div>
              ) : (
                <>
                  <div className="storage-bar" aria-hidden>
                    <span
                      style={{ width: `${l.totalBytes ? Math.round((1 - (l.freeBytes ?? 0) / l.totalBytes) * 100) : 0}%` }}
                      className={l.totalBytes && (l.freeBytes ?? 0) / l.totalBytes < 0.1 ? 'full' : ''}
                    />
                  </div>
                  <div className="hint">
                    {l.freeBytes != null && l.totalBytes != null && t('gamelib.space', { free: size(l.freeBytes), total: size(l.totalBytes) })}
                    {' · '}
                    {t('gamelib.instances', { count: l.instances })}
                    {usage?.[l.id] != null ? ` · ${t('gamelib.uses', { size: size(usage[l.id]) })}` : usage ? '' : ' · …'}
                  </div>
                </>
              )}
            </div>
            <div className="row" style={{ flex: 'none' }}>
              <button className="btn sm ghost icon" title={t('storage.open')} disabled={l.missing} onClick={() => void api.app.showItem(l.path)}>
                <FolderOpen />
              </button>
              {!l.isDefault && (
                <button
                  className="btn sm"
                  disabled={l.missing}
                  onClick={() => void run(() => api.storage.setDefaultLibrary(l.id), t('gamelib.defaultSet', { name: libraryName(l) }))}
                >
                  <Star /> {t('gamelib.makeDefault')}
                </button>
              )}
              {!l.main && (
                <button className="btn sm ghost icon danger" title={t('gamelib.remove')} onClick={() => setRemoving(l)}>
                  <Trash2 />
                </button>
              )}
            </div>
          </div>
        ))}
        <div className="setting">
          <div className="text">
            <span className="hint">{t('gamelib.addHint')}</span>
          </div>
          <button className="btn sm" onClick={() => setAdding(true)}>
            <FolderPlus /> {t('gamelib.add')}
          </button>
        </div>
      </div>
      {adding && (
        <AddDialog
          libs={libs}
          onClose={() => setAdding(false)}
          onAdd={(folder) => {
            setAdding(false)
            void run(() => api.storage.addLibrary(folder), t('gamelib.added', { path: folder }))
          }}
        />
      )}
      {removing && (
        <RemoveDialog
          lib={removing}
          onClose={() => setRemoving(undefined)}
          onRemove={(forget) => {
            setRemoving(undefined)
            void run(() => api.storage.removeLibrary(removing.id, forget), t('gamelib.removed', { path: removing.path }))
          }}
        />
      )}
    </>
  )
}

function AddDialog({ libs, onClose, onAdd }: { libs: GameLibrary[]; onClose: () => void; onAdd: (folder: string) => void }) {
  const [drives, setDrives] = useState<StorageDrive[]>()
  const [folder, setFolder] = useState('')
  const [check, setCheck] = useState<GameLibraryCheck>()
  const [checking, setChecking] = useState(false)
  const seq = useRef(0)
  const suggest = (d: StorageDrive) => `${d.root.replace(/[\\/]+$/, '')}\\ResinCraft Library`

  useEffect(() => {
    void api.storage.drives().then(
      (d) => {
        // Drives that have no library yet, the roomiest first.
        const free = d.filter((x) => !libs.some((l) => l.drive.toLowerCase() === x.root.toLowerCase())).sort((a, b) => b.freeBytes - a.freeBytes)
        setDrives(free)
        if (free[0]) setFolder((f) => f || suggest(free[0]))
      },
      () => setDrives([])
    )
  }, [libs])

  useEffect(() => {
    const n = ++seq.current
    if (!folder.trim()) {
      setCheck(undefined)
      return
    }
    setChecking(true)
    const timer = setTimeout(() => {
      api.storage
        .checkLibrary(folder)
        .then((c) => n === seq.current && setCheck(c))
        .catch(() => n === seq.current && setCheck(undefined))
        .finally(() => n === seq.current && setChecking(false))
    }, 300)
    return () => clearTimeout(timer)
  }, [folder])

  const browse = async () => {
    const p = await api.storage.pick(t('gamelib.pickTitle')).catch(() => null)
    if (p) setFolder(p)
  }
  const ok = !!check && !check.problem && !checking
  const same = (a: string, b: string) => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase()

  return (
    <Modal
      wide
      title={t('gamelib.addTitle')}
      subtitle={t('gamelib.addSubtitle')}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!ok} onClick={() => check && onAdd(check.folder)}>
            <FolderPlus /> {t('gamelib.addConfirm')}
          </button>
        </>
      }
    >
      <div className="storage-list">
        {drives == null && (
          <div className="hint">
            <Loader2 size={13} className="spin" /> {t('storage.dialog.lookingForDrives')}
          </div>
        )}
        {drives?.map((d) => (
          <div key={d.root} className={`java-row storage-drive ${same(folder, suggest(d)) ? 'on' : ''}`} onClick={() => setFolder(suggest(d))}>
            <span className="radio" />
            {d.removable ? <Usb size={18} className="faint" /> : <HardDrive size={18} className="faint" />}
            <div className="grow" style={{ minWidth: 0 }}>
              <b>{d.label ? t('storage.drive.named', { label: d.label, drive: d.root.replace(/\\$/, '') }) : d.root}</b>
              {d.removable && <span className="chip storage-chip">{t('storage.drive.removable')}</span>}
              <div className="hint mono ellipsis">{suggest(d)}</div>
            </div>
            <span className="hint storage-free">{t('storage.drive.free', { free: size(d.freeBytes), total: size(d.totalBytes) })}</span>
          </div>
        ))}
        {drives?.length === 0 && <div className="hint">{t('gamelib.noOtherDrives')}</div>}
      </div>
      <label className="storage-label" htmlFor="gamelib-folder">
        {t('storage.dialog.other')}
      </label>
      <div className="row">
        <input
          id="gamelib-folder"
          className="input mono grow"
          value={folder}
          spellCheck={false}
          placeholder="E:\ResinCraft Library"
          onChange={(e) => setFolder(e.target.value)}
        />
        <button className="btn" onClick={() => void browse()}>
          <FolderSearch /> {t('common.browse')}
        </button>
      </div>
      <div className="storage-verdict" aria-live="polite">
        {checking || !check ? (
          folder.trim() && (
            <span className="hint">
              <Loader2 size={13} className="spin" /> {t('storage.dialog.checking')}
            </span>
          )
        ) : check.problem ? (
          <span className="storage-warn">
            <AlertTriangle size={14} /> {tx(check.problem)}
          </span>
        ) : (
          <span className="hint">
            {check.existing > 0 ? t('gamelib.existing', { count: check.existing }) : t('gamelib.addOk', { free: check.freeBytes != null ? size(check.freeBytes) : '?' })}
          </span>
        )}
      </div>
    </Modal>
  )
}

function RemoveDialog({ lib, onClose, onRemove }: { lib: GameLibrary; onClose: () => void; onRemove: (forget: boolean) => void }) {
  const stuck = lib.instances > 0 && !lib.missing
  const forget = lib.instances > 0 && lib.missing
  return (
    <Modal
      title={t('gamelib.removeTitle', { name: libraryName(lib) })}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {stuck ? t('common.close') : t('common.cancel')}
          </button>
          {!stuck && (
            <button className="btn danger solid" onClick={() => onRemove(forget)}>
              {forget ? t('gamelib.forget') : t('gamelib.remove')}
            </button>
          )}
        </>
      }
    >
      <p>{stuck ? t('gamelib.removeStuck', { count: lib.instances }) : forget ? t('gamelib.forgetHint', { count: lib.instances, path: lib.path }) : t('gamelib.removeHint', { path: lib.path })}</p>
    </Modal>
  )
}

// ----- Instance → Settings -----

/** Which library the instance is in, and moving it to another one. */
export function InstanceLibrarySetting({ inst }: { inst: Instance }) {
  const { games, go } = useStore()
  const libs = useLibraries()
  const [moving, setMoving] = useState(false)
  const here = instanceLibrary(inst, libs)
  const running = games[inst.id] === 'running' || games[inst.id] === 'preparing'
  if (!libs) return null
  const others = libs.filter((l) => l.id !== here?.id)
  return (
    <div className="settings-section">
      <h3>{t('gamelib.section')}</h3>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{here ? libraryName(here) : t('gamelib.main')}</b>
            <span className="mono ellipsis" title={inst.folder}>
              {inst.folder ?? here?.path}
            </span>
            {running && <span className="hint">{t('gamelib.move.closeFirst')}</span>}
          </div>
          {others.length ? (
            <button className="btn" disabled={running || inst.diskMissing} onClick={() => setMoving(true)}>
              <ArrowRightLeft /> {t('gamelib.move.button')}
            </button>
          ) : (
            <button className="btn ghost" onClick={() => go({ page: 'settings', section: 'storage' })}>
              <FolderPlus /> {t('gamelib.add')}
            </button>
          )}
        </div>
      </div>
      {moving && <MoveDialog inst={inst} libs={libs} from={here?.id ?? MAIN_LIBRARY} onClose={() => setMoving(false)} />}
    </div>
  )
}

/** Move to another library: pick one, then the copy runs as a task (progress and Cancel in the task list). */
export function MoveDialog({ inst, libs, from, onClose }: { inst: Instance; libs: GameLibrary[]; from: string; onClose: () => void }) {
  const { toast, refreshInstances } = useStore()
  const others = libs.filter((l) => l.id !== from)
  const [to, setTo] = useState(others.find((l) => !l.missing)?.id)
  const target = others.find((l) => l.id === to)

  const start = async () => {
    if (!target) return
    onClose()
    try {
      const r = await api.storage.moveInstance(inst.id, target.id)
      await refreshInstances()
      void reloadLibraries()
      toast(t('gamelib.move.done', { name: inst.name, library: libraryName(target) }), 'success')
      if (r.leftovers) toast(t('storage.leftovers', { path: r.leftovers }), 'info')
    } catch (e) {
      if ((e as { key?: string }).key !== 'task.cancelled') toast((e as Error).message, 'error')
    }
  }

  return (
    <Modal
      title={t('gamelib.move.title', { name: inst.name })}
      subtitle={t('gamelib.move.subtitle')}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!target || target.missing} onClick={() => void start()}>
            <ArrowRightLeft /> {t('gamelib.move.confirm')}
          </button>
        </>
      }
    >
      <div className="storage-list">
        {others.map((l) => (
          <LibraryRow key={l.id} lib={l} on={l.id === to} onPick={() => setTo(l.id)} />
        ))}
      </div>
    </Modal>
  )
}
