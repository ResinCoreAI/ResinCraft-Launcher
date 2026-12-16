// Preview stand-in for share links (src-tauri/src/sharing/links.rs and the relay's sharelink.rs). Three codes to try
// in a chat message or a resincraft://share/ link: S-CAVE-RN23 (Cave Runners, someone else's, with a banner and an
// icon: Join), S-TECH-2345 (Tech & Automation, which this PC has: Open) and S-GQNE-2345 (turned off: "no longer
// works"). A code made on a Share tab here is found too, as a share this account is in.
import type { ResinApi, ShareLinksApi, SharePreview } from '@shared/types'

const wait = <T>(v: T, ms = 260) => new Promise<T>((r) => setTimeout(() => r(v), ms))
const clean = (typed: string) =>
  typed
    .replace(/^[sS]-/, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
const shown = (c: string) => `S-${c.slice(0, 4)}-${c.slice(4)}`

/** A flat, dark picture with a word, as an SVG data address (no network in the preview). */
function picture(w: number, h: number, a: string, b: string, word: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${a}"/><rect y="${h * 0.6}" width="100%" height="${h * 0.4}" fill="${b}" opacity="0.4"/><text x="50%" y="56%" text-anchor="middle" font-family="Segoe UI, sans-serif" font-weight="700" font-size="${Math.round(h / 4)}" fill="#e6e6e6">${word}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const FIXED: Record<string, SharePreview | null> = {
  CAVERN23: {
    id: 'c4e7a1b9d2f03e58',
    title: 'Cave Runners',
    short: 'Deep caves, Create contraptions and a weekly boss night.',
    mc: '1.21.1',
    loader: 'neoforge',
    members: 5,
    member: false,
    code: 'S-CAVE-RN23',
    iconUrl: picture(96, 96, '#2b1d3d', '#b26bff', 'CR'),
    bannerUrl: picture(800, 200, '#1a1f2b', '#22d3ee', 'Cave Runners'),
    instanceId: null
  },
  TECH2345: {
    id: 'tech',
    title: 'Tech & Automation',
    short: '',
    mc: '1.20.1',
    loader: 'quilt',
    members: 3,
    member: true,
    code: 'S-TECH-2345',
    iconUrl: null,
    bannerUrl: null,
    instanceId: 'create'
  },
  GQNE2345: null
}

export function mockShareLinks(api: () => Promise<ResinApi>): ShareLinksApi {
  return {
    async preview(code) {
      const c = clean(code)
      if (c.length !== 8) throw new Error('A share code looks like S-ABCD-EF23.')
      if (c in FIXED) return wait(FIXED[c])
      // A code made here on a Share tab: one of this PC's copies.
      const a = await api()
      for (const link of await a.sharedInst.links()) {
        const info = await a.sharedInst.info(link.instanceId).catch(() => null)
        const s = info?.share
        if (s?.code && clean(s.code) === c) {
          return wait({
            id: s.id,
            title: s.name,
            short: '',
            mc: '',
            loader: '',
            members: s.members.length,
            member: true,
            code: shown(c),
            iconUrl: null,
            bannerUrl: null,
            instanceId: link.instanceId
          })
        }
      }
      return wait(null)
    },
    async link(code) {
      const c = clean(code)
      if (c.length !== 8) throw new Error('A share code looks like S-ABCD-EF23.')
      return `https://rscraft.resincore.tech/share/${shown(c)}`
    },
    async friendLink(code) {
      return `https://rscraft.resincore.tech/share/friend/${code.replace(/\s+/g, '').toUpperCase()}`
    }
  }
}
