/**
 * Share links for shared instances: a share code (S-ABCD-EF23, the Share tab's "Make a share code") as a link.
 *   https://rscraft.resincore.tech/share/S-ABCD-EF23   the relay's page, and a card with Join in chat
 *   resincraft://share/S-ABCD-EF23                     opens the launcher on "Join …?" (links.ts, OpenLinks.tsx)
 * Joining by a link is joining by its code (sharedInst.joinCode). Pure: tools/sharelink-test.ts runs it in Node.
 */

/** The letters and digits share codes are made of (the relay's chat.rs: no 0, 1, I, L or O). */
const CODE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/

/** A share link in chat text: the relay's page on rscraft.resincore.tech (any subdomain) or resincraft://share/. */
export const SHARE_LINK = /(?:https?:\/\/(?:[a-z0-9-]+\.)*rscraft\.resincore\.tech\/share\/|resincraft:\/\/share\/)([A-Za-z0-9-]{8,16})(?![A-Za-z0-9-])/gi

/** A share code as typed ("s-abcd-ef23", "ABCDEF23", spaces) as shown ("S-ABCD-EF23"), or undefined. */
export function cleanShareCode(typed: string): string | undefined {
  const c = typed
    .trim()
    .replace(/^s-/i, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
  return CODE.test(c) ? `S-${c.slice(0, 4)}-${c.slice(4)}` : undefined
}

/** The share code a link is for (the whole link, as a chat link's href), or undefined when it's another link. */
export function shareLinkOf(href: string): string | undefined {
  SHARE_LINK.lastIndex = 0
  const x = SHARE_LINK.exec(href.trim())
  SHARE_LINK.lastIndex = 0
  if (!x || x.index !== 0) return undefined
  // Nothing but a trailing slash after the code (no query, no other path).
  const rest = href.trim().slice(x[0].length)
  if (rest && rest !== '/') return undefined
  return cleanShareCode(x[1])
}

/** The share codes of the share links in a message, each once, in order. */
export function shareLinksIn(text: string): string[] {
  const codes = [...text.matchAll(SHARE_LINK)].map((x) => cleanShareCode(x[1])).filter((c): c is string => !!c)
  return [...new Set(codes)]
}
