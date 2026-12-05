// Mods added on their own because other mods need them (src-tauri/src/content/autodeps.rs): after an install, or just
// before a launch, the engine installs what an instance's mods require and nobody installed. A toast says what came
// in, and what it couldn't find for this Minecraft version and loader.
import { useEffect, useRef } from 'react'
import { api } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'

export default function ModDepsToasts() {
  const { instances, toast } = useStore()
  const names = useRef(instances)
  names.current = instances
  useEffect(
    () =>
      api.on.modDeps((e) => {
        const instance = names.current.find((i) => i.id === e.instanceId)?.name ?? e.instanceId
        if (e.added.length) toast(t('moddeps.added', { instance, mods: e.added.map((m) => m.name).join(', ') }), 'success')
        for (const m of e.notFound) toast(t('moddeps.notFound', { instance, who: m.neededBy.join(', '), dep: m.name }), 'error')
      }),
    [toast]
  )
  return null
}
