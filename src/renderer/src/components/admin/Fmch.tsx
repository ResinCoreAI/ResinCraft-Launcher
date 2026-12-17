// Admin → FreeMcHosting: players' FMCH links on the relay (relay fmch.rs), as on the dashboard's FreeMcHosting page:
// whether it's set up (never a secret), FMCH's partner API and which of its features work, the consoles the relay
// holds open and its file limits, linked accounts, calls to FMCH today, recent errors, Unlink, and the key names of
// FMCH's latest answers.
import { useState } from 'react'
import { Unlink } from 'lucide-react'
import { t, type Key } from '../../i18n'
import { ConfirmModal, useCopy } from '../ui'
import { ago, Loading, shortId, Stat, useAct, useAdmin, when } from './common'
import { FmchPartner } from './FmchPartner'

interface FmchLinkRow {
  uuid: string
  name: string
  fmchId: string
  fmchName: string
  linkedAt: number
  lastUsed?: number | null
}
interface FmchErrorRow {
  at: number
  uuid: string
  name: string
  what: string
}
interface FmchShapeRow {
  call: string
  at: number
  status: number
  /** Key names only, never values. */
  shape: string
}
interface FmchForwardRow {
  name: string
  address: string
  uuid: string
  playerName: string
  server: string
  target: string
  at: number
  /** Who may wake the server by joining while it's asleep (relay 2.1.5; older relays leave it out). */
  wake?: 'off' | 'friends' | 'anyone'
  /** Its latest wakes, newest first. */
  wakes?: { who: string; uuid?: string; at: number; result: 'started' | 'notAllowed' | 'noCredits' | 'failed' }[]
}
interface FmchAdminData {
  configured: boolean
  /** FMCH's partner API base the relay uses; apiBaseFixed: relay.toml's api_base ended in /api and got /partner/v1. */
  apiBase?: string
  apiBaseFixed?: boolean
  /** Which of FMCH's features work (fmch_api.rs HAS_* on the relay). */
  features?: Record<string, boolean>
  shapes?: FmchShapeRow[]
  partnerReady: boolean
  /** relay.toml [fmch] keys still empty (names only). */
  missing: string[]
  apiHost: string
  redirectUrl: string
  linked: number
  day: string
  callsToday: number
  errors: FmchErrorRow[]
  accounts: FmchLinkRow[]
  /** Relay names pointed at players' FMCH servers (older relays: missing). */
  forwards?: FmchForwardRow[]
  /** FMCH console sockets the relay holds open for players' consoles (older relays: missing). */
  consoles?: { open: number; max: number; perPlayer: number; idleSecs: number }
  /** What the relay passes through for files (older relays: missing). */
  limits?: { uploadMb: number; downloadMb: number; textKb: number }
}

