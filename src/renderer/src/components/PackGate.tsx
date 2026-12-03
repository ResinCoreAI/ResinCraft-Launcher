import { useEffect, useState } from 'react'
import { Download, Loader2, Package, Play } from 'lucide-react'
import { api } from '../api'
import { engineError, t } from '../i18n'
import { useStore } from '../store'
import { Modal } from './ui'

/**
 * "Players must use my pack": a join into a server whose owner turned it on stopped (engine packgate.rs,
 * `packGate.needsPack`) because it wasn't with the server's own pack. This dialog says why in one line and offers the
 * pack: Install & join, or Join with it when it's installed already (the engine updates it to the owner's newest
 * version as it starts). Opened from the store's `start`, mounted once in App.
 */

type Ask = { why: string; params: Record<string, unknown>; resolve: (instanceId: string | undefined) => void }
let host: ((ask: Ask) => void) | null = null

/** Shows the dialog for a refused join; resolves with the pack's instance to join with, or nothing (Cancel). */
export function askPackGate(why: string, params: Record<string, unknown>): Promise<string | undefined> {
  return new Promise((resolve) => (host ? host({ why, params, resolve }) : resolve(undefined)))
}

export function PackGateHost() {
  const [ask, setAsk] = useState<Ask>()
  useEffect(() => {
    host = (a) => setAsk(a)
    return () => {
      host = null
    }
  }, [])
  if (!ask) return null
  const finish = (instanceId?: string) => {
    ask.resolve(instanceId)
    setAsk(undefined)
  }
  return <PackGateDialog ask={ask} onDone={finish} />
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')

function PackGateDialog({ ask, onDone }: { ask: Ask; onDone: (instanceId?: string) => void }) {
  const { instances } = useStore()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const p = ask.params
  const server = str(p.server)
  const pack = str(p.pack)
  const installed = instances.find((i) => i.id === str(p.instance))
  const go = async () => {
    // Installed: the engine brings it to the owner's newest version as it starts, so join with it straight away.
    if (installed) return onDone(installed.id)
    setBusy(true)
    setError(undefined)
    try {
      const id = await api.server.installListingPack({ id: str(p.listing), url: str(p.url), sha256: str(p.sha256), format: typeof p.format === 'number' ? p.format : 0 })
      onDone(id)
    } catch (e) {
      setError(engineError(e).message)
      setBusy(false)
    }
  }
  return (
    <Modal
      title={t('servers.packGate.title', { server })}
      onClose={() => !busy && onDone(undefined)}
      footer={
        <>
          <button className="btn" disabled={busy} onClick={() => onDone(undefined)}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={busy} onClick={() => void go()}>
            {busy ? <Loader2 className="spin" /> : installed ? <Play /> : <Download />}{' '}
            {installed ? t('servers.packGate.joinWith', { name: installed.name }) : t('servers.packGate.install')}
          </button>
        </>
      }
    >
      <p>{ask.why}</p>
      <div className="setting">
        <Package />
        <div className="text">
          <b>
            {pack}
            {str(p.version) ? ` ${str(p.version)}` : ''}
          </b>
          <span>{t(installed ? 'servers.packGate.installedHint' : 'servers.packGate.installHint')}</span>
        </div>
      </div>
      {busy && <p className="hint">{t('servers.packGate.installing', { name: pack })}</p>}
      {error && <p className="hint bad">{error}</p>}
    </Modal>
  )
}
