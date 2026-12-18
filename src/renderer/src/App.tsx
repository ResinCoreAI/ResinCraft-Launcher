import {
  Activity,
  Clapperboard,
  ChevronDown,
  ChevronRight,
  Compass,
  Gauge,
  Home as HomeIcon,
  Layers,
  Mail,
  Radar,
  Server,
  Settings as SettingsIcon,
  Shield,
  ShoppingBag,
  Smartphone,
  Tv,
  Users,
  Wallet,
  Zap
} from 'lucide-react'
import { OpenLinks } from './components/OpenLinks'
import { OwnerReportsHost } from './components/OwnerReports'
import { useGamepad } from './gamepad'
import { bigScreenPrefs, setBigScreen, toggleBigScreen, useBigScreen } from './bigScreen'
import { Fragment, lazy, Suspense, useEffect, type ComponentType, type ReactNode } from 'react'
import type { AccountView } from '@shared/types'
import { accountKindShort, Avatar, ContextMenuHost, Dock, Logo, openMenuBelow, type ContextEntry } from './components/ui'
import DropImport from './components/DropImport'
import { LibraryChooserHost } from './components/GameLibraries'
import OpenFiles from './components/OpenFiles'
import WindowControls from './components/WindowControls'
import QuickSearch from './components/QuickSearch'
import InstanceDock from './components/InstanceDock'
import { ToTop } from './components/ToTop'
import LaunchScreen from './components/LaunchScreen'
import PageGuide from './components/PageGuide'
import HeaderNav from './components/HeaderNav'
import { UpdateBanner, UpdateTitleButton } from './components/Updates'
import { useRemoteActions } from './components/RemoteControl'
import ThemeDecor, { SidebarPumpkin } from './components/ThemeDecor'
import EasterEgg from './components/EasterEgg'
import ThemeAmbient from './components/ThemeAmbient'
import CrashFixer from './components/CrashFixer'
import ThreatDialog from './components/ThreatDialog'
import { NativeBuildHost } from './components/HorizonNative'
import { PackGateHost } from './components/PackGate'
import { MemoryCheckHost } from './components/MemoryCheck'
import { PackUpdatesBanner } from './components/PackUpdates'
import { JoinAnswersNotice } from './components/ServerList'
import { RelayWatcher } from './components/ServerRelay'
import { SharePageWatch } from './components/SharePage'
import { api, isTauri } from './api'
import NewInstanceModal from './components/NewInstanceModal'
import Home from './pages/Home'
import Library from './pages/Library'
import { useStore, type Route } from './store'
import { onClipsEvent, useClips } from './clipsState'
import { engineError, t, type Key } from './i18n'
import { hasBedrockApp } from './platform'
import { useAdminStatus } from './adminStatus'
import { setThemeAdmin } from './themes'
import { useInboxBadge, useInboxWatch } from './inboxState'
import { Celebrate } from './components/Celebrate'
import ErrorBoundary from './components/ErrorBoundary'
import { onPopupOpen, showChat, useChatWatch } from './chatState'
import { CallDock } from './components/chat/VoiceCall'
import { useClassicLayout } from './classicLayoutState'
import { ClassicSidebar, ClassicTopBar } from './components/ClassicShell'
import './classic.css'
import { money, useStoreOpen, useWalletOf } from './storeStatus'
import './resin-credit.css'
import { decideWelcome, useWelcome } from './welcomeState'
import { ResinClashWatch, ResinLinkWatch } from './components/ResinAccounts'
import { SendToChatHost } from './components/chat/SendToChat'
import { HostInviteHost } from './components/HostInvite'
import { Snow } from './components/Snow'
import { plainEmoji } from './components/chat/chatEmoji'
import { playSound } from './sounds'

/**
 * A page whose code loads apart from the launcher's start: on its first visit, or before that with `preload`. Once
 * its code is in, the page shows at once; a page still loading would show only after React's 300 ms wait.
 */
function page<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let loaded: ComponentType<P> | undefined
  const get = () => load().then((m) => ((loaded = m.default), m))
  const Lazy = lazy(get)
  const Page = (props: P) => {
    const Shown = loaded ?? Lazy
    return <Shown {...props} />
  }
  Page.preload = () => void get().catch(() => {})
  return Page
}

