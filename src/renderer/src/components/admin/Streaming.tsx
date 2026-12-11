// Admin → Streaming: YouTube's shared chat quota on the relay (relay stream.rs), as on the dashboard's Streaming page:
// the quota used today, the connected streamers with their checks today, and the per-account budget.
import { useEffect, useState } from 'react'
import { Save } from 'lucide-react'
import { t } from '../../i18n'
import { ago, Loading, shortId, Stat, useAct, useAdmin } from './common'

interface StreamAdminSettings {
  perUserPolls: number
  minIntervalSecs: number
  dailyQuota: number
  unitsPerPoll: number
  unitsPerLookup: number
}
interface Streamer {
  uuid: string
  name: string
  channel: string
  connectedAt?: number | null
  polls: number
  lookups: number
  units: number
  lastAt?: number | null
}
interface StreamAdminData {
  configured: boolean
  settings: StreamAdminSettings
  day: string
  used: number
  quota: number
  streamers: Streamer[]
}

export function StreamingAdmin() {
  const { data, error, reload } = useAdmin<StreamAdminData>('/api/stream-admin', 30_000)
  const act = useAct(reload)
  const [s, setS] = useState<StreamAdminSettings>()
  useEffect(() => {
    if (data && !s) setS(data.settings)
  }, [data])
  if (!data || !s) return <Loading error={error} />
  const ok = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max
  const valid = ok(s.perUserPolls, 1, 100_000) && ok(s.minIntervalSecs, 1, 600) && ok(s.dailyQuota, 1, 100_000_000)
  const changed = s.perUserPolls !== data.settings.perUserPolls || s.minIntervalSecs !== data.settings.minIntervalSecs || s.dailyQuota !== data.settings.dailyQuota
  const active = data.streamers.filter((x) => x.polls + x.lookups > 0).length
  const tone = data.used >= data.quota ? 'bad' : data.used >= data.quota * 0.8 ? 'warn' : 'ok'
  const num = (key: keyof StreamAdminSettings, min: number, max: number) => (
    <input className="input" type="number" min={min} max={max} style={{ width: 120 }} value={s[key]} onChange={(e) => setS({ ...s, [key]: Number(e.target.value) })} />
  )

  return (
    <>
      <p className="hint">{t('servers.admin.stream.lead')}</p>
      {!data.configured && <p className="hint bad">{t('servers.admin.stream.notSetUp')}</p>}
      <div className="stats admin-stats">
        <Stat label={t('servers.admin.stream.used')} value={t('servers.admin.stream.usedValue', { used: data.used, quota: data.quota })} tone={tone} />
        <Stat label={t('servers.admin.stream.connected')} value={data.streamers.length} />
        <Stat label={t('servers.admin.stream.active')} value={active} />
      </div>

      <div className="settings-section">
        <div className="card">
          <div className="setting">
            <div className="text">
              <b>{t('servers.admin.stream.perUser')}</b>
              <span>{t('servers.admin.stream.perUserHint')}</span>
            </div>
            {num('perUserPolls', 1, 100_000)}
          </div>
          <div className="setting">
            <div className="text">
              <b>{t('servers.admin.stream.minInterval')}</b>
            </div>
            {num('minIntervalSecs', 1, 600)}
          </div>
          <div className="setting">
            <div className="text">
              <b>{t('servers.admin.stream.dailyQuota')}</b>
            </div>
            {num('dailyQuota', 1, 100_000_000)}
          </div>
          <div className="setting">
            <div className="text" />
            <button
              className="btn sm primary"
              disabled={!changed || !valid}
              onClick={() => void act('/api/stream-admin/settings', { perUserPolls: s.perUserPolls, minIntervalSecs: s.minIntervalSecs, dailyQuota: s.dailyQuota }, 'servers.admin.stream.saved')}
            >
              <Save /> {t('common.save')}
            </button>
          </div>
        </div>
      </div>

      {data.streamers.length === 0 ? (
        <p className="hint">{t('servers.admin.stream.empty')}</p>
      ) : (
        <div className="list">
          {data.streamers.map((x) => (
            <div className="list-row" key={x.uuid}>
              <div className="grow">
                <div className="title">
                  {x.channel || x.name || shortId(x.uuid)} <span className="hint">{x.name}</span>
                </div>
                <div className="file">
                  {t('servers.admin.stream.col.polls')}: {x.polls} / {data.settings.perUserPolls} · {t('servers.admin.stream.col.units')}: {x.units} ·{' '}
                  {t('servers.admin.stream.col.last')}: {ago(x.lastAt)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
