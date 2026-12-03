// The in-game mod store in the browser preview: open it with ?overlay (or ?overlay=<instance id>), and &fs for a game
// in fullscreen. Without an instance id, pages/Overlay.tsx takes the first modded instance.
import type { OverlayTarget, ResinApi } from '@shared/types'

export function mockOverlay(): Pick<ResinApi, 'overlay'> {
  const params = new URLSearchParams(location.search)
  const target = (): OverlayTarget | null =>
    params.has('overlay') ? { instanceId: params.get('overlay') ?? '', runId: params.get('overlay') ?? '', fullscreen: params.has('fs') } : null
  return {
    overlay: {
      state: async () => target(),
      close: async () => console.info('[mock] overlay closed'),
      opened: () => () => {}
    }
  }
}
