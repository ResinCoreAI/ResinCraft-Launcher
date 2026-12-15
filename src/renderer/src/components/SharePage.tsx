// A shared instance's own page on ResinCraft Relay (src-tauri/src/sharing/page.rs): the instance page's Server tab
// (the server page, its editor and the news), the Share tab's owner tools (public listing, a .mrpack brought in,
// the web dashboard), the Library's public instances, and the quiet notice of new news (SharePageWatch, in App).
//
// Everything on a server page is the owner's, so it's treated as untrusted: texts show as text, Markdown only as the
// relay's sanitized HTML through SafeHtml, pictures only from the addresses the engine built, and links open only
// when they are plain http(s) ones.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Earth,
  ExternalLink,
  Flag,
  Gamepad2,
  Globe,
  ImagePlus,
  LayoutDashboard,
  Loader2,
  Megaphone,
  Music2,
  Newspaper,
  PackageOpen,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShoppingBag,
  Trash2,
  Users,
  X,
  MonitorPlay,
  MessageCircle,
  Link as LinkIcon
} from 'lucide-react'
import {
  SHARE_CATEGORIES,
  type Instance,
  type ShareCategory,
  type SharedCustomRole,
  type SharedRole,
  type ShareNewsPost,
  type SharePackImport,
  type SharePageAnswer,
  type SharePageButton,
  type SharePageButtonKind,
  type SharePageFields,
  type SharePublicItem,
  type SharePublicSettings,
  type SharePublicSort,
  type ShareReportReason
} from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { currentLanguage, t } from '../i18n'
import { timeAgo } from '../util'
import { refreshShared, useShared } from '../sharedState'
import { hasUnreadNews, markNewsSeen, onNewNews, onPageVersion, pageShown, rememberServer, setJoinOnPlay, useSharePages } from '../sharePageState'
import { SafeHtml } from './SafeHtml'
import { ConfirmModal, Empty, Modal, Segmented, Switch, useCopy } from './ui'
import '../share-page.css'

// ---------- Small rules (the relay checks the same) ----------

const MAX = { title: 64, short: 200, long: 20000, gallery: 24, caption: 120, buttons: 8, label: 32, url: 500, server: 255, newsTitle: 120, newsBody: 10000, blurb: 200, tags: 6, tag: 24, report: 500 }
const BUTTON_KINDS: SharePageButtonKind[] = ['discord', 'website', 'youtube', 'tiktok', 'store', 'other']
const REASONS: ShareReportReason[] = ['spam', 'abuse', 'scam', 'nsfw', 'other']
const BUILT_IN_ROLES = ['editor', 'moderator', 'viewer'] as const

/** A plain http(s) address with a host, nothing else (no javascript:, file:, data:…). */
export function webLinkOk(url: string): boolean {
  if (url.length > MAX.url || /\s/.test(url) || !/^https?:\/\//i.test(url)) return false
  try {
    const u = new URL(url)
    return (u.protocol === 'http:' || u.protocol === 'https:') && !!u.hostname && !u.username && !u.password
  } catch {
    return false
  }
}
/** "host" or "host:port" (a name or an IPv4 address; "[v6]:port" too). Empty: no server. */
export function serverOk(s: string): boolean {
  const v = s.trim()
  if (!v) return true
  if (v.length > MAX.server) return false
  const m = /^(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9](?:[A-Za-z0-9-]{0,62})(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}))*)(?::(\d{1,5}))?$/.exec(v)
  return !!m && (m[2] == null || (Number(m[2]) >= 1 && Number(m[2]) <= 65535))
}
/** Tags as the relay keeps them: lowercase letters, digits and dashes, at most 6 of up to 24. */
export function cleanTags(text: string): string[] {
  const out: string[] = []
  for (const raw of text.split(/[,\n]/)) {
    const tag = raw
      .trim()
      .toLowerCase()
      .replace(/[\s_]+/g, '-')
      .replace(/[^a-z0-9-]/g, '')
      .slice(0, MAX.tag)
      .replace(/^-+|-+$/g, '')
    if (tag && !out.includes(tag)) out.push(tag)
    if (out.length === MAX.tags) break
  }
  return out
}

const bad = (e: unknown) => (e as Error).message
const LOADER_NAMES: Record<string, string> = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge', vanilla: 'Vanilla', minecraft: 'Vanilla' }
const gameLabel = (mc: string, loader: string) => `${mc} ${LOADER_NAMES[loader?.toLowerCase()] ?? loader ?? ''}`.trim()
const dateOf = (secs: number) => new Date(secs * 1000).toLocaleDateString(currentLanguage(), { dateStyle: 'medium' })
const categoryLabel = (c: string) => ((SHARE_CATEGORIES as readonly string[]).includes(c) ? t(`sharePage.cat.${c as ShareCategory}`) : c)
function roleLabel(role: SharedRole, custom: SharedCustomRole[], name?: string | null): string {
  if ((BUILT_IN_ROLES as readonly string[]).includes(role) || role === 'owner') return t(`sharedInst.role.${role as 'owner' | (typeof BUILT_IN_ROLES)[number]}`)
  return custom.find((r) => r.id === role)?.name ?? name ?? role
}

const BUTTON_ICON: Record<SharePageButtonKind, ReactNode> = {
  discord: <MessageCircle />,
  website: <Globe />,
  youtube: <MonitorPlay />,
  tiktok: <Music2 />,
  store: <ShoppingBag />,
  other: <LinkIcon />
}

function openLink(url: string, toast: (s: string, k?: 'error') => void) {
  if (!webLinkOk(url)) return toast(t('sharePage.badLink'), 'error')
  api.sharePage.openLink(url).catch((e) => toast(bad(e), 'error'))
}

// ---------- The Server tab ----------

/** The Server tab's label, with a dot while there's news the player hasn't seen. */
export function ServerTabLabel({ instanceId }: { instanceId: string }) {
  const { links } = useShared()
  const pages = useSharePages()
  const unread = hasUnreadNews(pages, links[instanceId]?.share)
  return (
    <>
      <Newspaper /> {t('sharePage.tab')}
      {unread && <i className="si-dot sp-tab-dot" aria-label={t('sharePage.news.unread')} />}
    </>
  )
}

