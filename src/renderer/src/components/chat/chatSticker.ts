// Stickers, like Discord's: each player keeps up to 500 of their own (relay-server chat.rs `stickers`), picks one in the
// message box's picker (EmojiPicker's Stickers tab) and it goes as a message of its own, a big picture without text.
// Anyone who gets one can add it to theirs. A picture is a PNG, APNG, GIF, WebP or JPEG of at most 512 KB; animated
// ones move. Here: what a message's sticker is, and getting a picture ready to upload.
import type { ChatMessage, ChatStickerRef } from '@shared/types'

/** As the relay has them (chat.rs MAX_STICKERS, STICKER_MAX, MAX_STICKER_NAME). */
export const MAX_STICKERS = 500
export const STICKER_MAX_BYTES = 512_000
export const STICKER_NAME_MAX = 32
export const STICKER_TYPES = ['image/png', 'image/apng', 'image/gif', 'image/webp', 'image/jpeg']
/** What the file picker offers. */
export const STICKER_ACCEPT = 'image/png,image/apng,image/gif,image/webp,image/jpeg'
/** A still picture too big to keep is made at most this many pixels a side (a sticker shows at about 160). */
const SHRINK_TO = 320

/** The sticker a message carries, if it's one. */
export function stickerOf(m: ChatMessage | undefined | null): ChatStickerRef | null {
  const d = m?.data
  return d && 'sticker' in d && d.sticker ? d.sticker : null
}

/** A name from a file's name: no extension, `_`/`-` as spaces, at most 32 characters. */
export function stickerName(fileName: string): string {
  const base = fileName.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
  return [...(base || 'sticker')].slice(0, STICKER_NAME_MAX).join('')
}

export type StickerProblem = 'type' | 'tooBig'

/**
 * A picture made ready to upload as a sticker: as it is when it fits (so a GIF, WebP or APNG keeps moving); a still
 * PNG or JPEG that's too big is made smaller (a PNG at most 320 px a side). Its size in pixels comes along.
 */
export async function prepareSticker(file: Blob): Promise<{ blob: Blob; w?: number; h?: number } | { problem: StickerProblem }> {
  const type = file.type === 'image/jpg' ? 'image/jpeg' : file.type
  if (!STICKER_TYPES.includes(type)) return { problem: 'type' }
  let bmp: ImageBitmap | null = null
  try {
    bmp = await createImageBitmap(file)
  } catch {
    return { problem: 'type' }
  }
  const { width, height } = bmp
  if (file.size <= STICKER_MAX_BYTES) {
    bmp.close()
    return { blob: file, w: width, h: height }
  }
  // Too big: moving pictures can't be made smaller here (they'd stop moving).
  if (type === 'image/gif' || type === 'image/webp' || type === 'image/apng') {
    bmp.close()
    return { problem: 'tooBig' }
  }
  const scale = Math.min(1, SHRINK_TO / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale))
  const h = Math.max(1, Math.round(height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const g = canvas.getContext('2d')
  if (!g) {
    bmp.close()
    return { problem: 'tooBig' }
  }
  g.imageSmoothingQuality = 'high'
  g.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob || blob.size > STICKER_MAX_BYTES) return { problem: 'tooBig' }
  return { blob, w, h }
}
