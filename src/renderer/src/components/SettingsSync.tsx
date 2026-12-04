// Game settings shared in sharing groups, as the Modrinth App shares them (the engine side is
// src-tauri/src/player/settingsync.rs): the groups in Settings, and each instance's group on its Settings tab.
import { useEffect, useState } from 'react'
import { Plus, RefreshCw, RotateCcw, Trash2, X } from 'lucide-react'
import type { Instance, Settings, SyncGroup, SyncInfo } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'
import { timeAgo } from '../util'
import { ConfirmModal, Switch } from './ui'

/** The first sharing group, which always exists (settingsync.rs MAIN). */
export const MAIN_GROUP = 'main'

/** Every sharing group, the first one first, each with the name to show. */
export function syncGroups(s: Settings | null | undefined): SyncGroup[] {
  const list = s?.syncGroups ?? []
  const main = list.find((g) => g.id === MAIN_GROUP)
  return [{ id: MAIN_GROUP, name: main?.name || t('gameSync.group.main') }, ...list.filter((g) => g.id !== MAIN_GROUP && g.id)]
}

/** The sharing group an instance shares game settings in, or null (like settingsync.rs `group_of`). */
export function syncGroupOf(inst: Instance, s: Settings | null | undefined): string | null {
  if (inst.loader === 'horizon' || !s) return null
  const g = inst.syncGroup
  if (g === '') return null
  if (g != null) return g === MAIN_GROUP || (s.syncGroups ?? []).some((x) => x.id === g) ? g : null
  // From before groups: its own choice then, else the old switch for every instance.
  if (inst.syncSettings != null) return inst.syncSettings ? MAIN_GROUP : null
  return inst.createdAt < (s.syncLegacyUntil ?? 0) ? MAIN_GROUP : null
}

/** Settings → Sync game settings: the sharing groups, and what they share. */
export function SettingsSyncSection() {
  const { settings: s, updateSettings, instances, refreshInstances, toast } = useStore()
  const [infos, setInfos] = useState<Record<string, SyncInfo>>({})
  const [removing, setRemoving] = useState<SyncGroup>()
  const groups = syncGroups(s)
  const groupKey = groups.map((g) => g.id).join(',')

  useEffect(() => {
    for (const g of groupKey.split(',')) void api.settings.syncInfo(g).then((i) => setInfos((m) => ({ ...m, [g]: i })))
  }, [groupKey])

  if (!s) return null
  const shareable = instances.filter((i) => i.loader !== 'horizon')

  const move = async (inst: Instance, group: string) => {
    try {
      await api.instances.update(inst.id, { syncGroup: group })
      await refreshInstances()
      const name = groups.find((g) => g.id === group)?.name
      if (name) toast(t('gameSync.group.moved', { name: inst.name, group: name }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const rename = (id: string, name: string) => {
    const list = (s.syncGroups ?? []).filter((g) => g.id !== id)
    const at = (s.syncGroups ?? []).findIndex((g) => g.id === id)
    const next = [...list]
    next.splice(at < 0 ? list.length : at, 0, { id, name: name.trim() })
    void updateSettings({ syncGroups: next })
  }

  const add = () => {
    const id = Math.random().toString(36).slice(2, 10)
    void updateSettings({ syncGroups: [...(s.syncGroups ?? []), { id, name: t('gameSync.group.newName', { n: groups.length + 1 }) }] })
  }

  return (
    <section className="settings-section" id="sync">
      <h3>{t('gameSync.title')}</h3>
      <p>{t('gameSync.lead')}</p>
      <div className="sync-groups">
        {groups.map((g) => (
          <GroupCard
            key={g.id}
            group={g}
            info={infos[g.id]}
            members={shareable.filter((i) => syncGroupOf(i, s) === g.id)}
            others={shareable.filter((i) => syncGroupOf(i, s) !== g.id)}
            onRename={(name) => rename(g.id, name)}
            onMove={move}
            onRemove={g.id === MAIN_GROUP ? undefined : () => setRemoving(g)}
            onInfo={(i) => setInfos((m) => ({ ...m, [g.id]: i }))}
          />
        ))}
        <button className="btn sm sync-add" onClick={add}>
          <Plus /> {t('gameSync.group.new')}
        </button>
      </div>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('gameSync.share')}</b>
            <span>{t('gameSync.share.hint')}</span>
          </div>
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('gameSync.servers')}</b>
            <span>{t('gameSync.servers.hint')}</span>
          </div>
          <Switch on={s.syncServers} onChange={(v) => void updateSettings({ syncServers: v })} label={t('gameSync.servers')} />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('gameSync.history')}</b>
            <span>{t('gameSync.history.hint')}</span>
          </div>
          <Switch on={s.syncCommandHistory} onChange={(v) => void updateSettings({ syncCommandHistory: v })} label={t('gameSync.history')} />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('gameSync.hotbars')}</b>
            <span>{t('gameSync.hotbars.hint')}</span>
          </div>
          <Switch on={s.syncHotbars} onChange={(v) => void updateSettings({ syncHotbars: v })} label={t('gameSync.hotbars')} />
        </div>
      </div>
      {removing && (
        <ConfirmModal
          title={t('gameSync.group.remove')}
          body={t('gameSync.group.removeConfirm', { name: removing.name })}
          confirm={t('gameSync.group.remove')}
          onConfirm={async () => {
            try {
              await api.settings.syncRemoveGroup(removing.id)
              // The engine changed Settings: picked up like any settings change.
              await updateSettings({})
              toast(t('gameSync.group.removed', { name: removing.name }), 'success')
            } catch (e) {
              toast((e as Error).message, 'error')
            }
          }}
          onClose={() => setRemoving(undefined)}
        />
      )}
    </section>
  )
}

