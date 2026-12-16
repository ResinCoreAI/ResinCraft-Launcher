/**
 * ResinCraft's own links, which open the launcher from a website, Discord or a chat (src-tauri openfile.rs passes
 * them in):
 *   resincraft://join/<address>?name=<name>&edition=bedrock   a server: Quick join opens with it ready to add
 *   resincraft://friend/<code>                                 a friend's world: the invite code is filled in
 *   resincraft://mod/<project id>                              a mod or modpack: its page in Discover, to install
 *   resincraft://share/<share code>                            a shared instance's share link (shareLinks.ts):
 *                                                              "Join …?" first, then it joins by the code
 *   resincraft://open                                          just brings ResinCraft to the front (the website's
 *                                                              /open page, from the Discord status button)
 *   resincraft://play/<instance id>                            a desktop shortcut: the instance starts. The engine
 *                                                              makes this one itself from a shortcut's `--play=`
 *                                                              argument and never accepts it as a real link.
 */

import { cleanShareCode } from './shareLinks'

export type LinkTarget =
  | { kind: 'join'; address: string; name: string; edition: 'java' | 'bedrock' }
  | { kind: 'friend'; code: string }
  | { kind: 'play'; id: string }
  | { kind: 'mod'; id: string }
  | { kind: 'share'; code: string }
  | { kind: 'open' }

const SCHEME = 'resincraft://'

/** A server address as players type it: a host (name or IP) with an optional port. */
const ADDRESS = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?(:\d{1,5})?$|^\[[0-9a-f:]+\](:\d{1,5})?$/i
/** An invite code: Crockford base32 in groups (friends/code.rs), dashes and spaces allowed. Up to 120 letters, so up
 * to 160 with the dashes (the relay's sharelink.rs friend_code takes the same). */
const CODE = /^[0-9a-z -]{8,160}$/i
const CODE_LETTERS_MAX = 120

