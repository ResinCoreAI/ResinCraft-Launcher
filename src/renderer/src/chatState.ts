// Friends and chat for the active Microsoft account: one sync loop (App.tsx) that keeps the relay's request waiting,
// so messages arrive as they're sent (relay chat.rs `sync?wait=1`), and keeps the launcher's own copy of the chats
// (src-tauri chat.rs) in step. The Inbox's Chat tab reads it with useChat() and acts through `chat`.
import { useEffect, useSyncExternalStore } from 'react'
import { plainEmoji } from './components/chat/chatEmoji'
import { stickerOf } from './components/chat/chatSticker'
import type { ChatEmbed, ChatFile, ChatFileKind, ChatFriends, ChatGiftOptions, ChatGiftsList, ChatGroup, ChatMessage, ChatPerson, ChatProfile, ChatStatus, ChatSticker, ChatSync, ChatVoicePass, ChatVoicePerson, FriendActivity } from '@shared/types'
import { api } from './api'
import { setChatBadge } from './inboxState'
import { onRelaySync } from './sharedState'
import { onSharePages } from './sharePageState'
import { t } from './i18n'
import { playSound } from './sounds'

export interface ChatView {
  /** off: no chat for this account (no relay, an offline account, a relay without chat). */
  status: 'off' | 'loading' | 'ready' | 'error'
  error: string
  me: string
  friends: ChatFriends
  /** Messages per conversation, oldest first. */
  convs: Record<string, ChatMessage[]>
  /** Conversations that may have older messages (in the copy here or on the relay). */
  older: Record<string, boolean>
  /** Names of everyone chatted with (kept by the copy, so old chats keep theirs). */
  names: Record<string, string>
  unread: Record<string, number>
  reads: Record<string, Record<string, number>>
  enabled: boolean
  muted: { until: number; reason: string; kind?: 'mute' | 'ban' } | null
  /** The conversation on screen (the Inbox's Chat tab while it's open). */
  open: string | null
  /** The account's friend code. */
  code: string
  groups: ChatGroup[]
  profile: ChatProfile | null
  nicknames: Record<string, Record<string, string>>
  /** The relay takes files, up to this many MB. */
  drive: boolean
  maxUploadMb: number
  /** Calls going on in the account's chats: conv → who's in it. */
  voice: Record<string, ChatVoicePerson[]>
  /** The relay has calls. */
  voiceOn: boolean
  /** Friends' latest games, for the Friends page's Activity. */
  activity: FriendActivity[]
  /** Stickers the relay lets each player keep (0: no new ones), how many this account has, and the list once it's
   * been asked for (the picker and the manager ask). */
  maxStickers: number
  stickerCount: number
  stickers: ChatSticker[] | null
}

const NO_FRIENDS: ChatFriends = { friends: [], incoming: [], outgoing: [], blocked: [] }
const EMPTY: ChatView = { status: 'off', error: '', me: '', friends: NO_FRIENDS, convs: {}, older: {}, names: {}, unread: {}, reads: {}, enabled: true, muted: null, open: null, code: '', groups: [], profile: null, nicknames: {}, drive: false, maxUploadMb: 50, voice: {}, voiceOn: false, activity: [], maxStickers: 500, stickerCount: 0, stickers: null }

let view: ChatView = EMPTY
const listeners = new Set<() => void>()
function set(next: Partial<ChatView>) {
  view = { ...view, ...next }
  listeners.forEach((l) => l())
  const total = Object.entries(view.unread).reduce((n, [conv, c]) => n + (conv === view.open && !document.hidden ? 0 : c), 0) + view.friends.incoming.length
  setChatBadge(total, view.status === 'ready')
}
const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
export function useChat(): ChatView {
  return useSyncExternalStore(subscribe, () => view)
}
/** The chat as it is now (outside React). */
export const chatNow = () => view

export const dmId = (a: string, b: string) => (a < b ? `dm:${a}:${b}` : `dm:${b}:${a}`)
/** The other account of a one-on-one conversation. */
export const peerOf = (conv: string, me: string) => conv.replace(/^dm:/, '').split(':').find((u) => u !== me) ?? ''
export const nameOf = (uuid: string) => view.names[uuid] || [...view.friends.friends, ...view.friends.incoming, ...view.friends.outgoing, ...view.friends.blocked].find((p) => p.uuid === uuid)?.name || uuid.slice(0, 8)