/** One sharing group: its name, its instances, and where its settings came from. */
function GroupCard({
  group,
  info,
  members,
  others,
  onRename,
  onMove,
  onRemove,
  onInfo
}: {
  group: SyncGroup
  info?: SyncInfo
  members: Instance[]
  others: Instance[]
  onRename: (name: string) => void
  onMove: (inst: Instance, group: string) => Promise<void>
  onRemove?: () => void
  onInfo: (info: SyncInfo) => void
}) {
  const { toast } = useStore()
  const [name, setName] = useState(group.name)
  const [from, setFrom] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => setName(group.name), [group.name])
  // The instance to start from: the one in the group played last.
  const played = [...members].sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0))
  const pick = played.some((i) => i.id === from) ? from : played[0]?.id || ''

  const startFrom = async () => {
    const inst = members.find((i) => i.id === pick)
    if (!inst) return
    setBusy(true)
    try {
      onInfo(await api.settings.syncFrom(inst.id, group.id))
      toast(t('gameSync.startedFrom', { name: inst.name }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const commit = () => {
    if (name.trim() && name.trim() !== group.name) onRename(name)
    else setName(group.name)
  }

  return (
    <div className="card sync-group">
      <div className="sync-group-head">
        <input
          className="input sync-group-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          aria-label={t('gameSync.group.name')}
          maxLength={40}
        />
        <span className="muted sync-group-count">{t('gameSync.group.members', { count: members.length })}</span>
        {onRemove && (
          <button className="btn ghost sm icon" onClick={onRemove} title={t('gameSync.group.remove')} aria-label={t('gameSync.group.remove')}>
            <Trash2 />
          </button>
        )}
      </div>
      <div className="sync-members">
        {members.length === 0 && <span className="muted">{t('gameSync.group.empty')}</span>}
        {members.map((i) => (
          <span key={i.id} className="chip sync-member">
            {i.name}
            <button onClick={() => void onMove(i, '')} title={t('gameSync.group.takeOut', { name: i.name })} aria-label={t('gameSync.group.takeOut', { name: i.name })}>
              <X />
            </button>
          </span>
        ))}
        {others.length > 0 && (
          <select
            className="select sm sync-add-member"
            value=""
            onChange={(e) => {
              const inst = others.find((i) => i.id === e.target.value)
              if (inst) void onMove(inst, group.id)
            }}
            aria-label={t('gameSync.group.add')}
          >
            <option value="">{t('gameSync.group.add')}</option>
            {others.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} · {i.mcVersion}
              </option>
            ))}
          </select>
        )}
      </div>
      {members.length > 0 && (
        <div className="setting">
          <div className="text">
            <b>{t('gameSync.startFrom')}</b>
            <span>
              {info && info.updated > 0
                ? t('gameSync.status', { count: info.settings, name: info.from, when: timeAgo(info.updated, true) })
                : t('gameSync.status.empty')}
            </span>
          </div>
          <div className="control" style={{ display: 'flex', gap: 8 }}>
            <select className="select" value={pick} onChange={(e) => setFrom(e.target.value)} aria-label={t('gameSync.startFrom')}>
              {played.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} · {i.mcVersion}
                </option>
              ))}
            </select>
            <button className="btn sm" onClick={() => void startFrom()} disabled={busy || !pick}>
              <RefreshCw className={busy ? 'spin' : ''} /> {t('gameSync.use')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** An instance's Settings tab: the sharing group it shares game settings in, or none. */
export function InstanceSettingsSync({ inst }: { inst: Instance }) {
  const { settings, refreshInstances, toast, go } = useStore()
  const [own, setOwn] = useState(false)
  const [busy, setBusy] = useState(false)
  const group = syncGroupOf(inst, settings)
  const groups = syncGroups(settings)

  useEffect(() => {
    void api.instances.ownSettings(inst.id).then(setOwn)
  }, [inst.id, group])

  if (inst.loader === 'horizon') return null

  const choose = async (g: string) => {
    try {
      await api.instances.update(inst.id, { syncGroup: g })
      await refreshInstances()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const restore = async () => {
    setBusy(true)
    try {
      await api.instances.restoreOwnSettings(inst.id)
      setOwn(false)
      toast(t('gameSync.instance.restored', { name: inst.name }), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="settings-section">
      <h3>{t('gameSync.instance.section')}</h3>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('gameSync.instance.share')}</b>
            <span>
              {group
                ? t('gameSync.instance.on', { group: groups.find((g) => g.id === group)?.name ?? '' })
                : t('gameSync.instance.off')}{' '}
              <button className="link" onClick={() => go({ page: 'settings', section: 'sync' })}>
                {t('gameSync.instance.openSettings')}
              </button>
            </span>
          </div>
          <div className="control">
            <select className="select" value={group ?? ''} onChange={(e) => void choose(e.target.value)} aria-label={t('gameSync.instance.share')}>
              <option value="">{t('gameSync.instance.notShared')}</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        {own && !group && (
          <div className="setting">
            <div className="text">
              <b>{t('gameSync.instance.own')}</b>
              <span>{t('gameSync.instance.own.hint')}</span>
            </div>
            <button className="btn sm" onClick={() => void restore()} disabled={busy}>
              <RotateCcw /> {t('gameSync.instance.putBack')}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