/** Whether an instance gets the Server tab (it's a shared copy this account is still in). */
export function useHasServerTab(instanceId: string): boolean {
  const { links } = useShared()
  const l = links[instanceId]
  return !!l && !l.removed
}

/** Whether the library's "Shared" badge should show a dot for unread news. */
export function useUnreadNews(share: string | undefined): boolean {
  return hasUnreadNews(useSharePages(), share)
}

function usePage(share: string | undefined) {
  const [data, setData] = useState<SharePageAnswer | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    if (!share) return
    try {
      const d = await api.sharePage.get(share)
      setData(d)
      setError('')
      if (d.member) rememberServer(share, d.page.server)
    } catch (e) {
      setError(bad(e))
    }
  }, [share])
  useEffect(() => {
    setData(null)
    setError('')
    void load()
  }, [load])
  // Someone saved the page or posted news: read it again.
  useEffect(() => onPageVersion((s) => s === share && void load()), [share, load])
  return { data, error, load, setData }
}

export function ServerPageTab({ inst }: { inst: Instance }) {
  const { links } = useShared()
  const link = links[inst.id]
  const share = link && !link.removed ? link.share : undefined
  const { data, error, load } = usePage(share)
  const [editing, setEditing] = useState(false)
  useEffect(() => (share ? pageShown(share) : undefined), [share])
  useEffect(() => {
    if (share && data) markNewsSeen(share, data.news[0]?.at)
  }, [share, data])

  if (!share) return <Empty icon={<Newspaper />} title={t('sharePage.notShared')} />
  if (!data) {
    return error ? (
      <div className="card pad si-error">
        <AlertTriangle /> {error}
        <button className="btn sm" onClick={() => void load()}>
          <RefreshCw /> {t('sharedInst.retry')}
        </button>
      </div>
    ) : (
      <div className="si-loading">
        <Loader2 className="spin" /> {t('sharePage.loading')}
      </div>
    )
  }
  if (editing) return <PageEditor share={share} data={data} onClose={() => setEditing(false)} onSaved={() => void load()} />
  return (
    <div className="sp-tab">
      <ServerPageView
        data={data}
        inst={inst}
        actions={
          data.can.page && (
            <button className="btn" onClick={() => setEditing(true)}>
              <Pencil /> {t('sharePage.edit')}
            </button>
          )
        }
      />
      <NewsSection share={share} data={data} reload={load} />
    </div>
  )
}

/** A server page as anyone sees it: banner, icon, title, texts, buttons, the server, the long text and the gallery. */
export function ServerPageView({ data, inst, actions }: { data: SharePageAnswer; inst?: Instance; actions?: ReactNode }) {
  const { toast } = useStore()
  const p = data.page
  const title = p.title.trim() || data.name
  const buttons = p.buttons.filter((b) => webLinkOk(b.url) && b.label.trim())
  const empty = !p.short.trim() && !p.longHtml.trim() && !buttons.length && !p.gallery.length && !p.server
  return (
    <div className="sp-view">
      <div className={`card sp-hero ${p.bannerUrl ? 'with-banner' : ''}`}>
        {p.bannerUrl && (
          <div className="sp-banner">
            <img src={p.bannerUrl} alt="" referrerPolicy="no-referrer" decoding="async" />
          </div>
        )}
        <div className="sp-hero-row">
          <div className="sp-icon">{p.iconUrl ? <img src={p.iconUrl} alt="" referrerPolicy="no-referrer" /> : <Users />}</div>
          <div className="sp-hero-text">
            <h2>{title}</h2>
            {p.short.trim() && <p className="sp-short">{p.short}</p>}
            <div className="sp-meta">
              <span className="chip">
                <Gamepad2 /> {gameLabel(data.mc, data.loader)}
              </span>
              <span className="chip">
                <Users /> {t('sharePage.members', { count: data.members })}
              </span>
              {data.ownerName && <span className="chip">{t('sharePage.by', { name: data.ownerName })}</span>}
              {data.public.listed && !data.public.hidden && (
                <span className="chip accent">
                  <Earth /> {categoryLabel(data.public.category)}
                </span>
              )}
            </div>
          </div>
          {actions && <div className="sp-hero-actions">{actions}</div>}
        </div>
        {buttons.length > 0 && (
          <div className="sp-buttons">
            {buttons.map((b, i) => (
              <button key={i} className={`btn sm sp-link ${b.kind}`} title={b.url} onClick={() => openLink(b.url, toast)}>
                {BUTTON_ICON[b.kind] ?? <LinkIcon />} {b.label}
                <ExternalLink className="sp-ext" />
              </button>
            ))}
          </div>
        )}
        {p.server && <ServerLine share={data.id} address={p.server} name={title} inst={inst} />}
      </div>
      {empty && data.can.page && <p className="hint sp-empty-hint">{t('sharePage.emptyHint')}</p>}
      {p.longHtml.trim() && (
        <div className="card pad sp-long">
          <SafeHtml html={p.longHtml} />
        </div>
      )}
      {p.gallery.length > 0 && <Gallery items={p.gallery.filter((g) => g.url)} />}
    </div>
  )
}

/** The page's server: its address, and on a copy of the share, Join and whether Play joins it. */
function ServerLine({ share, address, name, inst }: { share: string; address: string; name: string; inst?: Instance }) {
  const { join, games } = useStore()
  const copy = useCopy()
  const pages = useSharePages()
  const running = inst ? games[inst.id] === 'running' || games[inst.id] === 'preparing' : false
  return (
    <div className="sp-server">
      <Server />
      <div className="grow">
        <b className="mono">{address}</b>
        {inst && (
          <label className="sp-joinplay">
            <Switch on={pages.joinOnPlay[share] !== false} onChange={(v) => setJoinOnPlay(share, v)} label={t('sharePage.server.joinOnPlay')} />
            <span>{t('sharePage.server.joinOnPlay')}</span>
          </label>
        )}
      </div>
      <button className="btn ghost icon sm" title={t('sharePage.server.copy')} aria-label={t('sharePage.server.copy')} onClick={() => void copy(address, t('sharePage.server.copied'))}>
        <Copy />
      </button>
      {inst && (
        <button className="btn primary" disabled={running} title={t('sharePage.server.joinHint', { address })} onClick={() => void join({ address, name, edition: 'java', instanceId: inst.id })}>
          <Play fill="currentColor" /> {t('sharePage.server.join')}
        </button>
      )}
    </div>
  )
}

