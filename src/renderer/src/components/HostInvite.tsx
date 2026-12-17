// After Host this instance (NewServerModal, from an instance): the server is made, so the next step is friends. They
// get the same mods by being sent the instance in chat (it lands in their library), then join the server's address:
// on FreeMcHosting its ResinCraft address (picked on the server's page, which also wakes it on join), on this PC the
// address the server's page shows once it runs.
import { useSyncExternalStore } from 'react'
import { Cloud, Monitor, Send, Server } from 'lucide-react'
import { Modal } from './ui'
import { sendToChat } from './chat/SendToChat'
import { t } from '../i18n'
import { useStore } from '../store'

export interface HostInviteInfo {
  /** The server's id in the list: `fmch:<id>` for FreeMcHosting. */
  serverId: string
  name: string
  instanceId: string
  place: 'pc' | 'fmch'
  /** Client-only mods left out of the server, by name. */
  dropped: string[]
}

// Kept outside the Servers page, which is made again on every route change (and the upload to FreeMcHosting may
// finish anywhere in the launcher).
let shown: HostInviteInfo | undefined
const listeners = new Set<() => void>()

/** Opens the invite step (HostInviteHost in App.tsx shows it); undefined closes it. */
export function showHostInvite(info: HostInviteInfo | undefined): void {
  shown = info
  listeners.forEach((l) => l())
}

export function HostInviteHost() {
  const info = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => shown
  )
  return info ? <HostInvite info={info} onClose={() => showHostInvite(undefined)} /> : null
}

function HostInvite({ info, onClose }: { info: HostInviteInfo; onClose: () => void }) {
  const { instances, go } = useStore()
  const inst = instances.find((i) => i.id === info.instanceId)
  const open = () => {
    onClose()
    go({ page: 'servers', id: info.serverId })
  }
  return (
    <Modal
      title={t('together.host.ready', { name: info.name })}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            {t('common.done')}
          </button>
          <button className="btn primary" onClick={open}>
            <Server /> {t('together.host.openServer')}
          </button>
        </>
      }
    >
      <div className="host-invite">
        <div className="host-invite-step">
          <span className="host-invite-n">1</span>
          <div className="grow">
            <b>{t('together.host.sendTitle')}</b>
            <p className="hint">{t('together.host.sendHint')}</p>
            {inst && (
              <button className="btn" onClick={() => sendToChat({ kind: 'instance', title: inst.name, inst })}>
                <Send /> {t('together.host.send', { name: inst.name })}
              </button>
            )}
          </div>
        </div>
        <div className="host-invite-step">
          <span className="host-invite-n">2</span>
          <div className="grow">
            <b>{t('together.host.addressTitle')}</b>
            <p className="hint">
              {info.place === 'fmch' ? <Cloud size={14} /> : <Monitor size={14} />}{' '}
              {t(info.place === 'fmch' ? 'together.host.addressFmch' : 'together.host.addressPc')}
            </p>
          </div>
        </div>
        {info.dropped.length > 0 && (
          <div className="field">
            <label>{t('servers.created.dropped', { count: info.dropped.length })}</label>
            <span className="hint">{t('together.host.droppedHint')}</span>
            <div className="sv-chips">
              {info.dropped.map((d) => (
                <span key={d} className="chip">
                  {d}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
