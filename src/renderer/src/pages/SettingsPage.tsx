import { useEffect, useRef, useState } from 'react'
import { Activity, Archive, ArrowLeftRight, Bot, Bug, Clapperboard, Coffee, Download, FolderPlus, FolderSearch, FolderSync, Gamepad2, Globe, Hammer, HardDrive, Info, IdCard, Mic, Minus, Monitor, Moon, Palette, Plus, Radio, Receipt, RefreshCw, RotateCcw, ShieldCheck, Sparkles, Sun, Terminal, Trash2, Tv, Volume2 } from 'lucide-react'
import type { JavaInstall, ModSourcePreference, Settings } from '@shared/types'
import { api } from '../api'
import { showWelcome } from '../welcomeState'
import { bigScreenPrefs, setBigScreen, setBigScreenPrefs } from '../bigScreen'
import { ConfirmModal, Logo, Segmented, Switch } from '../components/ui'
import { StorageSection } from '../components/Storage'
import { ThemePicker } from '../components/ThemePicker'
import { RemoteControlSection } from '../components/RemoteControl'
import { McpSection } from '../components/McpSection'
import { BackupSection } from '../components/Backup'
import { SettingsSyncSection } from '../components/SettingsSync'
import { VoiceChatSection } from '../components/VoiceChatSettings'
import { SoundSection } from '../components/SoundSettings'
import { StreamingSection } from '../components/StreamingSettings'
import { ClipsSection } from '../components/ClipsSettings'
import { ProtectionSection } from '../components/Protection'
import { UpdatesSection } from '../components/Updates'
import { PackUpdatesSetting } from '../components/PackUpdates'
import { NativeCacheSection } from '../components/HorizonNative'
import { CommandFields, CommandsWarning, EnvEditor, NO_COMMANDS } from '../components/LaunchCommands'
import { useStore } from '../store'
import { LANGUAGES, matchLanguage, t, type Key } from '../i18n'
import { DISCLAIMER, fixed } from '../util'
import { setZoom, stepZoom, useZoom, ZOOM_STEPS } from '../uiZoom'
import { SETTING_SECTIONS } from '../settingsIndex'
import { setLaunchScreen, useLaunchScreen } from '../launchScreenState'
import { setClassicLayout, useClassicLayout } from '../classicLayoutState'
import { buildKind, versionName } from '../versionName'
import { StoreHistorySection } from '../components/StoreHistory'
import { ResinAccountsSection } from '../components/ResinAccounts'
import { OverlayKeySetting } from '../components/OverlayKey'
import { platform } from '../platform'
import { setGuideOn, startGuide, useGuide } from '../guideState'
import { setWindowButtons, useWindowButtons, WINDOW_BUTTON_STYLES, type WindowButtonStyle } from '../windowButtonsState'

