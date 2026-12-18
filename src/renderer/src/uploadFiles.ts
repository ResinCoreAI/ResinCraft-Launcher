import type { FileRoot } from '@shared/types'
import { api } from './api'

/** One piece of an upload (the engine takes up to 2 MiB; the relay passes a call of about that size). */
const PIECE = 1024 * 1024

function base64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Sends files picked or dropped in a browser (no path on the PC, as in the web console) into `dest` of `root`,
 * in pieces. `onProgress` gets the bytes sent so far and the total. → the new files' paths. */
export async function uploadFiles(root: FileRoot, dest: string, files: File[], onProgress?: (sent: number, total: number) => void): Promise<string[]> {
  const total = files.reduce((n, f) => n + f.size, 0)
  let sent = 0
  const out: string[] = []
  for (const f of files) {
    let offset = 0
    for (;;) {
      const end = Math.min(f.size, offset + PIECE)
      const last = end >= f.size
      const path = await api.files.upload(root, dest, f.name, offset, base64(await f.slice(offset, end).arrayBuffer()), last)
      sent += end - offset
      offset = end
      onProgress?.(sent, total)
      if (last) {
        if (path) out.push(path)
        break
      }
    }
  }
  return out
}
