import { useEffect, useState } from 'react'
import { AlertTriangle, Bug, Check, FileText, FlaskConical, Loader2, Play, RotateCcw, Search, Undo2, Wrench } from 'lucide-react'
import type { BisectAction, BisectState, CrashFix, GameCrashEvent } from '@shared/types'
import { api } from '../api'
import { useStore } from '../store'
import { t, tx } from '../i18n'
import { Modal } from './ui'
import { SendReportButton } from './OwnerReports'

/** What a Fix button will do, in words: shown before anything changes. */
function fixLabel(f: CrashFix): string {
  switch (f.kind) {
    case 'installMod':
      return t('crash.fix.install', { name: f.name })
    case 'disableMod':
      return t('crash.fix.disable', { file: f.file })
    case 'javaAuto':
      return t('crash.fix.javaAuto')
    case 'memory':
      return t('crash.fix.memory', { mb: f.mb })
    case 'updateLoader':
      return t('crash.fix.updateLoader', { loader: f.loader })
    case 'lowEnd':
      return t('crash.fix.lowEnd')
    case 'replaceMod':
      return t('crash.fix.replace', { name: f.name, version: f.version })
    case 'java':
      return t('crashfix.fix.java', { major: f.major })
    case 'clearJvmArgs':
      return t('crashfix.fix.clearJvmArgs')
    case 'resetFile':
      return t('crashfix.fix.resetFile', { file: f.path })
    case 'shadersOff':
      return t('crashfix.fix.shadersOff')
    case 'reverify':
      return t('crashfix.fix.reverify')
    case 'natives':
      return t('crashfix.fix.natives')
  }
}

/** Opens the "Minecraft crashed" window for the instance's last run (the Logs tab's "Find what crashed"). */
export function checkLastCrash(instanceId: string) {
  window.dispatchEvent(new CustomEvent('resin:crashCheck', { detail: instanceId }))
}

/** A crash window's contents, and why it opened. */
type Shown = GameCrashEvent & {
  /** The game closed on its own during a mod test round (no crash): the window asks how the round went. */
  stopped?: boolean
}

/**
 * The "Minecraft crashed" window: what the crash fixer found after a crash in plain words, what each fix will change,
 * a Fix button for each problem it can fix (and Undo after), Fix all and play again, and the mod test that finds the
 * mod behind a crash no rule explains. Nothing changes until the player presses a button.
 */
