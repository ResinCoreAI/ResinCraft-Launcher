// "Your capes" (Accounts → Manage → Cape, and the Capes window of a Resin Account): the player's own capes on
// ResinCraft Relay, free and as many as they like. Each can be worn, renamed, copied into the designer or deleted;
// one switch shows the worn cape on the elytra too. Other ResinCraft players see the worn one in game through the
// Resin Cosmetics mod (src-tauri/src/content/cosmetics.rs). The engine side is src-tauri/src/player/capes.rs.
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, CircleSlash, Copy, EyeOff, Flag, Loader2, Pencil, Plus, Send, Shirt, Trash2, Upload } from 'lucide-react'
import type { AccountView, SkinVariant } from '@shared/types'
import type { CapesMine, CustomCape } from '@shared/capes'
import { api } from '../api'
import { t } from '../i18n'
import { useStore } from '../store'
import { blankSkin, CapeView } from './SkinPreview'
import { ConfirmModal, Modal, MoreButton, Switch } from './ui'
import '../capes.css'

const CapeDesigner = lazy(() => import('./CapeDesigner'))
const Skin3D = lazy(() => import('./Skin3D'))

/** The PNG sizes the relay takes as they are. */
const SIZES = [
  [64, 32],
  [128, 64],
  [256, 128],
  [512, 256]
]

/** A picked file: a data: URL and its size in pixels (undefined when it isn't a picture). */
function readPicture(file: File): Promise<{ url: string; w: number; h: number; png: boolean } | undefined> {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onerror = () => resolve(undefined)
    reader.onload = () => {
      const url = String(reader.result)
      const img = new Image()
      img.onerror = () => resolve(undefined)
      img.onload = () => resolve({ url, w: img.naturalWidth, h: img.naturalHeight, png: url.startsWith('data:image/png') })
      img.src = url
    }
    reader.readAsDataURL(file)
  })
}

/** A file name without its folder and type, as a cape name. */
const nameOf = (file: string) => file.replace(/\.[^.]+$/, '').slice(0, 32).trim()

interface Design {
  source?: string
  name: string
}

