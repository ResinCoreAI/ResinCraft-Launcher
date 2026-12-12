// Resin Boost: our own one-click set of mods (engine content/boost.rs). The group picker is shared by the
// New instance dialog; the dialog here shows what will be added and what's left out before installing.
import { useEffect, useState } from 'react'
import { Check, Loader2, Minus, Rocket, Trash2 } from 'lucide-react'
import type { BoostGroup, BoostPlan, Instance } from '@shared/types'
import { api } from '../api'
import { engineError, t } from '../i18n'
import { useStore } from '../store'
import { Modal } from './ui'

export const BOOST_GROUPS: BoostGroup[] = ['speed', 'looks', 'handy', 'pvp', 'skyblock']
export const boostFits = (loader: Instance['loader']) => loader !== 'vanilla' && loader !== 'horizon'

/** Toggle chips: Speed, Looks, Handy, PvP, SkyBlock. */
export function BoostGroupPicker({ value, onChange }: { value: BoostGroup[]; onChange: (v: BoostGroup[]) => void }) {
  const flip = (g: BoostGroup) => onChange(value.includes(g) ? value.filter((x) => x !== g) : BOOST_GROUPS.filter((x) => x === g || value.includes(x)))
  return (
    <div className="boost-groups" role="group" aria-label={t('boost.name')}>
      {BOOST_GROUPS.map((g) => (
        <button key={g} type="button" className={`boost-group${value.includes(g) ? ' on' : ''}`} aria-pressed={value.includes(g)} onClick={() => flip(g)}>
          <span className="boost-group-name">
            {value.includes(g) ? <Check /> : <Minus />} {t(`boost.group.${g}`)}
          </span>
          <span className="boost-group-hint">{t(`boost.groupHint.${g}`)}</span>
        </button>
      ))}
    </div>
  )
}

/** Installs Boost into a new instance in the background; the task shows its progress. */
export async function boostNewInstance(inst: Instance, groups: BoostGroup[], toast: (m: string, kind?: 'error' | 'info' | 'success') => void) {
  if (!groups.length || !boostFits(inst.loader)) return
  toast(t('boost.started', { name: inst.name }), 'info')
  try {
    const r = await api.content.boostInstall(inst.id, groups)
    if (r.installed.length) toast(t('boost.added', { count: r.installed.length, name: inst.name }), 'success')
    if (r.failed.length) toast(t('boost.someFailed', { count: r.failed.length, names: r.failed.map((f) => f.id).join(', ') }), 'error')
  } catch (e) {
    toast(t('boost.failed', { error: (e as Error).message }), 'error')
  }
}

export function ResinBoostDialog({ inst, onClose, onChanged }: { inst: Instance; onClose: () => void; onChanged: () => void }) {
  const { toast } = useStore()
  const [groups, setGroups] = useState<BoostGroup[]>(['speed', 'looks'])
  const [plan, setPlan] = useState<BoostPlan>()
  const [busy, setBusy] = useState<'add' | 'remove'>()
  // Removing asks once: the first click shows what goes, the second removes.
  const [sure, setSure] = useState(false)

  useEffect(() => {
    let live = true
    setPlan(undefined)
    if (!groups.length) return
    api.content
      .boostPlan(inst.id, groups)
      .then((p) => live && setPlan(p))
      .catch((e) => live && toast((e as Error).message, 'error'))
    return () => {
      live = false
    }
  }, [inst.id, groups, toast])

  const add = async () => {
    if (!plan?.add.length) return
    setBusy('add')
    try {
      const r = await api.content.boostInstall(inst.id, groups)
      toast(t('boost.added', { count: r.installed.length, name: inst.name }), 'success')
      for (const f of r.failed.slice(0, 3)) toast(`${plan.add.find((a) => a.id === f.id)?.title ?? f.id}: ${engineError(f.error).message}`, 'error')
      onChanged()
      onClose()
    } catch (e) {
      toast(t('boost.failed', { error: (e as Error).message }), 'error')
    } finally {
      setBusy(undefined)
    }
  }

  const remove = async () => {
    if (!plan?.installed.length) return
    if (!sure) {
      setSure(true)
      return
    }
    setBusy('remove')
    try {
      const n = await api.content.boostRemove(inst.id)
      toast(t('boost.removed', { count: n }), 'success')
      onChanged()
      onClose()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(undefined)
    }
  }

  const reason = (r: BoostPlan['skip'][number]) => t(`boost.reason.${r.reason}`, { with: r.with ?? '' })

  return (
    <Modal
      title={t('boost.name')}
      subtitle={t('boost.intro')}
      onClose={onClose}
      footer={
        <>
          {!!plan?.installed.length && (
            <button className="btn danger" disabled={!!busy} onClick={() => void remove()} style={{ marginRight: 'auto' }}>
              {busy === 'remove' ? <Loader2 className="spin" /> : <Trash2 />} {t('boost.removeButton')}
            </button>
          )}
          <button className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={!!busy || !plan?.add.length} onClick={() => void add()}>
            {busy === 'add' ? <Loader2 className="spin" /> : <Rocket />} {plan ? t('boost.addButton', { count: plan.add.length }) : t('boost.name')}
          </button>
        </>
      }
    >
      <BoostGroupPicker value={groups} onChange={setGroups} />
      {!groups.length ? (
        <p className="hint">{t('boost.pickGroup')}</p>
      ) : !plan ? (
        <p className="hint boost-checking">
          <Loader2 className="spin" /> {t('boost.checking')}
        </p>
      ) : (
        <div className="boost-plan">
          {!!plan.installed.length && (
            <p className={sure ? 'callout danger' : 'hint'}>{t(sure ? 'boost.removeConfirm' : 'boost.installedNote', { count: plan.installed.length })}</p>
          )}
          {plan.add.length ? (
            <section>
              <h4>{t('boost.willAdd', { count: plan.add.length })}</h4>
              <ul className="boost-list">
                {plan.add.map((a) => (
                  <li key={a.id}>
                    <Check className="boost-ok" /> <span>{a.title}</span> <span className="boost-tag">{t(`boost.group.${a.group}`)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <p className="hint">{t('boost.nothing')}</p>
          )}
          {!!plan.skip.length && (
            <section>
              <h4>{t('boost.willSkip', { count: plan.skip.length })}</h4>
              <ul className="boost-list skipped">
                {plan.skip.map((s) => (
                  <li key={s.id}>
                    <Minus /> <span>{s.title}</span> <span className="boost-why">{reason(s)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Modal>
  )
}
