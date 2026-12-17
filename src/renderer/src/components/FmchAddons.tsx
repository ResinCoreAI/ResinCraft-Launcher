// Mods and plugins on a FreeMcHosting server. The player picks; the launcher picks versions that fit the server and
// adds what they need; ResinCraft Relay sends the files over SFTP (the player's internet isn't used) and deletes its
// copy once they're on the server. Only what ResinCraft installed is listed or removed: files the player added over
// SFTP themselves are never touched.
import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Check, CircleAlert, Download, Loader2, Minus, Plus, Puzzle, Search, Server, Trash2, Undo2 } from 'lucide-react'
import type { FmchAddon, FmchAddonHit, FmchJob, FmchPlan, FmchServer } from '@shared/types'
import { api } from '../api'
import { bytes, compact } from '../util'
import { t, type Key } from '../i18n'
import { ADDON_SOURCE_LABEL } from './AddonBrowser'
import { Modal, Segmented, TaskBar } from './ui'
import { fmchMessage } from '../fmchState'

const PLUGIN_SERVERS = ['paper', 'purpur', 'folia', 'spigot', 'bukkit', 'pufferfish', 'leaf', 'canvas', 'divinemc', 'leaves', 'aspaper', 'pluto']

/** "mods", "plugins", or null for a server that takes neither (vanilla). */
export const fmchAddonKind = (s: FmchServer): 'mods' | 'plugins' | null =>
  PLUGIN_SERVERS.includes(s.software.toLowerCase()) ? 'plugins' : s.software === 'vanilla' ? null : 'mods'

export const jobActive = (j?: FmchJob) => !!j && j.stage !== 'done' && j.stage !== 'failed'

/** One short line for the server's row while a job runs. */
export function jobLine(j: FmchJob): string {
  if (j.stage === 'sending') return t('servers.fmch.addons.rowSending', { done: String(j.done), total: String(j.total) })
  return t(`servers.fmch.addons.stage.${j.stage}` as Key)
}

type Tab = 'installed' | 'add'
type Step = 'pick' | 'review'

