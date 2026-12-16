// Share links for shared instances (src-tauri/src/sharing/links.rs; the relay's sharelink.rs): a share code as a
// link, https://rscraft.resincore.tech/share/S-ABCD-EF23 or resincraft://share/S-ABCD-EF23.

/** What a share link's chat card and its "Join …?" confirm show. No member's name, only how many there are. */
export interface SharePreview {
  /** The share's id. */
  id: string
  /** Its name, or its server page's title. */
  title: string
  /** The server page's short description ('' for none). */
  short: string
  mc: string
  loader: string
  members: number
  /** This account is already in it: the card says Open, not Join. */
  member: boolean
  /** The code as shown: S-ABCD-EF23. */
  code: string
  iconUrl: string | null
  bannerUrl: string | null
  /** This PC's copy, when `member` and there is one. */
  instanceId: string | null
}

export interface ShareLinksApi {
  /** The card's details for a share code; null when the code no longer works (turned off or made anew). */
  preview(code: string): Promise<SharePreview | null>
  /** The link for a share code (on the relay's site). */
  link(code: string): Promise<string>
  /** The link for a friend's invite code: the relay's page (Open in ResinCraft, or Download), else resincraft://friend/. */
  friendLink(code: string): Promise<string>
}
