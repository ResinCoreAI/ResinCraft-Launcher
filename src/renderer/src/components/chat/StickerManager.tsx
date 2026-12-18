// The sticker manager: the player's own stickers (up to 500, "N / 500"), searchable. Add them by picking files, dropping
// them here or pasting a picture; rename and delete them. The message box's picker sends them (EmojiPicker's Stickers
// tab), and a sticker someone sent can be added from its message (StickerMessage).
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Check, ImagePlus, Pencil, Search, Sticker, Trash2, X } from 'lucide-react'
import type { ChatSticker, ChatStickerRef } from '@shared/types'
import { chat, useChat } from '../../chatState'
import { useStore } from '../../store'
import { t } from '../../i18n'
import { Empty, Modal, openContextMenu } from '../ui'
import { FileImage } from './ChatMedia'
import { STICKER_ACCEPT, STICKER_NAME_MAX, prepareSticker, stickerName } from './chatSticker'

/** Uploads pictures as stickers, one after another; toasts what couldn't go. */
async function addFiles(files: File[], left: number, toast: (msg: string, kind?: 'success' | 'error' | 'info') => void, onBusy: (n: number) => void) {
  let added = 0
  const list = files.filter((f) => f.type.startsWith('image/'))
  if (list.length < files.length) toast(t('stickers.notPicture'), 'error')
  for (const [i, f] of list.entries()) {
    if (added >= left) {
      toast(t('stickers.full'), 'error')
      break
    }
    onBusy(list.length - i)
    const ready = await prepareSticker(f)
    if ('problem' in ready) {
      toast(ready.problem === 'type' ? t('stickers.badType', { name: f.name || 'image' }) : t('stickers.tooBig', { name: f.name || 'image' }), 'error')
      continue
    }
    const fileName = f.name || `sticker.${(ready.blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`
    try {
      await chat.addSticker(ready.blob, ready.blob === f ? fileName : fileName.replace(/\.[a-z0-9]+$/i, '') + '.png', stickerName(f.name || 'sticker'), { w: ready.w, h: ready.h })
      added++
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }
  onBusy(0)
  if (added) toast(t('stickers.added', { count: added }), 'success')
}

function StickerTile({ s }: { s: ChatSticker }) {
  const { toast } = useStore()
  const [renaming, setRenaming] = useState<string | null>(null)
  const fail = (e: unknown) => toast((e as Error).message, 'error')
  const save = async () => {
    const to = (renaming ?? '').trim()
    if (!to || to === s.name) return setRenaming(null)
    try {
      await chat.renameSticker(s.file, to)
      setRenaming(null)
    } catch (e) {
      fail(e)
    }
  }
  const remove = () => void chat.deleteSticker(s.file).then(() => toast(t('stickers.deleted', { name: s.name }), 'success'), fail)
  return (
    <div
      className="sk-tile"
      onContextMenu={(e) =>
        openContextMenu(e, [
          { label: t('stickers.rename'), icon: <Pencil size={14} />, onSelect: () => setRenaming(s.name) },
          { label: t('common.delete'), icon: <Trash2 size={14} />, danger: true, onSelect: remove }
        ])
      }
    >
      <FileImage id={s.file} alt={s.name} className="sk-pic" />
      {renaming !== null ? (
        <form
          className="sk-rename"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <input
            className="input"
            autoFocus
            maxLength={STICKER_NAME_MAX}
            value={renaming}
            onChange={(e) => setRenaming(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setRenaming(null))}
            aria-label={t('stickers.rename')}
          />
          <button type="submit" className="btn ghost icon sm" aria-label={t('common.save')}>
            <Check />
          </button>
          <button type="button" className="btn ghost icon sm" aria-label={t('common.cancel')} onClick={() => setRenaming(null)}>
            <X />
          </button>
        </form>
      ) : (
        <div className="sk-foot">
          <span className="sk-name ellipsis" title={s.name}>
            {s.name}
          </span>
          <span className="sk-actions">
            <button className="btn ghost icon sm" title={t('stickers.rename')} aria-label={t('stickers.rename')} onClick={() => setRenaming(s.name)}>
              <Pencil />
            </button>
            <button className="btn ghost icon sm danger" title={t('common.delete')} aria-label={t('common.delete')} onClick={remove}>
              <Trash2 />
            </button>
          </span>
        </div>
      )}
    </div>
  )
}

export default function StickerManager({ onClose }: { onClose: () => void }) {
  const v = useChat()
  const { toast } = useStore()
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(0)
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const list = v.stickers
  const count = list?.length ?? v.stickerCount
  const left = Math.max(0, v.maxStickers - count)
  // Asked for when it isn't known yet (or changed on another of the account's launchers: chatState sets it to null).
  useEffect(() => {
    if (!list) void chat.stickers().catch((e) => toast((e as Error).message, 'error'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list])
  const take = (files: File[]) => {
    if (!files.length || busy) return
    if (!v.drive) return toast(t('stickers.noDrive'), 'error')
    if (!left) return toast(v.maxStickers ? t('stickers.full') : t('stickers.off'), 'error')
    void addFiles(files, left, toast, setBusy)
  }
  // A picture pasted while the manager is open becomes a sticker.
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (e.target instanceof Element && e.target.closest('input, textarea, [contenteditable]')) return
      const files = [...(e.clipboardData?.files ?? [])]
      if (!files.length) return
      e.preventDefault()
      take(files)
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  })
  const q = query.trim().toLowerCase()
  const shown = (list ?? []).filter((s) => !q || s.name.toLowerCase().includes(q))
  const drop = (e: DragEvent) => {
    if (!e.dataTransfer.files.length) return
    e.preventDefault()
    // Handled here (the files themselves), not again by the window's drop.
    e.stopPropagation()
    setOver(false)
    take([...e.dataTransfer.files])
  }
  return (
    <Modal title={t('stickers.managerTitle')} subtitle={t('stickers.managerLead')} onClose={onClose} wide>
      <div
        className={`sk-manager ${over ? 'over' : ''}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          e.stopPropagation()
          setOver(true)
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
        onDrop={drop}
      >
        <div className="sk-bar">
          {(list?.length ?? 0) > 0 && (
            <div className="em-search grow">
              <Search aria-hidden />
              <input className="input" placeholder={t('stickers.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
          )}
          <span className={`hint mono sk-count ${left ? '' : 'full'}`} title={t('stickers.countHint')}>
            {t('stickers.ofMax', { count, max: v.maxStickers })}
          </span>
          <button className="btn primary sm" disabled={!!busy || !left || !v.drive} onClick={() => input.current?.click()}>
            {busy ? <span className="spin-dot" aria-hidden /> : <ImagePlus />} {busy ? t('stickers.uploading', { count: busy }) : t('stickers.add')}
          </button>
          <input
            ref={input}
            type="file"
            accept={STICKER_ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              take(files)
            }}
          />
        </div>
        <p className="hint sk-rules">{t('stickers.rules')}</p>
        {list === null ? (
          <p className="hint">{t('stickers.loading')}</p>
        ) : list.length === 0 ? (
          <Empty icon={<Sticker />} title={t('stickers.none')}>
            {t('stickers.noneHint')}
          </Empty>
        ) : shown.length === 0 ? (
          <p className="hint">{t('stickers.noMatch')}</p>
        ) : (
          <div className="sk-grid">
            {shown.map((s) => (
              <StickerTile key={s.file} s={s} />
            ))}
          </div>
        )}
        {over && (
          <div className="sk-drop" aria-hidden>
            <ImagePlus size={28} />
            <b>{t('stickers.dropHere')}</b>
          </div>
        )}
      </div>
    </Modal>
  )
}

/**
 * A sticker in a message: a big picture, no bubble. Clicking it offers adding it to your own stickers, unless it's in
 * them already (the message's own menu has the same).
 */
export function StickerMessage({ s, onManage }: { s: ChatStickerRef; onManage?: () => void }) {
  const v = useChat()
  const { toast } = useStore()
  const have = v.stickers?.some((x) => x.file === s.file)
  const menu = (e: React.MouseEvent) => {
    // Knowing whether it's yours needs the list: asked for in the background the first time.
    if (!v.stickers) void chat.stickers().catch(() => undefined)
    openContextMenu(
      e,
      [
        have
          ? { label: t('stickers.inYours'), icon: <Check size={14} />, disabled: true }
          : {
              label: t('stickers.save'),
              icon: <ImagePlus size={14} />,
              disabled: !v.drive || v.maxStickers === 0,
              onSelect: () =>
                void chat.saveSticker(s.file, s.name).then(
                  () => toast(t('stickers.saved', { name: s.name }), 'success'),
                  (err) => toast((err as Error).message, 'error')
                )
            },
        onManage && { label: t('stickers.manage'), icon: <Sticker size={14} />, onSelect: onManage }
      ],
      s.name
    )
  }
  // Shown at about 160 px, keeping its shape.
  const w = s.w && s.h ? Math.round((160 * s.w) / Math.max(s.w, s.h)) : 160
  const h = s.w && s.h ? Math.round((160 * s.h) / Math.max(s.w, s.h)) : 160
  return (
    <button type="button" className="chat-sticker" title={s.name} aria-label={t('stickers.messageLabel', { name: s.name })} onClick={menu}>
      <FileImage id={s.file} alt={s.name} className="chat-sticker-img" style={{ width: w, height: h }} />
    </button>
  )
}
