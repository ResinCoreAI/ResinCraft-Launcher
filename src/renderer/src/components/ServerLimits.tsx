// RAM, storage and CPU limits for this PC's servers (engine: server/limits.rs): the fields in the New server window
// and in a server's settings, and what the server uses now (CPU, the folder's size) on its page and in the list.
// Storage past its limit is only warned about; nothing is deleted. The CPU limit is enforced on Windows.
import { useEffect, useState } from 'react'
import { Cpu, HardDrive, MemoryStick, TriangleAlert } from 'lucide-react'
import type { ServerInfo, ServerMachine, ServerUsage } from '@shared/types'
import { api } from '../api'
import { t } from '../i18n'
import { platform } from '../platform'
import { fixed } from '../util'
import { size } from './Storage'

const MB = 1024 * 1024

/** "2 GB", "1.5 GB" for an amount in MB. */
export const gbText = (mb: number) => t('common.size.gb', { n: fixed(mb / 1024, mb % 1024 === 0 ? 0 : 1) })

/** The RAM a new server gets when none is picked (server/create.rs): 4 GB with mods, else 2 GB (or what the
 * instance or modpack asks for), at most half the PC's RAM (at least 1 GB), at least 512 MB. */
export function autoMemoryMb(modded: boolean, totalMb: number | undefined, wanted?: number): number {
  const total = totalMb ?? 8192
  return Math.max(512, Math.min(wanted ?? (modded ? 4096 : 2048), Math.max(Math.floor(total / 2), 1024)))
}

/** A GB amount typed in a field → MB; '' → undefined (automatic or unlimited); NaN when it isn't a usable number. */
export function parseGb(text: string, minMb = 1): number | undefined {
  const v = text.trim().replace(',', '.')
  if (!v) return undefined
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return NaN
  const mb = Math.round(n * 1024)
  return mb >= minMb ? mb : NaN
}

/** A CPU % typed in a field: '' → undefined (unlimited); NaN unless it's 1–100. */
export function parsePercent(text: string): number | undefined {
  const v = text.trim().replace('%', '')
  if (!v) return undefined
  const n = Number(v)
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : NaN
}

/** The CPU limit only works on Windows (the server runs on this PC, or another PC that may not be Windows). */
const cpuHint = (remote: boolean) => t(platform === 'windows' && !remote ? 'servers.limits.cpuHint' : 'servers.limits.cpuHintOther')

export interface LimitsText {
  ram: string
  storage: string
  cpu: string
}

export function useLocalLimits() {
  return useState<LimitsText>({ ram: '', storage: '', cpu: '' })
}

/** The request's part, and whether every field holds something usable. */
export function limitsRequest(v: LimitsText, withRam: boolean, maxRamMb?: number): { ok: boolean; memoryMb?: number; storageLimitMb?: number; cpuLimitPercent?: number } {
  const ram = withRam ? parseGb(v.ram, 512) : undefined
  // More RAM than the PC has can't be given.
  const memoryMb = ram !== undefined && maxRamMb && ram > maxRamMb ? NaN : ram
  const storageLimitMb = parseGb(v.storage)
  const cpuLimitPercent = parsePercent(v.cpu)
  const ok = ![memoryMb, storageLimitMb, cpuLimitPercent].some((x) => x !== undefined && Number.isNaN(x))
  return { ok, memoryMb, storageLimitMb, cpuLimitPercent }
}

function UnitField({
  id,
  label,
  unit,
  value,
  placeholder,
  hint,
  bad,
  step,
  onChange
}: {
  id: string
  label: string
  unit: string
  value: string
  placeholder: string
  hint: string
  bad: boolean
  step: number
  onChange: (v: string) => void
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className={`fmch-unit ${bad ? 'bad' : ''}`}>
        <input
          id={id}
          className="input mono"
          type="number"
          inputMode="decimal"
          min={0}
          step={step}
          placeholder={placeholder}
          value={value}
          aria-invalid={bad}
          onChange={(e) => onChange(e.target.value)}
        />
        <span>{unit}</span>
      </div>
      <span className={`hint ${bad ? 'fmch-bad' : ''}`}>{hint}</span>
    </div>
  )
}

