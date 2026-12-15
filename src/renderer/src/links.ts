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
/** An invite code: Crockford base32 in groups (friends/code.rs), dashes and spaces allowed. */
const CODE = /^[0-9a-z -]{8,120}$/i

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
      return CODE.test(code) ? { kind: 'friend', code } : undefined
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
