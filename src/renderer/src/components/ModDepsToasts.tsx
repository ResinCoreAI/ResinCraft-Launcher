// Mods added on their own because other mods need them (src-tauri/src/content/autodeps.rs): after an install, or just
// before a launch, the engine installs what an instance's mods require and nobody installed. A toast says what came
// in, and what it couldn't find for this Minecraft version and loader.
// Installs also pick versions that fit (src-tauri/src/content/fit.rs): an installed mod another one needs newer is
// updated ("Also updated …"), and a mod that needs a newer loader is held back while the player is asked here
// whether to update the loader and install it.
import { useEffect, useRef, useState } from 'react'
import type { LoaderNeed } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'
import { Modal } from './ui'

interface Asking {
  instanceId: string
  needs: LoaderNeed[]
}

export default function ModDepsToasts() {
  const { instances, toast, refreshInstances } = useStore()
  const names = useRef(instances)
  names.current = instances
  const [asking, setAsking] = useState<Asking>()
  const [busy, setBusy] = useState(false)
  useEffect(
    () =>
      api.on.modDeps((e) => {
        const instance = names.current.find((i) => i.id === e.instanceId)?.name ?? e.instanceId
        if (e.added.length) toast(t('moddeps.added', { instance, mods: e.added.map((m) => m.name).join(', ') }), 'success')
        for (const m of e.notFound) toast(t('moddeps.notFound', { instance, who: m.neededBy.join(', '), dep: m.name }), 'error')
        for (const u of e.updated ?? []) toast(t('moddeps.alsoUpdated', { instance, mod: u.name, from: u.from, to: u.to, who: u.who, range: u.range }), 'info')
        const needs = e.needsLoader ?? []
        if (needs.length)
          setAsking((a) => {
            // More held back for the same instance while asking: one question for all of them.
            const kept = a?.instanceId === e.instanceId ? a.needs : []
            return { instanceId: e.instanceId, needs: [...kept, ...needs.filter((n) => !kept.some((k) => k.name === n.name))] }
          })
      }),
    [toast]
  )
  if (!asking) return null
  const instance = names.current.find((i) => i.id === asking.instanceId)?.name ?? asking.instanceId
  const loader = asking.needs[0].loader
  const close = () => !busy && setAsking(undefined)
  const update = async () => {
    setBusy(true)
    try {
      const picks = asking.needs.flatMap((n) => (n.pick ? [n.pick] : []))
      const done = await api.content.fitLoader(
        asking.instanceId,
        asking.needs.map((n) => n.range),
        picks.filter((p, i) => picks.findIndex((q) => q.id === p.id) === i)
      )
      await refreshInstances()
      toast(t('moddeps.loader.done', { instance, loader, version: done.version }), 'success')
      setAsking(undefined)
    } catch (err) {
      toast(t('moddeps.loader.failed', { loader, error: (err as Error).message }), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={t('moddeps.loader.title', { loader })}
      subtitle={instance}
      onClose={close}
      footer={
        <>
          <button className="btn ghost" disabled={busy} onClick={close}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={busy} onClick={() => void update()}>
            {t('moddeps.loader.update', { loader })}
          </button>
        </>
      }
    >
      <div style={{ display: 'grid', gap: 12 }}>
        {asking.needs.map((n) => (
          <p key={n.name} style={{ margin: 0 }}>
            {t('engine.fit.needsLoader', { name: n.name, loader: n.loader, want: n.want, have: n.have })}
          </p>
        ))}
        <p className="muted" style={{ margin: 0 }}>
          {t('moddeps.loader.body', { loader })}
        </p>
      </div>
    </Modal>
  )
}