/** Puts messages into their conversations (a newer copy of one replaces it), oldest first. */
function merge(list: ChatMessage[], convs = view.convs): Record<string, ChatMessage[]> {
  if (!list.length) return convs
  const next = { ...convs }
  for (const m of list) {
    const arr = next[m.conv] ? [...next[m.conv]] : []
    const i = arr.findIndex((x) => x.id === m.id)
    if (i >= 0) {
      if (m.seq >= arr[i].seq) arr[i] = m
    } else {
      const at = arr.findIndex((x) => x.id > m.id)
      if (at < 0) arr.push(m)
      else arr.splice(at, 0, m)
    }
    next[m.conv] = arr
  }
  return next
}

function namesFrom(f: ChatFriends, names: Record<string, string>, groups: ChatGroup[] = view.groups): Record<string, string> {
  const out = { ...names }
  for (const p of [...f.friends, ...f.incoming, ...f.outgoing, ...f.blocked] as ChatPerson[]) if (p.name) out[p.uuid] = p.name
  for (const g of groups) for (const m of g.members) if (m.name) out[m.uuid] = m.name
  return out
}

export const isGroup = (conv: string) => conv.startsWith('g:')

/** What `uuid` is called in a chat: its nickname there, else its name. */
export const displayName = (conv: string | null | undefined, uuid: string) => (conv && view.nicknames[conv]?.[uuid]) || nameOf(uuid)

/** Profile pictures of everyone known (file ids). */
export function avatarOf(uuid: string): string | null {
  if (uuid === view.me) return view.profile?.avatar ?? null
  const f = view.friends.friends.find((p) => p.uuid === uuid)
  if (f?.avatar) return f.avatar
  for (const g of view.groups) {
    const m = g.members.find((x) => x.uuid === uuid)
    if (m?.avatar) return m.avatar
  }
  return null
}

/** A friend's or group member's status (offline when unknown). */
export function statusOf(uuid: string): ChatStatus {
  if (uuid === view.me) return view.profile?.status ?? 'online'
  const f = view.friends.friends.find((p) => p.uuid === uuid)
  if (f?.status) return f.status
  for (const g of view.groups) {
    const m = g.members.find((x) => x.uuid === uuid)
    if (m?.status) return m.status
  }
  return 'offline'
}

