// The in-game mod store: what the launcher's second window shows over a running game (src-tauri/src/overlay.rs),
// opened with Settings' hotkey. It is Discover for the instance that is playing: its Minecraft version and loader
// already picked, installs going into it (dependencies included), and the usual restart card or live-mods message
// afterwards. The same hotkey or Esc goes back to the game. A second tab, Mod settings, edits the instance's mod configs
// (components/ModSettings.tsx).
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { FileCog, Gamepad2, Info, Loader2, Puzzle, RotateCw, X, Zap } from 'lucide-react'
import type { OverlayTarget } from '@shared/types'
import { api, isMock } from '../api'
import { useStore, isLive } from '../store'
import { t } from '../i18n'
import { describe } from '../util'
import Discover from './Discover'
import { ContextMenuHost, Dock } from '../components/ui'
import { Celebrate } from '../components/Celebrate'
import ThreatDialog from '../components/ThreatDialog'
import { DEFAULT_OVERLAY_KEY, combo, showKey } from '../components/OverlayKey'
import '../overlay.css'

const ModSettings = lazy(() => import('../components/ModSettings'))

const close = () => void api.overlay.close().catch(() => undefined)

export default function Overlay() {
  const { instances, runs, settings, ready, updateSettings, refreshInstances, restart } = useStore()
  const [target, setTarget] = useState<OverlayTarget | null>()
  const [tab, setTab] = useState<'mods' | 'settings'>('mods')

  useEffect(() => {
    void api.overlay.state().then(setTarget, () => setTarget(null))
    return api.overlay.opened((next) => {
      setTarget(next)
      // Back in the store: straight into the search box.
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.ovl-content .search input')?.focus())
    })
  }, [])

  // Esc goes back to the game, unless a dialog or menu of the store has it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      if (document.querySelector('.backdrop, .ctx-menu, [role="menu"]')) return
      close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // The hotkey goes back too. Windows doesn't pass keys to overlay.rs's keyboard hook while this window has the
  // focus, so the page itself listens for it.
  const hotkey = (settings?.overlayKey || DEFAULT_OVERLAY_KEY).replace(/\s/g, '').toLowerCase()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || combo(e)?.toLowerCase() !== hotkey) return
      e.preventDefault()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [hotkey])

  // The preview has no game: the first modded instance stands in.
  const inst = useMemo(
    () => instances.find((i) => i.id === target?.instanceId) ?? (isMock && target ? instances.find((i) => i.loader !== 'vanilla') : undefined),
    [instances, target]
  )
  const playing = !inst || isMock || (runs[inst.id] ?? []).some(isLive)
  // What the next start gets (an instance's own choice, else Settings; game/livemods.rs wanted()): live mods with live
  // mixin mods, since most mods have mixins.
  const liveNext = inst?.loader === 'fabric' && !!(inst.liveMods ?? settings?.liveMods) && !!(inst.liveMixins ?? settings?.liveMixins)
  const turnOnLive = async () => {
    if (!inst) return
    // An instance with its own choice keeps it, so the change goes there; otherwise Settings.
    if (inst.liveMods != null || inst.liveMixins != null) {
      await api.instances.update(inst.id, { liveMods: true, liveMixins: true })
      await refreshInstances()
    } else {
      await updateSettings({ liveMods: true, liveMixins: true })
    }
  }
  const key = showKey(settings?.overlayKey || DEFAULT_OVERLAY_KEY)
  // The restart the mod store's card does: back to the game, which restarts into its world or server.
  const restartGame = () => {
    if (!inst || !target) return
    close()
    void restart(inst.id, target.runId)
  }

  return (
    <div className="ovl-backdrop">
      <div className="ovl-panel" role="dialog" aria-modal aria-label={t('overlay.title')}>
        <header className="ovl-head">
          <Puzzle className="ovl-icon" />
          <div className="ovl-title">
            <b>{t('overlay.title')}</b>
            {inst && (
              <span className="ellipsis">
                {t('overlay.for', { name: inst.name })} · {describe(inst)}
              </span>
            )}
          </div>
          {inst && playing && (
            <div className="ovl-tabs" role="tablist">
              <button role="tab" aria-selected={tab === 'mods'} className={tab === 'mods' ? 'on' : ''} onClick={() => setTab('mods')}>
                <Puzzle /> {t('modSettings.modsTab')}
              </button>
              <button role="tab" aria-selected={tab === 'settings'} className={tab === 'settings' ? 'on' : ''} onClick={() => setTab('settings')}>
                <FileCog /> {t('modSettings.tab')}
              </button>
            </div>
          )}
          <span className="grow" />
          <span className="ovl-keys">{t('overlay.closeHint', { key })}</span>
          <button className="btn sm" onClick={close}>
            <Gamepad2 /> {t('overlay.back')}
          </button>
          <button className="btn ghost icon sm" onClick={close} aria-label={t('common.close')}>
            <X />
          </button>
        </header>
        {target?.fullscreen && (
          <div className="ovl-note">
            <Info />
            <span>{t('overlay.fullscreen')}</span>
          </div>
        )}
        {inst && playing && tab === 'mods' && (
          <div className="ovl-note quiet">
            <Info />
            <span>{target?.live ? t('overlay.live') : liveNext ? t('overlay.liveNext') : t('overlay.restart')}</span>
            {/* Mods that load into the running game: live mods with live mixin mods (most mods have mixins). They
                come with a game start, so a game without them restarts once (back to its world or server). */}
            {!target?.live && liveNext && target && (
              <button
                className="btn sm"
                onClick={restartGame}
              >
                <RotateCw /> {t('overlay.restartNow')}
              </button>
            )}
            {!target?.live && !liveNext && inst.loader === 'fabric' && (
              <button className="btn sm" onClick={() => void turnOnLive().catch(() => undefined)}>
                <Zap /> {t('overlay.turnOnLive')}
              </button>
            )}
          </div>
        )}
        <div className="content ovl-content">
          {target === undefined || !ready ? (
            <div className="ovl-empty">{t('common.loading')}</div>
          ) : !inst ? (
            <div className="ovl-empty">{t('overlay.noGame')}</div>
          ) : !playing ? (
            <div className="ovl-empty">{t('overlay.ended', { name: inst.name })}</div>
          ) : tab === 'settings' ? (
            <div className="page">
              <Suspense
                fallback={
                  <div className="ovl-empty">
                    <Loader2 className="spin" />
                  </div>
                }
              >
                <ModSettings key={inst.id} inst={inst} onRestart={target ? restartGame : undefined} />
              </Suspense>
            </div>
          ) : (
            <Discover key={inst.id} instanceId={inst.id} initialKind="mod" overlay />
          )}
        </div>
      </div>
      <Dock />
      <Celebrate />
      <ThreatDialog />
      <ContextMenuHost />
    </div>
  )
}