/** Starts ResinCraft's uninstaller after asking (it closes ResinCraft and asks about the data itself). */
function UninstallSetting() {
  const { toast } = useStore()
  const [asking, setAsking] = useState(false)
  return (
    <>
      <div className="card" style={{ marginTop: 10 }}>
        <div className="setting">
          <div className="text">
            <b>{t('settings.uninstall')}</b>
            <span>{t('settings.uninstall.hint')}</span>
          </div>
          <button className="btn danger" onClick={() => setAsking(true)}>
            <Trash2 /> {t('settings.uninstall.button')}
          </button>
        </div>
      </div>
      {asking && (
        <ConfirmModal
          title={t('settings.uninstall.title')}
          body={t('settings.uninstall.body')}
          confirm={t('settings.uninstall.button')}
          onConfirm={async () => {
            try {
              // MSI and Store installs: Windows' Installed apps page opened instead.
              if ((await api.app.uninstall()) === 'settings') toast(t('settings.uninstall.settings'), 'info')
            } catch (e) {
              toast((e as Error).message, 'error')
            }
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  )
}

/** Every setting back to its default, after asking: instances, servers, accounts and the player's own themes stay. */
function ResetSettings() {
  const { updateSettings, toast } = useStore()
  const [asking, setAsking] = useState(false)
  return (
    <section className="settings-section" id="reset">
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('settings.reset')}</b>
            <span>{t('settings.reset.hint')}</span>
          </div>
          <button className="btn danger" onClick={() => setAsking(true)}>
            <RotateCcw /> {t('settings.reset.button')}
          </button>
        </div>
      </div>
      <UninstallSetting />
      {asking && (
        <ConfirmModal
          title={t('settings.reset.title')}
          body={t('settings.reset.body')}
          confirm={t('settings.reset.button')}
          onConfirm={async () => {
            try {
              await api.settings.reset()
              // Picks up the defaults everywhere (theme, language, tray…), as any settings change does.
              await updateSettings({})
              toast(t('settings.reset.done'), 'success')
            } catch (e) {
              toast((e as Error).message, 'error')
            }
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </section>
  )
}

/** Auto backup: worlds of running servers and games, every N minutes, keeping the newest few (on by default). */
function AutoBackupSection({ s, set }: { s: Settings; set: (p: Partial<Settings>) => void }) {
  const on = s.autoBackup ?? true
  const [minutes, setMinutes] = useState(String(s.autoBackupMinutes ?? 30))
  const [keep, setKeep] = useState(String(s.autoBackupKeep ?? 3))
  const clamp = (v: string, lo: number, hi: number, fallback: number) => {
    const n = Math.round(Number(v))
    return Number.isFinite(n) && n > 0 ? Math.min(hi, Math.max(lo, n)) : fallback
  }
  const saveMinutes = () => {
    const n = clamp(minutes, 5, 1440, 30)
    setMinutes(String(n))
    if (n !== s.autoBackupMinutes) set({ autoBackupMinutes: n })
  }
  const saveKeep = () => {
    const n = clamp(keep, 1, 50, 3)
    setKeep(String(n))
    if (n !== s.autoBackupKeep) set({ autoBackupKeep: n })
  }
  return (
    <section className="settings-section" id="autobackup">
      <h3>{t('settings.autoBackup')}</h3>
      <p>{t('settings.autoBackup.lead')}</p>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('settings.autoBackup.on')}</b>
            <span>{t('settings.autoBackup.onHint')}</span>
          </div>
          <Switch on={on} onChange={(v) => set({ autoBackup: v })} label={t('settings.autoBackup.on')} />
        </div>
        {on && (
          <>
            <div className="setting">
              <div className="text">
                <b>{t('settings.autoBackup.every')}</b>
                <span>{t('settings.autoBackup.everyHint')}</span>
              </div>
              <div className="row" style={{ width: 220 }}>
                <input
                  className="input"
                  type="number"
                  min={5}
                  max={1440}
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                  onBlur={saveMinutes}
                  onKeyDown={(e) => e.key === 'Enter' && saveMinutes()}
                  aria-label={t('settings.autoBackup.every')}
                />
                <span className="faint">{t('settings.autoBackup.minutes')}</span>
              </div>
            </div>
            <div className="setting">
              <div className="text">
                <b>{t('settings.autoBackup.keep')}</b>
                <span>{t('settings.autoBackup.keepHint')}</span>
              </div>
              <div className="row" style={{ width: 220 }}>
                <input
                  className="input"
                  type="number"
                  min={1}
                  max={50}
                  value={keep}
                  onChange={(e) => setKeep(e.target.value)}
                  onBlur={saveKeep}
                  onKeyDown={(e) => e.key === 'Enter' && saveKeep()}
                  aria-label={t('settings.autoBackup.keep')}
                />
                <span className="faint">{t('settings.autoBackup.perWorld')}</span>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

/** Each section's icon in the side list (the sections themselves are listed in settingsIndex.ts). */
const SECTION_ICONS: Record<string, React.ReactNode> = {
  appearance: <Palette size={16} />,
  game: <Gamepad2 size={16} />,
  sync: <FolderSync size={16} />,
  'voice-chat': <Mic size={16} />,
  sounds: <Volume2 size={16} />,
  streaming: <Radio size={16} />,
  clips: <Clapperboard size={16} />,
  protection: <ShieldCheck size={16} />,
  java: <Coffee size={16} />,
  commands: <Terminal size={16} />,
  downloads: <Download size={16} />,
  storage: <HardDrive size={16} />,
  'native-mods': <Hammer size={16} />,
  autobackup: <Archive size={16} />,
  backup: <ArrowLeftRight size={16} />,
  remote: <Globe size={16} />,
  mcp: <Bot size={16} />,
  updates: <RefreshCw size={16} />,
  'resin-accounts': <IdCard size={16} />,
  'store-history': <Receipt size={16} />,
  about: <Info size={16} />
}
const SECTIONS = SETTING_SECTIONS.map((x) => ({ ...x, icon: SECTION_ICONS[x.id] }))
/** The room kept free at the bottom of the page for the dock (.content's bottom padding). */
const DOCK_ROOM = 112


/** Interface size: like a browser's zoom, kept on this PC. */
function ZoomSetting() {
  const zoom = useZoom()
  const pct = Math.round(zoom * 100)
  return (
    <div className="setting">
      <div className="text">
        <b>{t('settings.zoom')}</b>
        <span>{t('settings.zoom.hint')}</span>
      </div>
      <div className="row zoom-setting">
        <button className="btn sm icon" aria-label={t('settings.zoom.smaller')} title={t('settings.zoom.smaller')} disabled={zoom <= ZOOM_STEPS[0]} onClick={() => stepZoom(-1)}>
          <Minus />
        </button>
        <select className="select" value={ZOOM_STEPS.includes(zoom) ? zoom : 1} onChange={(e) => setZoom(Number(e.target.value))} aria-label={t('settings.zoom')}>
          {ZOOM_STEPS.map((z) => (
            <option key={z} value={z}>
              {Math.round(z * 100)}%
            </option>
          ))}
        </select>
        <button className="btn sm icon" aria-label={t('settings.zoom.bigger')} title={t('settings.zoom.bigger')} disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]} onClick={() => stepZoom(1)}>
          <Plus />
        </button>
        <button className="btn sm ghost" disabled={pct === 100} onClick={() => setZoom(1)}>
          {t('settings.zoom.reset')}
        </button>
      </div>
    </div>
  )
}

export default function SettingsPage() {
  const { settings: s, updateSettings, info, toast, route, go } = useStore()
  const launchScreen = useLaunchScreen()
  const classicLayout = useClassicLayout()
  const guide = useGuide()
  const [javas, setJavas] = useState<JavaInstall[]>()
  const [scanning, setScanning] = useState(false)
  const [mem, setMem] = useState(s?.memoryMb ?? 4096)
  const [jvm, setJvm] = useState(s?.jvmArgs ?? '')
  const [size, setSize] = useState({ w: s?.gameWidth ?? 1280, h: s?.gameHeight ?? 720 })

  const scan = async () => {
    setScanning(true)
    setJavas(await api.java.list().finally(() => setScanning(false)))
  }
  useEffect(() => {
    void scan()
  }, [])

  // Opened from the quick search: go to the section asked for and, in it, to the one setting, which flashes once
  // so the eye lands on it.
  const loaded = !!s
  useEffect(() => {
    if (!loaded || route.page !== 'settings' || !route.section) return
    const { section, find } = route
    const show = (flash: boolean) => {
      const sec = document.getElementById(section)
      if (!sec) return
      const label = find ? [...sec.querySelectorAll('b')].find((b) => b.textContent?.trim() === find) : undefined
      const row = label ? (label.closest<HTMLElement>('.setting') ?? label.parentElement) : undefined
      ;(row ?? sec).scrollIntoView({ block: row ? 'center' : 'start' })
      if (flash && row) {
        row.classList.remove('found')
        void row.offsetWidth
        row.classList.add('found')
      }
    }
    show(true)
    // Parts of the page fill in after it opens (the Java list, storage sizes) and push what is below them down.
    const again = window.setTimeout(() => show(false), 500)
    return () => window.clearTimeout(again)
  }, [route, loaded])

  // The side list follows the page: whichever section is at the reading line (a little below the top) is the one
  // marked, so you always know where in Settings you are. Positions are measured, not assumed: the sections' order
  // on the page is the page's business.
  const [here, setHere] = useState(SECTIONS[0].id)
  const navRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const page = document.querySelector('.content')
    if (!page || !loaded) return
    let frame = 0
    const look = () => {
      frame = 0
      // The side list scrolls on its own: it is never taller than the part of the page you can see (above the
      // dock's room at the bottom), so every section in it can be reached on a short window.
      const nav = navRef.current
      if (nav) {
        const box = page.getBoundingClientRect()
        const room = box.bottom - DOCK_ROOM - Math.max(nav.getBoundingClientRect().top, box.top)
        nav.style.maxHeight = `${Math.max(160, Math.floor(room))}px`
      }
      const line = page.getBoundingClientRect().top + 150
      let best = SECTIONS[0].id
      let bestTop = -Infinity
      for (const x of SECTIONS) {
        const top = document.getElementById(x.id)?.getBoundingClientRect().top
        if (top != null && top <= line && top > bestTop) {
          best = x.id
          bestTop = top
        }
      }
      // At the very end, the last section may be too short ever to reach the line.
      if (page.scrollTop + page.clientHeight >= page.scrollHeight - 4) {
        let lowest = -Infinity
        for (const x of SECTIONS) {
          const top = document.getElementById(x.id)?.getBoundingClientRect().top
          if (top != null && top > lowest) {
            best = x.id
            lowest = top
          }
        }
      }
      setHere(best)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(look)
    }
    look()
    page.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      page.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [loaded])

  // The marked section stays in view in the side list as the page scrolls.
  useEffect(() => {
    const nav = navRef.current
    const item = nav?.querySelector<HTMLElement>('.nav-item.active')
    if (!nav || !item) return
    const top = item.offsetTop // the list is sticky, so it is the items' offsetParent
    if (top < nav.scrollTop) nav.scrollTo({ top: top - 8, behavior: 'smooth' })
    else if (top + item.offsetHeight > nav.scrollTop + nav.clientHeight) nav.scrollTo({ top: top + item.offsetHeight - nav.clientHeight + 8, behavior: 'smooth' })
  }, [here])

  if (!s) return null
  const set = (p: Partial<Settings>) => void updateSettings(p)
  const totalMem = info?.totalMemMb ?? 8192
  const maxMem = Math.max(4096, Math.floor((totalMem * 0.75) / 512) * 512)
  const systemLanguage = matchLanguage(navigator.languages ?? [navigator.language])

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t('settings.title')}</h1>
          <p>{t('settings.subtitle')}</p>
        </div>
      </div>

      <div className="settings-grid">
        <nav className="settings-nav" ref={navRef}>
          {SECTIONS.map((x) => (
            <button
              key={x.id}
              className={`nav-item ${here === x.id ? 'active' : ''}`}
              aria-current={here === x.id ? 'true' : undefined}
              onClick={() => document.getElementById(x.id)?.scrollIntoView({ behavior: 'smooth' })}
            >
              {x.icon} <span className="ellipsis">{t(x.label)}</span>
            </button>
          ))}
        </nav>

        <div>
          <section className="settings-section" id="appearance">
            <h3>{t('settings.nav.appearance')}</h3>
            <p>{t('settings.appearance.lead')}</p>
            <div className="card">
              <ThemePicker s={s} set={set} />
              <WindowButtonsPicker />
              <div className="setting">
                <div className="text">
                  <b>{t('settings.classicLayout')}</b>
                  <span>{t('settings.classicLayout.hint')}</span>
                </div>
                <Switch on={classicLayout} onChange={setClassicLayout} label={t('settings.classicLayout')} />
              </div>
              <ZoomSetting />
              <div className="setting">
                <div className="text">
                  <b>{t('settings.language')}</b>
                  <span>{t('settings.language.hint')}</span>
                </div>
                <select className="select" style={{ width: 220 }} value={s.language || 'system'} onChange={(e) => set({ language: e.target.value })}>
                  <option value="system">
                    {t('settings.language.system', { name: LANGUAGES.find((l) => l.code === systemLanguage)?.name ?? 'English' })}
                  </option>
                  {LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code} lang={l.code}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('memory.setting')}</b>
                  <span>{t('memory.settingHint')}</span>
                </div>
                <Switch on={s.showMemoryOnHome} onChange={(v) => set({ showMemoryOnHome: v })} label={t('memory.setting')} />
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('settings.tray')}</b>
                  <span>{t('settings.tray.hint')}</span>
                </div>
                <Switch on={!!s.tray} onChange={(v) => set({ tray: v })} label={t('settings.tray')} />
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('settings.freeMemory')}</b>
                  <span>{t('settings.freeMemory.hint')}</span>
                </div>
                <Switch on={s.freeMemoryHidden !== false} onChange={(v) => set({ freeMemoryHidden: v })} label={t('settings.freeMemory')} />
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('settings.guide')}</b>
                  <span>{t('settings.guide.hint')}</span>
                </div>
                <button className="btn sm" onClick={startGuide}>
                  {t('settings.guide.again')}
                </button>
                <Switch on={guide.on} onChange={setGuideOn} label={t('settings.guide')} />
              </div>
            </div>
          </section>

          <section className="settings-section" id="game">
            <h3>{t('settings.nav.game')}</h3>
            <p>{t('settings.game.lead')}</p>
            <div className="card">
              <div className="setting">
                <div className="text">
                  <b>{t('settings.autoMemory')}</b>
                  <span>{t('settings.autoMemory.hint')}</span>
                </div>
                <Switch on={s.autoMemory ?? true} onChange={(v) => set({ autoMemory: v })} label={t('settings.autoMemory')} />
              </div>
              <div className="setting stack">
                <div className="row">
                  <div className="text grow">
                    <b>{t('settings.memory')}</b>
                    <span>{t((s.autoMemory ?? true) ? 'settings.memory.hintAuto' : 'settings.memory.hint', { total: Math.round(totalMem / 1024) })}</span>
                  </div>
                  <span className="mem-value">{t('common.size.gb', { n: fixed(mem / 1024, 1) })}</span>
                </div>
                <div>
                  <input
                    type="range"
                    min={1024}
                    max={maxMem}
                    step={512}
                    value={mem}
                    onChange={(e) => setMem(Number(e.target.value))}
                    onMouseUp={() => set({ memoryMb: mem })}
                    onKeyUp={() => set({ memoryMb: mem })}
                  />
                  <div className="mem-scale">
                    <span>{t('common.size.gb', { n: 1 })}</span>
                    <span>{t('common.size.gb', { n: Math.round(maxMem / 1024) })}</span>
                  </div>
                </div>
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('settings.windowSize')}</b>
                  <span>{t('settings.windowSize.hint')}</span>
                </div>
                <div className="row" style={{ width: 220 }}>
                  <input
                    className="input"
                    type="number"
                    min={640}
                    value={size.w}
                    onChange={(e) => setSize({ ...size, w: Number(e.target.value) })}
                    onBlur={() => set({ gameWidth: size.w })}
                    aria-label={t('settings.width')}
                  />
                  <span className="faint">×</span>
                  <input
                    className="input"
                    type="number"
                    min={480}
                    value={size.h}
                    onChange={(e) => setSize({ ...size, h: Number(e.target.value) })}
                    onBlur={() => set({ gameHeight: size.h })}
                    aria-label={t('settings.height')}
                  />
                </div>
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('settings.onLaunch')}</b>
                  <span>{t('settings.onLaunch.hint')}</span>
                </div>
                <select
                  className="select"
                  style={{ width: 220 }}
                  value={s.onLaunch}
                  onChange={(e) => set({ onLaunch: e.target.value as Settings['onLaunch'] })}
                >
                  <option value="minimize">{t('settings.onLaunch.minimize')}</option>
                  <option value="hide">{t('settings.onLaunch.hide')}</option>
                  <option value="keep">{t('settings.onLaunch.keep')}</option>
                </select>
              </div>
              {platform === 'windows' && <OverlayKeySetting value={s.overlayKey ?? ''} onChange={(overlayKey) => set({ overlayKey })} />}
              <div className="setting">
                <div className="text">
                  <b>{t('settings.launchScreen')}</b>
                  <span>{t('settings.launchScreen.hint')}</span>
                </div>
                <Switch on={launchScreen} onChange={setLaunchScreen} label={t('settings.launchScreen')} />
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('settings.snapshots')}</b>
                  <span>{t('settings.snapshots.hint')}</span>
                </div>
                <Switch on={s.showSnapshots} onChange={(v) => set({ showSnapshots: v })} label={t('settings.snapshots')} />
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('settings.gamepad')}</b>
                  <span>{t('settings.gamepad.hint')}</span>
                </div>
                <Switch on={s.gamepad !== false} onChange={(v) => set({ gamepad: v })} label={t('settings.gamepad')} />
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('settings.autoController')}</b>
                  <span>{t('settings.autoController.hint')}</span>
                </div>
                <Switch on={s.autoController !== false} onChange={(v) => set({ autoController: v })} label={t('settings.autoController')} />
              </div>
              <BigScreenSettings />
              <div className="setting">
                <div className="text">
                  <b>{t('settings.vrMode')}</b>
                  <span>{t('settings.vrMode.hint')}</span>
                </div>
                <Switch on={!!s.vrMode} onChange={(v) => set({ vrMode: v })} label={t('settings.vrMode')} />
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('settings.discord')}</b>
                  <span>{info?.discord === false ? t('settings.discord.unavailable') : t('settings.discord.hint')}</span>
                </div>
                <Switch
                  on={!!info?.discord && s.discordPresence}
                  onChange={(v) => set({ discordPresence: v })}
                  label={t('settings.discord')}
                  disabled={!info?.discord}
                />
              </div>
              {info?.discord && s.discordPresence && (
                <>
                  <div className="setting">
                    <div className="text">
                      <b>{t('settings.discordServer')}</b>
                      <span>{t('settings.discordServer.hint')}</span>
                    </div>
                    <Switch on={s.discordShowServer} onChange={(v) => set({ discordShowServer: v })} label={t('settings.discordServer')} />
                  </div>
                  <div className="setting">
                    <div className="text">
                      <b>{t('settings.discordLauncher')}</b>
                      <span>{t('settings.discordLauncher.hint')}</span>
                    </div>
                    <Switch on={s.discordInLauncher} onChange={(v) => set({ discordInLauncher: v })} label={t('settings.discordLauncher')} />
                  </div>
                </>
              )}
            </div>
          </section>

          <SettingsSyncSection />

          <VoiceChatSection />

          <SoundSection />

          <StreamingSection />

          <ClipsSection />

          <ProtectionSection />

          <section className="settings-section" id="java">
            <h3>{t('settings.nav.java')}</h3>
            <p>{t('settings.java.lead')}</p>
            <div className="card">
              <div className="setting">
                <div className="text">
                  <b>{t('settings.autoJava')}</b>
                  <span>{t('settings.autoJava.hint')}</span>
                </div>
                <Switch on={s.autoJava} onChange={(v) => set({ autoJava: v })} label={t('settings.autoJava')} />
              </div>
              <div className="setting stack">
                <div className="row">
                  <div className="text grow">
                    <b>{t('settings.javaToUse')}</b>
                    <span>{t('settings.javaToUse.hint')}</span>
                  </div>
                  <button className="btn sm" onClick={scan} disabled={scanning}>
                    <RefreshCw className={scanning ? 'spin' : ''} /> {t('settings.rescan')}
                  </button>
                  <button
                    className="btn sm"
                    onClick={async () => {
                      const p = await api.java.browse()
                      if (p) set({ javaPath: p })
                    }}
                  >
                    <FolderSearch /> {t('common.browse')}
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className={`java-row ${!s.javaPath ? 'on' : ''}`} onClick={() => set({ javaPath: '' })}>
                    <span className="radio" />
                    <div className="grow">
                      <b>{t('settings.javaAuto')}</b>{' '}
                      <span className="chip accent" style={{ marginLeft: 6 }}>
                        {t('common.recommended')}
                      </span>
                      <div className="hint">{t('settings.javaAuto.hint')}</div>
                    </div>
                  </div>
                  {javas?.map((j) => (
                    <div key={j.path} className={`java-row ${s.javaPath === j.path ? 'on' : ''}`} onClick={() => set({ javaPath: j.path })}>
                      <span className="radio" />
                      <div className="grow" style={{ minWidth: 0 }}>
                        <b>{t('settings.javaVersion', { major: j.major })}</b> <span className="faint">{j.version}</span>
                        {j.managed && (
                          <span className="chip" style={{ marginLeft: 6 }}>
                            {t('settings.javaManaged')}
                          </span>
                        )}
                        <div className="hint ellipsis mono">{j.path}</div>
                      </div>
                    </div>
                  ))}
                  {s.javaPath && !javas?.some((j) => j.path === s.javaPath) && (
                    <div className="java-row on">
                      <span className="radio" />
                      <div className="grow hint mono ellipsis">{s.javaPath}</div>
                    </div>
                  )}
                  {javas?.length === 0 && <div className="hint">{t('settings.noJava')}</div>}
                </div>
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('settings.flags')}</b>
                  <span>{t('settings.flags.hint')}</span>
                </div>
                <Switch on={s.optimizedFlags} onChange={(v) => set({ optimizedFlags: v })} label={t('settings.flags')} />
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('settings.zgc')}</b>
                  <span>{t('settings.zgc.hint')}</span>
                </div>
                <Switch on={s.useZgc} onChange={(v) => set({ useZgc: v })} label={t('settings.zgc')} />
              </div>
              <div className="setting stack">
                <div className="text">
                  <b>{t('settings.jvmArgs')}</b>
                  <span>{t('settings.jvmArgs.hint')}</span>
                </div>
                <textarea
                  className="input"
                  rows={2}
                  value={jvm}
                  onChange={(e) => setJvm(e.target.value)}
                  onBlur={() => set({ jvmArgs: jvm })}
                  placeholder="-Dfile.encoding=UTF-8"
                />
              </div>
            </div>
          </section>

          <section className="settings-section" id="commands">
            <h3>{t('commands.nav')}</h3>
            <p>{t('commands.lead')}</p>
            <CommandsWarning />
            <div className="card">
              <EnvEditor value={s.env} onSave={(env) => updateSettings({ env })} hint="commands.env.hint" />
              <CommandFields value={s.commands ?? NO_COMMANDS} onSave={(commands) => set({ commands })} />
            </div>
          </section>

          <section className="settings-section" id="downloads">
            <h3>{t('settings.nav.downloads')}</h3>
            <p>{t('settings.downloads.lead')}</p>
            <div className="card">
              <div className="setting">
                <div className="text">
                  <b>{t('settings.parallel')}</b>
                  <span>{t('settings.parallel.hint')}</span>
                </div>
                <select className="select" style={{ width: 120 }} value={s.concurrency} onChange={(e) => set({ concurrency: Number(e.target.value) })}>
                  {[4, 8, 16, 24, 32].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('settings.preferredSource')}</b>
                  <span>{t('settings.preferredSource.hint')}</span>
                  {s.preferredModSource && s.preferredModSource !== 'ask' && (
                    <button
                      className="link"
                      style={{ alignSelf: 'flex-start' }}
                      onClick={() => {
                        set({ preferredModSource: 'ask' })
                        toast(t('settings.preferredSource.resetDone'), 'info')
                      }}
                    >
                      {t('settings.preferredSource.reset')}
                    </button>
                  )}
                </div>
                <select
                  className="select"
                  style={{ width: 220 }}
                  value={s.preferredModSource ?? 'ask'}
                  onChange={(e) => set({ preferredModSource: e.target.value as ModSourcePreference })}
                >
                  <option value="ask">{t('settings.preferredSource.ask')}</option>
                  <option value="modrinth">Modrinth</option>
                  <option value="curseforge">CurseForge</option>
                </select>
              </div>
              <div className="setting">
                <div className="text">
                  <b>{t('settings.watchFolders')}</b>
                  <span>{t('settings.watchFolders.hint')}</span>
                  <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
                    <span className="chip">{t('instance.pending.downloadsFolder')}</span>
                    {(s.watchFolders ?? []).map((d) => (
                      <span key={d} className="chip" title={d}>
                        <span className="ellipsis mono" style={{ maxWidth: 260 }}>
                          {d}
                        </span>
                        <button
                          className="x"
                          title={t('instance.pending.stopWatching')}
                          aria-label={t('instance.pending.stopWatching')}
                          onClick={() => set({ watchFolders: s.watchFolders.filter((w) => w !== d) })}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
                <button
                  className="btn sm"
                  onClick={async () => {
                    const list = await api.instances.addWatchFolder()
                    if (list) set({ watchFolders: list })
                  }}
                >
                  <FolderPlus /> {t('instance.pending.addWatchFolder')}
                </button>
              </div>
            </div>
          </section>

          <StorageSection />

          <AutoBackupSection s={s} set={set} />

          <NativeCacheSection />

          <BackupSection />

          <RemoteControlSection />

          <McpSection />

          <UpdatesSection />

          <section className="settings-section" id="pack-updates">
            <h3>{t('packUpdates.section')}</h3>
            <div className="card">
              <PackUpdatesSetting />
            </div>
          </section>

          <ResinAccountsSection />

          <StoreHistorySection />

          <ResetSettings />

          <section className="settings-section" id="about">
            <h3>{t('settings.nav.about')}</h3>
            <div className="card pad row" style={{ gap: 16 }}>
              <Logo className="about-logo" />
              <div className="grow">
                <b style={{ fontSize: 16 }}>ResinCraft Launcher</b> <span className="faint">{versionName(info?.version)}</span>
                <div className="muted">{t('settings.about.credit')}</div>
                <div className="hint mono ellipsis" style={{ marginTop: 6 }}>
                  {t('settings.about.dataFolder', { path: info?.dataDir ?? '' })}
                </div>
                <div className="hint" lang="en" style={{ marginTop: 6 }}>
                  {DISCLAIMER}
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <button className="btn" onClick={() => go({ page: 'report' })}>
                  <Bug /> {t('settings.about.report')}
                </button>
                <button className="btn" onClick={() => go({ page: 'status' })}>
                  <Activity /> {t('settings.about.status')}
                </button>
                <button className="btn" onClick={showWelcome}>
                  <Sparkles /> {t('welcome.again')}
                </button>
              </div>
            </div>
            {/* FreeMcHosting with test data until FMCH's API exists: Dev builds only (fmch/). */}
            {(info?.dev || buildKind(info?.version ?? '') === 'dev') && (
              <div className="setting" style={{ marginTop: 12 }}>
                <div className="text">
                  <b>{t('servers.fmch.settingTitle')}</b>
                  <span>{t('servers.fmch.settingHint')}</span>
                </div>
                <Switch on={!!s.fmchPreview} onChange={(v) => set({ fmchPreview: v })} label={t('servers.fmch.settingTitle')} />
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

const WINDOW_BUTTON_NAMES: Record<WindowButtonStyle, Key> = {
  ubuntu: 'settings.winButtons.ubuntu',
  windows: 'settings.winButtons.windows',
  pill: 'settings.winButtons.pill',
  mac: 'settings.winButtons.mac',
  minimal: 'settings.winButtons.minimal',
  soft: 'settings.winButtons.soft'
}

/** Appearance → Window buttons: how minimise, maximise and close look, and which side they are on. */
function WindowButtonsPicker() {
  const { style, side } = useWindowButtons()
  return (
    <div className="setting stack">
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="text grow">
          <b>{t('settings.winButtons')}</b>
          <span>{t('settings.winButtons.hint')}</span>
        </div>
        <Segmented
          value={side}
          onChange={(v) => setWindowButtons({ side: v })}
          options={[
            { value: 'left', label: t('settings.winButtons.left') },
            { value: 'right', label: t('settings.winButtons.right') }
          ]}
        />
      </div>
      <div className="wb-choices" role="radiogroup" aria-label={t('settings.winButtons')}>
        {WINDOW_BUTTON_STYLES.map((st) => (
          <button key={st} role="radio" aria-checked={style === st} className={`wb-choice ${style === st ? 'on' : ''}`} onClick={() => setWindowButtons({ style: st })}>
            <span className={`wb-mini ${st} ${side}`} aria-hidden>
              <i className="min" />
              <i className="max" />
              <i className="close" />
            </span>
            <span>{t(WINDOW_BUTTON_NAMES[st])}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

/** Settings → big screen mode: open it now, and whether a controller opens it by itself. */
function BigScreenSettings() {
  const [auto, setAuto] = useState(() => bigScreenPrefs().autoController)
  return (
    <>
      <div className="setting">
        <div className="text">
          <b>{t('bigscreen.title')}</b>
          <span>{t('bigscreen.settingHint')}</span>
        </div>
        <button className="btn" onClick={() => void setBigScreen(true)}>
          <Tv /> {t('bigscreen.enter')}
        </button>
      </div>
      <div className="setting">
        <div className="text">
          <b>{t('bigscreen.autoOpen')}</b>
          <span>{t('bigscreen.autoOpenHint')}</span>
        </div>
        <Switch
          on={auto}
          onChange={(v) => {
            setAuto(v)
            setBigScreenPrefs({ autoController: v })
          }}
          label={t('bigscreen.autoOpen')}
        />
      </div>
    </>
  )
}