// ----- Windows pop-ups while the launcher isn't in front (off in the chat's menu) -----
const POPUP_KEY = 'resin.chat.popups'
export function popupsOn(): boolean {
  try {
    return localStorage.getItem(POPUP_KEY) !== '0'
  } catch {
    return true
  }
}
export function setPopups(on: boolean) {
  try {
    localStorage.setItem(POPUP_KEY, on ? '1' : '0')
  } catch {}
}
/** "Steve" or "Steve · Build crew". */
function popupTitle(m: ChatMessage): string {
  const who = displayName(m.conv, m.sender)
  const g = isGroup(m.conv) ? view.groups.find((x) => x.conv === m.conv) : undefined
  return g ? `${who} · ${g.name}` : who
}
/** A line of the message: its text, or what it sent. */
function popupText(m: ChatMessage): string {
  if (m.kind === 'gift') return t('chat.giftToast', { name: displayName(m.conv, m.sender) })
  const sticker = stickerOf(m)
  if (sticker) return t('stickers.line', { name: sticker.name })
  const files = m.data && 'files' in m.data ? m.data.files ?? [] : []
  const text = plainEmoji(m.body).replace(/```[\s\S]*?```/g, '[code]').replace(/\|\|[\s\S]*?\|\|/g, '▒▒▒').replace(/[*_~`>]/g, '').replace(/\s+/g, ' ').trim()
  if (text) return text
  if (files.some((f) => f.kind === 'voice')) return t('chat.voice.line')
  if (files.length) return files.every((f) => f.kind === 'image') ? t('chat.files.pictureLine') : t('chat.files.fileLine')
  if (m.data && 'embed' in m.data && m.data.embed) return m.data.embed.name
  return ''
}
// A pop-up clicked: that chat opens (App.tsx goes to the Inbox).
let openHandler: ((conv: string) => void) | null = null
export function onPopupOpen(cb: (conv: string) => void) {
  openHandler = cb
}
if (typeof window !== 'undefined') {
  try {
    api.on.chatOpen((e) => {
      showChat(e.conv)
      openHandler?.(e.conv)
    })
  } catch {}
}

// ----- Sound: a soft two-note ping for a new message (off in the chat's menu) -----
const SOUND_KEY = 'resin.chat.sound'
export function soundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== '0'
  } catch {
    return true
  }
}
export function setSound(on: boolean) {
  try {
    localStorage.setItem(SOUND_KEY, on ? '1' : '0')
  } catch {}
}
/** The sound for new messages: a mention of me, items sent to me, or a plain message (sounds/). */
function ping(shown: ChatMessage[]) {
  if (!soundOn()) return
  const name = view.profile?.name.toLowerCase()
  if (shown.some((m) => m.kind === 'gift')) playSound('items-received')
  else if (name && shown.some((m) => m.body.toLowerCase().includes(`@${name}`))) playSound('mention')
  else playSound('message')
}
/** Sounds for what changed since the last sync: friends, groups, who's playing. */
function syncSounds(r: ChatSync) {
  const ids = (list: { uuid: string }[] | undefined) => new Set((list ?? []).map((p) => p.uuid))
  const before = view.friends
  const incoming = ids(before?.incoming)
  const outgoing = ids(before?.outgoing)
  const friends = new Map((before?.friends ?? []).map((p) => [p.uuid, p]))
  if (r.friends.incoming.some((p) => !incoming.has(p.uuid))) playSound('friend-request')
  if (r.friends.friends.some((p) => outgoing.has(p.uuid))) playSound('friend-accepted')
  if (r.friends.friends.some((p) => p.online && friends.has(p.uuid) && !friends.get(p.uuid)!.online)) playSound('friend-online')
  const groups = new Set(view.groups.map((g) => g.conv))
  if ((r.groups ?? []).some((g) => !groups.has(g.conv))) playSound('group-invite')
  const playing = new Set(view.activity.filter((a) => a.ended === null).map((a) => a.uuid))
  if ((r.activity ?? []).some((a) => a.ended === null && !playing.has(a.uuid))) playSound('friend-ingame')
}

// ----- Idle: after 10 minutes without a key or the mouse, Online shows as Idle until the player is back -----
const IDLE_MS = 10 * 60_000
let lastActive = Date.now()
let autoIdle = false
if (typeof window !== 'undefined') {
  const active = () => {
    lastActive = Date.now()
    if (autoIdle) {
      autoIdle = false
      void chat.setStatus('online').catch(() => {})
    }
  }
  for (const e of ['pointerdown', 'keydown', 'mousemove', 'wheel']) window.addEventListener(e, active, { passive: true })
  window.setInterval(() => {
    if (!autoIdle && view.status === 'ready' && view.profile?.status === 'online' && Date.now() - lastActive > IDLE_MS) {
      autoIdle = true
      void chat.setStatus('idle').catch(() => {})
    }
  }, 60_000)
}

/** Reads a File (or Blob) as base64, for uploads from the page. */
export function base64Of(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => reject(r.error)
    r.readAsDataURL(b)
  })
}
export const groupOf = (conv: string) => view.groups.find((g) => g.conv === conv)

const call = <T,>(method: 'GET' | 'POST', path: string, body?: unknown) => api.chat.call(method, path, body) as Promise<T>
const keep = (messages: ChatMessage[], extra: { cursor?: number; friends?: ChatFriends } = {}) => {
  if (view.me) void api.chat.save(view.me, { messages, ...extra }).catch(() => {})
}
const meKey = (accountId: string) => `resin.chat.me.${accountId}`

const TAB_KEY = 'resin.inbox.tab'
/** The Inbox's tab: mail or chat (remembered). */
export function inboxTab(): 'mail' | 'chat' {
  try {
    return localStorage.getItem(TAB_KEY) === 'chat' ? 'chat' : 'mail'
  } catch {
    return 'mail'
  }
}
export function setInboxTab(tab: 'mail' | 'chat') {
  try {
    localStorage.setItem(TAB_KEY, tab)
  } catch {}
}
/** Opens a conversation on the Inbox's Chat tab (the caller goes to the Inbox). */
export function showChat(conv: string | null) {
  setInboxTab('chat')
  set({ open: conv })
}

let generation = 0
let cursor = 0

/** The launcher's copy for `me`: what to show before the relay answers. */
async function loadLocal(me: string) {
  try {
    const l = await api.chat.load(me)
    const convs: Record<string, ChatMessage[]> = {}
    const older: Record<string, boolean> = {}
    for (const c of l.convs) {
      convs[c.conv] = c.messages
      // The relay may have older ones too.
      older[c.conv] = true
    }
    cursor = Math.max(cursor, l.cursor)
    set({ me, convs: merge(Object.values(convs).flat(), view.convs), older: { ...older, ...view.older }, names: { ...l.names, ...view.names }, friends: l.friends ?? view.friends })
  } catch {
    // No copy yet (or the preview): the relay fills it in.
  }
}

/**
 * Keeps chat in step for the active account (App.tsx). `onNew`: a message from someone else arrived (not on the
 * first look, nor in the conversation on screen), with the sender's name.
 */
export function useChatWatch(accountId: string | undefined, onNew: (m: ChatMessage, name: string) => void): void {
  useEffect(() => {
    const gen = ++generation
    cursor = 0
    set({ ...EMPTY, status: accountId ? 'loading' : 'off' })
    if (!accountId) return
    void (async () => {
      let me = ''
      try {
        me = localStorage.getItem(meKey(accountId)) ?? ''
      } catch {}
      if (me) await loadLocal(me)
      let v = -1
      let first = true
      let backoff = 3000
      while (gen === generation) {
        try {
          const wait = !first && v >= 0
          const r = await call<ChatSync>('GET', `/api/chat/sync?after=${cursor}&v=${v}${wait ? '&wait=1' : ''}`)
          if (gen !== generation) return
          if (r.me !== me) {
            me = r.me
            try {
              localStorage.setItem(meKey(accountId), me)
            } catch {}
            set({ me })
            await loadLocal(me)
            if (gen !== generation) return
          }
          const fresh = r.messages.filter((m) => m.sender !== me && !m.deleted && !m.edited && !(view.convs[m.conv] ?? []).some((x) => x.id === m.id))
          if (!first && view.profile?.status !== 'dnd') syncSounds(r)
          set({
            status: 'ready',
            error: '',
            me,
            convs: merge(r.messages),
            friends: r.friends,
            unread: r.unread,
            reads: r.reads,
            enabled: r.enabled,
            muted: r.muted,
            code: r.code ?? '',
            groups: r.groups ?? [],
            profile: r.profile ?? view.profile,
            nicknames: r.nicknames ?? {},
            drive: !!r.drive,
            maxUploadMb: r.maxUploadMb ?? 50,
            voice: r.voice ?? {},
            voiceOn: !!r.voiceOn,
            activity: r.activity ?? [],
            maxStickers: r.maxStickers ?? 500,
            stickerCount: r.stickers ?? view.stickerCount,
            // Another of the account's launchers changed its stickers: the list is asked for again when it's shown.
            stickers: r.stickers !== undefined && view.stickers && r.stickers !== view.stickers.length ? null : view.stickers,
            names: namesFrom(r.friends, view.names, r.groups ?? [])
          })
          cursor = Math.max(cursor, r.cursor)
          keep(r.messages, { cursor, friends: r.friends })
          // Shared instances behind the relay's newest revision update now (sharedState.ts).
          void onRelaySync(r.shares, r.shareInvites)
          // Their server pages: a new version is read again, a new news post gets a dot (sharePageState.ts).
          onSharePages(r.sharePages)
          // Not for the conversation on screen.
          if (!first && view.profile?.status !== 'dnd') {
            const shown = fresh.filter((m) => m.kind !== 'system' && (m.conv !== view.open || document.hidden))
            shown.forEach((m) => onNew(m, displayName(m.conv, m.sender)))
            if (shown.length) {
              const away = document.hidden || !document.hasFocus()
              if (away) {
                void api.chat.attention().catch(() => {})
                // A Windows pop-up for each (the newest three), unless turned off.
                if (popupsOn()) for (const m of shown.slice(-3)) void api.chat.notify(popupTitle(m), popupText(m), m.conv).catch(() => {})
              }
              ping(shown)
            }
          }
          // The open conversation is read as messages arrive.
          if (view.open && !document.hidden) markRead(view.open)
          v = r.more ? -1 : r.v
          first = false
          backoff = 3000
        } catch (e) {
          if (gen !== generation) return
          const msg = (e as Error).message
          const off = /no relay|doesn't have chat|Microsoft|isn't available/i.test(msg)
          set({ status: off && view.status !== 'ready' ? 'off' : view.status === 'ready' ? 'ready' : 'error', error: msg })
          await new Promise((r) => setTimeout(r, off ? 120_000 : backoff))
          backoff = Math.min(backoff * 2, 60_000)
          v = -1
        }
      }
    })()
    return () => {
      generation++
    }
    // onNew is the caller's toast; a new one each render shouldn't restart the loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId])
}

let reading: Record<string, number> = {}
/** Tells the relay the conversation is read up to its newest message. */
export function markRead(conv: string) {
  const list = view.convs[conv] ?? []
  const last = list[list.length - 1]
  if (!last || (view.reads[conv]?.[view.me] ?? 0) >= last.id || (reading[conv] ?? 0) >= last.id) return
  reading[conv] = last.id
  set({ unread: { ...view.unread, [conv]: 0 }, reads: { ...view.reads, [conv]: { ...view.reads[conv], [view.me]: last.id } } })
  void call('POST', '/api/chat/read', { conv, id: last.id }).catch(() => {
    reading = { ...reading, [conv]: 0 }
  })
}

type StickerList = { stickers: ChatSticker[]; max: number }
function tookStickers(r: StickerList) {
  set({ stickers: r.stickers, stickerCount: r.stickers.length, maxStickers: r.max })
  return r.stickers
}

function took(m: ChatMessage) {
  set({ convs: merge([m]) })
  keep([m])
  return m
}

export const chat = {
  open(conv: string | null) {
    set({ open: conv })
    if (conv) markRead(conv)
  },
  /** A message into a conversation: one-on-one (to the friend) or a group. */
  async send(conv: string, body: string, reply?: number | null) {
    const target = isGroup(conv) ? { conv } : { to: peerOf(conv, view.me) }
    const r = await call<{ message: ChatMessage }>('POST', '/api/chat/send', { ...target, body, reply: reply ?? undefined })
    playSound('message-sent')
    return took(r.message)
  },
  /** A message with files already uploaded (and text, or none). */
  async sendFiles(conv: string, body: string, files: ChatFile[], reply?: number | null) {
    const target = isGroup(conv) ? { conv } : { to: peerOf(conv, view.me) }
    const r = await call<{ message: ChatMessage }>('POST', '/api/chat/send', { ...target, body, files: files.map((f) => f.id), reply: reply ?? undefined })
    playSound('message-sent')
    return took(r.message)
  },
  /** Uploads a file on this PC, or bytes from the page, into a chat (or as a profile picture / group emoji). */
  uploadPath: (conv: string, path: string, kind: ChatFileKind, extra?: { w?: number; h?: number; duration?: number; mime?: string }) => api.chat.upload(conv, path, kind, extra),
  async uploadBlob(conv: string, blob: Blob, name: string, kind: ChatFileKind, extra?: { w?: number; h?: number; duration?: number }) {
    return api.chat.uploadBytes(conv, name, blob.type || 'application/octet-stream', kind, await base64Of(blob), extra)
  },
  /** The player's stickers (asked for once, then kept in step as they change here). */
  async stickers(force = false) {
    if (view.stickers && !force) return view.stickers
    return tookStickers(await call<StickerList>('GET', '/api/chat/stickers'))
  },
  /** Uploads a picture (chatSticker.ts prepareSticker) and adds it to the player's stickers. */
  async addSticker(blob: Blob, fileName: string, name: string, size?: { w?: number; h?: number }) {
    const f = await api.chat.uploadBytes('', fileName, blob.type || 'image/png', 'sticker', await base64Of(blob), size)
    return tookStickers(await call<StickerList>('POST', '/api/chat/stickers/add', { file: f.id, name }))
  },
  /** Someone's sticker from a message, into the player's own. */
  async saveSticker(file: string, name: string) {
    return tookStickers(await call<StickerList>('POST', '/api/chat/stickers/add', { file, name }))
  },
  async renameSticker(file: string, name: string) {
    return tookStickers(await call<StickerList>('POST', '/api/chat/stickers/rename', { file, name }))
  },
  async deleteSticker(file: string) {
    return tookStickers(await call<StickerList>('POST', '/api/chat/stickers/delete', { file }))
  },
  /** One of the player's stickers into a conversation: a message of its own. */
  async sendSticker(conv: string, file: string, reply?: number | null) {
    const target = isGroup(conv) ? { conv } : { to: peerOf(conv, view.me) }
    const r = await call<{ message: ChatMessage }>('POST', '/api/chat/send', { ...target, sticker: file, reply: reply ?? undefined })
    playSound('message-sent')
    return took(r.message)
  },
  async setStatus(status: Exclude<ChatStatus, 'offline'>, text?: string) {
    await call('POST', '/api/chat/status', text === undefined ? { status } : { status, text })
    if (view.profile) set({ profile: { ...view.profile, status, ...(text === undefined ? {} : { statusText: text }) } })
  },
  async saveProfile(patch: { bio?: string; banner?: string; avatar?: string | null }) {
    const p = await call<ChatProfile>('POST', '/api/chat/profile', patch)
    set({ profile: p })
    return p
  },
  profile: (uuid: string) => call<ChatProfile>('GET', `/api/chat/profile?uuid=${uuid}`),
  /** Read receipts on (others see "Seen" for you, you see theirs) or off (neither). */
  async setReadReceipts(on: boolean) {
    set({ profile: await call<ChatProfile>('POST', '/api/chat/privacy', { readReceipts: on }) })
  },
  /** Friend requests by name, Store gifts by name (off: only by friend code / gift code). */
  async setPrivacy(patch: { byName?: boolean; giftsByName?: boolean; activity?: boolean; activityServer?: boolean }) {
    set({ profile: await call<ChatProfile>('POST', '/api/chat/privacy', patch) })
  },
  /** The gift code (GIFT-XXXX-XXXX) others type in the Store to send this player a gift; `reset`: a new one. */
  giftCode: async (reset = false) => (await call<{ code: string }>(reset ? 'POST' : 'GET', reset ? '/api/chat/gift-code/reset' : '/api/chat/gift-code', reset ? {} : undefined)).code,
  /** A pass into `conv`'s call (voiceCall.ts joins with it). */
  voicePass(conv: string) {
    return call<ChatVoicePass>('POST', '/api/chat/voice/join', { conv })
  },
  async setNickname(conv: string, uuid: string, nick: string) {
    const r = await call<{ nicknames: Record<string, Record<string, string>> }>('POST', '/api/chat/nickname', { conv, uuid, nick })
    set({ nicknames: r.nicknames ?? view.nicknames })
  },
  /** Shares a Store item into a conversation, as a card (with an optional line). */
  async share(conv: string, embed: Pick<ChatEmbed, 'type' | 'product'>, body = '') {
    const target = isGroup(conv) ? { conv } : { to: peerOf(conv, view.me) }
    const r = await call<{ message: ChatMessage }>('POST', '/api/chat/send', { ...target, body, embed })
    return took(r.message)
  },
  async createGroup(name: string, members: string[]) {
    const r = await call<{ conv: string; groups: ChatGroup[] }>('POST', '/api/chat/groups/create', { name, members })
    set({ groups: r.groups, names: namesFrom(view.friends, view.names, r.groups) })
    return r.conv
  },
  async joinGroup(code: string) {
    const r = await call<{ conv: string; name: string; groups: ChatGroup[] }>('POST', '/api/chat/groups/join', { code })
    set({ groups: r.groups, names: namesFrom(view.friends, view.names, r.groups) })
    return r
  },
  /** rename {name}, add {members}, remove {uuid}, leave, role {uuid, role}, invite {reset?}. */
  async group(action: 'rename' | 'icon' | 'add' | 'remove' | 'leave' | 'role' | 'invite' | 'emoji' | 'emoji/rename' | 'emoji/remove' | 'kick' | 'timeout' | 'untimeout' | 'ban' | 'unban', conv: string, extra: Record<string, unknown> = {}) {
    const r = await call<{ groups: ChatGroup[]; code?: string }>('POST', `/api/chat/groups/${action}`, { conv, ...extra })
    set({ groups: r.groups, names: namesFrom(view.friends, view.names, r.groups), ...(action === 'leave' && view.open === conv ? { open: null } : {}) })
    return r
  },
  async edit(id: number, body: string) {
    return took((await call<{ message: ChatMessage }>('POST', '/api/chat/edit', { id, body })).message)
  },
  async remove(id: number) {
    return took((await call<{ message: ChatMessage }>('POST', '/api/chat/delete', { id })).message)
  },
  report: (id: number, reason: string) => call<{ report: number }>('POST', '/api/chat/report', { id, reason }),
  /** Pins (or unpins) a message for everyone in its chat: either friend, or a group's owner and admins. */
  async pin(id: number, pinned: boolean) {
    return took((await call<{ message: ChatMessage }>('POST', '/api/chat/pin', { id, pinned })).message)
  },
  /** A chat's pinned messages, newest pin first. */
  pins: async (conv: string) => (await call<{ pins: ChatMessage[] }>('GET', `/api/chat/pins?conv=${encodeURIComponent(conv)}`)).pins,
  async addFriend(name: string) {
    const r = await call<{ state: 'requested' | 'friends'; uuid: string; name: string; friends: ChatFriends }>('POST', '/api/chat/friends/add', { name })
    set({ friends: r.friends, names: namesFrom(r.friends, view.names) })
    return r
  },
  /** Someone's friend code: friends at once. */
  async addByCode(code: string) {
    const r = await call<{ state: 'friends'; uuid: string; name: string; friends: ChatFriends }>('POST', '/api/chat/friends/code', { code })
    set({ friends: r.friends, names: namesFrom(r.friends, view.names) })
    return r
  },
  async resetCode() {
    const r = await call<{ code: string }>('POST', '/api/chat/code/reset', {})
    set({ code: r.code })
    return r.code
  },
  async friend(action: 'accept' | 'decline' | 'remove' | 'block' | 'unblock', uuid: string) {
    const r = await call<{ friends: ChatFriends }>('POST', `/api/chat/friends/${action}`, { uuid })
    set({ friends: r.friends, names: namesFrom(r.friends, view.names) })
  },
  giftOptions: () => call<ChatGiftOptions>('GET', '/api/chat/gift'),
  /** A gift from the Store to any player by name (friend or not): it arrives with an Inbox mail. */
  async giftByName(name: string, gift: ({ kind: 'credit'; amount: number; note?: string } | { kind: 'item'; product: string; yearly: boolean; note?: string }) & { waitHours?: number }) {
    // To a friend it goes in your chat with them (viaChat); to anyone else, to their Inbox, to Receive there.
    const r = await call<{ message: ChatMessage | null; balance: number; viaChat?: boolean; direct?: boolean }>('POST', '/api/chat/gift', { toName: name, ...gift })
    if (r.message) took(r.message)
    return r
  },
  /** The gifts page: received and sent, with where each stands. */
  gifts: () => call<ChatGiftsList>('GET', '/api/chat/gifts'),
  /** Receives every gift that waits for me (chats and the Inbox). */
  claimAllGifts: () => call<{ received: string[]; failed: { id: string; error: string }[]; balance: number }>('POST', '/api/chat/gift/claim-all', {}),
  /** Receives a gift from a chat (in a group, the first to press gets an open one). */
  async claimGift(id: string) {
    const r = await call<{ ok: true; summary: string; balance: number }>('POST', '/api/chat/gift/claim', { id })
    return r
  },
  /** A gift to a friend, or (with `conv`) to someone in a group (`to` empty: anyone in it, first come). */
  async gift(to: string, gift: ({ kind: 'credit'; amount: number; note?: string } | { kind: 'item'; product: string; yearly: boolean; note?: string }) & { waitHours?: number }, conv?: string) {
    const r = await call<{ message: ChatMessage | null; balance: number }>('POST', '/api/chat/gift', { ...(to ? { to } : {}), ...gift, ...(conv && isGroup(conv) ? { conv } : {}) })
    if (r.message) took(r.message)
    return r
  },
  /** Older messages of a conversation: from the copy here first, then from the relay (kept here too). */
  async loadOlder(conv: string) {
    const list = view.convs[conv] ?? []
    const before = list[0]?.id ?? Number.MAX_SAFE_INTEGER
    let got: ChatMessage[] = []
    try {
      got = (await api.chat.older(view.me, conv, before, 50)).messages
    } catch {}
    if (got.length < 50) {
      try {
        const from = got.length ? Math.min(...got.map((m) => m.id)) : before
        const r = await call<{ messages: ChatMessage[]; more: boolean }>('GET', `/api/chat/history?conv=${encodeURIComponent(conv)}&before=${from}&limit=50`)
        got = [...got, ...r.messages]
        keep(r.messages)
      } catch {}
    }
    set({ convs: merge(got), older: { ...view.older, [conv]: got.length > 0 } })
    return got.length
  }
}