export default function CrashFixer() {
  const { instances, go, toast, games } = useStore()
  const [crash, setCrash] = useState<Shown>()
  // Problem index → undo entry id (null: fixed, nothing to undo); 'undone' once taken back.
  const [fixed, setFixed] = useState<Map<number, number | null | 'undone'>>(new Map())
  const [busy, setBusy] = useState<number | 'all' | 'bisect'>()
  const show = (e: Shown) => (setCrash(e), setFixed(new Map()))

  useEffect(() => api.on.gameCrash((e) => show(e)), [])
  // A mod test round that ended without a crash: ask how it went.
  useEffect(
    () =>
      api.on.game((e) => {
        if (e.state !== 'stopped') return
        void api.instances
          .bisect(e.instanceId, 'state')
          .then((b) => b && !b.done && show({ instanceId: e.instanceId, runId: e.runId, problems: [], canBisect: true, bisect: b, stopped: true }))
          .catch(() => {})
      }),
    []
  )
  // The Logs tab's "Find what crashed".
  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<string>).detail
      api.instances
        .crashCheck(id)
        .then(show)
        .catch((err) => toast((err as Error).message, 'error'))
    }
    window.addEventListener('resin:crashCheck', on)
    return () => window.removeEventListener('resin:crashCheck', on)
  }, [toast])
  if (!crash) return null

  const inst = instances.find((i) => i.id === crash.instanceId)
  // For "Report this crash": what crashed and what the crash fixer found, as the report's first words.
  const crashText = () =>
    [
      inst ? `${inst.name}: Minecraft ${inst.mcVersion}${inst.loader !== 'vanilla' ? ` · ${inst.loader} ${inst.loaderVersion ?? ''}`.trimEnd() : ''}` : '',
      // In English (the engine's own words): the team reads it, whatever language this launcher shows.
      ...crash.problems.map((p) => `- ${p.title.text}${p.detail ? `: ${p.detail.text}` : ''}`),
      crash.explanation ? `- ${crash.explanation.text}` : '',
      crash.crashReport ? `Crash report: ${crash.crashReport.split(/[\\/]/).pop()}` : ''
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 3000)
  const isFixed = (i: number) => fixed.has(i) && fixed.get(i) !== 'undone'
  const fixable = crash.problems.map((p, i) => (p.fix && !isFixed(i) ? i : -1)).filter((i) => i >= 0)
  const close = () => setCrash(undefined)
  const testing = crash.bisect && !crash.bisect.done

  // Fabric's own error window keeps the game open (and its mod files locked): close it before fixing.
  const closeGame = async () => {
    const state = games[crash.instanceId]
    if (state !== 'running' && state !== 'preparing') return
    await new Promise<void>((resolve) => {
      const done = () => (off(), clearTimeout(giveUp), resolve())
      const off = api.on.game((e) => e.instanceId === crash.instanceId && (e.state === 'stopped' || e.state === 'crashed') && done())
      const giveUp = setTimeout(done, 10_000)
      void api.instances.kill(crash.instanceId, crash.runId || undefined).catch(done)
    })
  }
  const fix = async (i: number) => {
    await closeGame()
    const { undo } = await api.instances.crashFix(crash.instanceId, crash.problems[i].fix!)
    setFixed((m) => new Map(m).set(i, undo))
  }
  const run = async (what: number | 'all' | 'bisect', f: () => Promise<void>) => {
    setBusy(what)
    try {
      await f()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(undefined)
    }
  }
  const undo = (i: number) =>
    run(i, async () => {
      const id = fixed.get(i)
      if (typeof id === 'number') await api.instances.crashUndo(crash.instanceId, id)
      setFixed((m) => new Map(m).set(i, 'undone'))
    })
  const fixAllAndPlay = () =>
    run('all', async () => {
      for (const i of fixable) await fix(i)
      close()
      await api.instances.launch(crash.instanceId)
    })
  const bisect = (action: BisectAction, then?: 'play' | 'close') =>
    run('bisect', async () => {
      await closeGame()
      const b = await api.instances.bisect(crash.instanceId, action)
      if (then === 'close' || !b) return close()
      setCrash((c) => c && { ...c, bisect: b, stopped: false })
      if (then === 'play' || (!b.done && action !== 'start' && action !== 'state')) {
        close()
        await api.instances.launch(crash.instanceId)
      }
    })

  const subtitle = crash.stopped
    ? t('crashfix.bisect.didItCrash')
    : crash.problems.length
      ? t('crash.found')
      : t('crash.unknown')

  return (
    <Modal
      title={t('crash.title', { name: inst?.name ?? '' })}
      subtitle={subtitle}
      onClose={close}
      footer={
        <>
          <button
            className="btn ghost"
            onClick={() => {
              close()
              go({ page: 'instance', id: crash.instanceId, tab: 'logs' })
            }}
          >
            <FileText /> {t('crash.logs')}
          </button>
          <button
            className="btn ghost"
            onClick={() => {
              close()
              go({ page: 'report', type: 'crash', title: t('report.crashTitle', { name: inst?.name ?? 'Minecraft' }).slice(0, 120), message: crashText() })
            }}
          >
            <Bug /> {t('crash.report')}
          </button>
          {/* A shared instance's or a pack server's owner: the crash goes to them only when the player sends it. */}
          <SendReportButton
            instanceId={crash.instanceId}
            findings={[...crash.problems.map((p) => ({ title: p.title.text, detail: p.detail?.text ?? '' })), ...(crash.explanation ? [{ title: crash.explanation.text, detail: '' }] : [])]}
            crashReport={crash.crashReport ?? null}
          />
          <span className="grow" />
          <button className="btn" onClick={close}>
            {t('common.close')}
          </button>
          {!testing &&
            (fixable.length > 0 ? (
              <button className="btn primary" disabled={busy !== undefined} onClick={() => void fixAllAndPlay()}>
                {busy === 'all' ? <Loader2 className="spin" /> : <Wrench />} {t('crash.fixAll')}
              </button>
            ) : (
              crash.problems.some((p) => p.fix) && (
                <button className="btn primary" onClick={() => (close(), void api.instances.launch(crash.instanceId))}>
                  <Play /> {t('crash.playAgain')}
                </button>
              )
            ))}
        </>
      }
    >
      {crash.bisect && <BisectPanel state={crash.bisect} crashed={!crash.stopped && crash.runId !== '' && !crash.bisect.backOn?.length} busy={busy === 'bisect'} act={bisect} />}
      {crash.problems.length > 0 && (
        <ul className="crash-list">
          {crash.problems.map((p, i) => {
            const state = fixed.get(i)
            return (
              <li key={i} className={isFixed(i) ? 'fixed' : ''}>
                <AlertTriangle className="icon" />
                <div className="grow">
                  <b>{tx(p.title)}</b>
                  {p.detail && <p className="hint">{tx(p.detail)}</p>}
                  {p.fix && (
                    <p className="hint fix-what">
                      <Wrench /> {fixLabel(p.fix)}
                    </p>
                  )}
                </div>
                {p.fix &&
                  (isFixed(i) ? (
                    <div className="crash-fixed">
                      <span className="chip success">
                        <Check /> {t('crash.fixed')}
                      </span>
                      {typeof state === 'number' ? (
                        <button className="btn sm ghost" disabled={busy !== undefined} onClick={() => void undo(i)}>
                          {busy === i ? <Loader2 className="spin" /> : <Undo2 />} {t('crashfix.undo')}
                        </button>
                      ) : (
                        <span className="hint" title={t('crashfix.undoNone')}>
                          {t('crashfix.undoNoneShort')}
                        </span>
                      )}
                    </div>
                  ) : (
                    <button className="btn sm" disabled={busy !== undefined} onClick={() => void run(i, () => fix(i))}>
                      {busy === i ? <Loader2 className="spin" /> : state === 'undone' ? <RotateCcw /> : <Wrench />} {t('crash.fix')}
                    </button>
                  ))}
              </li>
            )
          })}
        </ul>
      )}
      {crash.problems.some((p) => p.fix) && <p className="hint crash-undo-note">{t('crashfix.canUndo')}</p>}
      {crash.problems.length === 0 && !crash.bisect && (
        <>
          {crash.explanation && <p>{tx(crash.explanation)}</p>}
          <p className="muted">{t('crash.unknownBody')}</p>
          {crash.canBisect && (
            <div className="crash-bisect-offer">
              <FlaskConical className="icon" />
              <div className="grow">
                <b>{t('crashfix.bisect.title')}</b>
                <p className="hint">{t('crashfix.bisect.intro')}</p>
              </div>
              <button className="btn primary sm" disabled={busy !== undefined} onClick={() => void bisect('start', 'play')}>
                {busy === 'bisect' ? <Loader2 className="spin" /> : <Search />} {t('crashfix.bisect.start')}
              </button>
            </div>
          )}
        </>
      )}
    </Modal>
  )
}

