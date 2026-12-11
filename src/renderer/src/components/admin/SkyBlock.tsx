// SkyBlock prices (relay GET /api/skyblock): the cache the relay keeps for Resin Skyblock. Same card as the relay
// dashboard's Status page. Older relays have no SkyBlock prices: the card hides.
import { t, type Key } from '../../i18n'
import { ago, duration, size, Stat, useAdmin, when } from './common'

interface Source {
  ttlSecs?: number
  okAt?: number
  updatedMs?: number
  failing?: boolean
  error?: { text: string; at: number } | null
}
interface SkyBlockData {
  enabled?: boolean
  path?: string
  served?: number
  refreshing?: boolean
  lastRefreshAt?: number
  lastRefreshMs?: number
  bodyBytes?: number
  bodyGzipBytes?: number
  counts?: { bazaar?: number; lbin?: number; npc?: number; unreadable?: number; pages?: number }
  sources?: Record<string, Source>
  mayor?: { name: string; perks?: string[]; minister?: string | null; year?: number | null } | null
}

const SOURCES: [string, Key][] = [
  ['bazaar', 'servers.admin.skyblock.bazaar'],
  ['auctions', 'servers.admin.skyblock.auctions'],
  ['items', 'servers.admin.skyblock.items'],
  ['election', 'servers.admin.skyblock.election']
]

export function SkyBlockStatus() {
  const { data } = useAdmin<SkyBlockData>('/api/skyblock', 60_000)
  if (!data) return null
  const c = data.counts ?? {}
  const src = data.sources ?? {}
  const failing = SOURCES.some(([k]) => src[k]?.failing)
  const [tone, state]: ['ok' | 'bad' | undefined, Key] = !data.enabled
    ? [undefined, 'servers.admin.skyblock.off']
    : failing
      ? ['bad', 'servers.admin.skyblock.failing']
      : data.lastRefreshAt
        ? ['ok', 'servers.admin.skyblock.ok']
        : [undefined, 'servers.admin.skyblock.notAsked']
  const m = data.mayor
  return (
    <div className="settings-section">
      <h3>{t('servers.admin.skyblock.title')}</h3>
      <div className="stats admin-stats">
        <Stat label={t('servers.admin.skyblock.state')} value={t(state)} tone={tone} />
        <Stat label={t('servers.admin.skyblock.served')} value={data.served ?? 0} />
        <Stat label={t('servers.admin.skyblock.bazaarProducts')} value={c.bazaar ?? 0} />
        <Stat label={t('servers.admin.skyblock.lbins')} value={c.lbin ?? 0} />
        <Stat label={t('servers.admin.skyblock.npcPrices')} value={c.npc ?? 0} />
        <Stat label={t('servers.admin.skyblock.unreadable')} value={c.unreadable ?? 0} tone={c.unreadable ? 'warn' : undefined} />
        <Stat label={t('servers.admin.skyblock.pages')} value={c.pages ?? 0} />
      </div>
      <div className="card">
        <div className="setting stack">
          <div className="text">
            <span>
              {data.lastRefreshAt
                ? t('servers.admin.skyblock.lastRefresh', { when: ago(data.lastRefreshAt), secs: ((data.lastRefreshMs ?? 0) / 1000).toFixed(1) })
                : data.refreshing
                  ? t('servers.admin.skyblock.firstRefresh')
                  : t('servers.admin.skyblock.nothingYet')}
              {data.lastRefreshAt && data.refreshing ? ` · ${t('servers.admin.skyblock.refreshing')}` : ''}
              {data.bodyBytes ? ` · ${t('servers.admin.skyblock.size', { size: size(data.bodyBytes), gzip: size(data.bodyGzipBytes) })}` : ''}
            </span>
            {m && (
              <div className="hint">
                {t('servers.admin.skyblock.mayor', { name: m.name })}
                {m.perks?.length ? `: ${m.perks.join(', ')}` : ''}
                {m.minister ? ` · ${t('servers.admin.skyblock.minister', { name: m.minister })}` : ''}
              </div>
            )}
          </div>
        </div>
        {SOURCES.map(([k, label]) => {
          const s = src[k] ?? {}
          return (
            <div key={k} className="setting">
              <div className="text">
                <b>{t(label)}</b>
                <span>
                  {t('servers.admin.skyblock.kept', { time: duration(s.ttlSecs ?? 0) })} ·{' '}
                  <span title={s.okAt ? when(s.okAt) : undefined}>{s.okAt ? t('servers.admin.skyblock.fetched', { when: ago(s.okAt) }) : t('servers.admin.skyblock.notFetched')}</span>
                </span>
                {s.error && (
                  <div className="hint" title={when(s.error.at)}>
                    {t('servers.admin.skyblock.lastError', { text: s.error.text, when: ago(s.error.at) })}
                  </div>
                )}
              </div>
              <span className={`chip compact ${s.failing ? 'bad' : s.okAt ? 'ok' : ''}`}>
                {t(s.failing ? 'servers.admin.skyblock.failing' : s.okAt ? 'servers.admin.skyblock.ok' : 'servers.admin.skyblock.notFetched')}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
