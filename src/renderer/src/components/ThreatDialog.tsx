// The window the mod scanner (src-tauri/src/content/scan.rs) opens: what it found in an instance's mods (after an
// install, at a launch it stopped, or from Settings → Protection) or fractureiser's files on this PC. The player moves
// the files to quarantine (they can be put back from Settings) or keeps them. A launch the scan stopped starts again
// once they've decided. While the launcher isn't in front, a Windows notification points here.
import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, FileWarning, Loader2, Play, ShieldAlert, ShieldX } from 'lucide-react'
import type { Threat, ThreatReport } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t, type Key } from '../i18n'
import { Modal } from './ui'

/** Opens the dialog from the page (Settings → Protection's scan); the engine's reports arrive as resin:threats. */
const shown = new Set<(r: ThreatReport) => void>()
/** Settings → Protection's quarantine list, told when this window moved or kept files. */
export const decided = new Set<() => void>()
export function showThreats(r: ThreatReport) {
  shown.forEach((f) => f(r))
}

export function reasonText(r: string): string {
  return t(`scan.reason.${r}` as Key)
}

function title(r: ThreatReport): string {
  if (r.when === 'pc') return t('scan.titlePc')
  return r.threats.some((x) => x.level === 'malware') ? t('scan.titleMalware', { name: r.instanceName }) : t('scan.titleSuspicious', { name: r.instanceName })
}

function lead(r: ThreatReport): string {
  switch (r.when) {
    case 'pc':
      return t('scan.leadPc')
    case 'launch':
      return r.threats.some((x) => x.level === 'malware') ? t('scan.leadLaunch', { name: r.instanceName }) : t('scan.leadLaunchSuspicious')
    case 'install':
      return t('scan.leadInstall')
    default:
      return t('scan.leadScan')
  }
}

/** Safety Mode's "Show what it does": the methods the class reader flagged, with the text they hide and their
 *  instructions (content/classread.rs). */
function Evidence({ x }: { x: Threat }) {
  const [open, setOpen] = useState(false)
  if (!x.evidence?.length) return null
  return (
    <div className="threat-evidence">
      <button className="btn ghost sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {open ? <ChevronDown /> : <ChevronRight />} {open ? t('safety.evidence.hide') : t('safety.evidence.show')}
      </button>
      {open &&
        x.evidence.map((e, i) => (
          <div className="threat-evidence-item" key={i}>
            <p>
              <b>{reasonText(e.reason)}</b>
              <br />
              <span className="mono">{t('safety.evidence.in', { place: `${e.class}.${e.method}` })}</span>
            </p>
            {e.strings.length > 0 && (
              <>
                <span className="muted">{t('safety.evidence.strings')}</span>
                <ul className="mono">
                  {e.strings.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </>
            )}
            {e.calls.length > 0 && (
              <>
                <span className="muted">{t('safety.evidence.calls')}</span>
                <ul className="mono">
                  {e.calls.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </>
            )}
            {e.code.length > 0 && (
              <details>
                <summary>{t('safety.evidence.code')}</summary>
                <pre className="mono">{e.code.join('\n')}</pre>
              </details>
            )}
          </div>
        ))}
    </div>
  )
}

function Row({ x }: { x: Threat }) {
  const malware = x.level === 'malware'
  const parts = x.file.split(/[\\/]/)
  const name = parts.pop()
  return (
    <li className={malware ? 'malware' : ''}>
      {malware ? <ShieldX className="icon" aria-hidden /> : <FileWarning className="icon" aria-hidden />}
      <div className="grow">
        <div className="threat-name">
          <b className="ellipsis" title={x.file}>
            {name}
          </b>
          <span className={malware ? 'chip danger' : 'chip warn'}>{malware ? t('scan.level.malware') : t('scan.level.suspicious')}</span>
        </div>
        {parts.length > 0 && <span className="threat-path ellipsis">{parts.join('/')}/</span>}
        <ul className="threat-reasons">
          {x.reasons.map((r) => (
            <li key={r}>{reasonText(r)}</li>
          ))}
        </ul>
        {x.inside && <p className="hint">{t('scan.inside', { file: x.inside })}</p>}
        <Evidence x={x} />
      </div>
    </li>
  )
}

export default function ThreatDialog() {
  const { toast, play } = useStore()
  const [queue, setQueue] = useState<ThreatReport[]>([])
  const [busy, setBusy] = useState<'quarantine' | 'keep'>()

  useEffect(() => {
    const add = (r: ThreatReport) =>
      // A newer report for the same instance replaces the one waiting.
      setQueue((q) => [...q.filter((o) => o.instanceId !== r.instanceId), r])
    const fromEngine = (r: ThreatReport) => {
      add(r)
      if (!document.hasFocus()) void api.content.threatNotify(title(r), t('scan.notifyBody', { count: r.threats.length })).catch(() => {})
    }
    shown.add(add)
    const off = api.on.threats(fromEngine)
    return () => {
      shown.delete(add)
      off()
    }
  }, [])

  const r = queue[0]
  if (!r) return null
  const close = () => setQueue((q) => q.slice(1))
  const files = r.threats.map((x) => x.file)
  const relaunch = r.when === 'launch' && r.instanceId
  const decide = async (how: 'quarantine' | 'keep') => {
    setBusy(how)
    try {
      if (how === 'quarantine') await api.content.quarantine(r.instanceId, files)
      else await api.content.allowFiles(r.instanceId, files)
      toast(how === 'quarantine' ? t('scan.quarantined', { count: files.length }) : t('scan.kept', { count: files.length }), 'success')
      close()
      decided.forEach((f) => f())
      if (relaunch) void play(r.instanceId)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(undefined)
    }
  }
  const malware = r.threats.some((x) => x.level === 'malware')

  return (
    <Modal
      title={title(r)}
      subtitle={lead(r)}
      onClose={close}
      wide
      footer={
        <>
          <button className="btn ghost" disabled={busy !== undefined} onClick={() => void decide('keep')} title={t('scan.keepHint')}>
            {busy === 'keep' ? <Loader2 className="spin" /> : relaunch ? <Play /> : null} {relaunch ? t('scan.keepAndPlay') : t('scan.keep')}
          </button>
          <span className="grow" />
          <button className="btn" onClick={close}>
            {t('common.close')}
          </button>
          <button className="btn danger solid" disabled={busy !== undefined} onClick={() => void decide('quarantine')}>
            {busy === 'quarantine' ? <Loader2 className="spin" /> : <ShieldAlert />} {relaunch ? t('scan.quarantineAndPlay') : t('scan.quarantine')}
          </button>
        </>
      }
    >
      <ul className="crash-list threat-list">
        {r.threats.map((x) => (
          <Row key={x.file} x={x} />
        ))}
      </ul>
      {(r.when === 'pc' || (malware && r.threats.some((x) => x.reasons.some((k) => k === 'stealer' || k === 'tokenGrab' || k === 'knownMalware')))) && (
        <p className="threat-advice">{r.when === 'pc' ? t('scan.advicePc') : t('scan.advice')}</p>
      )}
      <p className="hint">{t('scan.quarantineHintDialog')}</p>
    </Modal>
  )
}