/** The mod test's progress and its buttons. `crashed`: this window opened because a round crashed. */
function BisectPanel({ state, crashed, busy, act }: { state: BisectState; crashed: boolean; busy: boolean; act: (a: BisectAction, then?: 'play' | 'close') => Promise<void> }) {
  const spin = busy ? <Loader2 className="spin" /> : null
  if (state.done)
    return (
      <div className="crash-bisect">
        {state.culprit ? (
          <>
            <b>{t('crashfix.bisect.found', { name: state.culprit })}</b>
            <p className="hint">{t('crashfix.bisect.foundBody', { file: state.culpritFile ?? '' })}</p>
            <div className="row">
              <button className="btn primary sm" disabled={busy} onClick={() => void act('finish', 'close')}>
                {spin ?? <Check />} {t('crashfix.bisect.keepOff')}
              </button>
              <button className="btn sm" disabled={busy} onClick={() => void act('stop', 'close')}>
                <Undo2 /> {t('crashfix.bisect.allOn')}
              </button>
            </div>
          </>
        ) : (
          <>
            <b>{t('crashfix.bisect.none')}</b>
            <p className="hint">{t('crashfix.bisect.noneBody')}</p>
            <div className="row">
              <button className="btn primary sm" disabled={busy} onClick={() => void act('stop', 'close')}>
                {spin ?? <Undo2 />} {t('crashfix.bisect.allOn')}
              </button>
            </div>
          </>
        )}
      </div>
    )
  const round = state.step + 1
  const rounds = Math.max(round, state.steps)
  return (
    <div className="crash-bisect">
      <b>{t('crashfix.bisect.round', { round, rounds })}</b>
      <div className="crash-bisect-bar">
        <span style={{ width: `${Math.round((state.step / Math.max(1, rounds)) * 100)}%` }} />
      </div>
      <p className="hint">{t('crashfix.bisect.status', { on: state.on, off: state.off, suspects: state.suspects })}</p>
      <p className="hint">{crashed ? t('crashfix.bisect.crashedNow') : t('crashfix.bisect.howTo')}</p>
      <div className="row">
        {state.backOn?.length ? (
          <button className="btn primary sm" disabled={busy} onClick={() => void act('state', 'play')}>
            {spin ?? <Play />} {t('crashfix.bisect.play')}
          </button>
        ) : (
          <>
            <button className={`btn sm${crashed ? ' primary' : ''}`} disabled={busy} onClick={() => void act('crashed')}>
              {spin ?? <AlertTriangle />} {t('crashfix.bisect.crashed')}
            </button>
            <button className={`btn sm${crashed ? '' : ' primary'}`} disabled={busy} onClick={() => void act('worked')}>
              {spin ?? <Check />} {t('crashfix.bisect.worked')}
            </button>
            <button className="btn sm ghost" disabled={busy} onClick={() => void act('state', 'play')}>
              <Play /> {t('crashfix.bisect.play')}
            </button>
          </>
        )}
        <span className="grow" />
        <button className="btn sm ghost" disabled={busy} onClick={() => void act('stop', 'close')}>
          <Undo2 /> {t('crashfix.bisect.stop')}
        </button>
      </div>
    </div>
  )
}