function Gallery({ items }: { items: { img: string; caption: string; url?: string | null }[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const shown = open == null ? null : items[open]
  const step = useCallback((d: number) => setOpen((i) => (i == null ? i : (i + d + items.length) % items.length)), [items.length])
  useEffect(() => {
    if (open == null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') step(-1)
      if (e.key === 'ArrowRight') step(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, step])
  if (!items.length) return null
  return (
    <div className="card pad sp-gallery-card">
      <h3 className="sp-h">{t('sharePage.gallery')}</h3>
      <div className="sp-gallery">
        {items.map((g, i) => (
          <button key={`${g.img}${i}`} className="sp-thumb" onClick={() => setOpen(i)} title={g.caption || undefined} aria-label={g.caption || t('sharePage.gallery.open')}>
            <img src={g.url ?? ''} alt={g.caption} loading="lazy" referrerPolicy="no-referrer" />
          </button>
        ))}
      </div>
      {shown && (
        <Modal wide title={shown.caption || t('sharePage.gallery')} subtitle={`${(open ?? 0) + 1} / ${items.length}`} onClose={() => setOpen(null)}>
          <div className="sp-lightbox">
            {items.length > 1 && (
              <button className="btn ghost icon" aria-label={t('sharePage.gallery.prev')} onClick={() => step(-1)}>
                <ChevronLeft />
              </button>
            )}
            <img src={shown.url ?? ''} alt={shown.caption} referrerPolicy="no-referrer" />
            {items.length > 1 && (
              <button className="btn ghost icon" aria-label={t('sharePage.gallery.next')} onClick={() => step(1)}>
                <ChevronRight />
              </button>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}

// ---------- Editing the page ----------

type Draft = SharePageFields
const fieldsOf = (d: SharePageAnswer): Draft => ({
  title: d.page.title,
  short: d.page.short,
  long: d.page.long,
  banner: d.page.banner,
  icon: d.page.icon,
  gallery: d.page.gallery.map((g) => ({ img: g.img, caption: g.caption })),
  buttons: d.page.buttons.map((b) => ({ ...b })),
  server: d.page.server
})

function PageEditor({ share, data, onClose, onSaved }: { share: string; data: SharePageAnswer; onClose: () => void; onSaved: () => void }) {
  const { toast } = useStore()
  const [draft, setDraft] = useState<Draft>(() => fieldsOf(data))
  // Each picture's address, for the previews: the page's own, and the ones uploaded here.
  const [urls, setUrls] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {}
    if (data.page.banner && data.page.bannerUrl) out[data.page.banner] = data.page.bannerUrl
    if (data.page.icon && data.page.iconUrl) out[data.page.icon] = data.page.iconUrl
    for (const g of data.page.gallery) if (g.url) out[g.img] = g.url
    return out
  })
  const [busy, setBusy] = useState<string | null>(null)
  const [leaving, setLeaving] = useState(false)
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const changed = JSON.stringify(draft) !== JSON.stringify(fieldsOf(data))

  const upload = async (kind: 'banner' | 'icon' | 'gallery', then: (img: string) => void) => {
    setBusy(kind)
    try {
      const up = await api.sharePage.pickImage(share, kind)
      if (!up) return
      if (up.url) setUrls((u) => ({ ...u, [up.img]: up.url! }))
      then(up.img)
    } catch (e) {
      toast(bad(e), 'error')
    } finally {
      setBusy(null)
    }
  }
  const badButton = draft.buttons.findIndex((b) => !b.label.trim() || !webLinkOk(b.url.trim()))
  const problem = !serverOk(draft.server) ? t('sharePage.edit.badServer') : badButton >= 0 ? t('sharePage.edit.badButton', { n: badButton + 1 }) : ''
  const save = async () => {
    setBusy('save')
    try {
      const page: Draft = {
        ...draft,
        title: draft.title.trim(),
        short: draft.short.trim(),
        server: draft.server.trim(),
        buttons: draft.buttons.map((b) => ({ ...b, label: b.label.trim(), url: b.url.trim() })),
        gallery: draft.gallery.map((g) => ({ img: g.img, caption: g.caption.trim() }))
      }
      await api.sharePage.save(share, page)
      toast(t('sharePage.edit.saved'), 'success')
      onSaved()
      onClose()
    } catch (e) {
      toast(bad(e), 'error')
    } finally {
      setBusy(null)
    }
  }
  const move = <T,>(list: T[], i: number, d: number): T[] => {
    const j = i + d
    if (j < 0 || j >= list.length) return list
    const out = [...list]
    ;[out[i], out[j]] = [out[j], out[i]]
    return out
  }

  return (
    <div className="sp-editor">
      <div className="card pad sp-editor-head">
        <div className="grow">
          <h3>{t('sharePage.edit.title')}</h3>
          <p className="hint">{t('sharePage.edit.lead')}</p>
        </div>
        <button className="btn ghost" disabled={busy === 'save'} onClick={() => (changed ? setLeaving(true) : onClose())}>
          {t('common.cancel')}
        </button>
        <button className="btn primary" disabled={!!busy || !!problem || !changed} title={problem || undefined} onClick={() => void save()}>
          {busy === 'save' ? <Loader2 className="spin" /> : <Check />} {t('common.save')}
        </button>
      </div>
      {problem && (
        <div className="si-note warn">
          <AlertTriangle /> {problem}
        </div>
      )}

      <div className="card pad sp-form">
        <h3 className="sp-h">{t('sharePage.edit.look')}</h3>
        <div className="sp-pics">
          <div className="field">
            <span className="label">{t('sharePage.edit.banner')}</span>
            <div className="sp-pic banner">{draft.banner && urls[draft.banner] ? <img src={urls[draft.banner]} alt="" /> : <span className="faint">{t('sharePage.edit.noPicture')}</span>}</div>
            <div className="row">
              <button className="btn sm" disabled={!!busy} onClick={() => void upload('banner', (img) => set({ banner: img }))}>
                {busy === 'banner' ? <Loader2 className="spin" /> : <ImagePlus />} {t('sharePage.edit.upload')}
              </button>
              {draft.banner && (
                <button className="btn sm ghost" onClick={() => set({ banner: null })}>
                  <X /> {t('common.remove')}
                </button>
              )}
            </div>
            <span className="hint">{t('sharePage.edit.bannerHint')}</span>
          </div>
          <div className="field">
            <span className="label">{t('sharePage.edit.icon')}</span>
            <div className="sp-pic icon">{draft.icon && urls[draft.icon] ? <img src={urls[draft.icon]} alt="" /> : <Users />}</div>
            <div className="row">
              <button className="btn sm" disabled={!!busy} onClick={() => void upload('icon', (img) => set({ icon: img }))}>
                {busy === 'icon' ? <Loader2 className="spin" /> : <ImagePlus />} {t('sharePage.edit.upload')}
              </button>
              {draft.icon && (
                <button className="btn sm ghost" onClick={() => set({ icon: null })}>
                  <X /> {t('common.remove')}
                </button>
              )}
            </div>
            <span className="hint">{t('sharePage.edit.iconHint')}</span>
          </div>
        </div>
        <label className="field">
          <span>{t('sharePage.edit.pageTitle')}</span>
          <input className="input" value={draft.title} maxLength={MAX.title} placeholder={data.name} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <label className="field">
          <span>{t('sharePage.edit.short')}</span>
          <textarea className="input" rows={2} value={draft.short} maxLength={MAX.short} onChange={(e) => set({ short: e.target.value })} />
          <span className="hint">{t('sharePage.edit.count', { n: draft.short.length, max: MAX.short })}</span>
        </label>
        <label className="field">
          <span>{t('sharePage.edit.long')}</span>
          <textarea className="input sp-markdown" rows={12} value={draft.long} maxLength={MAX.long} spellCheck onChange={(e) => set({ long: e.target.value })} />
          <span className="hint">{t('sharePage.edit.longHint')}</span>
        </label>
      </div>

      <div className="card pad sp-form">
        <h3 className="sp-h">{t('sharePage.edit.server')}</h3>
        <label className="field">
          <span>{t('sharePage.edit.serverAddress')}</span>
          <input className={`input mono ${serverOk(draft.server) ? '' : 'invalid'}`} value={draft.server} maxLength={MAX.server} placeholder="play.example.net:25565" spellCheck={false} onChange={(e) => set({ server: e.target.value })} />
          <span className="hint">{t('sharePage.edit.serverHint')}</span>
        </label>
      </div>

      <div className="card pad sp-form">
        <div className="sp-form-head">
          <h3 className="sp-h">{t('sharePage.edit.buttons')}</h3>
          <button className="btn sm" disabled={draft.buttons.length >= MAX.buttons} onClick={() => set({ buttons: [...draft.buttons, { label: '', url: 'https://', kind: 'website' }] })}>
            <Plus /> {t('sharePage.edit.addButton')}
          </button>
        </div>
        {draft.buttons.length === 0 && <p className="hint">{t('sharePage.edit.buttonsHint')}</p>}
        {draft.buttons.map((b, i) => {
          const put = (patch: Partial<SharePageButton>) => set({ buttons: draft.buttons.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
          return (
            <div key={i} className="sp-button-row">
              <select className="select" value={b.kind} aria-label={t('sharePage.edit.buttonKind')} onChange={(e) => put({ kind: e.target.value as SharePageButtonKind })}>
                {BUTTON_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`sharePage.kind.${k}`)}
                  </option>
                ))}
              </select>
              <input className="input" value={b.label} maxLength={MAX.label} placeholder={t('sharePage.edit.buttonLabel')} aria-label={t('sharePage.edit.buttonLabel')} onChange={(e) => put({ label: e.target.value })} />
              <input className={`input mono grow ${webLinkOk(b.url.trim()) ? '' : 'invalid'}`} value={b.url} maxLength={MAX.url} placeholder="https://" spellCheck={false} aria-label={t('sharePage.edit.buttonUrl')} onChange={(e) => put({ url: e.target.value })} />
              <button className="btn ghost icon sm" disabled={i === 0} title={t('sharePage.edit.moveUp')} aria-label={t('sharePage.edit.moveUp')} onClick={() => set({ buttons: move(draft.buttons, i, -1) })}>
                <ArrowUp />
              </button>
              <button className="btn ghost icon sm" disabled={i === draft.buttons.length - 1} title={t('sharePage.edit.moveDown')} aria-label={t('sharePage.edit.moveDown')} onClick={() => set({ buttons: move(draft.buttons, i, 1) })}>
                <ArrowDown />
              </button>
              <button className="btn ghost icon sm" title={t('common.remove')} aria-label={t('common.remove')} onClick={() => set({ buttons: draft.buttons.filter((_, j) => j !== i) })}>
                <Trash2 />
              </button>
            </div>
          )
        })}
      </div>

      <div className="card pad sp-form">
        <div className="sp-form-head">
          <h3 className="sp-h">{t('sharePage.gallery')}</h3>
          <button className="btn sm" disabled={!!busy || draft.gallery.length >= MAX.gallery} onClick={() => void upload('gallery', (img) => setDraft((d) => ({ ...d, gallery: [...d.gallery, { img, caption: '' }] })))}>
            {busy === 'gallery' ? <Loader2 className="spin" /> : <ImagePlus />} {t('sharePage.edit.addPicture')}
          </button>
        </div>
        {draft.gallery.length === 0 && <p className="hint">{t('sharePage.edit.galleryHint')}</p>}
        <div className="sp-gallery-edit">
          {draft.gallery.map((g, i) => (
            <div key={`${g.img}${i}`} className="sp-gallery-item">
              <div className="sp-pic">{urls[g.img] ? <img src={urls[g.img]} alt="" /> : <span className="faint">?</span>}</div>
              <input
                className="input"
                value={g.caption}
                maxLength={MAX.caption}
                placeholder={t('sharePage.edit.caption')}
                aria-label={t('sharePage.edit.caption')}
                onChange={(e) => set({ gallery: draft.gallery.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)) })}
              />
              <div className="row">
                <button className="btn ghost icon sm" disabled={i === 0} title={t('sharePage.edit.moveLeft')} aria-label={t('sharePage.edit.moveLeft')} onClick={() => set({ gallery: move(draft.gallery, i, -1) })}>
                  <ArrowLeft />
                </button>
                <button className="btn ghost icon sm" disabled={i === draft.gallery.length - 1} title={t('sharePage.edit.moveRight')} aria-label={t('sharePage.edit.moveRight')} onClick={() => set({ gallery: move(draft.gallery, i, 1) })}>
                  <ArrowRight />
                </button>
                <span className="grow" />
                <button className="btn ghost icon sm" title={t('common.remove')} aria-label={t('common.remove')} onClick={() => set({ gallery: draft.gallery.filter((_, j) => j !== i) })}>
                  <Trash2 />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
      {leaving && <ConfirmModal title={t('sharePage.edit.discardTitle')} body={t('sharePage.edit.discard')} confirm={t('sharePage.edit.discardButton')} onClose={() => setLeaving(false)} onConfirm={onClose} />}
    </div>
  )
}

// ---------- News ----------

function NewsSection({ share, data, reload, readOnly }: { share: string; data: SharePageAnswer; reload: () => Promise<void> | void; readOnly?: boolean }) {
  const { toast } = useStore()
  const may = data.can.news && !readOnly
  const [composing, setComposing] = useState<ShareNewsPost | 'new' | null>(null)
  const [deleting, setDeleting] = useState<ShareNewsPost | null>(null)
  return (
    <div className="card sp-news">
      <div className="setting">
        <Megaphone />
        <div className="text">
          <b>{t('sharePage.news')}</b>
          <span>{data.news.length ? t('sharePage.news.count', { count: data.news.length }) : t('sharePage.news.none')}</span>
        </div>
        {may && !composing && (
          <button className="btn" onClick={() => setComposing('new')}>
            <Plus /> {t('sharePage.news.new')}
          </button>
        )}
      </div>
      {composing && (
        <NewsComposer
          share={share}
          post={composing === 'new' ? null : composing}
          onClose={() => setComposing(null)}
          onDone={() => {
            setComposing(null)
            void reload()
          }}
        />
      )}
      {data.news.map((n) =>
        composing !== 'new' && composing?.id === n.id ? null : (
          <article key={n.id} className="sp-post">
            {n.imageUrl && (
              <div className="sp-post-image">
                <img src={n.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
              </div>
            )}
            <div className="sp-post-head">
              <div className="grow">
                <h4>{n.title}</h4>
                <span className="faint" title={new Date(n.at * 1000).toLocaleString(currentLanguage())}>
                  {dateOf(n.at)} · {timeAgo(n.at * 1000, true)} · {n.byName || '?'}
                  {n.edited ? ` · ${t('sharePage.news.edited')}` : ''}
                </span>
              </div>
              {may && (
                <>
                  <button className="btn ghost icon sm" title={t('common.edit')} aria-label={t('common.edit')} onClick={() => setComposing(n)}>
                    <Pencil />
                  </button>
                  <button className="btn ghost icon sm" title={t('common.delete')} aria-label={t('common.delete')} onClick={() => setDeleting(n)}>
                    <Trash2 />
                  </button>
                </>
              )}
            </div>
            {n.bodyHtml.trim() && <SafeHtml html={n.bodyHtml} className="sp-post-body" />}
          </article>
        )
      )}
      {deleting && (
        <ConfirmModal
          title={t('sharePage.news.deleteTitle')}
          body={t('sharePage.news.deleteConfirm', { title: deleting.title })}
          confirm={t('common.delete')}
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            try {
              await api.sharePage.newsDelete(share, deleting.id)
              toast(t('sharePage.news.deleted'), 'success')
              void reload()
            } catch (e) {
              toast(bad(e), 'error')
            }
          }}
        />
      )}
    </div>
  )
}

function NewsComposer({ share, post, onClose, onDone }: { share: string; post: ShareNewsPost | null; onClose: () => void; onDone: () => void }) {
  const { toast } = useStore()
  const [title, setTitle] = useState(post?.title ?? '')
  const [body, setBody] = useState(post?.body ?? '')
  const [image, setImage] = useState<{ img: string; url: string | null } | null>(post?.image ? { img: post.image, url: post.imageUrl ?? null } : null)
  const [busy, setBusy] = useState<'image' | 'send' | null>(null)
  const pick = async () => {
    setBusy('image')
    try {
      const up = await api.sharePage.pickImage(share, 'news')
      if (up) setImage({ img: up.img, url: up.url })
    } catch (e) {
      toast(bad(e), 'error')
    } finally {
      setBusy(null)
    }
  }
  const send = async () => {
    setBusy('send')
    try {
      if (post) await api.sharePage.newsEdit(share, post.id, title.trim(), body, image?.img ?? null)
      else await api.sharePage.newsPost(share, title.trim(), body, image?.img ?? null)
      toast(t(post ? 'sharePage.news.saved' : 'sharePage.news.posted'), 'success')
      onDone()
    } catch (e) {
      toast(bad(e), 'error')
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="sp-composer">
      <label className="field">
        <span>{t('sharePage.news.title')}</span>
        <input className="input" autoFocus value={title} maxLength={MAX.newsTitle} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="field">
        <span>{t('sharePage.news.body')}</span>
        <textarea className="input sp-markdown" rows={7} value={body} maxLength={MAX.newsBody} onChange={(e) => setBody(e.target.value)} />
        <span className="hint">{t('sharePage.edit.longHint')}</span>
      </label>
      <div className="row wrap">
        {image?.url && <img className="sp-composer-image" src={image.url} alt="" />}
        <button className="btn sm" disabled={!!busy} onClick={() => void pick()}>
          {busy === 'image' ? <Loader2 className="spin" /> : <ImagePlus />} {image ? t('sharePage.news.otherImage') : t('sharePage.news.addImage')}
        </button>
        {image && (
          <button className="btn sm ghost" onClick={() => setImage(null)}>
            <X /> {t('sharePage.news.noImage')}
          </button>
        )}
        <span className="grow" />
        <button className="btn ghost" disabled={busy === 'send'} onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button className="btn primary" disabled={!!busy || !title.trim()} onClick={() => void send()}>
          {busy === 'send' ? <Loader2 className="spin" /> : <Megaphone />} {post ? t('common.save') : t('sharePage.news.post')}
        </button>
      </div>
    </div>
  )
}

// ---------- The Share tab's owner tools ----------

/** In the Share tab: the web dashboard (any role with a permission), and for the owner the public listing and a
 *  .mrpack brought in as the share's files. */
export function ShareOwnerTools({ inst, share, role, perms, custom }: { inst: Instance; share: string; role: SharedRole; perms: string[]; custom: SharedCustomRole[] }) {
  const { toast } = useStore()
  const owner = role === 'owner'
  const [busy, setBusy] = useState(false)
  const [listing, setListing] = useState(false)
  const [importing, setImporting] = useState(false)
  if (!owner && !perms.length) return null
  const dashboard = async () => {
    setBusy(true)
    try {
      await api.sharePage.webLink(share)
      toast(t('sharePage.web.opened'), 'info')
    } catch (e) {
      toast(bad(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="card sp-tools">
      <div className="setting">
        <LayoutDashboard />
        <div className="text">
          <b>{t('sharePage.web.title')}</b>
          <span>{t('sharePage.web.hint')}</span>
        </div>
        <button className="btn" disabled={busy} onClick={() => void dashboard()}>
          {busy ? <Loader2 className="spin" /> : <ExternalLink />} {t('sharePage.web.open')}
        </button>
      </div>
      {owner && (
        <div className="setting">
          <Earth />
          <div className="text">
            <b>{t('sharePage.public.title')}</b>
            <span>{t('sharePage.public.hint')}</span>
          </div>
          <button className="btn" onClick={() => setListing(true)}>
            <Pencil /> {t('sharePage.public.edit')}
          </button>
        </div>
      )}
      {owner && (
        <div className="setting">
          <PackageOpen />
          <div className="text">
            <b>{t('sharePage.import.title')}</b>
            <span>{t('sharePage.import.hint')}</span>
          </div>
          <button className="btn" onClick={() => setImporting(true)}>
            <PackageOpen /> {t('sharePage.import.button')}
          </button>
        </div>
      )}
      {listing && <PublicSettingsModal share={share} custom={custom} onClose={() => setListing(false)} />}
      {importing && <ImportModal inst={inst} onClose={() => setImporting(false)} />}
    </div>
  )
}

function PublicSettingsModal({ share, custom, onClose }: { share: string; custom: SharedCustomRole[]; onClose: () => void }) {
  const { toast } = useStore()
  const [s, setS] = useState<SharePublicSettings | null>(null)
  const [tags, setTags] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.sharePage
      .get(share)
      .then((d) => {
        setS({ ...d.public, joinRole: d.public.joinRole || 'viewer', category: d.public.category || 'other' })
        setTags(d.public.tags.join(', '))
      })
      .catch((e) => setError(bad(e)))
  }, [share])
  const roles: SharedRole[] = [...BUILT_IN_ROLES, ...custom.map((r) => r.id)]
  const save = async () => {
    if (!s) return
    setBusy(true)
    try {
      await api.sharePage.publicSet(share, { listed: s.listed, joinable: s.joinable, joinRole: s.joinRole, category: s.category, tags: cleanTags(tags), blurb: s.blurb.trim() })
      toast(t(s.listed ? 'sharePage.public.savedListed' : 'sharePage.public.saved'), 'success')
      onClose()
    } catch (e) {
      toast(bad(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={t('sharePage.public.title')}
      subtitle={t('sharePage.public.lead')}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!s || busy} onClick={() => void save()}>
            {busy ? <Loader2 className="spin" /> : <Check />} {t('common.save')}
          </button>
        </>
      }
    >
      {!s ? (
        error ? (
          <div className="si-note warn">
            <AlertTriangle /> {error}
          </div>
        ) : (
          <div className="si-loading">
            <Loader2 className="spin" />
          </div>
        )
      ) : (
        <div className="sp-form">
          {s.hidden && (
            <div className="si-note warn">
              <AlertTriangle /> {t('sharePage.public.hidden', { note: s.hiddenNote || '—' })}
            </div>
          )}
          <div className="setting">
            <div className="text">
              <b>{t('sharePage.public.listed')}</b>
              <span>{t('sharePage.public.listedHint')}</span>
            </div>
            <Switch on={s.listed} onChange={(v) => setS({ ...s, listed: v })} label={t('sharePage.public.listed')} />
          </div>
          <div className="setting">
            <div className="text">
              <b>{t('sharePage.public.joinable')}</b>
              <span>{t('sharePage.public.joinableHint')}</span>
            </div>
            <Switch on={s.joinable} onChange={(v) => setS({ ...s, joinable: v })} label={t('sharePage.public.joinable')} disabled={!s.listed} />
          </div>
          <div className="sp-two">
            <label className="field">
              <span>{t('sharePage.public.joinRole')}</span>
              <select className="select" value={s.joinRole} disabled={!s.listed || !s.joinable} onChange={(e) => setS({ ...s, joinRole: e.target.value })}>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(r, custom)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t('sharePage.public.category')}</span>
              <select className="select" value={s.category} onChange={(e) => setS({ ...s, category: e.target.value as ShareCategory })}>
                {SHARE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {categoryLabel(c)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="field">
            <span>{t('sharePage.public.tags')}</span>
            <input className="input" value={tags} placeholder="tech, create, coop" onChange={(e) => setTags(e.target.value)} />
            <span className="sp-tags">
              {cleanTags(tags).map((tag) => (
                <span key={tag} className="chip">
                  #{tag}
                </span>
              ))}
              <span className="hint">{t('sharePage.public.tagsHint')}</span>
            </span>
          </label>
          <label className="field">
            <span>{t('sharePage.public.blurb')}</span>
            <textarea className="input" rows={3} value={s.blurb} maxLength={MAX.blurb} onChange={(e) => setS({ ...s, blurb: e.target.value })} />
            <span className="hint">{t('sharePage.public.blurbHint')}</span>
          </label>
        </div>
      )}
    </Modal>
  )
}

function ImportModal({ inst, onClose }: { inst: Instance; onClose: () => void }) {
  const { toast } = useStore()
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<SharePackImport | null>(null)
  const go = async () => {
    setBusy(true)
    try {
      const r = await api.sharePage.importPack(inst.id, mode, note)
      if (!r) return
      setResult(r)
      void refreshShared()
      toast(t('sharePage.import.done', { name: r.pack.name || '?', rev: r.rev }), 'success')
    } catch (e) {
      toast(bad(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  if (result) {
    return (
      <Modal
        title={t('sharePage.import.resultTitle', { name: result.pack.name || '?' })}
        subtitle={`${result.pack.version ? `${result.pack.version} · ` : ''}${gameLabel(result.mc, result.loader)} ${result.loaderVersion ?? ''}`.trim()}
        onClose={onClose}
        footer={
          <button className="btn primary" onClick={onClose}>
            {t('common.done')}
          </button>
        }
      >
        <div className="sp-import-result">
          <div className="sp-counts">
            <span className="si-kind added">{t('sharePage.import.added', { count: result.added })}</span>
            <span className="si-kind changed">{t('sharePage.import.changed', { count: result.changed })}</span>
            <span className="si-kind removed">{t('sharePage.import.removed', { count: result.removed })}</span>
          </div>
          <p className="muted">{t('sharePage.import.sources', { refs: result.refs, blobs: result.blobs, rev: result.rev })}</p>
          {result.skipped.length > 0 && (
            <>
              <h4>{t('sharePage.import.skipped', { count: result.skipped.length })}</h4>
              <div className="sp-skipped">
                {result.skipped.map((s) => (
                  <div key={s.path} className="si-change">
                    <span className="grow ellipsis mono" title={s.path}>
                      {s.path}
                    </span>
                    <span className="faint">{s.why}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </Modal>
    )
  }
  return (
    <Modal
      title={t('sharePage.import.title')}
      subtitle={t('sharePage.import.lead')}
      onClose={() => !busy && onClose()}
      footer={
        <>
          <button className="btn ghost" disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className={`btn ${mode === 'replace' ? 'danger solid' : 'primary'}`} disabled={busy} onClick={() => void go()}>
            {busy ? <Loader2 className="spin" /> : <PackageOpen />} {t('sharePage.import.pick')}
          </button>
        </>
      }
    >
      <div className="sp-form">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'merge', label: t('sharePage.import.merge') },
            { value: 'replace', label: t('sharePage.import.replace') }
          ]}
        />
        <p className="hint">{t(mode === 'merge' ? 'sharePage.import.mergeHint' : 'sharePage.import.replaceHint')}</p>
        <label className="field">
          <span>{t('sharePage.import.note')}</span>
          <input className="input" value={note} maxLength={200} placeholder={t('sharePage.import.notePlaceholder')} onChange={(e) => setNote(e.target.value)} />
        </label>
        {busy && (
          <div className="si-note">
            <Loader2 className="spin" /> {t('sharePage.import.busy')}
          </div>
        )}
      </div>
    </Modal>
  )
}

// ---------- Public instances (Library) ----------

/** Library → Public instances: shares their owners listed, to look at and join. */
export function PublicInstances() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>
        <Earth /> {t('sharePage.browse.button')}
      </button>
      {open && <PublicBrowser onClose={() => setOpen(false)} />}
    </>
  )
}

function PublicBrowser({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<ShareCategory | ''>('')
  const [sort, setSort] = useState<SharePublicSort>('members')
  const [items, setItems] = useState<SharePublicItem[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [picked, setPicked] = useState<SharePublicItem | null>(null)
  const gen = useRef(0)
  const load = useCallback(
    async (offset: number) => {
      const mine = ++gen.current
      setLoading(true)
      try {
        const l = await api.sharePage.publicList(query, category, sort, offset)
        if (mine !== gen.current) return
        setItems((old) => (offset ? [...(old ?? []), ...l.items] : l.items))
        setTotal(l.total)
        setError('')
      } catch (e) {
        if (mine === gen.current) setError(bad(e))
      } finally {
        if (mine === gen.current) setLoading(false)
      }
    },
    [query, category, sort]
  )
  useEffect(() => {
    const h = setTimeout(() => void load(0), query ? 300 : 0)
    return () => clearTimeout(h)
  }, [load, query])

  if (picked) return <PublicDetail item={picked} onBack={() => setPicked(null)} onClose={onClose} />
  return (
    <Modal wide title={t('sharePage.browse.title')} subtitle={t('sharePage.browse.lead')} onClose={onClose}>
      <div className="sp-browse-bar">
        <div className="sp-search">
          <Search />
          <input className="input" autoFocus value={query} placeholder={t('sharePage.browse.search')} aria-label={t('sharePage.browse.search')} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <select className="select" value={category} aria-label={t('sharePage.public.category')} onChange={(e) => setCategory(e.target.value as ShareCategory | '')}>
          <option value="">{t('sharePage.browse.allCategories')}</option>
          {SHARE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {categoryLabel(c)}
            </option>
          ))}
        </select>
        <Segmented
          value={sort}
          onChange={setSort}
          options={[
            { value: 'members', label: t('sharePage.browse.sortMembers') },
            { value: 'updated', label: t('sharePage.browse.sortUpdated') },
            { value: 'new', label: t('sharePage.browse.sortNew') }
          ]}
        />
      </div>
      {error && !items ? (
        <div className="si-error">
          <AlertTriangle /> {error}
          <button className="btn sm" onClick={() => void load(0)}>
            <RefreshCw /> {t('sharedInst.retry')}
          </button>
        </div>
      ) : !items ? (
        <div className="si-loading">
          <Loader2 className="spin" /> {t('sharePage.loading')}
        </div>
      ) : items.length === 0 ? (
        <p className="muted sp-none">{t('sharePage.browse.none')}</p>
      ) : (
        <>
          <div className="sp-cards">
            {items.map((it) => (
              <button key={it.id} className="sp-card" onClick={() => setPicked(it)}>
                <div className="sp-card-banner">{it.bannerUrl ? <img src={it.bannerUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : null}</div>
                <div className="sp-card-body">
                  <div className="sp-card-head">
                    <div className="sp-icon sm">{it.iconUrl ? <img src={it.iconUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <Users />}</div>
                    <div className="grow">
                      <b className="ellipsis">{it.title || it.name}</b>
                      <span className="faint ellipsis">{t('sharePage.by', { name: it.ownerName || '?' })}</span>
                    </div>
                    {it.member && <span className="chip success">{t('sharePage.browse.joined')}</span>}
                  </div>
                  <p className="sp-card-text">{it.short || it.blurb}</p>
                  <div className="sp-card-meta">
                    <span>
                      <Users /> {it.members}
                    </span>
                    <span>
                      <Gamepad2 /> {gameLabel(it.mc, it.loader)}
                    </span>
                    <span className="chip">{categoryLabel(it.category)}</span>
                    {it.server && (
                      <span title={it.server}>
                        <Server />
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))}
          </div>
          {items.length < total && (
            <div className="sp-more">
              <button className="btn" disabled={loading} onClick={() => void load(items.length)}>
                {loading ? <Loader2 className="spin" /> : <ChevronRight />} {t('sharePage.browse.more', { count: total - items.length })}
              </button>
            </div>
          )}
        </>
      )}
    </Modal>
  )
}

function PublicDetail({ item, onBack, onClose }: { item: SharePublicItem; onBack: () => void; onClose: () => void }) {
  const { toast, go, refreshInstances } = useStore()
  const { links } = useShared()
  const { data, error, load } = usePage(item.id)
  const [busy, setBusy] = useState(false)
  const [reporting, setReporting] = useState(false)
  const here = useMemo(() => Object.values(links).find((l) => l.share === item.id && !l.removed)?.instanceId, [links, item.id])
  const join = async () => {
    setBusy(true)
    try {
      const inst = await api.sharePage.publicJoin(item.id)
      await refreshInstances()
      void refreshShared()
      toast(t('sharedInst.joined', { name: inst.name }), 'success')
      onClose()
      go({ page: 'instance', id: inst.id, tab: 'page' })
    } catch (e) {
      toast(bad(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const joinable = data ? data.public.joinable : item.joinable
  const roleName = data ? roleLabel(data.public.joinRole || 'viewer', [], data.public.joinRoleName) : ''
  return (
    <Modal
      wide
      title={item.title || item.name}
      subtitle={t('sharePage.by', { name: item.ownerName || '?' })}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onBack}>
            <ArrowLeft /> {t('common.back')}
          </button>
          <button className="btn ghost" onClick={() => setReporting(true)}>
            <Flag /> {t('sharePage.report.button')}
          </button>
          <span className="grow" />
          {here ? (
            <button
              className="btn primary"
              onClick={() => {
                onClose()
                go({ page: 'instance', id: here, tab: 'page' })
              }}
            >
              <ExternalLink /> {t('sharePage.browse.open')}
            </button>
          ) : (
            <button className="btn primary" disabled={busy || !joinable} title={joinable ? t('sharePage.browse.joinAs', { role: roleName }) : t('sharePage.browse.closed')} onClick={() => void join()}>
              {busy ? <Loader2 className="spin" /> : <Plus />} {joinable ? t('sharePage.browse.join') : t('sharePage.browse.closed')}
            </button>
          )}
        </>
      }
    >
      {!data ? (
        error ? (
          <div className="si-error">
            <AlertTriangle /> {error}
            <button className="btn sm" onClick={() => void load()}>
              <RefreshCw /> {t('sharedInst.retry')}
            </button>
          </div>
        ) : (
          <div className="si-loading">
            <Loader2 className="spin" /> {t('sharePage.loading')}
          </div>
        )
      ) : (
        <div className="sp-tab">
          {joinable && !here && <div className="si-note">{t('sharePage.browse.joinNote', { role: roleName })}</div>}
          <ServerPageView data={data} />
          {data.news.length > 0 && <NewsSection share={item.id} data={data} reload={load} readOnly />}
          {item.tags.length > 0 && (
            <div className="sp-tags">
              {item.tags.map((tag) => (
                <span key={tag} className="chip">
                  #{tag}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
      {reporting && <ReportModal share={item.id} name={item.title || item.name} onClose={() => setReporting(false)} />}
    </Modal>
  )
}

function ReportModal({ share, name, onClose }: { share: string; name: string; onClose: () => void }) {
  const { toast } = useStore()
  const [reason, setReason] = useState<ShareReportReason>('spam')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    try {
      await api.sharePage.report(share, reason, text.trim())
      toast(t('sharePage.report.sent'), 'success')
      onClose()
    } catch (e) {
      toast(bad(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={t('sharePage.report.title', { name })}
      subtitle={t('sharePage.report.lead')}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn danger solid" disabled={busy || (reason === 'other' && !text.trim())} onClick={() => void send()}>
            {busy ? <Loader2 className="spin" /> : <Flag />} {t('sharePage.report.send')}
          </button>
        </>
      }
    >
      <div className="sp-form">
        <label className="field">
          <span>{t('sharePage.report.reason')}</span>
          <select className="select" value={reason} onChange={(e) => setReason(e.target.value as ShareReportReason)}>
            {REASONS.map((r) => (
              <option key={r} value={r}>
                {t(`sharePage.reason.${r}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t('sharePage.report.text')}</span>
          <textarea className="input" rows={4} value={text} maxLength={MAX.report} onChange={(e) => setText(e.target.value)} />
        </label>
      </div>
    </Modal>
  )
}

// ---------- New news, anywhere in the app ----------

/** A quiet toast (no sound) when a shared instance gets news the player hasn't seen. */
export function SharePageWatch() {
  const { toast, go } = useStore()
  const { links } = useShared()
  const linksRef = useRef(links)
  linksRef.current = links
  useEffect(
    () =>
      onNewNews((share) => {
        const l = Object.values(linksRef.current).find((x) => x.share === share && !x.removed)
        if (!l) return
        toast(t('sharePage.news.toast', { name: l.name }), 'info', { label: t('sharePage.news.read'), run: () => go({ page: 'instance', id: l.instanceId, tab: 'page' }) })
      }),
    [toast, go]
  )
  return null
}
