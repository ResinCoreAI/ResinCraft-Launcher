// Preview stand-in for shared instances' server pages, news and public listings (src-tauri/src/sharing/page.rs and
// the relay's instshare.rs). "Tech & Automation" (you're an editor) has a full page, a server and two posts; half a
// minute after its page first opens, SteveMines posts news, which reaches the launcher with the next chat sync (a dot
// and a toast). Library → Public instances lists it with three others; joining one adds a copy. Pictures are drawn
// here as SVG data addresses, so the preview needs no network.
import type {
  Instance,
  ShareCategory,
  ShareNewsPost,
  SharePackImport,
  SharePageAnswer,
  SharePageApi,
  SharePageData,
  SharePageFields,
  SharePagesSync,
  SharePublicItem,
  SharePublicSettings
} from '@shared/types'

const ME = '8667ba71b85a4004af54457a9734eed7'
const STEVE = '1f2e3d4c5b6a49788796a5b4c3d2e1f0'
const ALEX = '2a3b4c5d6e7f40818293a4b5c6d7e8f9'
const now = () => Math.floor(Date.now() / 1000)
const wait = <T>(v: T, ms = 220) => new Promise<T>((r) => setTimeout(() => r(v), ms))
const fail = (msg: string) => Promise.reject(new Error(`ResinCraft Relay: ${msg}`))

