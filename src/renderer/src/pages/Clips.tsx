// Clips (beta): what the replay buffer saved (src-tauri/src/clips). The recorder's state at the top (with Save clip
// while a game is recorded), then the clips folder as cards; a card opens the player, where a clip is renamed,
// trimmed, shown in its folder or deleted (to the Recycle Bin).
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Clapperboard, Film, FolderOpen, Loader2, Play, Scissors, Search, Settings as SettingsIcon, Trash2, Video } from 'lucide-react'
import type { Clip } from '@shared/types'
import { api } from '../api'
import { t, type Key } from '../i18n'
import { useStore } from '../store'
import { bytes, timeAgo } from '../util'
import { clipTime, onClipsEvent, refreshClipsStatus, setClipSettings, useClips } from '../clipsState'
import { showKey } from '../components/OverlayKey'
import { ConfirmModal, Empty, Modal, MoreButton, openContextMenu, type ContextEntry } from '../components/ui'
import '../clips.css'

const TRIGGER: Partial<Record<Clip['trigger'], Key>> = {
  kill: 'clips.trigger.kill',
  death: 'clips.trigger.death',
  advancement: 'clips.trigger.advancement',
  trim: 'clips.trigger.trim'
}

function RecorderCard() {
  const { toast, instances, go } = useStore()
  const { settings: s, status } = useClips()
  // The buffer grows while a game is recorded: read it again now and then.
  useEffect(() => {
    if (!status?.recording) return
    const id = window.setInterval(() => void refreshClipsStatus(), 2000)
    return () => window.clearInterval(id)
  }, [status?.recording?.runId])
  if (!s || !status) return null

  const saving = status.saving > 0
  const save = () => void api.clips.save().catch((e) => toast((e as Error).message, 'error'))

  if (!status.supported) {
    return (
      <div className="clips-rec off">
        <span className="clips-dot" />
        <div className="grow">
          <b>{t('clips.rec.off')}</b>
          <span>{t('clips.rec.unsupported')}</span>
        </div>
      </div>
    )
  }
  if (!s.enabled) {
    return (
      <div className="clips-rec off">
        <span className="clips-dot" />
        <div className="grow">
          <b>{t('clips.rec.off')}</b>
          <span>{t('clips.rec.offHint')}</span>
        </div>
        <button className="btn primary" onClick={() => void setClipSettings({ enabled: true }).catch((e) => toast((e as Error).message, 'error'))}>
          <Video /> {t('clips.turnOn')}
        </button>
      </div>
    )
  }
  const rec = status.recording
  if (!rec) {
    return (
      <div className="clips-rec ready">
        <span className="clips-dot" />
        <div className="grow">
          <b>{t('clips.rec.waiting')}</b>
          <span>{t('clips.rec.waitingHint')}</span>
        </div>
        <button className="btn ghost" onClick={() => go({ page: 'settings', section: 'clips' })}>
          <SettingsIcon /> {t('clips.settings')}
        </button>
      </div>
    )
  }
  const name = instances.find((i) => i.id === rec.instanceId)?.name ?? rec.instanceId
  const full = s.seconds * 1000
  const filled = Math.min(1, rec.bufferedMs / full)
  return (
    <div className="clips-rec live">
      <span className="clips-dot" />
      <div className="grow">
        <b>{t('clips.rec.on', { name })}</b>
        <span>{s.key ? t('clips.rec.hint', { key: showKey(s.key), seconds: s.seconds }) : t('clips.rec.hintNoKey', { seconds: s.seconds })}</span>
        <div className="clips-buffer" aria-hidden>
          <i style={{ width: `${filled * 100}%` }} />
        </div>
      </div>
      <button className="btn primary" disabled={saving} onClick={save}>
        {saving ? <Loader2 className="spin" /> : <Clapperboard />} {saving ? t('clips.saving') : t('clips.saveNow')}
      </button>
    </div>
  )
}

