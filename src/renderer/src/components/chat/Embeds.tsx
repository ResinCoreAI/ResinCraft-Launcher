// Cards under a chat message: a ResinCraft Relay server address in the text (copy it, or join it from Quick join), a
// Store item someone shared, a mod or modpack share link (its card, as Discord shows it), a shared instance's share
// link (its card with Join, ShareLinks.tsx), a friend's world invite link (Join connects and opens Quick join's Join a
// friend), a server's join link (Join, with the instance to join with), and image links. Images load only when clicked, so the site they're on doesn't see who's looking until then.
import { useEffect, useState } from 'react'
import { Copy, ExternalLink, Image as ImageIcon, Loader2, Package, Play, Plus, Server, ShoppingBag, Users } from 'lucide-react'
import type { ChatEmbed, ChatMessage, ProjectHit } from '@shared/types'
import { api } from '../../api'
import { money } from '../../storeStatus'
import { useStore } from '../../store'
import { currentLanguage, t } from '../../i18n'
import { displayName, useChat } from '../../chatState'
import { friendLinksIn, inviteEndsAt, joinLinksIn, type JoinTarget } from '../../links'
import { useJoinFriend } from '../FriendJoin'
import { JoinButton, type QjItem } from '../QuickJoin'
import { ReceiveModal } from './SendItems'
import { shareLinksIn } from '../../shareLinks'
import { ShareCard } from '../ShareLinks'

const SERVER = /\b([a-z0-9][a-z0-9-]{0,62})\.rscraft\.resincore\.tech(?::\d{2,5})?\b/gi
const IMAGE = /https?:\/\/[^\s<>"]+?\.(?:png|jpe?g|gif|webp)(?:\?[^\s<>"]*)?(?=[\s)>\]]|$)/gi
/** A share link for a mod or modpack: the relay's page (https://rscraft.resincore.tech/mod/<id>) or resincraft://mod/<id>. */
const MOD = /(?:https?:\/\/(?:[a-z0-9-]+\.)*rscraft\.resincore\.tech\/mod\/|resincraft:\/\/mod\/)([^\s<>"?#]+)(?:\?v=([^\s<>"#&]+))?/gi
/** Cards shown before "Show all". */
const MODS_SHOWN = 6

/** The mod a link is for (the whole link, as a chat link's href), or undefined when it's another kind of link. */
export function modLinkOf(href: string): { id: string; version?: string } | undefined {
  MOD.lastIndex = 0
  const x = MOD.exec(href.trim())
  MOD.lastIndex = 0
  if (!x || x.index !== 0) return undefined
  const id = decodeURIComponent(x[1]).replace(/[).,!]+$/, '')
  return id ? { id, version: x[2] ? decodeURIComponent(x[2]).replace(/[).,!]+$/, '') : undefined } : undefined
}

/** Projects looked up for cards, kept while the launcher runs (each link asks once). */
const projects = new Map<string, Promise<ProjectHit | null>>()
function projectOf(id: string): Promise<ProjectHit | null> {
  let p = projects.get(id)
  if (!p) {
    p = api.content.details(id).then(
      (d) => d,
      () => null
    )
    projects.set(id, p)
  }
  return p
}

/**
 * A mod or modpack link's card, like Discord's: the launcher, its name, what it is and its logo; Open goes to its page.
 * A link to one version (`?v=`, a mod sent from an instance) also offers to add that exact version to an instance.
 */