// Home and the Library are where the launcher opens; every other page (and what only it uses, like the theme
// editor in Settings) is read a moment after the start (`preloadPages`), so starting up parses less and a page
// still opens at once.
const Servers = page(() => import('./pages/Servers'))
const BigScreen = page(() => import('./components/BigScreen'))
const InstancePage = page(() => import('./pages/InstancePage'))
const Discover = page(() => import('./pages/Discover'))
const QuickJoin = page(() => import('./pages/QuickJoin'))
const Accounts = page(() => import('./pages/Accounts'))
const Bedrock = page(() => import('./pages/Bedrock'))
const Horizon = lazy(() => import('./pages/Horizon'))
const SettingsPage = page(() => import('./pages/SettingsPage'))
const StorePage = lazy(() => import('./pages/Store'))
const FindServers = page(() => import('./pages/FindServers'))
const Report = lazy(() => import('./pages/Report'))
const Status = lazy(() => import('./pages/Status'))
const Admin = lazy(() => import('./pages/Admin'))
const Inbox = page(() => import('./pages/Inbox'))
// Clips (beta): only once it's turned on in Settings.
const Clips = lazy(() => import('./pages/Clips'))
const Client = lazy(() => import('./pages/Client'))
// Only a brand-new launcher (or Settings → About) ever shows it.
const Welcome = lazy(() => import('./components/Welcome'))

/** The pages the header and an instance open, read one by one while the launcher has nothing else to do. */
function preloadPages() {
  const pages = [InstancePage, Discover, SettingsPage, Servers, QuickJoin, FindServers, Accounts, Bedrock, BigScreen]
  const next = () => {
    const p = pages.shift()
    if (!p) return
    p.preload()
    requestIdleCallback(next, { timeout: 2000 })
  }
  window.setTimeout(() => requestIdleCallback(next, { timeout: 2000 }), 1500)
}

/**
 * The header's pages, in three groups: `play` (what you already have) and `get` (where more comes from) are its
 * links; `you` (your accounts and the launcher itself) sits at its right end, as icons and the account's menu.
 */
const NAV: { page: Route['page']; label: Key; icon: ReactNode; group: 'play' | 'get' | 'you' }[] = [
  { page: 'home', label: 'nav.home', icon: <HomeIcon />, group: 'play' },
  { page: 'library', label: 'nav.library', icon: <Layers />, group: 'play' },
  { page: 'quickjoin', label: 'quickjoin.nav', icon: <Zap />, group: 'play' },
  // The public server list: somewhere new to play.
  { page: 'findservers', label: 'servers.find.nav', icon: <Radar />, group: 'play' },
  { page: 'bedrock', label: 'nav.bedrock', icon: <Smartphone />, group: 'play' },
  // Clips (beta): shown while it's on in Settings (or open).
  { page: 'clips', label: 'clips.nav', icon: <Clapperboard />, group: 'play' },
  // ResinCraft Client: Resin HUD and Resin Tweaks for every game (pages/Client.tsx). Last of its group, so the
  // other pages keep their Ctrl+number.
  { page: 'client', label: 'client.nav', icon: <Gauge />, group: 'play' },
  // Horizon's own launcher (pages/Horizon.tsx) is hidden: Horizon instances and servers don't need it.
  { page: 'discover', label: 'nav.discover', icon: <Compass />, group: 'get' },
  { page: 'servers', label: 'servers.nav', icon: <Server />, group: 'get' },
  // While ResinCraft Relay sells add-ons and packs (useStoreOpen).
  { page: 'store', label: 'servers.store.nav', icon: <ShoppingBag />, group: 'get' },
  { page: 'accounts', label: 'nav.accounts', icon: <Users />, group: 'you' },
  // Mail from ResinCraft: shown once the relay answers for the active account (useInboxWatch).
  { page: 'inbox', label: 'inbox.nav', icon: <Mail />, group: 'you' },
  { page: 'settings', label: 'nav.settings', icon: <SettingsIcon />, group: 'you' },
  // Only for ResinCraft Relay's admin accounts (useAdminStatus).
  { page: 'admin', label: 'servers.admin.nav', icon: <Shield />, group: 'you' }
]

/** The header's account menu: switch the active account right here, or go manage them. */
function accountMenu(accounts: AccountView[], pick: (a: AccountView) => void, manage: () => void): ContextEntry[] {
  return [
    ...accounts.map((a) => ({
      label: a.username,
      icon: <Avatar account={a} size={22} />,
      hint: t(accountKindShort(a)),
      checked: a.active,
      onSelect: () => !a.active && pick(a)
    })),
    '-',
    { label: t('account.manage'), icon: <Users />, onSelect: manage }
  ]
}

