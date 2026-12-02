// Settings → Protection: the mod scanner (src-tauri/src/content/scan.rs) on demand — every instance's mods and this
// PC — and the quarantine, where flagged files wait to be put back or deleted. Installs and launches are scanned on
// their own; this is for a full check and for undoing a decision.
import { useEffect, useState } from 'react'
import { FolderOpen, Loader2, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react'
import type { Quarantined, ScanAll } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t } from '../i18n'
import { timeAgo } from '../util'
import { decided, reasonText, showThreats } from './ThreatDialog'

export function ProtectionSection() {
  const { toast } = useStore()
  const [scanning, setScanning] = useState(false)
  const [last, setLast] = useState<ScanAll>()
  const [jail, setJail] = useState<Quarantined[]>([])
  const refresh = () =>
    void api.content
      .quarantined()
      .then(setJail)
      .catch(() => {})
  useEffect(() => {
    refresh()
    // Files decided on in the threat window: the list changed, and the last scan's count is out of date.
    const changed = () => (refresh(), setLast(undefined))
    decided.add(changed)
    return () => void decided.delete(changed)
  }, [])

  const scan = async () => {
    setScanning(true)
    try {
      const r = await api.content.scanAll()
      setLast(r)
      if (r.pc.length) showThreats({ instanceId: '', instanceName: '', when: 'pc', threats: r.pc })
      r.reports.forEach(showThreats)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setScanning(false)
    }
  }
  const act = async (f: () => Promise<void>) => {
    try {
      await f()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
    refresh()
  }
  const found = last ? last.reports.reduce((n, r) => n + r.threats.length, 0) + last.pc.length : 0

  return (
    <section className="settings-section" id="protection">
      <h3>{t('scan.nav')}</h3>
      <p>{t('scan.settingsLead')}</p>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('scan.scanAll')}</b>
            <span>
              {last
                ? found
                  ? t('scan.resultFound', { count: found })
                  : t('scan.resultClean', { files: last.files, instances: last.instances })
                : t('scan.scanAllHint')}
            </span>
          </div>
          <button className="btn sm" disabled={scanning} onClick={() => void scan()}>
            {scanning ? <Loader2 className="spin" /> : <ShieldCheck />} {scanning ? t('scan.scanning') : t('scan.scanNow')}
          </button>
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('scan.quarantineTitle')}</b>
            <span>{jail.length ? t('scan.quarantineCount', { count: jail.length }) : t('scan.quarantineEmpty')}</span>
          </div>
          <button className="btn sm ghost" onClick={() => void act(() => api.content.openQuarantine())}>
            <FolderOpen /> {t('scan.openFolder')}
          </button>
        </div>
        {jail.map((q) => (
          <div className="setting quarantine-row" key={q.id}>
            <div className="text">
              <b className="ellipsis" title={q.file}>
                {q.file.split(/[\\/]/).pop()}
              </b>
              <span>{[q.instanceName || t('scan.thisPc'), q.reasons.map(reasonText).join(' · '), timeAgo(q.at, true)].filter(Boolean).join(' — ')}</span>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm ghost" title={t('scan.restoreHint')} onClick={() => void act(() => api.content.restoreQuarantined(q.id))}>
                <RotateCcw /> {t('scan.restore')}
              </button>
              <button className="btn sm ghost danger" title={t('scan.deleteHint')} onClick={() => void act(() => api.content.deleteQuarantined(q.id))}>
                <Trash2 /> {t('common.delete')}
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
