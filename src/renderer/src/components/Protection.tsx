// Settings → Safety Mode: the sandbox (src-tauri/src/game/sandbox) — on or off for every instance, this PC's own
// address for sandboxed games, folders they may use, the sign-in stand-in — and the mod scanner
// (src-tauri/src/content/scan.rs): automatic or on demand, every instance's mods and this PC, and the quarantine,
// where flagged files wait to be put back or deleted.
import { useEffect, useState } from 'react'
import { FolderOpen, FolderPlus, Loader2, RotateCcw, ShieldCheck, Trash2 } from 'lucide-react'
import type { Quarantined, SafetyStatus, ScanAll } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { engineError, t } from '../i18n'
import { timeAgo } from '../util'
import { decided, reasonText, showThreats } from './ThreatDialog'
import { Switch } from './ui'

export function ProtectionSection() {
  const { toast, settings, updateSettings } = useStore()
  const [status, setStatus] = useState<SafetyStatus>()
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    void api.safety.status().then(setStatus, () => undefined)
  }, [])
  const allowLoopback = async () => {
    setAsking(true)
    try {
      setStatus(await api.safety.allowLoopback())
    } catch (e) {
      toast(engineError(e).message, 'error')
      void api.safety.status().then(setStatus, () => undefined)
    } finally {
      setAsking(false)
    }
  }
  const addFolder = async () => {
    try {
      const list = await api.safety.addFolder()
      if (list) await updateSettings({ safetyFolders: list })
    } catch (e) {
      toast(engineError(e).message, 'error')
    }
  }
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
      <h3>{t('safety.nav')}</h3>
      <p>{t('safety.lead')}</p>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>
              {t('safety.sandbox')} <span className="chip">{t('safety.experimental')}</span>
              {status && !status.supported && <span className="chip">{t('safety.windowsOnly')}</span>}
            </b>
            <span>{t('safety.sandboxHint')}</span>
          </div>
          <Switch
            on={!!settings?.safetySandbox}
            disabled={status ? !status.supported : false}
            onChange={(v) => void updateSettings({ safetySandbox: v })}
            label={t('safety.sandbox')}
          />
        </div>
        {status?.supported && (
          <div className="setting">
            <div className="text">
              <b>{t('safety.loopback')}</b>
              <span>{status.loopbackDeclined && !status.loopback ? t('safety.loopbackDeclined') : t('safety.loopbackHint')}</span>
            </div>
            {status.loopback ? (
              <span className="chip success">{t('safety.loopbackOn')}</span>
            ) : (
              <button className="btn sm" disabled={asking} onClick={() => void allowLoopback()}>
                {asking ? <Loader2 className="spin" /> : <ShieldCheck />} {status.loopbackDeclined ? t('safety.loopbackRetry') : t('safety.loopbackAllow')}
              </button>
            )}
          </div>
        )}
        {status?.supported && (
          <div className="setting">
            <div className="text">
              <b>
                {t('safety.hideToken')} <span className="chip">{t('updates.channel.beta')}</span>
              </b>
              <span>{t('safety.hideTokenHint')}</span>
            </div>
            <Switch
              on={!!settings?.safetyHideToken}
              disabled={!settings?.safetySandbox}
              onChange={(v) => void updateSettings({ safetyHideToken: v })}
              label={t('safety.hideToken')}
            />
          </div>
        )}
        <div className="setting">
          <div className="text">
            <b>{t('safety.folders')}</b>
            <span>{t('safety.foldersHint')}</span>
            {!!settings?.safetyFolders?.length && (
              <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
                {settings.safetyFolders.map((d) => (
                  <span key={d} className="chip" title={d}>
                    <span className="ellipsis mono" style={{ maxWidth: 260 }}>
                      {d}
                    </span>
                    <button
                      className="x"
                      title={t('safety.removeFolder', { folder: d })}
                      aria-label={t('safety.removeFolder', { folder: d })}
                      onClick={() => void updateSettings({ safetyFolders: settings.safetyFolders.filter((w) => w !== d) })}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
          <button className="btn sm" onClick={() => void addFolder()}>
            <FolderPlus /> {t('safety.addFolder')}
          </button>
        </div>
      </div>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('safety.autoScan')}</b>
            <span>{t('safety.autoScanHint')}</span>
          </div>
          <Switch on={settings?.safetyAutoScan ?? true} onChange={(v) => void updateSettings({ safetyAutoScan: v })} label={t('safety.autoScan')} />
        </div>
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
