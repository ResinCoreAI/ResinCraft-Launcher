// Custom capes on ResinCraft Relay (src-tauri/src/player/capes.rs, relay capes.rs): the player's own capes, designed in
// Accounts → Manage → Cape. Other ResinCraft players see the one worn in game through the Resin Cosmetics mod.

/** One of the player's capes. */
export interface CustomCape {
  /** 16 hex digits. */
  id: string
  name: string
  /** SHA-1 of the PNG the relay keeps (its file name). */
  hash: string
  /** Unix seconds. */
  createdAt: number
  width?: number
  height?: number
  /** The admins hid it: nobody sees it in game. */
  hidden?: boolean
  /** The picture (https://<relay>/capes/<hash>.png; a data: URL in the preview). */
  url?: string
}

/** `capes.mine`: the player's capes and what they wear. */
export interface CapesMine {
  capes: CustomCape[]
  /** The worn cape's id, or null. */
  wearing: string | null
  /** The worn cape shows on the elytra too. */
  elytra: boolean
  /** Capes one player may keep. */
  max: number
  /** The admins stopped this account from uploading. */
  blocked: boolean
  /** The largest PNG taken, in bytes. */
  maxBytes?: number
}

export interface CapesApi {
  mine(accountId: string): Promise<CapesMine>
  /** `png`: a PNG data: URL. */
  upload(accountId: string, name: string, png: string): Promise<{ id: string; hash: string; existing?: boolean }>
  rename(accountId: string, id: string, name: string): Promise<unknown>
  delete(accountId: string, id: string): Promise<unknown>
  /** `id` null wears none; `elytra` left out keeps the current choice. Returns the list as it is now. */
  wear(accountId: string, id: string | null, elytra?: boolean): Promise<CapesMine>
  report(accountId: string, what: { uuid?: string; name?: string; hash?: string; reason: string }): Promise<unknown>
}