export function FmchAdmin() {
  const { data, error, reload } = useAdmin<FmchAdminData>('/api/fmch-admin', 30_000)
  const act = useAct(reload)
  const copy = useCopy()
  const [unlinking, setUnlinking] = useState<FmchLinkRow>()
  const [takingOff, setTakingOff] = useState<FmchForwardRow>()
  if (!data) return <Loading error={error} />
  const linkKeys = data.missing.filter((k) => k !== 'api_key' && k !== 'partner_id')

  return (
    <>
      <p className="hint">{t('servers.admin.fmch.lead')}</p>
      {!data.configured && <p className="hint bad">{t('servers.admin.fmch.notSetUp', { keys: linkKeys.join(', ') || '[fmch]' })}</p>}
      {data.apiBase && <p className="hint">{t('servers.admin.fmch.api', { url: data.apiBase })}</p>}
      {data.apiBaseFixed && data.apiBase && <p className="hint bad">{t('servers.admin.fmch.apiFixed', { url: data.apiBase })}</p>}
      {data.features?.createAccount && !data.partnerReady && <p className="hint">{t('servers.admin.fmch.noPartner')}</p>}
      <p className="hint">{t('servers.admin.fmch.callback', { url: data.redirectUrl })}</p>
      <div className="stats admin-stats">
        <Stat label={t('servers.admin.fmch.linked')} value={data.linked} />
        <Stat label={t('servers.admin.fmch.calls')} value={data.callsToday} />
        <Stat label={t('servers.admin.fmch.errors')} value={data.errors.length} tone={data.errors.length ? 'warn' : 'ok'} />
        {data.consoles && <Stat label={t('servers.admin.fmch.consoles')} value={`${data.consoles.open} / ${data.consoles.max}`} tone={data.consoles.open >= data.consoles.max ? 'warn' : 'ok'} />}
      </div>
      {data.consoles && (
        <p className="hint">
          {t('servers.admin.fmch.consolesLine', { open: String(data.consoles.open), max: String(data.consoles.max), perPlayer: String(data.consoles.perPlayer), idle: String(data.consoles.idleSecs) })}
        </p>
      )}
      {data.limits && (
        <p className="hint">
          {t('servers.admin.fmch.limitsLine', { upload: String(data.limits.uploadMb), download: String(data.limits.downloadMb), text: String(data.limits.textKb) })}
        </p>
      )}

      <FmchPartner />
      {data.features && (
        <div className="settings-section">
          <h3>{t('servers.admin.fmch.features')}</h3>
          <div className="list">
            {Object.entries(data.features).map(([k, on]) => {
              const key = `servers.admin.fmch.feature.${k}` as Key
              return (
                <div className="list-row" key={k}>
                  <div className="grow">
                    <div className="title">{t(key) === key ? k : t(key)}</div>
                  </div>
                  <span className={`chip compact ${on ? 'success' : ''}`}>{t(on ? 'servers.admin.fmch.on' : 'servers.admin.fmch.off')}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className="settings-section">
        <h3>{t('servers.admin.fmch.players')}</h3>
        {data.accounts.length === 0 ? (
          <p className="hint">{t('servers.admin.fmch.empty')}</p>
        ) : (
          <div className="list">
            {data.accounts.map((a) => (
              <div className="list-row" key={a.uuid}>
                <div className="grow">
                  <div className="title">
                    {a.name || shortId(a.uuid)} <span className="hint">{a.fmchName || a.fmchId}</span>
                  </div>
                  <div className="file">
                    <button className="text-btn mono" title={a.uuid} onClick={() => void copy(a.uuid)}>
                      {shortId(a.uuid)}
                    </button>{' '}
                    · {t('servers.admin.fmch.col.fmch')}: <span className="mono">{a.fmchId}</span> · <span title={when(a.linkedAt)}>{t('servers.admin.fmch.col.linked')}: {ago(a.linkedAt)}</span> ·{' '}
                    {t('servers.admin.fmch.col.last')}: {ago(a.lastUsed)}
                  </div>
                </div>
                <button className="btn sm ghost danger" onClick={() => setUnlinking(a)}>
                  <Unlink /> {t('servers.admin.fmch.unlink')}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {data.forwards && (
        <div className="settings-section">
          <h3>{t('servers.admin.fmch.forwards')}</h3>
          <p className="hint">{t('servers.admin.fmch.forwardsLead')}</p>
          {data.forwards.length === 0 ? (
            <p className="hint">{t('servers.admin.fmch.noForwards')}</p>
          ) : (
            <div className="list">
              {data.forwards.map((f) => (
                <div className="list-row" key={f.name}>
                  <div className="grow">
                    <div className="title">
                      <span className="mono">{f.address}</span> <span className="hint">{f.playerName || shortId(f.uuid)}</span>
                    </div>
                    <div className="file">
                      <span className="mono">
                        {f.server} → {f.target}
                      </span>{' '}
                      · <span title={when(f.at)}>{ago(f.at)}</span>
                    </div>
                    {f.wake && (
                      <div className="file">
                        {t('servers.admin.fmch.wake', { who: t(`together.wake.${f.wake}` as Key) })} ·{' '}
                        {f.wakes?.length
                          ? f.wakes.slice(0, 5).map((w, i) => (
                              <span key={i} title={when(w.at) + (w.uuid ? ` · ${w.uuid}` : '')}>
                                {i > 0 && ', '}
                                {t(`servers.admin.fmch.wake.${w.result}` as Key, { who: w.who, ago: ago(w.at) })}
                              </span>
                            ))
                          : t('servers.admin.fmch.noWakes')}
                      </div>
                    )}
                  </div>
                  <button className="btn sm ghost danger" onClick={() => setTakingOff(f)}>
                    <Unlink /> {t('servers.admin.fmch.takeOff')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="settings-section">
        <h3>{t('servers.admin.fmch.errors')}</h3>
        {data.errors.length === 0 ? (
          <p className="hint">{t('servers.admin.fmch.noErrors')}</p>
        ) : (
          <div className="list">
            {data.errors.map((e, i) => (
              <div className="list-row" key={`${e.at}-${i}`}>
                <div className="grow">
                  <div className="title">
                    {e.name || '—'} <span className="hint" title={when(e.at)}>{ago(e.at)}</span>
                  </div>
                  <div className="file">{e.what}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {data.shapes && (
        <div className="settings-section">
          <h3>{t('servers.admin.fmch.shapes')}</h3>
          <p className="hint">{t('servers.admin.fmch.shapesLead')}</p>
          {data.shapes.length === 0 ? (
            <p className="hint">{t('servers.admin.fmch.noShapes')}</p>
          ) : (
            <div className="list">
              {data.shapes.map((x) => (
                <div className="list-row" key={x.call}>
                  <div className="grow">
                    <div className="title">
                      <span className="mono">{x.call}</span>{' '}
                      <span className="hint" title={when(x.at)}>
                        {x.status} · {ago(x.at)}
                      </span>
                    </div>
                    <div className="file mono" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', userSelect: 'text' }}>{x.shape}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {takingOff && (
        <ConfirmModal
          title={t('servers.admin.fmch.takeOffTitle', { address: takingOff.address })}
          body={t('servers.admin.fmch.takeOffBody', { address: takingOff.address, name: takingOff.playerName || shortId(takingOff.uuid) })}
          confirm={t('servers.admin.fmch.takeOff')}
          onClose={() => setTakingOff(undefined)}
          onConfirm={async () => void (await act('/api/fmch-admin/forward/remove', { name: takingOff.name }, 'servers.admin.fmch.tookOff', { address: takingOff.address }))}
        />
      )}
      {unlinking && (
        <ConfirmModal
          title={t('servers.admin.fmch.unlinkTitle', { name: unlinking.name || shortId(unlinking.uuid) })}
          body={t('servers.admin.fmch.unlinkBody', { account: unlinking.fmchName || unlinking.fmchId })}
          confirm={t('servers.admin.fmch.unlink')}
          onClose={() => setUnlinking(undefined)}
          onConfirm={async () => void (await act('/api/fmch-admin/unlink', { uuid: unlinking.uuid }, 'servers.admin.fmch.unlinked', { name: unlinking.name }))}
        />
      )}
    </>
  )
}
