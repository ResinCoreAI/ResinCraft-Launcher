import { buildKind } from './versionName'
import { ALL_THEMES_EVENT, setDevBuild } from './themes'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { AccountView, AppInfo, ContentKind, GameEvent, Instance, LogLine, QuickJoinRequest, Settings, TaskInfo } from '@shared/types'
import { api } from './api'
import { t, type EngineError } from './i18n'
import { controllerBeforeLaunch, watchControllerDisconnect } from './controllerAuto'
import { appliedText, removedCopyText, watchRemovedCopies } from './sharedState'
import { showTheme } from './customTheme'
import { askNativeBuild } from './components/HorizonNative'
import { askPackGate } from './components/PackGate'
import { askMemoryCheck } from './components/MemoryCheck'
import { playSound } from './sounds'

export type Route =
  | { page: 'home' }
  | { page: 'library' }
  | { page: 'client' }
  | { page: 'instance'; id: string; tab?: 'content' | 'worlds' | 'servers' | 'screenshots' | 'notes' | 'files' | 'logs' | 'options' | 'settings' | 'share' | 'page' }
  /** `query`: what to search for as it opens (from the quick search). */
  | { page: 'discover'; kind?: ContentKind; instanceId?: string; build?: boolean; query?: string; project?: string }
  | { page: 'accounts' }
  | { page: 'servers'; id?: string; fromInstance?: string }
  | { page: 'bedrock' }
  | { page: 'horizon' }
  /** `add`: a server from a resincraft://join link, ready to add; `friendCode`: from a resincraft://friend link;
   * `focus: 'friends'`: scrolled to Play with friends (a friend's world joined from chat). */
  | { page: 'quickjoin'; add?: { name: string; address: string; edition: 'java' | 'bedrock' }; friendCode?: string; focus?: 'friends' }
  | { page: 'admin' }
  | { page: 'store' }
  /** The public server list. */
  | { page: 'findservers' }
  /** `section`: the section to open at (its element id); `find`: a setting in it, by its label as shown. */
  | { page: 'settings'; section?: string; find?: string }
  /** Report a problem (pages/Report.tsx); the crash window fills in `type`, `title` and `message`. */
  | { page: 'report'; type?: 'bug' | 'crash' | 'idea' | 'question' | 'down'; title?: string; message?: string }
  /** Whether the services the launcher depends on answer right now (pages/Status.tsx). */
  | { page: 'status' }
  /** Mail from ResinCraft to the active account (pages/Inbox.tsx). */
  | { page: 'inbox' }
  /** Clips (beta, pages/Clips.tsx); `open`: a clip to play as it opens. */
  | { page: 'clips'; open?: string }

export type GameState = GameEvent['state']

/** One start of an instance (an instance can run once per account at a time). Ended runs stay for their log. */
export interface Run {
  runId: string
  accountId: string
  username: string
  state: GameState
}

export const isLive = (r: Run) => r.state === 'running' || r.state === 'preparing'

export interface Toast {
  id: number
  kind: 'success' | 'error' | 'info'
  text: string
  /** A button on the toast (it then stays longer); pressing it also dismisses the toast. */
  action?: ToastAction
}

export interface ToastAction {
  label: string
  run: () => void
}

interface Store {
  route: Route
  go: (r: Route) => void
  info?: AppInfo
  settings?: Settings
  /** The first load of instances and accounts has finished (so "none yet" really means none). */
  ready: boolean
  updateSettings: (p: Partial<Settings>) => Promise<void>
  instances: Instance[]
  refreshInstances: () => Promise<void>
  /**
   * Deletes instances without waiting: they leave every list at once and go to the Recycle Bin in the background.
   * One the engine refuses (its game is running) comes back, with the reason. Resolves with the ids that failed.
   */
  removeInstances: (ids: string[]) => Promise<string[]>
  accounts: AccountView[]
  activeAccount?: AccountView
  refreshAccounts: () => Promise<void>
  /** Makes an account the active one (the sidebar's switcher). */
  switchAccount: (id: string) => Promise<boolean>
  /** Per instance: running if any run is, else preparing if one is, else how the last run ended. */
  games: Record<string, GameState>
  /** Per instance: its runs, first run first. */
  runs: Record<string, Run[]>
  /** `accountId`: play once as that account instead of the active one. */
  play: (id: string, accountId?: string) => Promise<void>
  /** Starts an instance straight into one of its singleplayer worlds (Minecraft 1.20+). */
  playWorld: (id: string, folder: string, accountId?: string) => Promise<void>
  /** Plays a world of instance `from` in instance `to`; it goes back to `from` when the game closes. */
  playWorldIn: (from: string, folder: string, to: string, accountId?: string) => Promise<void>
  /** Quick join: starts the request's instance straight into its server (Bedrock: opens Minecraft). False on error. */
  join: (req: QuickJoinRequest) => Promise<boolean>
  /** Starts the instance into the friend's world the tunnel leads to. False on error. */
  joinFriend: (instanceId: string) => Promise<boolean>
  /** `runId`: stop only that run; otherwise every run of the instance. */
  stop: (id: string, runId?: string) => Promise<void>
  /** Closes a run's game (it saves) and starts it again where the player was, so changed mods count. False on error. */
  restart: (id: string, runId: string) => Promise<boolean>
  toasts: Toast[]
  toast: (text: string, kind?: Toast['kind'], action?: ToastAction) => void
  dismiss: (id: number) => void
  newInstanceOpen: boolean
  setNewInstanceOpen: (v: boolean) => void
}