/** The New server window's RAM, storage and CPU fields (on this PC). `autoMb`: the RAM it gets when RAM is left
 * empty; `modded`: big modpacks get more then. `withRam`: Java servers (Bedrock's own program has no RAM setting). */
export function LocalLimits({
  value,
  onChange,
  autoMb,
  modded,
  withRam,
  remote,
  machine
}: {
  value: LimitsText
  onChange: (v: LimitsText) => void
  autoMb: number
  modded: boolean
  withRam: boolean
  remote: boolean
  /** The most this PC has (RAM, cores, the servers drive); on another PC only its RAM is known. */
  machine?: Partial<ServerMachine>
}) {
  const r = limitsRequest(value, withRam, machine?.ramMb)
  const set = (k: keyof LimitsText) => (v: string) => onChange({ ...value, [k]: v })
  const ramOver = Number.isNaN(r.memoryMb) && !!machine?.ramMb && (parseGb(value.ram, 512) ?? 0) > machine.ramMb
  const storageOverFree = r.storageLimitMb != null && !Number.isNaN(r.storageLimitMb) && machine?.storageFree != null && r.storageLimitMb * MB > machine.storageFree
  return (
    <div className="sv-limits">
      <div className="fmch-res-head">
        <b>{t(remote ? 'servers.limits.titleThere' : 'servers.limits.title')}</b>
        <span className="hint">{t('servers.limits.titleHint')}</span>
      </div>
      {machine && (machine.ramMb || machine.cores || machine.storageFree != null) && (
        <div className="sv-machine" aria-label={t(remote ? 'servers.limits.machineThere' : 'servers.limits.machine')}>
          <span className="sv-machine-title">{t(remote ? 'servers.limits.machineThere' : 'servers.limits.machine')}</span>
          {!!machine.ramMb && (
            <span className="sv-machine-item">
              <MemoryStick />
              <b>{gbText(machine.ramMb)}</b> {t('servers.limits.ram')}
            </span>
          )}
          {!!machine.cores && (
            <span className="sv-machine-item">
              <Cpu />
              <b>{t('servers.limits.cores', { count: String(machine.cores) })}</b>
            </span>
          )}
          {machine.storageFree != null && (
            <span className="sv-machine-item">
              <HardDrive />
              <b>{size(machine.storageFree)}</b>
              {machine.storageTotal ? ` ${t('servers.limits.freeOf', { total: size(machine.storageTotal) })}` : ` ${t('servers.limits.free')}`}
            </span>
          )}
        </div>
      )}
      <div className="fmch-res-grid">
        {withRam && (
          <UnitField
            id="srv-ram"
            label={t('servers.limits.ram')}
            unit="GB"
            step={0.5}
            value={value.ram}
            placeholder={t('servers.limits.ramAuto', { size: gbText(autoMb) })}
            hint={
              ramOver
                ? t('servers.limits.ramTooMuch', { size: gbText(machine!.ramMb!) })
                : Number.isNaN(r.memoryMb)
                ? t('servers.limits.ramBad')
                : t(modded ? 'servers.limits.ramHintMods' : 'servers.limits.ramHint', { size: gbText(autoMb) })
            }
            bad={Number.isNaN(r.memoryMb)}
            onChange={set('ram')}
          />
        )}
        <UnitField
          id="srv-storage"
          label={t('servers.limits.storage')}
          unit="GB"
          step={1}
          value={value.storage}
          placeholder={t('servers.limits.unlimited')}
          hint={
            Number.isNaN(r.storageLimitMb)
              ? t('servers.limits.storageBad')
              : storageOverFree
                ? t('servers.limits.storageOverFree', { size: size(machine!.storageFree!) })
                : t('servers.limits.storageHint')
          }
          bad={Number.isNaN(r.storageLimitMb)}
          onChange={set('storage')}
        />
        <UnitField
          id="srv-cpu"
          label={t('servers.limits.cpu')}
          unit="%"
          step={5}
          value={value.cpu}
          placeholder={t('servers.limits.unlimited')}
          hint={
            Number.isNaN(r.cpuLimitPercent)
              ? t('servers.limits.cpuBad')
              : machine?.cores
                ? `${cpuHint(remote)} ${t('servers.limits.cpuCores', { count: String(machine.cores) })}`
                : cpuHint(remote)
          }
          bad={Number.isNaN(r.cpuLimitPercent)}
          onChange={set('cpu')}
        />
      </div>
    </div>
  )
}

