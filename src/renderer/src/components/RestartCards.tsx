// Apply mods and rejoin: a card in the bottom-right stack for each running game whose mods changed since it started.
// Minecraft reads its mods only while starting, so the card offers to restart it, back on the server or in the world
// the player was in (src-tauri/src/game/rejoin.rs). It goes when the mods are back as they were or the game ends.
import { useEffect, useRef, useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import type { RestartState } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'
import { playSound } from '../sounds'

export default function RestartCards() {
  const { instances, restart, toast } = useStore()
  const [states, setStates] = useState<Record<string, RestartState>>({})
  // Dismissed with ×.
  const [hidden, setHidden] = useState<Record<string, true>>({})

  // Runs with changed mods: a dismissed card comes back only after the mods went back and changed again, not when the
  // player merely moves to another server.
  const known = useRef(new Set<string>())

  useEffect(() => {
    const put = (s: RestartState) => {
      setStates((all) => {
        const next = { ...all }
        if (s.modsChanged) next[s.runId] = s
        else delete next[s.runId]
        return next
      })
      if (!s.modsChanged) known.current.delete(s.runId)
      else if (!known.current.has(s.runId)) {
        known.current.add(s.runId)
        playSound('restart-needed')
        setHidden(({ [s.runId]: _, ...rest }) => rest)
      }
    }
    void api.instances.restartStates().then((list) => list.forEach(put), () => undefined)
    return api.on.gameRestart(put)
  }, [])

  // Live mods (beta): what changed without a restart, as a short message.
  const names = useRef(instances)
  names.current = instances
  useEffect(
    () =>
      api.on.liveMods((e) => {
        const name = names.current.find((i) => i.id === e.instanceId)?.name ?? e.instanceId
        playSound('live-mod')
        toast(t('rejoin.live', { name, files: e.files.map((f) => f.replace(/\.jar(\.disabled)?$/i, '')).join(', ') }), 'success')
      }),
    [toast]
  )
  // A mod added live threw in the game: the agent took it out instead of letting the game crash, and its file is off.
  useEffect(
    () =>
      api.on.liveModFailed((e) => {
        const name = names.current.find((i) => i.id === e.instanceId)?.name ?? e.instanceId
        playSound('live-mod-failed')
        toast(t('rejoin.liveFailed', { name, file: e.file.replace(/\.jar$/i, ''), reason: e.reason }), 'error')
      }),
    [toast]
  )

  const shown = Object.values(states).filter((s) => !hidden[s.runId])
  return (
    <>
      {shown.map((s) => {
        const name = instances.find((i) => i.id === s.instanceId)?.name ?? s.instanceId
        const label =
          s.placeKind === 'server' && s.place
            ? t('rejoin.toServer', { place: s.place })
            : s.placeKind === 'world' && s.place
              ? t('rejoin.toWorld', { place: s.place })
              : t('rejoin.plain')
        return (
          <div className="toast info restart-card" key={s.runId} role="status">
            <RefreshCw />
            <div className="grow restart-card-body">
              <b>{t('rejoin.title', { name })}</b>
              <span>{t('rejoin.body')}</span>
              <button
                className="btn sm primary"
                onClick={() => {
                  setHidden((h) => ({ ...h, [s.runId]: true }))
                  void restart(s.instanceId, s.runId)
                }}
              >
                {label}
              </button>
            </div>
            <button className="x" onClick={() => setHidden((h) => ({ ...h, [s.runId]: true }))} aria-label={t('common.dismiss')}>
              <X size={15} />
            </button>
          </div>
        )
      })}
    </>
  )
}
