// The preview's ResinCraft Client (src-tauri/src/client): its profile kept in memory, a few values already set.
import type { ClientProfile, ClientValue, ResinApi } from '@shared/types'

export function mockClient(): Pick<ResinApi, 'client'> {
  const p: ClientProfile = { enabled: true, hud: { 'elements.fps.anchor': 'top_right', 'elements.fps.x': -2, 'elements.fps.y': 2 }, tweaks: { 'zoom.level': 5 } }
  const copy = (): ClientProfile => ({ enabled: p.enabled, hud: { ...p.hud }, tweaks: { ...p.tweaks } })
  const merge = (into: Record<string, ClientValue>, from?: Record<string, ClientValue | null>) => {
    for (const [k, v] of Object.entries(from ?? {})) {
      if (v === null) delete into[k]
      else into[k] = v
    }
  }
  return {
    client: {
      get: async () => copy(),
      set: async (patch) => {
        if (typeof patch.enabled === 'boolean') p.enabled = patch.enabled
        merge(p.hud, patch.hud)
        merge(p.tweaks, patch.tweaks)
        return copy()
      }
    }
  }
}