/** A server's settings: its storage and CPU limits, saved when a field is left. */
export function LimitSettings({
  s,
  usage,
  remote,
  save
}: {
  s: ServerInfo
  usage?: ServerUsage
  remote: boolean
  save: (patch: { storageLimitMb?: number | null; cpuLimitPercent?: number | null }) => Promise<void>
}) {
  const [storage, setStorage] = useState(s.storageLimitMb ? fixed(s.storageLimitMb / 1024, s.storageLimitMb % 1024 === 0 ? 0 : 1) : '')
  const [cpu, setCpu] = useState(s.cpuLimitPercent ? String(s.cpuLimitPercent) : '')
  const storageMb = parseGb(storage)
  const cpuPercent = parsePercent(cpu)
  const used = usage?.storageBytes ?? s.storageBytes
  return (
    <>
      <div className="setting">
        <div className="text">
          <b>{t('servers.limits.storage')}</b>
          <span className={Number.isNaN(storageMb) ? 'fmch-bad' : undefined}>
            {Number.isNaN(storageMb) ? t('servers.limits.storageBad') : t('servers.limits.storageHint')}
            {used != null && !Number.isNaN(storageMb) ? ` ${t('servers.limits.usesNow', { used: size(used) })}` : ''}
          </span>
        </div>
        <div className="control">
          <div className={`fmch-unit sv-limit-input ${Number.isNaN(storageMb) ? 'bad' : ''}`}>
            <input
              className="input mono"
              type="number"
              min={0}
              step={1}
              placeholder={t('servers.limits.unlimited')}
              value={storage}
              aria-label={t('servers.limits.storage')}
              aria-invalid={Number.isNaN(storageMb)}
              onChange={(e) => setStorage(e.target.value)}
              onBlur={() => !Number.isNaN(storageMb) && (storageMb ?? null) !== (s.storageLimitMb ?? null) && void save({ storageLimitMb: storageMb ?? null })}
            />
            <span>GB</span>
          </div>
        </div>
      </div>
      <div className="setting">
        <div className="text">
          <b>{t('servers.limits.cpu')}</b>
          <span className={Number.isNaN(cpuPercent) ? 'fmch-bad' : undefined}>
            {Number.isNaN(cpuPercent)
              ? t('servers.limits.cpuBad')
              : platform === 'windows' && !remote
                ? `${cpuHint(remote)} ${t('servers.limits.cpuLive')}`
                : cpuHint(remote)}
          </span>
        </div>
        <div className="control">
          <div className={`fmch-unit sv-limit-input ${Number.isNaN(cpuPercent) ? 'bad' : ''}`}>
            <input
              className="input mono"
              type="number"
              min={1}
              max={100}
              step={5}
              placeholder={t('servers.limits.unlimited')}
              value={cpu}
              aria-label={t('servers.limits.cpu')}
              aria-invalid={Number.isNaN(cpuPercent)}
              onChange={(e) => setCpu(e.target.value)}
              onBlur={() =>
                !Number.isNaN(cpuPercent) && (cpuPercent ?? null) !== (s.cpuLimitPercent ?? null) && void save({ cpuLimitPercent: cpuPercent ?? null })
              }
            />
            <span>%</span>
          </div>
        </div>
      </div>
    </>
  )
}

