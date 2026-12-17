// Find servers on a FreeMcHosting server's Settings (relay 2.1.9, fmch.rs `…/servers/{id}/listing`): a row that lists
// the server in ResinCraft's server list (title prefilled with its name, a description and tags), or shows how its
// listing stands (listed, waiting for the relay admin's approval, hidden or not approved with why) with Edit and Remove.
// The relay takes the address from FMCH (or the server's relay name), never from here, and FreeMcHosting's own
// "List in Find servers" writes the same listing. A relay without the route shows no row.
import { useEffect, useState } from 'react'
import { Globe, Loader2, Pencil, Trash2 } from 'lucide-react'
import type { FmchListing as Listing, FmchServer } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t, type Key } from '../i18n'
import { fmchMessage } from '../fmchState'

const TITLE_MAX = 48
const DESCRIPTION_MAX = 1000

const STATES: Partial<Record<Listing['state'], [Key, string]>> = {
  listed: ['servers.fmch.listing.state.listed', 'success'],
  pending: ['servers.fmch.listing.state.pending', 'warn'],
  hidden: ['servers.fmch.listing.state.hidden', 'danger'],
  rejected: ['servers.fmch.listing.state.rejected', 'danger']
}

const tagsOf = (text: string) =>
  text
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)

export function FmchListing({ s }: { s: FmchServer }) {
  const { toast } = useStore()
  // undefined: loading; null: this relay has no Find servers for FMCH (or it couldn't say): no row.
  const [cur, setCur] = useState<Listing | null>()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [tags, setTags] = useState('')
  useEffect(() => {
    let live = true
    setEditing(false)
    api.fmch.listing(s.id).then(
      (l) => live && setCur(l),
      () => live && setCur(null)
    )
    return () => {
      live = false
    }
  }, [s.id])
  if (cur === null) return null

  const on = !!cur && cur.state !== 'off' && cur.state !== 'removed'
  const open = () => {
    setTitle((on && cur?.title) || s.name.slice(0, TITLE_MAX))
    setDescription(on ? (cur?.description ?? '') : '')
    setTags(on ? (cur?.tags ?? []).join(', ') : '')
    setEditing(true)
  }
  const save = async () => {
    setBusy(true)
    try {
      const l = await api.fmch.setListing(s.id, { title: title.trim(), description: description.trim(), tags: tagsOf(tags) })
      setCur(l)
      setEditing(false)
      const name = l.title || title.trim()
      toast(on ? t('servers.fmch.listing.saved') : l.state === 'listed' ? t('servers.fmch.listing.listed', { name }) : t('servers.fmch.listing.sent', { name }), 'success')
    } catch (e) {
      toast(fmchMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    setBusy(true)
    try {
      setCur(await api.fmch.clearListing(s.id))
      toast(t('servers.fmch.listing.gone', { name: cur?.title || s.name }), 'success')
    } catch (e) {
      toast(fmchMessage(e), 'error')
    } finally {
      setBusy(false)
    }
  }

  if (editing) {
    const canSave = !busy && title.trim().length > 0 && title.trim().length <= TITLE_MAX
    return (
      <div className="setting stack">
        <div className="text">
          <b>{t('servers.fmch.listing.title')}</b>
          <span>{t('servers.fmch.listing.hint')}</span>
        </div>
        <label className="field">
          <span>{t('servers.fmch.listing.field.title')}</span>
          <input className="input" value={title} maxLength={TITLE_MAX} onChange={(e) => setTitle(e.target.value)} autoFocus />
        </label>
        <label className="field">
          <span>{t('servers.fmch.listing.field.description')}</span>
          <textarea className="input" rows={3} value={description} maxLength={DESCRIPTION_MAX} placeholder={t('servers.fmch.listing.field.descriptionPlaceholder')} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('servers.fmch.listing.field.tags')}</span>
          <input className="input" value={tags} placeholder={t('servers.fmch.listing.field.tagsPlaceholder')} onChange={(e) => setTags(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && canSave && void save()} />
          <span className="hint">{t('servers.fmch.listing.field.tagsHint')}</span>
        </label>
        <div className="row wrap">
          <button className="btn sm primary" disabled={!canSave} onClick={() => void save()}>
            {busy && <Loader2 className="spin" />} {on ? t('servers.fmch.listing.save') : t('servers.fmch.listing.send')}
          </button>
          <button className="btn sm ghost" disabled={busy} onClick={() => setEditing(false)}>
            {t('common.cancel')}
          </button>
        </div>
      </div>
    )
  }

  const state = cur ? STATES[cur.state] : undefined
  const line = !cur ? null : on ? (cur.state !== 'listed' && cur.message) || (cur.address ? t('servers.fmch.listing.address', { address: cur.address }) : null) : cur.state === 'removed' ? t('servers.fmch.listing.removed') : null
  return (
    <div className="setting">
      <div className="text">
        <b>{t('servers.fmch.listing.title')}</b>
        <span>{line || t('servers.fmch.listing.hint')}</span>
      </div>
      <div className="control">
        {!cur ? (
          <Loader2 className="spin" />
        ) : on ? (
          <>
            {state && (
              <span className={`chip ${state[1]}`} title={cur.message ?? undefined}>
                {t(state[0])}
              </span>
            )}
            <button className="btn sm" disabled={busy} onClick={open}>
              <Pencil /> {t('servers.fmch.listing.edit')}
            </button>
            <button className="btn sm ghost danger" disabled={busy} onClick={() => void remove()}>
              {busy ? <Loader2 className="spin" /> : <Trash2 />} {t('servers.fmch.listing.remove')}
            </button>
          </>
        ) : (
          <button className="btn sm" disabled={busy || s.status === 'creating'} onClick={open}>
            <Globe /> {t('servers.fmch.listing.list')}
          </button>
        )}
      </div>
    </div>
  )
}