function ModCard({ id, version }: { id: string; version?: string }) {
  const { go, instances } = useStore()
  const [p, setP] = useState<ProjectHit | null | undefined>()
  const [adding, setAdding] = useState(false)
  useEffect(() => {
    let live = true
    void projectOf(id).then((x) => live && setP(x))
    return () => {
      live = false
    }
  }, [id])
  const open = () => go({ page: 'discover', project: id })
  return (
    <div className="chat-embed chat-modcard">
      <div className="chat-modcard-text">
        <span className="chat-modcard-site">ResinCraft Launcher</span>
        <button className="chat-modcard-title" onClick={open}>
          {p ? p.title : p === null ? t('chat.embed.modLink') : '…'}
        </button>
        {p?.description && <span className="chat-modcard-desc">{p.description}</span>}
        <span className="chat-modcard-foot">
          {version && instances.length > 0 && (
            <button className="btn sm primary" onClick={() => setAdding(true)}>
              {t('chat.file.addToInstance')}
            </button>
          )}
          <button className={`btn sm ${version ? '' : 'primary'}`} onClick={open}>
            {t('chat.embed.openMod')}
          </button>
          {version && <span className="hint">{t('chat.embed.exactVersion')}</span>}
          {!!p?.downloads && <span className="hint">{t('chat.embed.downloads', { n: new Intl.NumberFormat().format(p.downloads) })}</span>}
        </span>
      </div>
      {adding && version && <ReceiveModal sources={[{ link: { projectId: id, versionId: version } }]} onClose={() => setAdding(false)} />}
      {p?.iconUrl ? (
        <img className="chat-modcard-icon" src={p.iconUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
      ) : (
        <span className="chat-modcard-icon blank" aria-hidden>
          <Package />
        </span>
      )}
    </div>
  )
}

function ServerCard({ address }: { address: string }) {
  const { go, toast } = useStore()
  const name = address.split('.')[0]
  return (
    <div className="chat-embed">
      <span className="chat-embed-icon" aria-hidden>
        <Server />
      </span>
      <span className="chat-embed-text">
        <b>{name}</b>
        <span className="hint mono ellipsis">{address}</span>
      </span>
      <button className="btn ghost icon sm" title={t('chat.embed.copyAddress')} aria-label={t('chat.embed.copyAddress')} onClick={() => void navigator.clipboard.writeText(address).then(() => toast(t('chat.embed.copied'), 'success'))}>
        <Copy />
      </button>
      <button className="btn sm primary" onClick={() => go({ page: 'quickjoin', add: { name, address, edition: 'java' } })}>
        <Play /> {t('chat.embed.join')}
      </button>
    </div>
  )
}

/** "18:30", or with the date when it isn't today. */
function endTime(ms: number): string {
  const d = new Date(ms)
  const today = d.toDateString() === new Date().toDateString()
  return new Intl.DateTimeFormat(currentLanguage(), today ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' }).format(d)
}

/**
 * A friend's invite link (Play with friends → Send to chat or Copy link): Join connects to their world, as pasting the
 * code would, and opens Quick join to pick the instance. The code says until when it lets new friends in.
 */
function FriendWorldCard({ code, from, mine }: { code: string; from: string; mine: boolean }) {
  const { busy, join } = useJoinFriend()
  const ends = inviteEndsAt(code)
  const ended = ends !== undefined && ends <= Date.now()
  const note = ended ? t('friendjoin.card.ended') : mine ? t('friendjoin.card.mine') : ends ? t('friendjoin.card.ends', { time: endTime(ends) }) : ''
  return (
    <div className={`chat-embed chat-modcard friend-card ${ended ? 'gone' : ''}`}>
      <div className="chat-modcard-text">
        <span className="chat-modcard-site">{t('friendjoin.card.kind')}</span>
        <b>{mine ? t('friendjoin.card.mineTitle') : t('friendjoin.card.title', { name: from })}</b>
        {note && <span className="chat-modcard-desc hint">{note}</span>}
        {!mine && !ended && (
          <span className="chat-modcard-foot">
            <button className="btn sm primary" disabled={busy} onClick={() => void join(code, from)}>
              {busy ? <Loader2 className="spin" /> : <Play />} {t('friends.join.play')}
            </button>
          </span>
        )}
      </div>
      <span className="chat-modcard-icon blank" aria-hidden>
        <Users />
      </span>
    </div>
  )
}

/** A server's join link (Quick join → Send to chat): Join with an instance, or add it to Quick join. */
function JoinLinkCard({ target }: { target: JoinTarget }) {
  const { go } = useStore()
  const item: QjItem = { key: `chat:${target.address}`, source: 'mine', name: target.name, address: target.address, edition: target.edition, instanceIds: [] }
  return (
    <div className="chat-embed">
      <span className="chat-embed-icon" aria-hidden>
        <Server />
      </span>
      <span className="chat-embed-text">
        <b className="ellipsis">{target.name}</b>
        <span className="hint mono ellipsis">
          {target.address}
          {target.edition === 'bedrock' ? ' · Bedrock' : ''}
        </span>
      </span>
      <button
        className="btn ghost icon sm"
        title={t('quickjoin.addToQuickJoin')}
        aria-label={t('quickjoin.addToQuickJoin')}
        onClick={() => go({ page: 'quickjoin', add: { name: target.name, address: target.address, edition: target.edition } })}
      >
        <Plus />
      </button>
      <JoinButton item={item} />
    </div>
  )
}

function ImageCard({ url }: { url: string }) {
  const [shown, setShown] = useState(false)
  const [broken, setBroken] = useState(false)
  let host = ''
  try {
    host = new URL(url).host
  } catch {}
  if (shown && !broken) {
    return (
      <button className="chat-embed-image" title={url} onClick={() => void api.app.openExternal(url)}>
        <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      </button>
    )
  }
  return (
    <div className="chat-embed">
      <span className="chat-embed-icon" aria-hidden>
        <ImageIcon />
      </span>
      <span className="chat-embed-text">
        <b>{broken ? t('chat.embed.imageFailed') : t('chat.embed.image')}</b>
        <span className="hint ellipsis">{host}</span>
      </span>
      {!broken && (
        <button className="btn sm" onClick={() => setShown(true)}>
          {t('chat.embed.showImage')}
        </button>
      )}
      <button className="btn ghost icon sm" title={t('chat.embed.open')} aria-label={t('chat.embed.open')} onClick={() => void api.app.openExternal(url)}>
        <ExternalLink />
      </button>
    </div>
  )
}

function StoreCard({ e }: { e: ChatEmbed }) {
  const { go } = useStore()
  return (
    <div className="chat-embed store">
      <span className="chat-embed-icon" aria-hidden>
        <ShoppingBag />
      </span>
      <span className="chat-embed-text">
        <b>{e.name}</b>
        {e.description && <span className="hint">{e.description}</span>}
        <span className="data">
          {e.monthly > 0 && t('chat.gift.perMonth', { amount: money(e.monthly, e.currency) })}
          {e.monthly > 0 && e.yearly > 0 && ' · '}
          {e.yearly > 0 && t('chat.gift.perYear', { amount: money(e.yearly, e.currency) })}
        </span>
      </span>
      <button className="btn sm" onClick={() => go({ page: 'store' })}>
        {t('chat.embed.openStore')}
      </button>
    </div>
  )
}

export default function Embeds({ m }: { m: ChatMessage }) {
  const { instances } = useStore()
  const me = useChat().me
  const [allMods, setAllMods] = useState(false)
  const [addingAll, setAddingAll] = useState(false)
  if (m.deleted) return null
  const shared = m.data && 'embed' in m.data ? m.data.embed : null
  const text = m.body.replace(/```[\s\S]*?```/g, ' ')
  const joins = joinLinksIn(text).slice(0, 3)
  const friendWorlds = friendLinksIn(text).slice(0, 3)
  // A relay address inside a join link has that link's card already.
  const servers = [...new Set([...text.matchAll(SERVER)].map((x) => x[0].toLowerCase()))].filter((a) => !joins.some((j) => j.address.toLowerCase() === a)).slice(0, 3)
  const images = [...new Set([...text.matchAll(IMAGE)].map((x) => x[0]))].slice(0, 3)
  const shares = shareLinksIn(text).slice(0, 3)
  const seen = new Set<string>()
  const mods = [...text.matchAll(MOD)]
    .map((x) => ({ id: decodeURIComponent(x[1]).replace(/[).,!]+$/, ''), version: x[2] ? decodeURIComponent(x[2]).replace(/[).,!]+$/, '') : undefined }))
    .filter((m) => m.id && !seen.has(`${m.id}@${m.version ?? ''}`) && seen.add(`${m.id}@${m.version ?? ''}`))
    .slice(0, 100)
  // Mods sent from an instance carry their exact versions: all of them can go into one instance at once.
  const exact = mods.filter((x) => x.version)
  if (!shared && !servers.length && !images.length && !mods.length && !shares.length && !joins.length && !friendWorlds.length) return null
  return (
    <div className="chat-embeds">
      {shared?.type === 'store' && <StoreCard e={shared} />}
      {friendWorlds.map((c) => (
        <FriendWorldCard key={c} code={c} from={displayName(m.conv, m.sender)} mine={m.sender === me} />
      ))}
      {joins.map((j) => (
        <JoinLinkCard key={j.address} target={j} />
      ))}
      {shares.map((c) => (
        <ShareCard key={c} code={c} />
      ))}
      {exact.length > 1 && instances.length > 0 && (
        <div className="chat-embed-more">
          <button className="btn sm primary" onClick={() => setAddingAll(true)}>
            <Package /> {t('chat.embed.addAll', { n: String(exact.length) })}
          </button>
        </div>
      )}
      {(allMods ? mods : mods.slice(0, MODS_SHOWN)).map((m) => (
        <ModCard key={`${m.id}@${m.version ?? ''}`} id={m.id} version={m.version} />
      ))}
      {!allMods && mods.length > MODS_SHOWN && (
        <div className="chat-embed-more">
          <button className="btn sm" onClick={() => setAllMods(true)}>
            {t('chat.embed.showAll', { n: String(mods.length) })}
          </button>
        </div>
      )}
      {addingAll && <ReceiveModal sources={exact.map((x) => ({ link: { projectId: x.id, versionId: x.version! } }))} onClose={() => setAddingAll(false)} />}
      {servers.map((a) => (
        <ServerCard key={a} address={a} />
      ))}
      {images.map((u) => (
        <ImageCard key={u} url={u} />
      ))}
    </div>
  )
}
