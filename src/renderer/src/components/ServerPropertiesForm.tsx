// server.properties' common settings as a form, shared by this PC's servers (pages/Servers.tsx) and FreeMcHosting's
// (FmchServerTabs.tsx), plus a reader and writer for the file's text that keeps comments, the order and keys it
// doesn't know, for editors that work on the file itself.
import { Switch } from './ui'
import { t, type Key } from '../i18n'

/** The keys the form shows; the rest are in "All properties". */
export const FRIENDLY = ['motd', 'max-players', 'gamemode', 'difficulty', 'pvp', 'white-list', 'online-mode', 'view-distance']
export const DEFAULTS: Record<string, string> = {
  motd: 'A Minecraft Server',
  'max-players': '20',
  gamemode: 'survival',
  difficulty: 'easy',
  pvp: 'true',
  'white-list': 'false',
  'online-mode': 'true',
  'view-distance': '10'
}

/** The "Common" card: message of the day, max players, game mode, difficulty, PvP, whitelist, online mode, view
 * distance. `get` falls back to Minecraft's defaults; `has` says whether the file has a key at all. */
export function CommonProperties({ get, set, has, disabled }: { get: (k: string) => string; set: (k: string, v: string) => void; has: (k: string) => boolean; disabled?: boolean }) {
  const bool = (k: string) => get(k).trim() === 'true'
  return (
    <div className="settings-section">
      <h3>{t('servers.properties.common')}</h3>
      <div className="card">
        <div className="setting stack">
          <div className="text">
            <b>{t('servers.properties.motd')}</b>
            <span>{t('servers.properties.motdHint')}</span>
          </div>
          <input className="input" value={get('motd')} maxLength={256} disabled={disabled} onChange={(e) => set('motd', e.target.value)} />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('servers.properties.maxPlayers')}</b>
          </div>
          <div className="control">
            <input className="input sv-num" type="number" min={1} max={1000} value={get('max-players')} disabled={disabled} onChange={(e) => set('max-players', e.target.value)} />
          </div>
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('servers.properties.gamemode')}</b>
          </div>
          <div className="control">
            <select className="select" value={get('gamemode')} disabled={disabled} onChange={(e) => set('gamemode', e.target.value)}>
              {['survival', 'creative', 'adventure', 'spectator'].map((m) => (
                <option key={m} value={m}>
                  {t(`servers.properties.mode.${m}` as Key)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('servers.properties.difficulty')}</b>
          </div>
          <div className="control">
            <select className="select" value={get('difficulty')} disabled={disabled} onChange={(e) => set('difficulty', e.target.value)}>
              {['peaceful', 'easy', 'normal', 'hard'].map((m) => (
                <option key={m} value={m}>
                  {t(`servers.properties.difficulty.${m}` as Key)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('servers.properties.pvp')}</b>
            <span>{t('servers.properties.pvpHint')}</span>
          </div>
          <Switch on={bool('pvp')} disabled={disabled} onChange={(v) => set('pvp', String(v))} label={t('servers.properties.pvp')} />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('servers.properties.whitelist')}</b>
            <span>{t('servers.properties.whitelistHint')}</span>
          </div>
          <Switch
            on={bool('white-list')}
            disabled={disabled}
            onChange={(v) => {
              set('white-list', String(v))
              if (has('enforce-whitelist')) set('enforce-whitelist', String(v))
            }}
            label={t('servers.properties.whitelist')}
          />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('servers.properties.onlineMode')}</b>
            <span>{bool('online-mode') ? t('servers.properties.onlineModeHint') : t('servers.properties.offlineModeWarning')}</span>
          </div>
          <Switch on={bool('online-mode')} disabled={disabled} onChange={(v) => set('online-mode', String(v))} label={t('servers.properties.onlineMode')} />
        </div>
        <div className="setting stack">
          <div className="row">
            <span className="grow">
              <b>{t('servers.properties.viewDistance')}</b>
            </span>
            <span className="mem-value">{t('servers.properties.chunks', { count: Number(get('view-distance')) || 10 })}</span>
          </div>
          <input type="range" min={3} max={32} step={1} disabled={disabled} value={Number(get('view-distance')) || 10} onChange={(e) => set('view-distance', e.target.value)} />
        </div>
      </div>
    </div>
  )
}

// ---------- The file's text ----------

/** One line of server.properties: a key and its value (unescaped), or anything else (comments, blank lines). */
export type PropLine = { key: string; value: string; raw: string } | { key?: undefined; raw: string }

const unescape = (v: string) =>
  v.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, c: string) =>
    c.length === 5 ? String.fromCharCode(parseInt(c.slice(1), 16)) : c === 'n' ? '\n' : c === 't' ? '\t' : c === 'r' ? '\r' : c === 'f' ? '\f' : c
  )

/** A value as Minecraft writes it: backslashes, `:` and `=` escaped, and characters outside ASCII as \uXXXX, which
 * every Minecraft version reads. */
export const escapeValue = (v: string) =>
  v.replace(/[\\:=\n\r\t]|[^\x20-\x7e]/g, (c) =>
    c === '\\' ? '\\\\' : c === ':' ? '\\:' : c === '=' ? '\\=' : c === '\n' ? '\\n' : c === '\r' ? '\\r' : c === '\t' ? '\\t' : `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  )

/** server.properties' lines, keys and values unescaped. A line continued with a trailing backslash is kept as is. */
export function parseProperties(text: string): PropLine[] {
  return text.split(/\r?\n/).map((raw) => {
    const s = raw.replace(/^\s+/, '')
    if (!s || s.startsWith('#') || s.startsWith('!')) return { raw }
    const m = /^((?:\\.|[^=:\s\\])+)\s*[=:\s]\s*(.*)$/.exec(s) ?? /^((?:\\.|[^=:\s\\])+)$/.exec(s)
    if (!m) return { raw }
    return { key: unescape(m[1]), value: unescape(m[2] ?? ''), raw }
  })
}

/** The keys and values of server.properties' text (the last one wins, as Java reads it). */
export function propertyValues(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const l of parseProperties(text)) if (l.key != null) out[l.key] = l.value
  return out
}

/** The text with these keys set: lines whose value changed are rewritten, everything else (comments, unknown keys,
 * the order, the line endings) stays as it was; new keys go at the end. */
export function setProperties(text: string, changes: Record<string, string>): string {
  const eol = /\r\n/.test(text) ? '\r\n' : '\n'
  const lines = text ? parseProperties(text) : []
  const done = new Set<string>()
  const out = lines.map((l) => {
    if (l.key == null || !(l.key in changes)) return l.raw
    done.add(l.key)
    return l.value === changes[l.key] ? l.raw : `${l.key}=${escapeValue(changes[l.key])}`
  })
  // Keep a final newline at the end of the file, after any new keys.
  const trailing = out.length > 0 && out[out.length - 1] === ''
  if (trailing) out.pop()
  for (const [k, v] of Object.entries(changes)) if (!done.has(k)) out.push(`${k}=${escapeValue(v)}`)
  return out.join(eol) + (trailing || !text ? eol : '')
}
