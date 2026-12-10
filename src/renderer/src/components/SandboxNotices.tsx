// Safety Mode's sandbox (src-tauri/src/game/sandbox): a card in the bottom-right stack when it blocked something a mod
// tried in a running game, naming the mod and the folder, with "Allow this folder" (this instance only), "Allow
// reaching this PC" (the localhost exemption) or "Turn off for this instance". Both take effect at the next start.
// A VR game that started without the sandbox says so in a short message.
import { useEffect, useRef, useState } from 'react'
import { ShieldAlert, X } from 'lucide-react'
import type { SandboxBlocked } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { engineError, t, type Key } from '../i18n'

export default function SandboxNotices() {
  const { instances, toast } = useStore()
  const [cards, setCards] = useState<(SandboxBlocked & { key: string })[]>([])
  const names = useRef(instances)
  names.current = instances
  const name = (id: string) => names.current.find((i) => i.id === id)?.name ?? id

  useEffect(
    () =>
      api.on.sandboxBlocked((b) => {
        const key = `${b.runId}|${b.kind}|${b.folder ?? b.path ?? ''}`
        setCards((all) => (all.some((c) => c.key === key) ? all : [...all, { ...b, key }].slice(-3)))
      }),
    []
  )
  useEffect(() => api.on.sandboxSkipped((e) => toast(t('safety.vrSkipped', { name: name(e.instanceId) }), 'info')), [toast])

  const close = (key: string) => setCards((all) => all.filter((c) => c.key !== key))
  const act = async (key: string, f: () => Promise<unknown>, done: string) => {
    try {
      await f()
      toast(done, 'success')
      close(key)
    } catch (e) {
      toast(engineError(e).message, 'error')
    }
  }

  return (
    <>
      {cards.map((c) => {
        const mod = c.modName ?? t('safety.aMod')
        return (
          <div className="toast info restart-card" key={c.key} role="status">
            <ShieldAlert />
            <div className="grow restart-card-body">
              <b>{t('safety.blocked.title', { name: name(c.instanceId) })}</b>
              <span style={{ overflowWrap: 'anywhere' }}>{t(`safety.blocked.${c.kind}` as Key, { mod, path: c.path ?? '' })}</span>
              {c.kind !== 'discord' && <span className="muted">{t('safety.blocked.hint')}</span>}
              <div className="row wrap" style={{ gap: 6 }}>
                {c.kind === 'file' && c.folder && (
                  <button className="btn sm primary" onClick={() => void act(c.key, () => api.safety.allowFolder(c.instanceId, c.folder!), t('safety.allowed'))}>
                    {t('safety.allowFolder')}
                  </button>
                )}
                {c.kind === 'localhost' && (
                  <button className="btn sm primary" onClick={() => void act(c.key, () => api.safety.allowLoopback(), t('safety.allowed'))}>
                    {t('safety.allowLoopback')}
                  </button>
                )}
                {c.kind !== 'discord' && (
                  <button
                    className="btn sm"
                    onClick={() => void act(c.key, () => api.instances.update(c.instanceId, { sandbox: false }), t('safety.turnedOff', { name: name(c.instanceId) }))}
                  >
                    {t('safety.turnOff')}
                  </button>
                )}
              </div>
            </div>
            <button className="x" onClick={() => close(c.key)} aria-label={t('common.dismiss')}>
              <X size={15} />
            </button>
          </div>
        )
      })}
    </>
  )
}
