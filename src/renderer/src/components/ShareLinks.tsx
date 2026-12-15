// Share links for shared instances (shareLinks.ts): the card a link gets in chat, and the "Join …?" confirm that a
// resincraft://share/ link or a click on a link in a message opens. Join is the same as typing the code in Library →
// Join with a code (sharedInst.joinCode); a player already in the share gets Open instead. The relay names no members,
// only how many there are.
import { useEffect, useState } from 'react'
import { Check, ExternalLink, Link2Off, Loader2, Users } from 'lucide-react'
import type { SharePreview } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'
import { refreshShared } from '../sharedState'
import { Modal } from './ui'
import '../share-links.css'

const ASK = 'resin:askJoinShare'

/** Opens the "Join …?" confirm for a share code (S-ABCD-EF23). */
export function askJoinShare(code: string) {
  window.dispatchEvent(new CustomEvent<string>(ASK, { detail: code }))
}

/** Previews looked up lately: a card asks once a minute at most, so a code turned off shows soon enough. */
const previews = new Map<string, { at: number; p: Promise<SharePreview | null> }>()
function previewOf(code: string, fresh = false): Promise<SharePreview | null> {
  const had = previews.get(code)
  if (had && !fresh && Date.now() - had.at < 60_000) return had.p
  const p = api.shareLinks.preview(code)
  previews.set(code, { at: Date.now(), p })
  // A failure isn't kept: the next card asks again.
  p.catch(() => previews.delete(code))
  return p
}

type State = { kind: 'loading' } | { kind: 'gone' } | { kind: 'failed'; error: string } | { kind: 'ready'; p: SharePreview }

function useSharePreview(code: string | undefined): [State, () => void] {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!code) return
    let live = true
    setState({ kind: 'loading' })
    previewOf(code, n > 0).then(
      (p) => live && setState(p ? { kind: 'ready', p } : { kind: 'gone' }),
      (e) => live && setState({ kind: 'failed', error: e instanceof Error ? e.message : String(e) })
    )
    return () => {
      live = false
    }
  }, [code, n])
  return [state, () => setN((x) => x + 1)]
}

const LOADERS: Record<string, string> = {
  fabric: 'Fabric',
  quilt: 'Quilt',
  forge: 'Forge',
  neoforge: 'NeoForge',
  vanilla: 'Vanilla',
  liteloader: 'LiteLoader',
  legacyfabric: 'Legacy Fabric',
  ornithe: 'Ornithe'
}