const Ctx = createContext<Store | null>(null)
const MAX_LOG = 5000

/** A console line with a number of its own, so a long log that drops its oldest lines keeps the others' keys (with
 * index keys every shown line changed on each batch once the log was full). */
export type ShownLine = LogLine & { n: number }
let lineSeq = 0
/** Numbers lines as they arrive, for `ShownLine`. */
export const numberLines = (lines: LogLine[]): ShownLine[] => lines.map((l) => ({ ...l, n: ++lineSeq }))

interface Logs {
  /** Per run id (the first run's id is the instance id). */
  logs: Record<string, ShownLine[]>
  clearLogs: (runId: string) => void
}

// Tasks (up to 10 updates a second each while downloading) and game logs (a batch every 120 ms while a game runs)
// have contexts of their own: in the store's they made every component that reads the store draw again with each one.
const TasksCtx = createContext<TaskInfo[]>([])
const LogsCtx = createContext<Logs | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<Route>({ page: 'home' })
  const [info, setInfo] = useState<AppInfo>()
  const [settings, setSettings] = useState<Settings>()
  const [allInstances, setInstances] = useState<Instance[]>([])
  // Deleted from the UI, still being moved to the Recycle Bin: hidden everywhere until the engine is done.
  const [removing, setRemoving] = useState<Set<string>>(new Set())
  const instances = useMemo(() => (removing.size ? allInstances.filter((i) => !removing.has(i.id)) : allInstances), [allInstances, removing])
  const [accounts, setAccounts] = useState<AccountView[]>([])
  const [ready, setReady] = useState(false)
  const [runs, setRuns] = useState<Record<string, Run[]>>({})
  // Play pressed, no "preparing" from the engine yet (it may be refreshing the account's token first).
  const [starting, setStarting] = useState<Record<string, number>>({})
  const [logs, setLogs] = useState<Record<string, ShownLine[]>>({})
  const [tasks, setTasks] = useState<TaskInfo[]>([])
  const [toasts, setToasts] = useState<Toast[]>([])
  const [newInstanceOpen, setNewInstanceOpen] = useState(false)
  const toastId = useRef(0)

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), [])
  const toast = useCallback(
    (text: string, kind: Toast['kind'] = 'success', action?: ToastAction) => {
      // A cancelled task already says so in the dock; its "Cancelled" error (alone, or after "{title}: ") needs no
      // second message.
      const cancelled = t('engine.task.cancelled')
      if (kind === 'error' && (text === cancelled || text.endsWith(`: ${cancelled}`) || text.endsWith(`：${cancelled}`))) return
      const id = ++toastId.current
      // Its sound gives way to a more specific one for the same moment (sounds/index.ts).
      playSound(kind === 'success' ? 'success' : kind === 'error' ? 'error' : 'notify')
      setToasts((t) => [...t.slice(-3), { id, kind, text, action }])
      setTimeout(() => dismiss(id), action ? 30_000 : kind === 'error' ? 9000 : 4000)
    },
    [dismiss]
  )

  // Controller mode: the controller mods it turned on go off again when the last controller disconnects.
  useEffect(() => watchControllerDisconnect((text) => toast(text, 'success')), [toast])
  // Shared instances: a copy deleted because its owner chose so (left, removed, deleted), with its kept files.
  useEffect(
    () =>
      watchRemovedCopies((n) => {
        const kept = n.kept
        toast(removedCopyText(n), n.stayed ? 'error' : 'info', kept ? { label: t('sharedInst.removedCopy.open'), run: () => void api.sharedInst.openKept(kept) } : undefined)
        void api.instances.list().then(setInstances)
      }),
    [toast]
  )
  // Shared instances: someone else's change landed (quietly: no "Updating…" for a config or a mod or two).
  useEffect(
    () =>
      api.sharedInst.changesApplied((e) => {
        const text = appliedText(e)
        if (text) toast(text, 'info')
      }),
    [toast]
  )

  const refreshInstances = useCallback(async () => setInstances(await api.instances.list()), [])
  const removeInstances = useCallback(
    async (ids: string[]) => {
      setRemoving((r) => new Set([...r, ...ids]))
      const failed: string[] = []
      for (const id of ids) {
        try {
          await api.instances.remove(id)
        } catch (e) {
          failed.push(id)
          toast((e as Error).message, 'error')
        }
      }
      if (failed.length < ids.length) playSound('delete')
      await refreshInstances().catch(() => {})
      setRemoving((r) => new Set([...r].filter((id) => !ids.includes(id))))
      return failed
    },
    [refreshInstances, toast]
  )
  const refreshAccounts = useCallback(async () => setAccounts(await api.accounts.list()), [])
  // An install put a new instance on disk (its card shows the install's progress), or a failed one took it away.
  useEffect(() => api.on.listChanged((what) => what === 'instances' && void refreshInstances().catch(() => {})), [refreshInstances])
  // Shown at once (a switch flips as it's clicked), then saved; if saving fails, it goes back and the error is raised.
  const updateSettings = useCallback(async (p: Partial<Settings>) => {
    let before: Settings | undefined
    setSettings((s) => {
      before = s
      return s ? { ...s, ...p } : s
    })
    try {
      setSettings(await api.settings.set(p))
    } catch (e) {
      setSettings(before)
      throw e
    }
  }, [])

  useEffect(() => {
    void api.app.info().then((i) => {
      setInfo(i)
      setDevBuild(i.dev || buildKind(i.version) === 'dev')
    })
    void api.settings.get().then(setSettings)
    void Promise.allSettled([refreshInstances(), refreshAccounts()]).then(() => {
      setReady(true)
      playSound('startup')
    })
    void api.instances.runs().then((list) => {
      const next: Record<string, Run[]> = {}
      for (const { instanceId, ...r } of list) (next[instanceId] ??= []).push(r)
      setRuns(next)
    })

    // Noticing a world opened to LAN (or an invite ending) wherever the player is in the launcher.
    let lanWorlds = 0
    // Each run's last state, so a repeated event doesn't play its sound again.
    const runStates = new Map<string, string>()
    const offs = [
      api.on.friends((s) => {
        if (s.worlds.length > lanWorlds && !s.invite) {
          toast(t('friends.lanSeen'), 'info', { label: t('friends.invite.start'), run: () => setRoute({ page: 'quickjoin' }) })
        }
        lanWorlds = s.worlds.length
        if (s.ended && !s.invite) toast(t(`friends.ended.${s.ended}`), 'info')
      }),
      api.on.task((t) => {
        setTasks((list) => [...list.filter((x) => x.id !== t.id), t])
        if (t.state === 'error') playSound('download-failed')
        if (t.state !== 'running') setTimeout(() => setTasks((list) => list.filter((x) => x.id !== t.id)), t.state === 'error' ? 8000 : 1500)
      }),
      api.on.game((e) => {
        const run: Run = { runId: e.runId, accountId: e.accountId, username: e.username, state: e.state }
        setRuns((all) => {
          const list = all[e.instanceId] ?? []
          const at = list.findIndex((r) => r.runId === e.runId)
          const next = at < 0 ? [...list, run].sort((a, b) => runOrder(a.runId) - runOrder(b.runId)) : list.map((r, i) => (i === at ? run : r))
          return { ...all, [e.instanceId]: next }
        })
        if (runStates.get(e.runId) !== e.state) {
          runStates.set(e.runId, e.state)
          if (e.state === 'running') playSound('game-start')
          else if (e.state === 'stopped') playSound('game-closed')
          else if (e.state === 'crashed') playSound('game-crash')
        }
        // A new start of this run slot begins with an empty log.
        if (e.state === 'preparing') setLogs((l) => ({ ...l, [e.runId]: [] }))
        if (e.state === 'stopped' || e.state === 'crashed') void refreshInstances()
        // A crash opens the "Minecraft crashed" window (CrashFixer) instead of a toast.
      }),
      api.on.log((e) =>
        setLogs((l) => {
          const id = e.runId ?? e.instanceId
          const next = [...(l[id] ?? []), ...numberLines(e.lines)]
          return { ...l, [id]: next.length > MAX_LOG ? next.slice(-MAX_LOG) : next }
        })
      )
    ]
    return () => offs.forEach((off) => off())
  }, [refreshInstances, refreshAccounts, toast])

  // Theme: the holiday's while it lasts, else the setting (the OS's light or dark for "system"). Checked again
  // every hour, so a launcher left open switches when the holiday starts or ends.
  useEffect(() => {
    if (!settings) return
    const media = window.matchMedia('(prefers-color-scheme: light)')
    const apply = () => {
      showTheme(settings, media.matches)
      const css = getComputedStyle(document.documentElement)
      void api.app.setTitleBar(css.getPropertyValue('--bg').trim(), css.getPropertyValue('--text-dim').trim()).catch(() => {})
    }
    apply()
    media.addEventListener('change', apply)
    window.addEventListener(ALL_THEMES_EVENT, apply)
    const hourly = window.setInterval(apply, 60 * 60 * 1000)
    return () => (media.removeEventListener('change', apply), window.removeEventListener(ALL_THEMES_EVENT, apply), window.clearInterval(hourly))
  }, [settings?.theme, settings?.seasonalThemes, settings?.seasonOff, settings?.customThemes])

  // The player's own CSS, after the app's so it wins.
  useEffect(() => {
    let tag = document.getElementById('custom-theme') as HTMLStyleElement | null
    if (!tag) {
      tag = document.createElement('style')
      tag.id = 'custom-theme'
      document.head.appendChild(tag)
    }
    // A plain `:root` loses to the themes' `:root[data-theme='…']`; as `:root[data-theme]` it ties, and comes later.
    tag.textContent = (settings?.customCss ?? '').replace(/:root(?![\w[-])/g, ':root[data-theme]')
  }, [settings?.customCss])

  /** Runs a launch, showing the instance as preparing until the engine reports in. `rejoin`: the same join with
   * another instance, for a server that takes players only on its own pack (the pack dialog installs it first). */
  const start = useCallback(
    async (id: string | undefined, launch: () => Promise<void>, rejoin?: (instanceId: string) => Promise<void>): Promise<boolean> => {
      const bump = (n: number) => id && setStarting((s) => ({ ...s, [id]: Math.max(0, (s[id] ?? 0) + n) }))
      bump(1)
      try {
        // Controller mode: the game's controller mod on (or off again with no controller) before it starts.
        if (id) {
          const told = await controllerBeforeLaunch(id)
          if (told) toast(told.text, told.error ? 'error' : 'success')
        }
        try {
          await launch()
        } catch (e) {
          // The server takes players only on its owner's pack: the pack dialog installs it, then the same join with it.
          if ((e as EngineError).key === 'packGate.needsPack' && rejoin) {
            const other = await askPackGate((e as EngineError).message, (e as EngineError).params ?? {})
            if (!other) return false
            await rejoin(other)
            return true
          }
          // More memory than this PC can give, or than is free now: the memory dialog, then the same start again.
          const key = (e as EngineError).key ?? ''
          if (key.startsWith('memory.') && key !== 'memory.lowEndRunning') {
            const target = String((e as EngineError).params?.instance ?? id ?? '')
            const answer = await askMemoryCheck((e as EngineError).message, (e as EngineError).params ?? {})
            if (answer.kind === 'cancel' || !target) return false
            if (answer.never) await api.instances.update(target, { memoryWarningOff: true })
            if (answer.kind === 'use') await api.instances.update(target, { memoryMb: answer.mb })
            if (answer.kind === 'lowEnd') await api.instances.lowEnd(target)
            // Lighter settings or "start anyway" don't change the memory, so the check lets this one start through.
            if (answer.kind !== 'use') await api.instances.memoryOnce(target)
            await launch()
            return true
          }
          // A Horizon instance's native mods aren't built: the build dialog (with its warning) first, then again.
          if (!id || (e as EngineError).key !== 'horizon.nativeNeedsBuild') throw e
          const answer = await askNativeBuild(id)
          if (answer === 'cancel') return false
          if (answer === 'skip') await api.horizon.nativeSkipOnce(id)
          await launch()
        }
        return true
      } catch (e) {
        // The mod scanner stopped it: its own window says what it found (ThreatDialog.tsx).
        if ((e as EngineError).key === 'scan.blocked') return false

        toast((e as Error).message, 'error')
        // Missing account is the most common first-run problem; take the user straight there.
        const { key, message } = e as EngineError
        if (key === 'horizon.needsOwner') setRoute({ page: 'accounts' })
        else if (key ? key.startsWith('accounts.') && key !== 'accounts.bedrockOnly' : /sign in|account/i.test(message)) setRoute({ page: 'accounts' })
        return false
      } finally {
        bump(-1)
      }
    },
    [toast]
  )
  const play = useCallback(async (id: string, accountId?: string) => void (await start(id, () => api.instances.launch(id, accountId))), [start])
  const playWorld = useCallback(
    async (id: string, folder: string, accountId?: string) => void (await start(id, () => api.worlds.play(id, folder, accountId))),
    [start]
  )
  const playWorldIn = useCallback(
    async (from: string, folder: string, to: string, accountId?: string) => void (await start(to, () => api.worlds.playIn(from, folder, to, accountId))),
    [start]
  )
  const join = useCallback(
    (req: QuickJoinRequest) => start(req.instanceId, () => api.quickjoin.join(req), (instanceId) => api.quickjoin.join({ ...req, instanceId })),
    [start]
  )
  const joinFriend = useCallback(
    (instanceId: string) => start(instanceId, () => api.friends.join({ instanceId }), (other) => api.friends.join({ instanceId: other })),
    [start]
  )

  const stop = useCallback(async (id: string, runId?: string) => api.instances.kill(id, runId), [])
  const restart = useCallback((id: string, runId: string) => start(id, () => api.instances.restart(id, runId)), [start])
  const clearLogs = useCallback((runId: string) => setLogs((l) => ({ ...l, [runId]: [] })), [])

  const switchAccount = useCallback(
    async (id: string) => {
      try {
        await api.accounts.setActive(id)
        await refreshAccounts()
        return true
      } catch (e) {
        toast((e as Error).message, 'error')
        return false
      }
    },
    [refreshAccounts, toast]
  )

  const games = useMemo(() => {
    const out: Record<string, GameState> = {}
    for (const [id, list] of Object.entries(runs)) {
      if (list.some((r) => r.state === 'running')) out[id] = 'running'
      else if (list.some((r) => r.state === 'preparing')) out[id] = 'preparing'
      else if (list.length) out[id] = list.some((r) => r.state === 'crashed') ? 'crashed' : 'stopped'
    }
    for (const [id, n] of Object.entries(starting)) if (n > 0 && out[id] !== 'running') out[id] = 'preparing'
    return out
  }, [runs, starting])

  const go = useCallback((r: Route) => {
    setRoute(r)
    document.querySelector('.content')?.scrollTo({ top: 0 })
  }, [])

  const value = useMemo<Store>(
    () => ({
      route,
      go,
      info,
      settings,
      ready,
      updateSettings,
      instances,
      refreshInstances,
      removeInstances,
      accounts,
      activeAccount: accounts.find((a) => a.active) ?? accounts[0],
      refreshAccounts,
      switchAccount,
      games,
      runs,
      play,
      playWorld,
      playWorldIn,
      join,
      joinFriend,
      stop,
      restart,
      toasts,
      toast,
      dismiss,
      newInstanceOpen,
      setNewInstanceOpen
    }),
    [
      route,
      go,
      info,
      settings,
      ready,
      updateSettings,
      instances,
      refreshInstances,
      removeInstances,
      accounts,
      refreshAccounts,
      switchAccount,
      games,
      runs,
      play,
      playWorld,
      playWorldIn,
      join,
      joinFriend,
      stop,
      restart,
      toasts,
      toast,
      dismiss,
      newInstanceOpen
    ]
  )

  const logsValue = useMemo<Logs>(() => ({ logs, clearLogs }), [logs, clearLogs])

  return (
    <Ctx.Provider value={value}>
      <TasksCtx.Provider value={tasks}>
        <LogsCtx.Provider value={logsValue}>{children}</LogsCtx.Provider>
      </TasksCtx.Provider>
    </Ctx.Provider>
  )
}

/** Run 1 is the instance id; later runs end in `~2`, `~3`… */
function runOrder(runId: string): number {
  const m = /~(\d+)$/.exec(runId)
  return m ? Number(m[1]) : 1
}

export function useStore(): Store {
  const s = useContext(Ctx)
  if (!s) throw new Error('useStore outside StoreProvider')
  return s
}

/** The tasks in the dock (running, and finished ones for a moment). */
export function useTasks(): TaskInfo[] {
  return useContext(TasksCtx)
}

/** Game logs per run, and clearing one. */
export function useLogs(): Logs {
  const l = useContext(LogsCtx)
  if (!l) throw new Error('useLogs outside StoreProvider')
  return l
}

/** Progress (0..1) of the preparation task for an instance, if one is running. */
export function useInstanceTask(id: string): TaskInfo | undefined {
  const tasks = useTasks()
  return tasks.find((t) => t.instanceId === id && t.state === 'running')
}