/** What the server uses, from the engine: every 2 seconds while it runs, every 30 when it's stopped. */
export function useServerUsage(s: ServerInfo): ServerUsage | undefined {
  const [usage, setUsage] = useState<ServerUsage>()
  const running = s.state === 'running' || s.state === 'starting' || s.state === 'stopping'
  useEffect(() => {
    let live = true
    const tick = () =>
      void api.server
        .usage(s.id)
        .then((u) => live && setUsage(u))
        .catch(() => {})
    tick()
    const h = setInterval(tick, running ? 2000 : 30_000)
    return () => {
      live = false
      clearInterval(h)
    }
    // The limits come back with each answer; a changed limit is read again at once.
  }, [s.id, running, s.storageLimitMb, s.cpuLimitPercent])
  return usage
}

/** Over its storage limit, by the last measure. */
export const storageOver = (s: ServerInfo) => !!s.storageLimitMb && s.storageBytes != null && s.storageBytes > s.storageLimitMb * MB

/** Server page: CPU (while it runs) and storage chips next to RAM. */
export function ServerUsageChips({ s, usage }: { s: ServerInfo; usage?: ServerUsage }) {
  if (!usage) return null
  const running = s.state === 'running' || s.state === 'starting' || s.state === 'stopping'
  const cpu = usage.cpuPercent != null ? t('servers.usage.percent', { value: fixed(usage.cpuPercent, usage.cpuPercent < 10 ? 1 : 0) }) : undefined
  const cpuLimit = usage.cpuLimitPercent ? t('servers.usage.percent', { value: String(usage.cpuLimitPercent) }) : undefined
  const limit = usage.storageLimitMb ? gbText(usage.storageLimitMb) : undefined
  return (
    <>
      {running && cpu && (
        <span className="chip" title={t('servers.usage.cpuHint')}>
          <Cpu /> {cpuLimit ? t('servers.usage.cpuOf', { value: cpu, limit: cpuLimit }) : t('servers.usage.cpu', { value: cpu })}
        </span>
      )}
      <span className={`chip ${usage.storageOver ? 'warn' : ''}`} title={t('servers.usage.storageHint')}>
        <HardDrive />{' '}
        {limit ? t('servers.usage.storageOf', { used: size(usage.storageBytes), limit }) : t('servers.usage.storage', { used: size(usage.storageBytes) })}
      </span>
    </>
  )
}

/** Server page: the warnings under the header. Over the storage limit (nothing is deleted), or a CPU limit that
 * couldn't be put in force for this run. */
export function ServerLimitNotices({ s, usage, onSettings }: { s: ServerInfo; usage?: ServerUsage; onSettings: () => void }) {
  if (!usage) return null
  const running = s.state === 'running' || s.state === 'starting'
  return (
    <>
      {usage.storageOver && usage.storageLimitMb && (
        <div className="callout warn sv-limit-note" role="status">
          <TriangleAlert />
          <div className="grow">
            <b>{t('servers.usage.overTitle')}</b>
            <div>{t('servers.usage.overBody', { name: s.name, used: size(usage.storageBytes), limit: gbText(usage.storageLimitMb) })}</div>
          </div>
          <button className="btn sm" onClick={onSettings}>
            {t('servers.usage.openSettings')}
          </button>
        </div>
      )}
      {running && usage.cpuLimitPercent && usage.cpuCapped === false && (
        <div className="callout sv-limit-note">
          <Cpu />
          <span className="grow">{t(platform === 'windows' ? 'servers.usage.cpuNotApplied' : 'servers.usage.cpuNotHere')}</span>
        </div>
      )}
    </>
  )
}