/** A flat, dark picture: two tones, a few blocks and an optional word. */
function picture(w: number, h: number, a: string, b: string, word = '', seed = 1): string {
  let blocks = ''
  let x = seed * 9301
  for (let i = 0; i < 7; i++) {
    x = (x * 9301 + 49297) % 233280
    const bx = (x % w) | 0
    const by = (((x / 7) % h) | 0) + h / 3
    const s = 12 + (x % (h / 3))
    blocks += `<rect x="${bx}" y="${by}" width="${s}" height="${s}" rx="3" fill="${b}" opacity="0.55"/>`
  }
  const text = word ? `<text x="50%" y="54%" text-anchor="middle" font-family="Segoe UI, sans-serif" font-weight="700" font-size="${Math.round(h / 5)}" fill="#e6e6e6" opacity="0.9">${word.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>` : ''
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="${a}"/><rect y="${h * 0.62}" width="100%" height="${h * 0.38}" fill="${b}" opacity="0.35"/>${blocks}${text}</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/** Pictures by id, as the relay would serve them. */
const IMAGES: Record<string, string> = {
  'tech-banner': picture(1200, 300, '#1d2329', '#3b82a0', 'Tech & Automation', 3),
  'tech-icon': picture(128, 128, '#22303a', '#5fb3d0', '⚙', 2),
  'tech-g1': picture(800, 450, '#202a24', '#4f9d69', 'Factory Island', 5),
  'tech-g2': picture(800, 450, '#262226', '#a0703b', 'Brass works', 7),
  'tech-g3': picture(800, 450, '#1f2430', '#6b7fd0', 'Train hub', 11),
  'tech-n1': picture(900, 300, '#1f2620', '#5aa06a', 'Season 2', 13),
  'sky-banner': picture(1200, 300, '#1c2230', '#7aa2d8', 'Skyline', 17),
  'sky-icon': picture(128, 128, '#20283a', '#9cc0ef', '☁', 19),
  'rpg-banner': picture(1200, 300, '#2a1f1f', '#c0633b', 'Emberfall', 23),
  'rpg-icon': picture(128, 128, '#2e2020', '#d98b5f', '⚔', 29),
  'gear-icon': picture(128, 128, '#262420', '#c9a24a', '✦', 31)
}
let uploads = 0

/** A tiny Markdown → HTML for the preview (the relay has its own, sanitized). Text is escaped first. */
function md(src: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const inline = (s: string) =>
    esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/`(.+?)`/g, '<code>$1</code>')
      .replace(/\[(.+?)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')
  const out: string[] = []
  let list: string[] = []
  const flush = () => {
    if (list.length) out.push(`<ul>${list.map((l) => `<li>${l}</li>`).join('')}</ul>`)
    list = []
  }
  for (const block of src.split(/\n{2,}/)) {
    for (const line of block.split('\n')) {
      const h = /^(#{1,3})\s+(.*)$/.exec(line)
      const li = /^[-*]\s+(.*)$/.exec(line)
      if (li) {
        list.push(inline(li[1]))
        continue
      }
      flush()
      if (h) out.push(`<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`)
      else if (line.trim()) out.push(`<p>${inline(line)}</p>`)
    }
    flush()
  }
  return out.join('')
}

interface MockShare {
  id: string
  name: string
  mc: string
  loader: string
  members: number
  ownerName: string
  rev: number
  /** This account's role (null: not a member). */
  role: string | null
  page: SharePageFields & { updated: number }
  news: Omit<ShareNewsPost, 'bodyHtml' | 'imageUrl'>[]
  public: SharePublicSettings
  ver: number
  created: number
}

const t0 = now()
const shares: Record<string, MockShare> = {
  tech: {
    id: 'tech',
    name: 'Tech & Automation',
    mc: '1.20.1',
    loader: 'quilt',
    members: 3,
    ownerName: 'SteveMines',
    rev: 6,
    role: 'editor',
    page: {
      title: 'Tech & Automation',
      short: 'A relaxed Create and tech pack for friends: big factories, trains and a shared survival world.',
      long: '## What it is\n\nA **Create**-first pack with a few quality-of-life mods. We play on our own server most evenings (UTC+7).\n\n## Rules\n\n- Be nice, share your farms\n- No lag machines near spawn\n- Ask before you change configs\n\nSee the [Create wiki](https://create.fandom.com) if you are new to it.',
      banner: 'tech-banner',
      icon: 'tech-icon',
      gallery: [
        { img: 'tech-g1', caption: 'Factory Island at night' },
        { img: 'tech-g2', caption: 'The brass works' },
        { img: 'tech-g3', caption: '' }
      ],
      buttons: [
        { label: 'Discord', url: 'https://discord.gg/example', kind: 'discord' },
        { label: 'Our website', url: 'https://example.org/tech', kind: 'website' },
        { label: 'Build videos', url: 'https://www.youtube.com/@example', kind: 'youtube' }
      ],
      server: 'play.techauto.example:25565',
      updated: t0 - 86400 * 2
    },
    news: [
      { id: 'n2', title: 'Season 2 starts on Saturday', body: 'New world, **new spawn**, and trains from day one.\n\n- World reset at 18:00\n- Old world stays as a download', image: 'tech-n1', at: t0 - 86400, edited: null, by: STEVE, byName: 'SteveMines' },
      { id: 'n1', title: 'Create 0.5.1j is in', body: 'Update the pack before joining tonight. The server already runs it.', image: null, at: t0 - 86400 * 5, edited: t0 - 86400 * 4, by: ALEX, byName: 'Alex_Builds' }
    ],
    public: { listed: true, joinable: true, joinRole: 'viewer', joinRoleName: 'viewer', category: 'tech', tags: ['create', 'trains', 'coop'], blurb: 'Create and trains with friends.', hidden: false, hiddenNote: '' },
    ver: 14,
    created: t0 - 86400 * 12
  },
  'pub-sky': {
    id: 'pub-sky',
    name: 'Skyline Skyblock',
    mc: '1.21.1',
    loader: 'fabric',
    members: 41,
    ownerName: 'CloudWalker',
    rev: 12,
    role: null,
    page: {
      title: 'Skyline Skyblock',
      short: 'Start on one island and build up a sky city with quests, shops and weekly events.',
      long: '## Features\n\n- 300 quests\n- Island upgrades\n- Weekly build contests\n\nJoin the server to play with everyone.',
      banner: 'sky-banner',
      icon: 'sky-icon',
      gallery: [],
      buttons: [{ label: 'Discord', url: 'https://discord.gg/skyline', kind: 'discord' }],
      server: 'skyline.example.net',
      updated: t0 - 3600 * 7
    },
    news: [{ id: 's1', title: 'Contest: floating gardens', body: 'Build the best floating garden by Sunday.', image: null, at: t0 - 3600 * 30, edited: null, by: 'x', byName: 'CloudWalker' }],
    public: { listed: true, joinable: true, joinRole: 'viewer', joinRoleName: 'viewer', category: 'skyblock', tags: ['quests', 'economy'], blurb: '' },
    ver: 30,
    created: t0 - 86400 * 40
  },
  'pub-rpg': {
    id: 'pub-rpg',
    name: 'Emberfall',
    mc: '1.20.1',
    loader: 'forge',
    members: 17,
    ownerName: 'Morrigan',
    rev: 31,
    role: null,
    page: {
      title: 'Emberfall RPG',
      short: 'Classes, dungeons and a hand-made story world. Best with three or more players.',
      long: '## Classes\n\nWarrior, ranger, mage and smith. Each has its own skill tree.\n\n## Dungeons\n\nTwelve dungeons, the last one needs a full party.',
      banner: 'rpg-banner',
      icon: 'rpg-icon',
      gallery: [],
      buttons: [],
      server: '',
      updated: t0 - 86400 * 3
    },
    news: [],
    public: { listed: true, joinable: false, joinRole: 'viewer', joinRoleName: 'viewer', category: 'rpg', tags: ['dungeons', 'story'], blurb: 'A story RPG pack.' },
    ver: 9,
    created: t0 - 86400 * 90
  },
  'pub-gear': {
    id: 'pub-gear',
    name: 'Gearworks Lite',
    mc: '1.21.4',
    loader: 'neoforge',
    members: 6,
    ownerName: 'Tinker',
    rev: 3,
    role: null,
    page: { title: '', short: '', long: '', banner: null, icon: 'gear-icon', gallery: [], buttons: [], server: '', updated: t0 - 86400 },
    news: [],
    public: { listed: true, joinable: true, joinRole: 'viewer', joinRoleName: 'viewer', category: 'modded', tags: ['light', 'performance'], blurb: 'A light tech pack that runs on older laptops.' },
    ver: 2,
    created: t0 - 86400 * 2
  }
}

/** A share this account made or joined some other way in the preview (from mock-sharedinst): owner of its own. */
function shareOf(id: string): MockShare | null {
  if (shares[id]) return shares[id]
  const owned = id.startsWith('s-') || id === '3f9c2a17d04b6e81'
  const member = owned || id === 'sky'
  if (!member) return null
  shares[id] = {
    id,
    name: id === 'sky' ? 'Skyblock Co-op' : id === '3f9c2a17d04b6e81' ? 'Cozy Farming' : 'My shared instance',
    mc: '1.20.1',
    loader: 'fabric',
    members: owned ? 1 : 2,
    ownerName: owned ? 'Puirkle' : 'Alex_Builds',
    rev: 2,
    role: owned ? 'owner' : 'editor',
    page: { title: '', short: '', long: '', banner: null, icon: null, gallery: [], buttons: [], server: '', updated: now() },
    news: [],
    public: { listed: false, joinable: true, joinRole: 'viewer', joinRoleName: 'viewer', category: 'survival', tags: [], blurb: '', hidden: false, hiddenNote: '' },
    ver: 1,
    created: now()
  }
  return shares[id]
}

const canOf = (role: string | null) => ({ page: role === 'owner' || role === 'editor', news: role === 'owner' || role === 'editor', public: role === 'owner' })
const url = (img: string | null | undefined) => (img && IMAGES[img]) || null

function answer(s: MockShare): SharePageAnswer {
  const member = s.role != null
  const page: SharePageData = {
    ...structuredClone(s.page),
    gallery: s.page.gallery.map((g) => ({ ...g, url: url(g.img) })),
    longHtml: md(s.page.long),
    bannerUrl: url(s.page.banner),
    iconUrl: url(s.page.icon)
  }
  const pub = { ...s.public }
  if (!member) {
    delete pub.hidden
    delete pub.hiddenNote
  }
  return {
    id: s.id,
    name: s.name,
    mc: s.mc,
    loader: s.loader,
    members: s.members,
    ownerName: s.ownerName,
    rev: s.rev,
    member,
    role: s.role,
    roleName: s.role,
    can: canOf(s.role),
    page,
    news: s.news.map((n) => ({ ...n, bodyHtml: md(n.body), imageUrl: url(n.image) })),
    public: pub,
    ver: s.ver,
    img: `/api/chat/shares/img/${s.id}/`,
    imgBase: ''
  }
}

/** The chat sync's `sharePages`, for the shares this account is in. */
export function mockSharePagesSync(): SharePagesSync {
  const out: SharePagesSync = {}
  for (const s of Object.values(shares)) if (s.role) out[s.id] = { v: s.ver, news: s.news[0]?.at ?? 0 }
  return out
}

/** Steve posts news once, half a minute after the Tech & Automation page first opens. */
let stevePosting = false
function steveLater() {
  if (stevePosting) return
  stevePosting = true
  setTimeout(() => {
    const s = shares.tech
    s.news.unshift({ id: `n${Date.now()}`, title: 'Server restart at 20:00', body: 'Short restart for the **0.5.1j** fix. Back in five minutes.', image: null, at: now(), edited: null, by: STEVE, byName: 'SteveMines' })
    s.ver++
  }, 30_000)
}

/** The preview's Join adds a copy through mock-sharedinst (set there). */
let adopt: ((share: string, name: string, role: string, mc: string, loader: string) => Promise<Instance>) | null = null
export function setMockShareAdopter(f: typeof adopt) {
  adopt = f
}

export function mockSharePage(): SharePageApi {
  const need = (id: string) => {
    const s = shareOf(id)
    if (!s) throw new Error("ResinCraft Relay: you're not in that shared instance")
    return s
  }
  return {
    async get(id) {
      const s = shareOf(id)
      if (!s || (!s.role && (!s.public.listed || s.public.hidden))) return fail("you're not in that shared instance")
      if (id === 'tech') steveLater()
      return wait(answer(s), 260)
    },
    async save(id, page) {
      const s = need(id)
      if (!canOf(s.role).page) return fail("your role can't change the server page")
      if (page.buttons.some((b) => !/^https?:\/\//i.test(b.url))) return fail('buttons need an http or https link')
      s.page = { ...structuredClone(page), updated: now() }
      s.ver++
      return wait({ ok: true, ver: s.ver, page: answer(s).page }, 400)
    },
    async pickImage(id, kind) {
      need(id)
      const img = `up-${kind}-${++uploads}`
      const tones: [string, string][] = [
        ['#20262c', '#6aa6c8'],
        ['#262420', '#c8a46a'],
        ['#22262a', '#8fc86a'],
        ['#28222a', '#b46ac8']
      ]
      const [a, b] = tones[uploads % tones.length]
      IMAGES[img] = kind === 'icon' ? picture(128, 128, a, b, '★', uploads) : kind === 'banner' ? picture(1200, 300, a, b, 'New banner', uploads) : picture(800, 450, a, b, `Picture ${uploads}`, uploads)
      return wait({ img, mime: 'image/svg+xml', width: 800, height: 450, size: 48_000 + uploads * 1000, url: IMAGES[img] }, 700)
    },
    async newsPost(id, title, body, image) {
      const s = need(id)
      if (!canOf(s.role).news) return fail("your role can't post news")
      if (!title.trim()) return fail('the post needs a title')
      const post = { id: `p${Date.now()}`, title, body, image, at: now(), edited: null, by: ME, byName: 'Puirkle' }
      s.news.unshift(post)
      s.ver++
      return wait({ ok: true, post: { ...post, bodyHtml: md(body), imageUrl: url(image) }, ver: s.ver }, 400)
    },
    async newsEdit(id, postId, title, body, image) {
      const s = need(id)
      const p = s.news.find((n) => n.id === postId)
      if (!p) return fail('no such post')
      Object.assign(p, { title, body, image, edited: now() })
      s.ver++
      return wait({ ok: true, post: { ...p, bodyHtml: md(body), imageUrl: url(image) }, ver: s.ver }, 400)
    },
    async newsDelete(id, postId) {
      const s = need(id)
      s.news = s.news.filter((n) => n.id !== postId)
      s.ver++
      return wait({ ok: true, ver: s.ver })
    },
    async publicSet(id, settings) {
      const s = need(id)
      if (s.role !== 'owner') return fail('only the owner can list it')
      s.public = { ...s.public, ...settings, joinRoleName: settings.joinRole }
      s.ver++
      return wait({ ok: true, public: { ...s.public } }, 400)
    },
    async publicList(query, category, sort, offset) {
      const q = query.trim().toLowerCase()
      let list = Object.values(shares).filter((s) => s.public.listed && !s.public.hidden)
      if (category) list = list.filter((s) => s.public.category === category)
      if (q) list = list.filter((s) => [s.name, s.page.title, s.page.short, s.public.blurb, ...s.public.tags].some((x) => x.toLowerCase().includes(q)))
      list.sort((a, b) => (sort === 'new' ? b.created - a.created : sort === 'updated' ? b.page.updated - a.page.updated : b.members - a.members))
      const items: SharePublicItem[] = list.slice(offset, offset + 30).map((s) => ({
        id: s.id,
        name: s.name,
        title: s.page.title,
        short: s.page.short,
        blurb: s.public.blurb,
        category: s.public.category as ShareCategory,
        tags: s.public.tags,
        mc: s.mc,
        loader: s.loader,
        members: s.members,
        icon: s.page.icon,
        banner: s.page.banner,
        iconUrl: url(s.page.icon),
        bannerUrl: url(s.page.banner),
        img: `/api/chat/shares/img/${s.id}/`,
        server: s.page.server,
        joinable: s.public.joinable,
        member: s.role != null,
        ownerName: s.ownerName,
        updated: s.page.updated
      }))
      return wait({ items, total: list.length, categories: [...new Set(list.map((s) => s.public.category))] }, 350)
    },
    async publicJoin(id) {
      const s = shares[id]
      if (!s || !s.public.listed || s.public.hidden) return fail("that shared instance isn't listed")
      if (!s.public.joinable) return fail("that shared instance isn't open to join")
      if (!adopt) return fail('not in this preview')
      s.role = s.public.joinRole
      s.members++
      return adopt(s.id, s.page.title || s.name, s.role, s.mc, s.loader)
    },
    async report(id, reason, text) {
      if (!shares[id]) return fail('no such listing')
      reports.push({ id, at: now(), by: ME, byName: 'Puirkle', reason, text })
      return wait({ ok: true }, 400)
    },
    async importPack(_instanceId, mode, note) {
      const r: SharePackImport = {
        rev: 7,
        added: mode === 'replace' ? 112 : 18,
        removed: mode === 'replace' ? 9 : 0,
        changed: 6,
        refs: 121,
        blobs: 14,
        skipped: [
          { path: 'mods/OptiFine_1.20.1_HD_U_I6.jar', why: 'not on Modrinth or CurseForge and too big for the relay' },
          { path: 'options.txt', why: 'personal file, never shared' }
        ],
        pack: { name: note ? `Imported pack (${note})` : 'Create: Above and Beyond', version: '1.6.2' },
        mc: '1.20.1',
        loader: 'quilt',
        loaderVersion: '0.27.1'
      }
      return wait(r, 1800)
    },
    async webLink(id) {
      need(id)
      // The preview has no browser to open; the launcher opens https://<relay site>/owner/in/<token>.
      return wait(undefined, 500)
    },
    async openLink(link) {
      if (!/^https?:\/\//i.test(link)) return fail('only http and https links')
      window.open(link, '_blank', 'noopener,noreferrer')
      return wait(undefined, 50)
    }
  }
}

// ---------- Admin → Public listings (`/api/shares/public…` over adminCall) ----------

const reports: { id: string; at: number; by: string; byName: string; reason: string; text: string }[] = [
  { id: 'pub-gear', at: t0 - 3600 * 3, by: ALEX, byName: 'Alex_Builds', reason: 'spam', text: 'The description is an ad for a paid server.' },
  { id: 'pub-gear', at: t0 - 3600 * 9, by: '9a9a9a9a9a9a4a9a9a9a9a9a9a9a9a9a', byName: 'Bricklayer', reason: 'scam', text: '' },
  { id: 'pub-sky', at: t0 - 86400 * 2, by: STEVE, byName: 'SteveMines', reason: 'other', text: 'Server address points to a different server than the page says.' }
]
const hiddenBy: Record<string, { by: string; at: number }> = {}

export function mockPublicSharesAdmin(method: string, path: string, b: Record<string, unknown>): unknown {
  if (method === 'POST' && path === '/api/shares/public/hide') {
    const s = shares[String(b.id)]
    if (!s) throw new Error("The relay refused: there's no such listing")
    s.public.hidden = !!b.hidden
    s.public.hiddenNote = b.hidden ? String(b.note ?? '') : ''
    if (b.hidden) hiddenBy[s.id] = { by: 'admin', at: now() }
    else delete hiddenBy[s.id]
    return { ok: true }
  }
  if (method === 'POST' && path === '/api/shares/public/reports/clear') {
    for (let i = reports.length - 1; i >= 0; i--) if (reports[i].id === b.id) reports.splice(i, 1)
    return { ok: true }
  }
  const listings = Object.values(shares)
    .filter((s) => s.public.listed || s.public.hidden)
    .map((s) => {
      const mine = reports.filter((r) => r.id === s.id).sort((x, y) => y.at - x.at)
      return {
        id: s.id,
        name: s.name,
        title: s.page.title,
        ownerName: s.ownerName,
        owner: s.id === 'tech' ? STEVE : s.role === 'owner' ? ME : `${s.id}0000`,
        members: s.members,
        listed: s.public.listed,
        joinable: s.public.joinable,
        hidden: !!s.public.hidden,
        hiddenNote: s.public.hiddenNote ?? '',
        hiddenBy: hiddenBy[s.id]?.by ?? null,
        hiddenAt: hiddenBy[s.id]?.at ?? null,
        category: s.public.category,
        tags: s.public.tags,
        blurb: s.public.blurb,
        reports: mine.length,
        lastReport: mine[0]?.at ?? null,
        recent: mine.slice(0, 10).map(({ at, by, byName, reason, text }) => ({ at, by, byName, reason, text }))
      }
    })
  return {
    listings,
    totals: { listed: listings.filter((l) => l.listed && !l.hidden).length, hidden: listings.filter((l) => l.hidden).length, reported: listings.filter((l) => l.reports > 0).length }
  }
}