/** What a link asks for, or undefined when it isn't one ResinCraft understands. */
export function parseLink(url: string): LinkTarget | undefined {
  if (!url.toLowerCase().startsWith(SCHEME)) return undefined
  const rest = url.slice(SCHEME.length)
  const [path, query = ''] = rest.split('?', 2)
  const [kind, ...parts] = path.split('/').filter(Boolean)
  const value = decodeURIComponent(parts.join('/'))
  const params = new URLSearchParams(query)
  switch (kind?.toLowerCase()) {
    case 'join': {
      const address = value.trim()
      if (!ADDRESS.test(address)) return undefined
      const name = (params.get('name') ?? '').trim().slice(0, 48) || address
      return { kind: 'join', address, name, edition: params.get('edition') === 'bedrock' ? 'bedrock' : 'java' }
    }
    case 'friend': {
      const code = value.trim()
      return CODE.test(code) && code.replace(/[\s-]/g, '').length <= CODE_LETTERS_MAX ? { kind: 'friend', code } : undefined
    }
    case 'mod': {
      // A project id as the launcher writes it: bare (Modrinth) or with its source ("cf:238222", "gh:owner/repo").
      const id = value.trim()
      return /^[a-z]{2,10}:[\w.\-/]{1,100}$|^[\w.\-]{1,100}$/i.test(id) && !id.includes('..') ? { kind: 'mod', id } : undefined
    }
    case 'share': {
      // One share code (S-ABCD-EF23, as typed), nothing after it.
      if (parts.length !== 1) return undefined
      const code = cleanShareCode(value)
      return code ? { kind: 'share', code } : undefined
    }
    case 'open':
      return { kind: 'open' }
    case 'play':
      // An instance's id (its folder name); OpenLinks looks it up among the instances that exist. Only the exact
      // form the engine makes from a shortcut counts (it refuses every spelling of a real play link).
      if (!url.startsWith(`${SCHEME}play/`) || parts.length !== 1) return undefined
      return /^[^\s/\\"':*?<>|%&]{1,128}$/.test(value) ? { kind: 'play', id: value } : undefined
  }
  return undefined
}

/** A link that opens a server in Quick join. */
export function joinLink(address: string, name?: string, edition: 'java' | 'bedrock' = 'java'): string {
  const params = new URLSearchParams()
  if (name && name !== address) params.set('name', name)
  if (edition === 'bedrock') params.set('edition', 'bedrock')
  const q = params.toString()
  return `${SCHEME}join/${encodeURIComponent(address)}${q ? `?${q}` : ''}`
}

/** A link that fills in a friend's invite code. */
export function friendLink(code: string): string {
  return `${SCHEME}friend/${encodeURIComponent(code.replace(/\s+/g, ''))}`
}

// ---------- Join links in chat text ----------

/** A friend invite link in chat: the relay's page (`/share/friend/<code>`, sharing/links.rs) or resincraft://friend/. */
const FRIEND_LINK = /(?:https?:\/\/(?:[a-z0-9-]+\.)*rscraft\.resincore\.tech\/share\/friend\/|resincraft:\/\/friend\/)([0-9A-Za-z-]{8,160})(?![0-9A-Za-z-])/gi
/** A server's join link in chat (joinLink above): the address up to a space, then its own query. */
const JOIN_LINK = /resincraft:\/\/join\/[^\s<>"]+/gi

/** An invite code as a link carries it ("09x34-bkyjn"): upper case, or undefined when it can't be one. */
function friendCodeOf(raw: string): string | undefined {
  const code = raw.replace(/-+$/, '').toUpperCase()
  const letters = code.replace(/-/g, '').length
  return CODE.test(code) && letters >= 8 && letters <= CODE_LETTERS_MAX ? code : undefined
}

/** The invite code a link is for (the whole link, as a chat link's href), or undefined when it's another link. */
export function friendLinkOf(href: string): string | undefined {
  FRIEND_LINK.lastIndex = 0
  const x = FRIEND_LINK.exec(href.trim())
  FRIEND_LINK.lastIndex = 0
  if (!x || x.index !== 0) return undefined
  const rest = href.trim().slice(x[0].length)
  if (rest && rest !== '/') return undefined
  return friendCodeOf(x[1])
}

/** The invite codes of the friend links in a message, each once, in order. */
export function friendLinksIn(text: string): string[] {
  const codes = [...text.matchAll(FRIEND_LINK)].map((x) => friendCodeOf(x[1])).filter((c): c is string => !!c)
  return [...new Set(codes)]
}

export type JoinTarget = Extract<LinkTarget, { kind: 'join' }>

/** The servers of the join links in a message, each address once, in order. */
export function joinLinksIn(text: string): JoinTarget[] {
  const out: JoinTarget[] = []
  for (const x of text.matchAll(JOIN_LINK)) {
    // A sentence's full stop or a closing bracket after the link isn't part of it.
    const target = parseLink(x[0].replace(/[).,!?]+$/, ''))
    if (target?.kind === 'join' && !out.some((o) => o.address.toLowerCase() === target.address.toLowerCase())) out.push(target)
  }
  return out
}

const BASE32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/**
 * When an invite code stops letting new friends in (ms), read from the code itself (friends/code.rs: version, 12-byte
 * secret, then the expiry as big-endian Unix seconds). Undefined when it isn't a code this launcher knows.
 */
export function inviteEndsAt(code: string): number | undefined {
  const bytes: number[] = []
  let acc = 0
  let bits = 0
  for (const ch of code.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')) {
    const v = BASE32.indexOf(ch)
    if (v < 0) return undefined
    acc = ((acc << 5) | v) & 0xffff
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((acc >> bits) & 0xff)
    }
  }
  if (bytes.length < 19 || (bytes[0] !== 1 && bytes[0] !== 2)) return undefined
  return (bytes[13] * 2 ** 24 + (bytes[14] << 16) + (bytes[15] << 8) + bytes[16]) * 1000
}