export default function CustomCapes({
  account,
  skinUrl,
  variant,
  onWorn,
  onDesigning
}: {
  account: AccountView
  skinUrl?: string
  variant: SkinVariant
  /** The custom cape worn now (its picture), for the figure beside this. */
  onWorn?: (cape?: { url?: string; elytra: boolean }) => void
  /** The designer opened or closed (the window gives it the figure's room). */
  onDesigning?: (on: boolean) => void
}) {
  const { toast } = useStore()
  const [mine, setMine] = useState<CapesMine>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState<string>()
  const [design, setDesign] = useState<Design>()
  const [renaming, setRenaming] = useState<CustomCape>()
  const [newName, setNewName] = useState('')
  const [deleting, setDeleting] = useState<CustomCape>()
  const [reporting, setReporting] = useState(false)
  const [who, setWho] = useState('')
  const [why, setWhy] = useState('')

  const show = useCallback(
    (m: CapesMine) => {
      setMine(m)
      setError(undefined)
      const worn = m.capes.find((c) => c.id === m.wearing)
      onWorn?.(worn && !worn.hidden ? { url: worn.url, elytra: m.elytra } : undefined)
    },
    [onWorn]
  )
  const load = useCallback(() => {
    api.capes.mine(account.id).then(show, (e: Error) => setError(e.message))
  }, [account.id, show])
  useEffect(load, [load])
  useEffect(() => onDesigning?.(!!design), [design, onDesigning])

  /** Runs one change; the relay's error, if any, as a toast. */
  const run = async (what: string, f: () => Promise<unknown>, done?: () => string): Promise<boolean> => {
    setBusy(what)
    try {
      await f()
      const msg = done?.()
      if (msg) toast(msg, 'success')
      return true
    } catch (e) {
      toast((e as Error).message, 'error')
      return false
    } finally {
      setBusy(undefined)
    }
  }
  const wear = (c: CustomCape | null, elytra?: boolean) =>
    run(
      c ? c.id : 'none',
      async () => show(await api.capes.wear(account.id, c?.id ?? null, elytra)),
      () => (elytra !== undefined ? '' : c ? t('capes.wore', { name: c.name }) : t('capes.tookOff'))
    )

  const upload = async (name: string, png: string, andWear: boolean): Promise<boolean> =>
    run('upload', async () => {
      const r = await api.capes.upload(account.id, name, png)
      const m = andWear ? await api.capes.wear(account.id, r.id) : await api.capes.mine(account.id)
      show(m)
      const had = m.capes.find((c) => c.id === r.id)
      toast(r.existing ? t('capes.already', { name: had?.name ?? name }) : andWear ? t('capes.wore', { name }) : t('capes.saved', { name }), 'success')
      setDesign(undefined)
    })

  const pickFile = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return
      const pic = await readPicture(file)
      if (!pic) return toast(t('capes.fileType'), 'error')
      const name = nameOf(file.name) || t('capes.defaultName')
      // A cape file the relay takes goes up as it is (HD ones too); anything else is fitted in the designer.
      if (pic.png && SIZES.some(([w, h]) => w === pic.w && h === pic.h) && file.size <= (mine?.maxBytes ?? 256 * 1024)) void upload(name, pic.url, false)
      else setDesign({ source: pic.url, name })
    }
    input.click()
  }

  const report = () =>
    run(
      'report',
      async () => {
        const target = who.trim()
        const uuid = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i.test(target)
        try {
          await api.capes.report(account.id, { ...(uuid ? { uuid: target } : { name: target }), reason: why.trim() })
        } catch (e) {
          // The relay's 404: nobody of that name or UUID wears a custom cape.
          if (/no such cape/i.test((e as Error).message)) throw new Error(t('capes.reportNone', { name: target }))
          throw e
        }
        setWho('')
        setWhy('')
        setReporting(false)
      },
      () => t('capes.reportSent')
    )

  if (design)
    return (
      <Suspense
        fallback={
          <div className="row hint">
            <Loader2 className="spin" size={14} /> {t('common.working')}
          </div>
        }
      >
        <CapeDesigner source={design.source} skinUrl={skinUrl} variant={variant} defaultName={design.name} onSave={upload} onClose={() => setDesign(undefined)} />
      </Suspense>
    )

  const count = mine?.capes.length ?? 0
  const full = !!mine && count >= mine.max
  const locked = !!mine?.blocked || full
  return (
    <div className="cc">
      <div className="cc-head">
        <h3 className="grow">{t('capes.title')}</h3>
        {mine && <span className="hint">{t('capes.count', { count })}</span>}
        <button className="btn sm" disabled={!mine || locked || !!busy} title={t('capes.uploadHint')} onClick={pickFile}>
          {busy === 'upload' ? <Loader2 className="spin" /> : <Upload />} {t('capes.upload')}
        </button>
      </div>
      <p className="muted">{t('capes.lead')}</p>

      {error ? (
        <div className="callout danger">
          <AlertTriangle />
          <div className="grow">{t('capes.loadFailed', { error })}</div>
          <button className="btn sm" onClick={load}>
            {t('common.retry')}
          </button>
        </div>
      ) : !mine ? (
        <div className="row hint">
          <Loader2 className="spin" size={14} /> {t('capes.loading')}
        </div>
      ) : (
        <>
          {mine.blocked && (
            <div className="callout warn">
              <AlertTriangle />
              <div>{t('capes.blocked')}</div>
            </div>
          )}
          {full && !mine.blocked && <p className="hint">{t('capes.full', { max: mine.max })}</p>}
          <div className="cc-grid">
            <button className={`cc-new ${!mine.wearing ? 'on' : ''}`} disabled={!!busy || !mine.wearing} onClick={() => void wear(null)}>
              <CircleSlash />
              <span>{t('capes.none')}</span>
              {!mine.wearing && <Check className="pm-check" />}
            </button>
            {mine.capes.map((c) => {
              const on = mine.wearing === c.id
              return (
                <div key={c.id} className={`cc-cape ${on ? 'on' : ''} ${c.hidden ? 'off' : ''}`}>
                  <span className="cc-art">{c.url ? <CapeView url={c.url} scale={4} label={c.name} /> : <Shirt />}</span>
                  <span className="cc-name" title={c.name}>
                    <span>{c.name}</span>
                  </span>
                  {c.hidden && (
                    <span className="chip danger cc-chip" title={t('capes.hiddenHint')}>
                      <EyeOff /> {t('capes.hidden')}
                    </span>
                  )}
                  {on && <Check className="pm-check" />}
                  <div className="cc-actions">
                    <button className={`btn sm ${on ? '' : 'primary'}`} disabled={!!busy || on || c.hidden} onClick={() => void wear(c)}>
                      {busy === c.id ? <Loader2 className="spin" /> : on ? <Check /> : <Shirt />} {on ? t('capes.wearing') : t('capes.wear')}
                    </button>
                    <MoreButton
                      className="sm"
                      title={c.name}
                      items={() => [
                        on && { label: t('capes.takeOff'), icon: <CircleSlash />, onSelect: () => void wear(null) },
                        {
                          label: t('capes.rename'),
                          icon: <Pencil />,
                          onSelect: () => {
                            setNewName(c.name)
                            setRenaming(c)
                          }
                        },
                        !!c.url && !locked && { label: t('capes.editCopy'), icon: <Copy />, onSelect: () => setDesign({ source: c.url, name: c.name }) },
                        '-',
                        { label: t('capes.delete'), icon: <Trash2 />, danger: true, onSelect: () => setDeleting(c) }
                      ]}
                    />
                  </div>
                </div>
              )
            })}
            <button className="cc-new" disabled={locked || !!busy} onClick={() => setDesign({ name: t('capes.defaultName') })}>
              <Plus />
              <span>{t('capes.new')}</span>
            </button>
          </div>
          {count === 0 && <p className="hint">{t('capes.empty')}</p>}

          <label className="cc-row se-toggle">
            <Switch on={mine.elytra} disabled={!!busy} onChange={(v) => void wear(mine.capes.find((c) => c.id === mine.wearing) ?? null, v)} label={t('capes.elytra')} />
            <span>{t('capes.elytra')}</span>
            <span className="hint">{t('capes.elytraHint')}</span>
          </label>

          {reporting ? (
            <div className="card cc-reporting" style={{ padding: 12 }}>
              <p className="hint" style={{ marginTop: 0 }}>
                {t('capes.reportLead')}
              </p>
              <div className="cc-report">
                <label className="field">
                  <span>{t('capes.reportWho')}</span>
                  <input className="input" value={who} spellCheck={false} maxLength={40} onChange={(e) => setWho(e.target.value)} />
                </label>
                <label className="field">
                  <span>{t('capes.reportReason')}</span>
                  <input className="input" value={why} maxLength={300} onChange={(e) => setWhy(e.target.value)} />
                </label>
                <div className="row">
                  <button className="btn sm ghost" onClick={() => setReporting(false)}>
                    {t('common.cancel')}
                  </button>
                  <button className="btn sm danger" disabled={!who.trim() || !why.trim() || !!busy} onClick={() => void report()}>
                    {busy === 'report' ? <Loader2 className="spin" /> : <Send />} {t('capes.reportSend')}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="cc-row">
              <button className="btn ghost sm" onClick={() => setReporting(true)}>
                <Flag /> {t('capes.report')}
              </button>
            </div>
          )}
        </>
      )}

      {renaming && (
        <Modal
          title={t('capes.renameTitle')}
          onClose={() => setRenaming(undefined)}
          footer={
            <>
              <button className="btn ghost" onClick={() => setRenaming(undefined)}>
                {t('common.cancel')}
              </button>
              <button
                className="btn primary"
                disabled={!newName.trim() || !!busy}
                onClick={async () => {
                  const name = newName.trim()
                  if (await run('rename', () => api.capes.rename(account.id, renaming.id, name), () => t('capes.renamed', { name }))) {
                    setRenaming(undefined)
                    load()
                  }
                }}
              >
                {t('common.save')}
              </button>
            </>
          }
        >
          <label className="field">
            <span>{t('capes.name')}</span>
            <input className="input" autoFocus value={newName} maxLength={32} onChange={(e) => setNewName(e.target.value)} />
          </label>
        </Modal>
      )}
      {deleting && (
        <ConfirmModal
          title={t('capes.deleteTitle', { name: deleting.name })}
          body={t('capes.deleteBody')}
          confirm={t('capes.delete')}
          onConfirm={async () => {
            if (await run('delete', () => api.capes.delete(account.id, deleting.id), () => t('capes.deleted', { name: deleting.name }))) load()
          }}
          onClose={() => setDeleting(undefined)}
        />
      )}
    </div>
  )
}

/** The Capes window for accounts without Microsoft's skin manager (Resin Accounts): the figure and "Your capes". */
export function CapesModal({ account, onClose }: { account: AccountView; onClose: () => void }) {
  const [worn, setWorn] = useState<string>()
  // A plain figure for accounts without a skin, so the cape isn't shown on nobody.
  const skin = useMemo(() => account.skinUrl ?? blankSkin(), [account.skinUrl])
  const [designing, setDesigning] = useState(false)
  return (
    <Modal title={t('capes.manageTitle', { name: account.username })} subtitle={t('capes.manageSubtitle')} onClose={onClose} wide>
      <div className={`cc-modal ${designing ? 'designing' : ''}`}>
        {!designing && (
          <div className="pm-figure">
            <Suspense fallback={<Loader2 className="spin" />}>
              <Skin3D url={skin} variant="classic" capeUrl={worn} label={t('capes.preview')} />
            </Suspense>
            <b className="pm-name">{account.username}</b>
          </div>
        )}
        <div style={{ minWidth: 0 }}>
          <CustomCapes account={account} skinUrl={skin} variant="classic" onWorn={(c) => setWorn(c?.url)} onDesigning={setDesigning} />
        </div>
      </div>
    </Modal>
  )
}
