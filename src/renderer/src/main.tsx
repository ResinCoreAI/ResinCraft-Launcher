import ErrorBoundary from './components/ErrorBoundary'
import { lazy, StrictMode, Suspense, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import App from './App'
import { restoreLanguage, setLanguage, useLanguage } from './i18n'
import { pushStreamStrings } from './streamText'
import { StoreProvider, useStore } from './store'
import { installDesktopBehaviour } from './desktop'
import { watchMemory } from './memory'
import { api, isTauri } from './api'
import './fonts'
import './styles.css'
import './playful.css'
import './i18n/fonts.css'

/** The in-game mod store's window (src-tauri/src/overlay.rs), or ?overlay in the browser preview: only the store. */
const overlay = (window as { __RESIN_OVERLAY__?: boolean }).__RESIN_OVERLAY__ === true || (!isTauri && new URLSearchParams(location.search).has('overlay'))
const Overlay = lazy(() => import('./pages/Overlay'))
if (overlay) document.documentElement.classList.add('overlay-mode')
/** The stream panel over the game (src-tauri/src/stream/window.rs), or ?stream in the browser preview: chat and alerts only. */
const stream = (window as { __RESIN_STREAM__?: boolean }).__RESIN_STREAM__ === true || (!isTauri && new URLSearchParams(location.search).has('stream'))
const StreamPanel = lazy(() => import('./pages/StreamPanel'))
if (stream) document.documentElement.classList.add('stream-mode')
/** "AI playing" over a Horizon game (src-tauri/src/game/agent_badge.rs), or ?agent in the browser preview. */
const agent = (window as { __RESIN_AGENT__?: boolean }).__RESIN_AGENT__ === true || (!isTauri && new URLSearchParams(location.search).has('agent'))
const AgentBadge = lazy(() => import('./pages/AgentBadge'))
if (agent) document.documentElement.classList.add('stream-mode', 'agent-mode')

/** Follows the Language setting; the whole UI re-renders in the new language when it changes. */
function Localized() {
  const { settings } = useStore()
  const lang = useLanguage()
  useEffect(() => {
    if (settings) void setLanguage(settings.language)
  }, [settings?.language])
  // The OBS page's alerts read in the launcher's language (src-tauri/src/stream/obs.rs).
  useEffect(() => {
    if (!overlay) pushStreamStrings()
  }, [lang])
  // Re-mounting on a language change is simplest: every t() call runs again, and it happens rarely.
  if (overlay)
    return (
      <Suspense fallback={null}>
        <Overlay key={lang} />
      </Suspense>
    )
  return <App key={lang} />
}

/** Once, after the move to https: keeps every entry of the old origin's storage that isn't set here yet. */
async function carryStorage() {
  try {
    const old = await api.app.storageImport()
    for (const [k, v] of Object.entries(old ?? {})) if (localStorage.getItem(k) === null) localStorage.setItem(k, v)
  } catch {
    // Nothing to carry over: the launcher starts as it is.
  }
}

// Hot reload re-runs this file during development; reuse the existing root instead of creating a second one.
const holder = window as unknown as { __resinRoot?: Root }

// The panel over the game keeps its own size: no interface zoom there.
if (!stream && !agent) installDesktopBehaviour()
// The store's window is short-lived and shares the launcher's storage: the main window does both of these.
if (!overlay && !stream && !agent) watchMemory()
void (overlay || stream || agent ? Promise.resolve() : carryStorage())
  .then(() => restoreLanguage())
  .finally(() =>
    (holder.__resinRoot ??= createRoot(document.getElementById('root')!)).render(
      <StrictMode>
        <ErrorBoundary>
          {agent ? (
            <Suspense fallback={null}>
              <AgentBadge />
            </Suspense>
          ) : stream ? (
            // Light: no launcher store, only the panel (its language is the one restoreLanguage read).
            <Suspense fallback={null}>
              <StreamPanel />
            </Suspense>
          ) : (
            <StoreProvider>
              <Localized />
            </StoreProvider>
          )}
        </ErrorBoundary>
      </StrictMode>
    )
  )