export default function App() {
  const { route, go, instances, games, accounts, activeAccount, switchAccount, toast, newInstanceOpen, setNewInstanceOpen, settings, ready } = useStore()
  const welcome = useWelcome()
  useEffect(() => {
    if (ready) decideWelcome(!accounts.length && !instances.length)
    if (ready) preloadPages()
  }, [ready])
  useRemoteActions()
  // Discord's presence while no game runs says what the player is doing here (discord.rs `page_lines`). Sent once
  // the page has settled for a moment: Discord only takes a few changes a minute.
  const presenceName = route.page === 'instance' ? instances.find((i) => i.id === route.id)?.name : undefined
  const presenceKind = route.page === 'discover' ? (route.kind ?? null) : null
  useEffect(() => {
    const timer = window.setTimeout(() => void api.app.discordPage(route.page, presenceKind, presenceName ?? null).catch(() => {}), 1200)
    return () => window.clearTimeout(timer)
  }, [route.page, presenceKind, presenceName])
  useGamepad(
    settings?.gamepad !== false,
    (name) => {
      // Big screen mode by itself when a controller connects, if the player asked for that.
      if (bigScreenPrefs().autoController) void setBigScreen(true)
      else toast(t('gamepad.connected', { name }))
    },
    () => go({ page: 'home' })
  )
  const bigScreen = useBigScreen()
  // F11: big screen mode on or off.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'F11') return
      e.preventDefault()
      void toggleBigScreen()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const isAdmin = useAdminStatus()
  // Relay admins get Settings → Appearance → Show all themes, like Dev builds (themes.ts).
  useEffect(() => setThemeAdmin(isAdmin), [isAdmin])
  const classic = useClassicLayout()
  const storeOpen = useStoreOpen()
  // Resin Credit of the active account, under its name in the header (while its relay has it on).
  const credit = useWalletOf(activeAccount?.type === 'msa' ? activeAccount.uuid : undefined)
  // The Inbox's unread count, asked now and then; new mail says so unless the Inbox is open.
  useInboxWatch(activeAccount?.type === 'msa' || activeAccount?.type === 'resin' ? activeAccount.id : undefined, (count) => {
    playSound('mail')
    if (route.page !== 'inbox') toast(t('inbox.newMail', { count }), 'info')
  })
  // A chat's Windows pop-up clicked: to the Inbox, on that chat.
  useEffect(() => onPopupOpen(() => go({ page: 'inbox' })), [go])
  // Friends and chat: messages arrive live; one from someone says so unless that chat is on screen.
  useChatWatch(activeAccount?.type === 'msa' || activeAccount?.type === 'resin' ? activeAccount.id : undefined, (m, name) => {
    const body = plainEmoji(m.body)
    const text = m.kind === 'gift' ? t('chat.giftToast', { name }) : t('chat.newMessage', { name, text: body.length > 80 ? `${body.slice(0, 80)}…` : body })
    toast(text, 'info', {
      label: t('chat.openChat'),
      run: () => {
        showChat(m.conv)
        go({ page: 'inbox' })
      }
    })
  })
  const mail = useInboxBadge()
  // Clips (beta): a saved clip says so (with Watch); a failed one says why.
  const clips = useClips()
  useEffect(
    () =>
      onClipsEvent((e) => {
        if (e.state === 'saved' && e.clip.trigger !== 'trim')
          toast(t('clips.saved'), 'success', { label: t('clips.watch'), run: () => go({ page: 'clips', open: e.clip.id }) })
        if (e.state === 'failed') toast(engineError(e.error).message, 'error')
      }),
    [go, toast]
  )
  const clipsRec = !!clips.status?.recording
  const current = route.page === 'instance' ? 'library' : route.page
  const instance = route.page === 'instance' ? instances.find((i) => i.id === route.id) : undefined
  const nav = NAV.filter((n) => (n.page !== 'bedrock' || hasBedrockApp) && (n.page !== 'admin' || isAdmin) && (n.page !== 'store' || storeOpen) && (n.page !== 'inbox' || mail.available || route.page === 'inbox') && (n.page !== 'clips' || !!clips.settings?.enabled || route.page === 'clips'))
  const playing = Object.values(games).some((g) => g === 'running')
  // The quick search finds every header page, and the Status page (not in the header: it's for when something's
  // wrong, so it waits in Settings → About, Report a problem and here).
  const searchPages = [...nav.map((n) => ({ page: n.page, label: t(n.label), icon: n.icon })), { page: 'status' as const, label: t('status.title'), icon: <Activity /> }]

  // The window buttons float over the header's right end; it keeps clear of however wide they are just now
  // (an "Update" button joins them when there is one).
  useEffect(() => {
    const el = document.querySelector('.win-controls')
    if (!el) return
    const set = () => document.documentElement.style.setProperty('--win-w', `${Math.ceil(el.getBoundingClientRect().width)}px`)
    const ro = new ResizeObserver(set)
    ro.observe(el)
    set()
    return () => ro.disconnect()
  }, [])

  return (
    <div className={`app ${classic ? 'classic' : ''}`}>
      {/* The site header, which is also the window's title bar. It keeps the class it had as a left bar, so themes
          and custom CSS written for .sidebar still colour it. Its empty parts drag the window. */}
      {classic ? (
        <ClassicSidebar nav={nav} current={current} accountMenu={accountMenu} />
      ) : (
      <header className="sidebar" data-tauri-drag-region>
        <div className="brand" data-tauri-drag-region>
          <Logo />
          <div className="brand-name">ResinCraft</div>
        </div>

        <HeaderNav
          current={current}
          onGo={(page) => go({ page } as Route)}
          items={nav
            .filter((n) => n.group !== 'you')
            .map((n) => ({
              page: n.page,
              label: t(n.label),
              icon: n.icon,
              extra:
                n.page === 'clips' ? (
                  clipsRec ? <span className="live rec" title={t('clips.rec.dot')} /> : undefined
                ) : n.page === 'library' ? (
                  <>
                    {instances.length > 0 && <span className="count">{instances.length}</span>}
                    {playing && <span className="live" title={t('app.running')} />}
                  </>
                ) : undefined
            }))}
        />

        <div className="head-tools" data-tauri-drag-region>
          <QuickSearch pages={searchPages} />
          <button className="head-btn" data-guide="bigscreen" title={`${t('bigscreen.enter')} (F11)`} aria-label={t('bigscreen.enter')} onClick={() => void setBigScreen(true)}>
            <Tv />
          </button>
          {nav
            .filter((n) => n.group === 'you' && n.page !== 'accounts')
            .map((n) => (
              <button
                key={n.page}
                data-guide={n.page}
                className={`head-btn ${current === n.page ? 'active' : ''}`}
                title={t(n.label)}
                aria-label={t(n.label)}
                aria-current={current === n.page ? 'page' : undefined}
                onClick={() => go({ page: n.page } as Route)}
              >
                {n.icon}
                {n.page === 'inbox' && mail.unread > 0 && (
                  <span className="ib-badge" aria-label={t('inbox.unreadCount', { count: mail.unread })}>
                    {mail.unread > 99 ? '99+' : mail.unread}
                  </span>
                )}
              </button>
            ))}
          <button
            className={`account-chip ${current === 'accounts' ? 'active' : ''}`}
            title={accounts.length ? t('account.switch') : t('app.clickToSignIn')}
            aria-haspopup={accounts.length ? 'menu' : undefined}
            onClick={(e) => {
              if (!accounts.length) return go({ page: 'accounts' })
              const pick = (a: AccountView) => void switchAccount(a.id).then((ok) => ok && toast(t('account.switched', { name: a.username }), 'info'))
              openMenuBelow(e.currentTarget, accountMenu(accounts, pick, () => go({ page: 'accounts' })), e.detail === 0, t('account.switch'))
            }}
          >
            <Avatar account={activeAccount} size={26} />
            <div className="who">
              <b>{activeAccount?.username ?? t('app.notSignedIn')}</b>
              {credit && storeOpen && (
                <span className="rc-menu-balance" title={t('servers.wallet.title')}>
                  <Wallet /> {money(credit.balance, credit.currency)}
                </span>
              )}
            </div>
            {accounts.length > 0 && <ChevronDown className="chip-caret" />}
          </button>
        </div>
      </header>
      )}

      <main className="main">
        {classic && (
          <ClassicTopBar
            title={current === 'status' ? t('status.title') : t(nav.find((n) => n.page === current)?.label ?? 'nav.home')}
            searchPages={searchPages}
          />
        )}
        {/* The Inbox fills the whole sheet, like a chat app: no page margins, and no page scroll (its lists scroll). */}
        <div className={`content ${current === 'inbox' ? 'fill' : ''}`}>
          {/* The way back from an instance; it scrolls away with the page. (Classic: it's in the title bar.) */}
          {instance && !classic && (
            <div className="topbar">
              <div className="crumb">
                <button onClick={() => go({ page: 'library' })}>{t('nav.library')}</button>
                <ChevronRight size={14} />
                <b>{instance.name}</b>
              </div>
            </div>
          )}
          <ErrorBoundary resetKey={JSON.stringify(route)} onHome={() => go({ page: 'home' })}>
          <Suspense fallback={null}>
            {/* Another account: every page starts again, so what it shows (relay names, servers, FreeMcHosting, mail…)
                is that account's. Not the Accounts page, where the switch is made. */}
            <Fragment key={route.page === 'accounts' ? 'accounts' : (activeAccount?.id ?? '')}>
            {route.page === 'home' && <Home />}
            {route.page === 'library' && <Library />}
            {route.page === 'quickjoin' && <QuickJoin />}
            {route.page === 'instance' && <InstancePage key={`${route.id}:${route.tab ?? ''}`} id={route.id} tab={route.tab} />}
            {route.page === 'discover' && (
              <Discover
                key={`${route.instanceId ?? ''}${route.kind ?? ''}${route.query ?? ''}${route.project ?? ''}`}
                initialKind={route.kind}
                project={route.project}
                instanceId={route.instanceId}
                build={route.build}
                initialQuery={route.query}
              />
            )}
            {route.page === 'accounts' && <Accounts />}
            {route.page === 'bedrock' && <Bedrock />}
            {route.page === 'horizon' && <Horizon />}
            {route.page === 'settings' && <SettingsPage />}
            {route.page === 'admin' && <Admin />}
            {route.page === 'store' && <StorePage />}
            {route.page === 'findservers' && <FindServers />}
            {route.page === 'report' && <Report type={route.type} title={route.title} message={route.message} />}
            {route.page === 'status' && <Status />}
            {route.page === 'inbox' && <Inbox />}
            {route.page === 'clips' && <Clips open={route.open} />}
            {route.page === 'client' && <Client />}
            {route.page === 'servers' && <Servers key={`${route.id ?? ''}${route.fromInstance ?? ''}`} id={route.id} fromInstance={route.fromInstance} />}
            </Fragment>
          </Suspense>
          </ErrorBoundary>
        </div>
      </main>

      {welcome.open && (
        <Suspense fallback={null}>
          <Welcome />
        </Suspense>
      )}
      {newInstanceOpen && <NewInstanceModal onClose={() => setNewInstanceOpen(false)} />}
      <SendToChatHost />
      <HostInviteHost />
      {bigScreen && (
        <Suspense fallback={null}>
          <BigScreen pages={nav.filter((n) => n.page !== 'home' && n.page !== 'library').map((n) => ({ page: n.page, label: t(n.label), icon: n.icon }))} />
        </Suspense>
      )}
      <Celebrate />
      <LaunchScreen />
      <InstanceDock />
      <ToTop page={route.page === 'instance' ? `instance:${route.id}` : route.page} />
      <Dock />
      <PageGuide />
      <UpdateBanner />
      <CrashFixer />
      <ThreatDialog />
      <NativeBuildHost />
      <PackGateHost />
      <MemoryCheckHost />
      <EasterEgg />
      <ThemeDecor />
      {/* The holiday piece (a pumpkin, a Christmas chest) stands in the window's bottom-left corner. */}
      <div className="shell-decor" aria-hidden>
        <SidebarPumpkin />
      </div>
      <ThemeAmbient />
      <PackUpdatesBanner />
      <JoinAnswersNotice />
      <RelayWatcher />
      {/* News on a shared instance's server page: a quiet toast (components/SharePage.tsx). */}
      <SharePageWatch />
      {/* A Microsoft account signed in while a Resin Account is on this PC: link them? */}
      <ResinLinkWatch />
      <ResinClashWatch />
      <ContextMenuHost />
      {/* A chat call going on, and a friend calling (components/chat/VoiceCall.tsx). */}
      <CallDock />
      <Snow />
      <DropImport />
      <LibraryChooserHost />
      <OpenFiles />
      <OpenLinks />
      <OwnerReportsHost />
      {isTauri ? (
        <WindowControls />
      ) : import.meta.env.DEV ? (
        // The browser preview shows them, to see their style; they do nothing there.
        <WindowControls live={false} />
      ) : (
        <div className="win-controls">
          <UpdateTitleButton />
        </div>
      )}
    </div>
  )
}