export default function FmchAddons({
  server,
  job,
  onClose,
  onStarted,
  onFail
}: {
  server: FmchServer
  /** This server's latest job, followed by the Servers page. */
  job?: FmchJob
  onClose: () => void
  onStarted: (j: FmchJob) => void
  onFail: (e: unknown) => void
}) {
  const kind = fmchAddonKind(server) ?? 'mods'
  const [tab, setTab] = useState<Tab>('add')
  const [step, setStep] = useState<Step>('pick')
  const [installed, setInstalled] = useState<FmchAddon[]>()
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<FmchAddonHit[]>()
  const [add, setAdd] = useState<string[]>([])
  const [remove, setRemove] = useState<string[]>([])
  const [plan, setPlan] = useState<FmchPlan>()
  const [busy, setBusy] = useState(false)
  // A job started from here (or still running when this opened) is shown instead of the lists.
  const [watching, setWatching] = useState(jobActive(job))

  const loadInstalled = () => api.fmch.addons(server.id).then(setInstalled, onFail)
  useEffect(() => {
    void loadInstalled()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server.id])

  // The list changes once a job finishes.
  useEffect(() => {
    if (job?.stage === 'done') void loadInstalled()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.stage])

  useEffect(() => {
    let live = true
    setHits(undefined)
    const id = window.setTimeout(() => {
      api.fmch.addonSearch(server.id, query).then((h) => live && setHits(h), onFail)
    }, 250)
    return () => {
      live = false
      window.clearTimeout(id)
    }
  }, [server.id, query, onFail])

  const have = useMemo(() => new Set((installed ?? []).map((a) => a.projectId)), [installed])
  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  const changes = add.length + remove.length

  const review = async () => {
    setBusy(true)
    try {
      setPlan(await api.fmch.plan(server.id, add, remove))
      setStep('review')
    } catch (e) {
      onFail(e)
    } finally {
      setBusy(false)
    }
  }

  const install = async () => {
    setBusy(true)
    try {
      onStarted(await api.fmch.install(server.id, add, remove))
      setWatching(true)
      setAdd([])
      setRemove([])
    } catch (e) {
      onFail(e)
    } finally {
      setBusy(false)
    }
  }

  const title = t(kind === 'plugins' ? 'servers.fmch.addons.titlePlugins' : 'servers.fmch.addons.titleMods', { name: server.name })
  const subtitle = t('servers.fmch.addons.subtitle', { software: server.software, version: server.minecraftVersion })

  if (watching && job) {
    const finished = !jobActive(job)
    return (
      <Modal
        title={title}
        subtitle={subtitle}
        onClose={onClose}
        footer={
          <>
            {job.stage === 'failed' && (
              <button
                className="btn ghost"
                onClick={() => {
                  setWatching(false)
                  setStep('pick')
                }}
              >
                <ArrowLeft /> {t('servers.fmch.addons.back')}
              </button>
            )}
            {job.stage === 'done' && (
              <button
                className="btn ghost"
                onClick={() => {
                  setWatching(false)
                  setStep('pick')
                  setTab('installed')
                }}
              >
                <Puzzle /> {t(kind === 'plugins' ? 'servers.fmch.addons.morePlugins' : 'servers.fmch.addons.moreMods')}
              </button>
            )}
            <button className={`btn ${finished ? 'primary' : ''}`} onClick={onClose}>
              {finished ? t('common.close') : t('servers.fmch.addons.hide')}
            </button>
          </>
        }
      >
        <JobView job={job} />
      </Modal>
    )
  }

  if (step === 'review' && plan) {
    const nothing = plan.add.length === 0 && plan.remove.length === 0
    return (
      <Modal
        title={title}
        subtitle={subtitle}
        onClose={onClose}
        footer={
          <>
            <button className="btn ghost" onClick={() => setStep('pick')}>
              <ArrowLeft /> {t('servers.fmch.addons.back')}
            </button>
            <button className="btn primary" disabled={busy || nothing || jobActive(job)} onClick={() => void install()}>
              {busy ? <Loader2 className="spin" /> : <Download />} {t('servers.fmch.addons.install')}
            </button>
          </>
        }
      >
        <div className="fmch-plan">
          {plan.add.length > 0 && (
            <section>
              <h4>{t('servers.fmch.addons.adding', { count: String(plan.add.length), size: bytes(plan.bytes) })}</h4>
              {plan.add.map((f) => (
                <div key={f.projectId} className="fmch-plan-row">
                  <Plus className="add" />
                  <span className="grow">
                    <b>{f.title}</b> <span className="mono faint">{f.version}</span>
                    {f.requiredBy?.length ? <small>{t('servers.fmch.addons.neededBy', { names: f.requiredBy.join(', ') })}</small> : null}
                  </span>
                  <span className={`sv-src ${f.source}`}>{ADDON_SOURCE_LABEL[f.source]}</span>
                  <span className="mono faint">{bytes(f.size)}</span>
                </div>
              ))}
            </section>
          )}
          {plan.remove.length > 0 && (
            <section>
              <h4>{t('servers.fmch.addons.removing', { count: String(plan.remove.length) })}</h4>
              {plan.remove.map((f) => (
                <div key={f.projectId} className="fmch-plan-row">
                  <Minus className="remove" />
                  <span className="grow">
                    <b>{f.title}</b> <span className="mono faint">{f.version}</span>
                    {f.requiredBy?.length ? <small>{t('servers.fmch.addons.onlyFor', { names: f.requiredBy.join(', ') })}</small> : null}
                  </span>
                </div>
              ))}
            </section>
          )}
          {plan.skipped.length > 0 && (
            <section>
              <h4>{t('servers.fmch.addons.leftOut')}</h4>
              {plan.skipped.map((f) => (
                <div key={f.title} className="fmch-plan-row">
                  <CircleAlert className="skip" />
                  <span className="grow">
                    <b>{f.title}</b> <small>{t(`servers.fmch.addons.skip.${f.reason}` as Key)}</small>
                  </span>
                </div>
              ))}
            </section>
          )}
          {nothing && <p className="hint">{t('servers.fmch.addons.nothing')}</p>}
          {!nothing && (
            <p className="hint fmch-relay-note">
              <Server /> {t(plan.restart ? 'servers.fmch.addons.relayRestart' : 'servers.fmch.addons.relay')}
            </p>
          )}
          {jobActive(job) && <p className="hint bad">{t('servers.fmch.addons.busy')}</p>}
        </div>
      </Modal>
    )
  }

  return (
    <Modal
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      wide
      footer={
        <>
          <span className="grow hint">
            {changes > 0 ? t('servers.fmch.addons.changes', { add: String(add.length), remove: String(remove.length) }) : t('servers.fmch.addons.pickHint')}
          </span>
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={changes === 0 || busy} onClick={() => void review()}>
            {busy ? <Loader2 className="spin" /> : <Check />} {t('servers.fmch.addons.review')}
          </button>
        </>
      }
    >
      <div className="row wrap">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'add', label: t(kind === 'plugins' ? 'servers.fmch.addons.addPlugins' : 'servers.fmch.addons.addMods') },
            { value: 'installed', label: t('servers.fmch.addons.installedTab', { count: String(installed?.length ?? 0) }) }
          ]}
        />
        {tab === 'add' && (
          <div className="search grow">
            <Search />
            <input
              className="input"
              placeholder={t(kind === 'plugins' ? 'servers.addons.searchPlugins' : 'servers.addons.searchMods')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
          </div>
        )}
      </div>

      <div className="results sv-results">
        {tab === 'add' ? (
          <>
            {!hits && [0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 76 }} />)}
            {hits?.length === 0 && <div className="hint" style={{ padding: 12 }}>{t('servers.addons.noResults')}</div>}
            {hits?.map((h) => {
              const on = add.includes(h.projectId)
              return (
                <div key={h.projectId} className={`result ${on ? 'fmch-picked' : ''}`}>
                  <div className="ico">
                    {h.iconUrl ? <img loading="lazy" decoding="async" src={h.iconUrl} alt="" /> : null}
                    <Puzzle />
                  </div>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <h3>
                      {h.title}
                      {h.author && <small>{t('servers.addons.by', { author: h.author })}</small>}
                    </h3>
                    <p>{h.description}</p>
                    <div className="stats-line">
                      {h.downloads > 0 && (
                        <span>
                          <Download /> {compact(h.downloads)}
                        </span>
                      )}
                      <span className={`sv-src ${h.source}`}>{ADDON_SOURCE_LABEL[h.source]}</span>
                    </div>
                  </div>
                  <div className="actions">
                    {have.has(h.projectId) ? (
                      <span className="chip success">
                        <Check /> {t('servers.addons.installedChip')}
                      </span>
                    ) : (
                      <button className={`btn sm ${on ? '' : 'primary'}`} onClick={() => toggle(add, setAdd, h.projectId)}>
                        {on ? (
                          <>
                            <Check /> {t('servers.fmch.addons.picked')}
                          </>
                        ) : (
                          <>
                            <Plus /> {t('servers.fmch.addons.pick')}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </>
        ) : (
          <>
            {!installed && <div className="skeleton" style={{ height: 76 }} />}
            {installed?.length === 0 && (
              <div className="hint" style={{ padding: 12 }}>
                {t(kind === 'plugins' ? 'servers.fmch.addons.nonePlugins' : 'servers.fmch.addons.noneMods')}
              </div>
            )}
            {installed?.map((a) => {
              const going = remove.includes(a.projectId)
              return (
                <div key={a.projectId} className={`result ${going ? 'fmch-going' : ''}`}>
                  <div className="ico">
                    {a.iconUrl ? <img loading="lazy" decoding="async" src={a.iconUrl} alt="" /> : null}
                    <Puzzle />
                  </div>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <h3>
                      {a.title} <small className="mono">{a.version}</small>
                    </h3>
                    <div className="stats-line">
                      <span className={`sv-src ${a.source}`}>{ADDON_SOURCE_LABEL[a.source]}</span>
                      {a.requiredBy?.length ? <span className="faint">{t('servers.fmch.addons.neededBy', { names: a.requiredBy.join(', ') })}</span> : null}
                      {going && <span className="chip danger">{t('servers.fmch.addons.willRemove')}</span>}
                    </div>
                  </div>
                  <div className="actions">
                    <button className="btn sm ghost" onClick={() => toggle(remove, setRemove, a.projectId)}>
                      {going ? (
                        <>
                          <Undo2 /> {t('servers.fmch.addons.keep')}
                        </>
                      ) : (
                        <>
                          <Trash2 /> {t('servers.fmch.addons.remove')}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )
            })}
            <p className="hint" style={{ padding: '8px 12px' }}>
              {t('servers.fmch.addons.ownFiles')}
            </p>
          </>
        )}
      </div>
    </Modal>
  )
}

/** The job's steps, with the file being sent and how much is left. */
function JobView({ job }: { job: FmchJob }) {
  const order: FmchJob['stage'][] = ['queued', 'stopping', 'sending', 'removing', 'starting', 'done']
  const at = job.stage === 'failed' ? -1 : order.indexOf(job.stage)
  const steps = (['stopping', 'sending', 'removing', 'starting'] as const).filter(
    (s) => (s === 'stopping' || s === 'starting' ? job.restart : s === 'sending' ? job.total > 0 : job.removing > 0)
  )
  return (
    <div className="fmch-job">
      {job.stage === 'done' ? (
        <div className="fmch-job-done">
          <Check />
          <div>
            <b>{t('servers.fmch.addons.doneTitle')}</b>
            <span>{t('servers.fmch.addons.doneBody')}</span>
          </div>
        </div>
      ) : job.stage === 'failed' ? (
        <div className="fmch-banned" role="alert">
          <CircleAlert />
          <span>{fmchMessage(new Error(`fmch:${job.error ?? 'unreachable'}`))}</span>
        </div>
      ) : (
        <ol className="fmch-steps">
          {steps.map((s) => {
            const i = order.indexOf(s)
            const state = at > i ? 'done' : at === i ? 'now' : ''
            return (
              <li key={s} className={state}>
                {state === 'done' ? <Check /> : state === 'now' ? <Loader2 className="spin" /> : <i />}
                <span>{t(`servers.fmch.addons.stage.${s}` as Key)}</span>
              </li>
            )
          })}
        </ol>
      )}
      {job.total > 0 && job.stage !== 'done' && (
        <div className="fmch-send">
          <div className="row">
            <span className="grow mono ellipsis">{job.current ?? ''}</span>
            <span className="mono faint">
              {job.done}/{job.total} · {bytes(job.bytes)} / {bytes(job.totalBytes)}
            </span>
          </div>
          <TaskBar progress={job.totalBytes ? job.bytes / job.totalBytes : null} />
        </div>
      )}
      {job.stage !== 'done' && job.stage !== 'failed' && <p className="hint">{t('servers.fmch.addons.jobHint')}</p>}
    </div>
  )
}