function ClipCard({ clip, onOpen, menu }: { clip: Clip; onOpen: () => void; menu: () => ContextEntry[] }) {
  const [broken, setBroken] = useState(false)
  const tag = TRIGGER[clip.trigger]
  return (
    <div className="clip-card" onContextMenu={(e) => (e.preventDefault(), openContextMenu(e, menu(), clip.title))}>
      <button className="clip-thumb" onClick={onOpen} aria-label={`${t('clips.watch')}: ${clip.title}`}>
        {clip.thumb && !broken ? <img src={clip.thumb} alt="" loading="lazy" onError={() => setBroken(true)} /> : <Film className="clip-thumb-none" />}
        <span className="clip-play" aria-hidden>
          <Play />
        </span>
        {tag && <span className={`clip-tag ${clip.trigger}`}>{t(tag)}</span>}
        <span className="clip-len">{clipTime(clip.durationMs)}</span>
      </button>
      <div className="clip-info">
        <div className="grow">
          <b title={clip.title}>{clip.title}</b>
          <span>
            {[clip.instanceName && clip.instanceName !== clip.title ? clip.instanceName : '', clip.server ? t('clips.onServer', { server: clip.server }) : '', timeAgo(clip.created, true), bytes(clip.size)]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </div>
        <MoreButton items={menu} title={clip.title} />
      </div>
    </div>
  )
}

/** The trim bar: the clip's length with the kept part between two handles; a click elsewhere seeks. */
function TrimBar({ duration, from, to, at, onChange, onSeek }: { duration: number; from: number; to: number; at: number; onChange: (from: number, to: number) => void; onSeek: (ms: number) => void }) {
  const bar = useRef<HTMLDivElement>(null)
  const pct = (ms: number) => `${(duration > 0 ? ms / duration : 0) * 100}%`
  const msAt = (x: number) => {
    const r = bar.current!.getBoundingClientRect()
    return Math.round(Math.min(1, Math.max(0, (x - r.left) / r.width)) * duration)
  }
  const drag = (which: 'from' | 'to') => (e: ReactPointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const move = (ev: PointerEvent) => {
      const ms = msAt(ev.clientX)
      if (which === 'from') onChange(Math.min(ms, to - 1000), to)
      else onChange(from, Math.max(ms, from + 1000))
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const key = (which: 'from' | 'to') => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 1000 : 100
    const d = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
    if (!d) return
    e.preventDefault()
    if (which === 'from') onChange(Math.max(0, Math.min(from + d, to - 1000)), to)
    else onChange(from, Math.min(duration, Math.max(to + d, from + 1000)))
  }
  return (
    <div className="trim-bar" ref={bar} onPointerDown={(e) => onSeek(msAt(e.clientX))}>
      <div className="trim-kept" style={{ left: pct(from), width: `calc(${pct(to)} - ${pct(from)})` }} />
      <div className="trim-at" style={{ left: pct(at) }} />
      <button className="trim-handle" style={{ left: pct(from) }} onPointerDown={drag('from')} onKeyDown={key('from')} aria-label={`${t('clips.trim.start')} ${clipTime(from)}`} />
      <button className="trim-handle" style={{ left: pct(to) }} onPointerDown={drag('to')} onKeyDown={key('to')} aria-label={`${t('clips.trim.end')} ${clipTime(to)}`} />
    </div>
  )
}

function Player({ clip, onClose, onChanged, onDelete }: { clip: Clip; onClose: () => void; onChanged: (c: Clip) => void; onDelete: () => void }) {
  const { toast } = useStore()
  const video = useRef<HTMLVideoElement>(null)
  const [title, setTitle] = useState(clip.title)
  const [trimming, setTrimming] = useState(false)
  const [range, setRange] = useState<[number, number]>([0, clip.durationMs])
  const [at, setAt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const duration = clip.durationMs || 1

  useEffect(() => setTitle(clip.title), [clip.title])

  const rename = () => {
    const next = title.trim()
    if (!next || next === clip.title) return setTitle(clip.title)
    void api.clips.rename(clip.id, next).then(onChanged, (e) => toast((e as Error).message, 'error'))
  }
  const seek = (ms: number) => {
    if (video.current) video.current.currentTime = ms / 1000
    setAt(ms)
  }
  const trim = async (replace: boolean) => {
    setBusy(true)
    try {
      const made = await api.clips.trim(clip.id, range[0], range[1], replace)
      toast(t('clips.trim.done'), 'success')
      setTrimming(false)
      onChanged(made)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={clip.title} subtitle={[clip.instanceName, clip.mcVersion, clip.server && t('clips.onServer', { server: clip.server })].filter(Boolean).join(' · ')} onClose={onClose} wide>
      <div className="clip-player">
        {failed ? (
          <div className="clip-novideo">
            <Film />
            <p>{t('clips.play.noVideo')}</p>
          </div>
        ) : (
          <video
            ref={video}
            src={clip.video}
            poster={clip.thumb ?? undefined}
            controls
            autoPlay
            onError={() => setFailed(true)}
            onTimeUpdate={(e) => {
              const ms = e.currentTarget.currentTime * 1000
              setAt(ms)
              // While trimming, play only the part that's kept.
              if (trimming && ms >= range[1]) {
                e.currentTarget.pause()
                e.currentTarget.currentTime = range[0] / 1000
              }
            }}
          />
        )}
        <div className="clip-player-bar">
          <input className="input clip-title" value={title} aria-label={t('clips.play.titleLabel')} maxLength={120} onChange={(e) => setTitle(e.target.value)} onBlur={rename} onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()} />
          <button className={`btn ${trimming ? 'primary' : ''}`} onClick={() => (setTrimming((v) => !v), setRange([0, clip.durationMs]))} disabled={busy}>
            <Scissors /> {t('clips.play.trim')}
          </button>
          <button className="btn" onClick={() => void api.clips.reveal(clip.id).catch((e) => toast((e as Error).message, 'error'))}>
            <FolderOpen /> {t('clips.play.reveal')}
          </button>
          <button className="btn danger" onClick={onDelete}>
            <Trash2 /> {t('clips.play.delete')}
          </button>
        </div>
        {trimming && (
          <div className="clip-trim">
            <p className="hint">{t('clips.trim.lead')}</p>
            <TrimBar duration={duration} from={range[0]} to={range[1]} at={at} onChange={(a, b) => setRange([a, b])} onSeek={seek} />
            <div className="clip-trim-row">
              <span>
                {t('clips.trim.start')} <b>{clipTime(range[0])}</b>
              </span>
              <button className="btn sm" onClick={() => setRange([Math.min(at, range[1] - 1000), range[1]])}>
                {t('clips.trim.setStart')}
              </button>
              <span className="grow trim-kept-text">{t('clips.trim.kept', { length: clipTime(range[1] - range[0]) })}</span>
              <button className="btn sm" onClick={() => setRange([range[0], Math.max(at, range[0] + 1000)])}>
                {t('clips.trim.setEnd')}
              </button>
              <span>
                {t('clips.trim.end')} <b>{clipTime(range[1])}</b>
              </span>
            </div>
            <div className="clip-trim-row end">
              {busy && (
                <span className="hint">
                  <Loader2 className="spin" /> {t('clips.trim.working')}
                </span>
              )}
              <button className="btn" disabled={busy} onClick={() => void trim(true)}>
                {t('clips.trim.replace')}
              </button>
              <button className="btn primary" disabled={busy} onClick={() => void trim(false)}>
                <Scissors /> {t('clips.trim.saveCopy')}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

export default function ClipsPage({ open }: { open?: string }) {
  const { toast, instances, go } = useStore()
  const { settings: s } = useClips()
  const [clips, setClips] = useState<Clip[]>()
  const [q, setQ] = useState('')
  const [only, setOnly] = useState('')
  const [playing, setPlaying] = useState<string | undefined>(open)
  const [deleting, setDeleting] = useState<Clip>()

  const load = useCallback(() => void api.clips.list().then(setClips, (e) => (setClips([]), toast((e as Error).message, 'error'))), [toast])
  useEffect(() => {
    load()
    return onClipsEvent((e) => {
      if (e.state === 'saved') setClips((list) => [e.clip, ...(list ?? []).filter((c) => c.id !== e.clip.id)])
      if (e.state === 'removed') setClips((list) => list?.filter((c) => c.id !== e.id))
    })
  }, [load])
  useEffect(() => setPlaying(open), [open])

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return (clips ?? []).filter((c) => (!only || c.instanceId === only) && (!needle || [c.title, c.instanceName, c.server, c.mcVersion].some((v) => v.toLowerCase().includes(needle))))
  }, [clips, q, only])
  const fromInstances = useMemo(() => {
    const ids = new Map<string, string>()
    for (const c of clips ?? []) if (c.instanceId) ids.set(c.instanceId, instances.find((i) => i.id === c.instanceId)?.name ?? c.instanceName ?? c.instanceId)
    return [...ids.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [clips, instances])
  const total = (clips ?? []).reduce((n, c) => n + c.size, 0)
  const current = clips?.find((c) => c.id === playing)

  const menu = (c: Clip): ContextEntry[] => [
    { label: t('clips.watch'), icon: <Play />, onSelect: () => setPlaying(c.id) },
    { label: t('clips.play.reveal'), icon: <FolderOpen />, onSelect: () => void api.clips.reveal(c.id).catch((e) => toast((e as Error).message, 'error')) },
    '-',
    { label: t('clips.play.delete'), icon: <Trash2 />, danger: true, onSelect: () => setDeleting(c) }
  ]
  const changed = (c: Clip) => {
    setClips((list) => [c, ...(list ?? []).filter((x) => x.id !== c.id && x.id !== playing)].sort((a, b) => b.created - a.created))
    load()
    setPlaying(c.id)
  }

  return (
    <div className="page clips-page">
      <div className="page-head">
        <div>
          <h1>
            {t('clips.nav')} <span className="chip warn clips-beta">{t('clips.beta')}</span>
          </h1>
          <p>{t('clips.lead')}</p>
        </div>
        <div className="spacer" />
        <button className="btn" onClick={() => void api.clips.openFolder().catch((e) => toast((e as Error).message, 'error'))}>
          <FolderOpen /> {t('clips.openFolder')}
        </button>
        <button className="btn icon" title={t('clips.settings')} aria-label={t('clips.settings')} onClick={() => go({ page: 'settings', section: 'clips' })}>
          <SettingsIcon />
        </button>
      </div>

      <RecorderCard />

      {clips === undefined ? null : clips.length === 0 ? (
        <Empty icon={<Clapperboard />} title={t('clips.empty.title')}>
          {s?.key ? t('clips.empty.body', { key: showKey(s.key) }) : t('clips.empty.bodyNoKey')}
        </Empty>
      ) : (
        <>
          <div className="toolbar">
            <div className="search">
              <Search />
              <input className="input" placeholder={t('clips.search')} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            {fromInstances.length > 1 && (
              <select className="select" value={only} onChange={(e) => setOnly(e.target.value)} aria-label={t('clips.allInstances')}>
                <option value="">{t('clips.allInstances')}</option>
                {fromInstances.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            )}
            <span className="hint clips-count">
              {t('clips.count', { count: clips.length })} · {t('clips.onDisk', { size: bytes(total) })}
            </span>
          </div>
          {shown.length === 0 ? (
            <p className="hint">{t('clips.noMatch')}</p>
          ) : (
            <div className="clips-grid">
              {shown.map((c) => (
                <ClipCard key={c.id} clip={c} onOpen={() => setPlaying(c.id)} menu={() => menu(c)} />
              ))}
            </div>
          )}
        </>
      )}

      {current && <Player key={current.id} clip={current} onClose={() => setPlaying(undefined)} onChanged={changed} onDelete={() => setDeleting(current)} />}
      {deleting && (
        <ConfirmModal
          title={t('clips.play.deleteTitle')}
          body={t('clips.play.deleteBody', { name: deleting.title })}
          confirm={t('clips.play.delete')}
          onClose={() => setDeleting(undefined)}
          onConfirm={async () => {
            try {
              await api.clips.remove(deleting.id)
              setClips((list) => list?.filter((c) => c.id !== deleting.id))
              if (playing === deleting.id) setPlaying(undefined)
              toast(t('clips.deleted'), 'success')
            } catch (e) {
              toast((e as Error).message, 'error')
            }
          }}
        />
      )}
    </div>
  )
}