/** "Minecraft 1.21.1 · Fabric · 3 players". */
function facts(p: SharePreview): string {
  return [
    p.mc && t('shareLink.mc', { version: p.mc }),
    p.loader && (LOADERS[p.loader.toLowerCase()] ?? p.loader),
    t('sharedInst.members.title', { count: p.members })
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Join by the code (or, for a member, open this PC's copy, downloading it when there's none): its page after. */
function useJoin() {
  const { go, toast, refreshInstances } = useStore()
  const [busy, setBusy] = useState(false)
  const join = async (p: SharePreview, done?: () => void) => {
    if (p.member && p.instanceId) {
      go({ page: 'instance', id: p.instanceId })
      return done?.()
    }
    setBusy(true)
    try {
      const inst = await api.sharedInst.joinCode(p.code)
      previews.delete(p.code)
      await refreshInstances()
      void refreshShared()
      if (!p.member) toast(t('sharedInst.joined', { name: inst.name }), 'success')
      go({ page: 'instance', id: inst.id })
      done?.()
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  return { busy, join }
}

/** A share link's card under a chat message, like a mod link's. */
export function ShareCard({ code }: { code: string }) {
  const [state, retry] = useSharePreview(code)
  const { busy, join } = useJoin()
  if (state.kind === 'gone' || state.kind === 'failed') {
    return (
      <div className="chat-embed chat-modcard share-card gone">
        <div className="chat-modcard-text">
          <span className="chat-modcard-site">{t('shareLink.card.kind')}</span>
          <b>{state.kind === 'gone' ? t('shareLink.card.gone') : t('shareLink.card.failed')}</b>
          <span className="chat-modcard-desc hint">{state.kind === 'gone' ? t('shareLink.card.goneHint') : state.error}</span>
          {state.kind === 'failed' && (
            <span className="chat-modcard-foot">
              <button className="btn sm" onClick={retry}>
                {t('common.retry')}
              </button>
            </span>
          )}
        </div>
        <span className="chat-modcard-icon blank" aria-hidden>
          <Link2Off />
        </span>
      </div>
    )
  }
  const p = state.kind === 'ready' ? state.p : undefined
  return (
    <div className="chat-embed chat-modcard share-card">
      {p?.bannerUrl && <img className="share-card-banner" src={p.bannerUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />}
      <div className="share-card-row">
        <div className="chat-modcard-text">
          <span className="chat-modcard-site">{t('shareLink.card.kind')}</span>
          <button className="chat-modcard-title" disabled={!p} onClick={() => p && (p.member ? void join(p) : askJoinShare(code))}>
            {p ? p.title : '…'}
          </button>
          {p?.short && <span className="chat-modcard-desc">{p.short}</span>}
          {p && <span className="hint share-card-facts">{facts(p)}</span>}
          <span className="chat-modcard-foot">
            {p && (
              <button className="btn sm primary" disabled={busy} onClick={() => void join(p)}>
                {busy ? <Loader2 className="spin" /> : p.member ? <ExternalLink /> : <Users />} {p.member ? t('shareLink.card.open') : t('sharedInst.join.go')}
              </button>
            )}
            {p?.member && <span className="hint">{t('shareLink.card.member')}</span>}
          </span>
        </div>
        {p?.iconUrl ? (
          <img className="chat-modcard-icon" src={p.iconUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
        ) : (
          <span className="chat-modcard-icon blank" aria-hidden>
            <Users />
          </span>
        )}
      </div>
    </div>
  )
}

/** The "Join …?" confirm, for resincraft://share/ links and share links clicked in chat. Mounted once (OpenLinks). */
export function JoinShareConfirm() {
  const [code, setCode] = useState<string>()
  const [state, retry] = useSharePreview(code)
  const { busy, join } = useJoin()
  useEffect(() => {
    const on = (e: Event) => setCode((e as CustomEvent<string>).detail)
    window.addEventListener(ASK, on)
    return () => window.removeEventListener(ASK, on)
  }, [])
  if (!code) return null
  const close = () => !busy && setCode(undefined)
  const p = state.kind === 'ready' ? state.p : undefined
  const title = p
    ? p.member
      ? t('shareLink.confirm.already', { name: p.title })
      : t('shareLink.confirm.title', { name: p.title })
    : state.kind === 'loading'
      ? '…'
      : t('shareLink.card.gone')
  return (
    <Modal
      title={title}
      onClose={close}
      footer={
        <>
          <button className="btn ghost" disabled={busy} onClick={close}>
            {t('common.cancel')}
          </button>
          {state.kind === 'failed' && (
            <button className="btn" onClick={retry}>
              {t('common.retry')}
            </button>
          )}
          {p && (
            <button className="btn primary" disabled={busy} onClick={() => void join(p, () => setCode(undefined))}>
              {busy ? <Loader2 className="spin" /> : <Check />} {p.member ? t('shareLink.card.open') : t('sharedInst.join.go')}
            </button>
          )}
        </>
      }
    >
      <div className="share-confirm">
        {state.kind === 'loading' && <Loader2 className="spin" />}
        {state.kind === 'gone' && <p className="hint">{t('shareLink.card.goneHint')}</p>}
        {state.kind === 'failed' && <p className="hint">{state.error}</p>}
        {p && (
          <>
            {p.bannerUrl && <img className="share-confirm-banner" src={p.bannerUrl} alt="" referrerPolicy="no-referrer" />}
            <div className="share-confirm-head">
              {p.iconUrl ? (
                <img className="share-confirm-icon" src={p.iconUrl} alt="" referrerPolicy="no-referrer" />
              ) : (
                <span className="share-confirm-icon blank" aria-hidden>
                  <Users />
                </span>
              )}
              <div>
                <b>{p.title}</b>
                {p.short && <p className="hint">{p.short}</p>}
                <span className="hint">{facts(p)}</span>
              </div>
            </div>
            {!p.member && <p className="hint">{t('shareLink.confirm.body')}</p>}
            <p className="hint">
              {t('shareLink.confirm.code')} <span className="mono">{p.code}</span>
            </p>
          </>
        )}
      </div>
    </Modal>
  )
}
