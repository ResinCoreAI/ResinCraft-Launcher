// Settings → Streaming: chat and alerts (src-tauri/src/stream; actions are left to extensions, NO_ACTIONS). Twitch by
// channel name (read anonymously), or by Twitch sign-in in a build with a Twitch app id; YouTube by sign-in, TikTok LIVE (beta) by username; which alerts show per platform;
// the panel over the game and the OBS browser source.
import { useEffect, useState, type ReactNode } from 'react'
import { Copy, ExternalLink, Keyboard, Loader2, RefreshCw, Send, Unplug } from 'lucide-react'
import type { StreamCorner, StreamPlatform, StreamPlatformStatus, StreamSettings, StreamSettingsPatch, StreamShows, StreamStatus, TwitchDeviceCode } from '@shared/types'
import { api } from '../api'
import { t, type Key } from '../i18n'
import { useStore } from '../store'
import { platform as os } from '../platform'
import { pushStreamStrings, streamError } from '../streamText'
import { combo, showKey } from './OverlayKey'
import { Segmented, Switch, useCopy } from './ui'
import { StreamView, useStreamFeed } from '../pages/StreamPanel'
import { TikTokConnect } from './TikTokActions'
import '../stream.css'

const CORNERS: StreamCorner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right']

function StateLine({ st }: { st: StreamPlatformStatus }) {
  if (!st.available) return <span className="hint">{t('stream.unavailable')}</span>
  if (st.error) return <span className="stream-state error">{streamError(st.error)}</span>
  if (!st.connected) return <span>{t('stream.notConnected')}</span>
  const state = st.state === 'off' || st.state === 'error' ? null : <span className={`stream-state ${st.state}`}> · {t(`stream.state.${st.state}` as Key)}</span>
  return (
    <span>
      {t('stream.connectedAs', { name: st.user ?? '' })}
      {state}
      {st.state === 'off' && <span className="hint"> · {t('stream.state.off')}</span>}
    </span>
  )
}

function Range({ label, value, min, max, step, show, onChange }: { label: Key; value: number; min: number; max: number; step: number; show: (n: number) => string; onChange: (n: number) => void }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return (
    <div className="setting">
      <div className="text">
        <b>{t(label)}</b>
      </div>
      <div className="stream-range">
        <input type="range" min={min} max={max} step={step} value={v} aria-label={t(label)} onChange={(e) => setV(Number(e.target.value))} onMouseUp={() => onChange(v)} onKeyUp={() => onChange(v)} onTouchEnd={() => onChange(v)} />
        <output>{show(v)}</output>
      </div>
    </div>
  )
}

/** Which alerts show for one platform (chat always shows). Twitch by channel name has no follows, channel points and
 *  the rest; signed in, its switches name them. */
function Alerts({ value, platform, signedIn, onChange }: { value: StreamShows; platform: StreamPlatform; signedIn?: boolean; onChange: (p: Partial<StreamShows>) => void }) {
  const items: { key: keyof StreamShows; label: Key }[] =
    platform === 'twitch'
      ? [
          { key: 'follows', label: signedIn ? 'stream.show.follows' : 'stream.show.subs' },
          { key: 'gifts', label: signedIn ? 'stream.show.giftsTwitch' : 'stream.show.gifts' },
          { key: 'raids', label: signedIn ? 'stream.show.raidsTwitch' : 'stream.show.raids' }
        ]
      : platform === 'youtube'
        ? [
            { key: 'follows', label: 'stream.show.followsYoutube' },
            { key: 'gifts', label: 'stream.show.giftsYoutube' }
          ]
        : [
            { key: 'follows', label: 'stream.show.followsShares' },
            { key: 'gifts', label: 'stream.show.giftsTiktok' }
          ]
  return (
    <div className="setting">
      <div className="text">
        <b>{t('stream.show.alerts')}</b>
      </div>
      <div className="stream-shows">
        {items.map((i) => (
          <label key={i.key}>
            <Switch on={value[i.key]} onChange={(v) => onChange({ [i.key]: v })} label={t(i.label)} />
            {t(i.label)}
          </label>
        ))}
      </div>
    </div>
  )
}

/** The panel's hotkey, recorded like the in-game store's (OverlayKey.tsx). */
function KeySetting({ value, onChange }: { value: string; onChange: (k: string) => void }) {
  const [recording, setRecording] = useState(false)
  const [invalid, setInvalid] = useState(false)
  useEffect(() => {
    if (!recording) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return setRecording(false)
      const got = combo(e)
      if (got === undefined) return
      if (got === null) return setInvalid(true)
      setInvalid(false)
      setRecording(false)
      onChange(got)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [recording, onChange])
  const on = value.trim() !== ''
  return (
    <div className="setting">
      <div className="text">
        <b>{t('stream.panel.key')}</b>
        <span>{t('stream.panel.keyHint')}</span>
        {invalid && recording && <span className="overlay-key-error">{t('stream.panel.keyInvalid')}</span>}
      </div>
      <div className="overlay-key">
        {on && (
          <button type="button" className={`btn sm ${recording ? 'primary' : ''}`} onClick={() => (setInvalid(false), setRecording((r) => !r))} onBlur={() => setRecording(false)}>
            <Keyboard /> {recording ? t('stream.panel.press') : showKey(value)}
          </button>
        )}
        <Switch on={on} onChange={(v) => onChange(v ? 'Ctrl+Shift+L' : '')} label={t('stream.panel.key')} />
      </div>
    </div>
  )
}

export function StreamingSection() {
  const { toast } = useStore()
  const copy = useCopy()
  const [s, setS] = useState<StreamSettings>()
  const [st, setSt] = useState<StreamStatus>()
  const [channel, setChannel] = useState('')
  const [googleUrl, setGoogleUrl] = useState<string>()
  const [twitchCode, setTwitchCode] = useState<TwitchDeviceCode>()
  const [busy, setBusy] = useState<StreamPlatform>()
  const feed = useStreamFeed()

  useEffect(() => {
    pushStreamStrings()
    void api.stream.settings().then(setS, () => {})
    void api.stream.status().then(setSt, () => {})
    const offStatus = api.stream.onStatus((next) => {
      setSt(next)
      // A sign-in finished (or failed): the "finish in your browser" line goes.
      if (next.youtube.connected || next.youtube.error) setGoogleUrl(undefined)
      if (next.twitch.signedIn || next.twitch.error) setTwitchCode(undefined)
    })
    const offSettings = api.stream.onSettings(setS)
    return () => {
      offStatus()
      offSettings()
    }
  }, [])

  if (!s || !st) return null

  const set = (patch: StreamSettingsPatch) =>
    void api.stream.setSettings(patch).then(setS, (e) => toast(streamError(e), 'error'))

  const connect = async (p: StreamPlatform) => {
    setBusy(p)
    try {
      if (p === 'twitch') {
        setSt(await api.stream.connectTwitchChannel(channel))
        setChannel('')
      } else {
        setGoogleUrl((await api.stream.connectYoutube()).url)
      }
    } catch (e) {
      toast(streamError(e), 'error')
    } finally {
      setBusy(undefined)
    }
  }
  const signInTwitch = async () => {
    setBusy('twitch')
    try {
      const code = await api.stream.connectTwitch()
      setTwitchCode(code)
      void api.app.openExternal(code.verificationUri)
    } catch (e) {
      toast(streamError(e), 'error')
    } finally {
      setBusy(undefined)
    }
  }
  const cancel = () => {
    setGoogleUrl(undefined)
    setTwitchCode(undefined)
    void api.stream.cancelConnect()
    void api.stream.status().then(setSt, () => {})
  }
  const disconnect = (p: StreamPlatform) => void api.stream.disconnect(p).then(setSt, (e) => toast(streamError(e), 'error'))

  const head = (p: StreamPlatform, name: string, status: StreamPlatformStatus, extra?: ReactNode) => (
    <div className="setting stream-head">
      <span className={`stream-dot ${p}`} />
      <div className="text">
        <b>
          {name} {extra}
        </b>
        <StateLine st={status} />
      </div>
      {status.connected ? (
        <button className="btn sm" onClick={() => disconnect(p)}>
          <Unplug /> {t('stream.disconnect')}
        </button>
      ) : p === 'twitch' ? null : (
        <button className="btn sm primary" disabled={!status.available || busy === p || !!googleUrl} onClick={() => void connect(p)}>
          {busy === p ? <Loader2 className="spin" /> : null} {t('stream.connect')}
        </button>
      )}
    </div>
  )

  const panel = s.panel
  const onStreamHint = st.capture === 'none' ? t('stream.panel.onStreamLinux') : t('stream.panel.onStreamHint')

  return (
    <section className="settings-section" id="streaming">
      <h3>{t('stream.nav')}</h3>
      <p>{t('stream.lead')}</p>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('stream.enabled')}</b>
            <span>{t('stream.enabledHint')}</span>
          </div>
          <Switch on={s.enabled} onChange={(v) => set({ enabled: v })} label={t('stream.enabled')} />
        </div>
      </div>

      <div className="card stream-platform">
        {head('twitch', 'Twitch', st.twitch)}
        {twitchCode && !st.twitch.signedIn && (
          <div className="setting">
            <div className="text">
              <span>{t('stream.twitch.code')}</span>
              <b className="stream-code">{twitchCode.userCode}</b>
              <span className="hint">{t('stream.twitch.waiting')}</span>
            </div>
            <div className="row">
              <button className="btn sm" onClick={() => void copy(twitchCode.userCode, t('stream.copied'))}>
                <Copy /> {t('stream.copyCode')}
              </button>
              <button className="btn sm" onClick={() => void api.app.openExternal(twitchCode.verificationUri)}>
                <ExternalLink /> {t('stream.twitch.open')}
              </button>
              <button className="btn sm ghost" onClick={cancel}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        )}
        {st.twitchSignIn && !st.twitch.signedIn && !twitchCode && (
          <div className="setting">
            <div className="text">
              <span>{t('stream.twitch.signInHint')}</span>
            </div>
            <button className="btn sm primary" disabled={busy === 'twitch'} onClick={() => void signInTwitch()}>
              {busy === 'twitch' ? <Loader2 className="spin" /> : null} {t('stream.twitch.signIn')}
            </button>
          </div>
        )}
        {!st.twitch.connected && !twitchCode && (
          <div className="setting">
            <div className="text">
              <span>{t('stream.twitch.channelHint')}</span>
            </div>
            <div className="row">
              <input
                className="input tt-user"
                value={channel}
                placeholder="twitch.tv/…"
                aria-label={t('stream.twitch.channel')}
                spellCheck={false}
                onChange={(e) => setChannel(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && channel.trim() && void connect('twitch')}
              />
              <button className="btn sm primary" disabled={busy === 'twitch' || !channel.trim()} onClick={() => void connect('twitch')}>
                {busy === 'twitch' ? <Loader2 className="spin" /> : null} {t('stream.connect')}
              </button>
            </div>
          </div>
        )}
        <Alerts value={s.twitch} platform="twitch" signedIn={st.twitch.signedIn} onChange={(p) => set({ twitch: p })} />
      </div>

      <div className="card stream-platform">
        {head('youtube', 'YouTube', st.youtube)}
        {googleUrl && !st.youtube.connected && (
          <div className="setting">
            <div className="text">
              <span>{t('stream.youtube.waiting')}</span>
            </div>
            <div className="row">
              <button className="btn sm" onClick={() => void api.app.openExternal(googleUrl)}>
                <ExternalLink /> {t('stream.youtube.openAgain')}
              </button>
              <button className="btn sm ghost" onClick={cancel}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        )}
        {st.youtube.connected && st.youtube.quota && (
          <div className="setting">
            <div className="text">
              <span className="hint">{t('stream.quota', { used: st.youtube.quota.used, budget: st.youtube.quota.budget })}</span>
            </div>
          </div>
        )}
        <Alerts value={s.youtube} platform="youtube" onChange={(p) => set({ youtube: p })} />
        <div className="setting stack">
          <span className="hint">{t('stream.youtube.hint')}</span>
        </div>
      </div>

      <TikTokConnect st={st.tiktok} onStatus={setSt}>
        <Alerts value={s.tiktok} platform="tiktok" onChange={(p) => set({ tiktok: p })} />
      </TikTokConnect>

      <h3>{t('stream.panel.title')}</h3>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('stream.panel.enabled')}</b>
            <span>{st.followsGame ? t('stream.panel.enabledHint') : t('stream.panel.enabledHintOther')}</span>
          </div>
          <Switch on={panel.enabled} onChange={(v) => set({ panel: { enabled: v } })} label={t('stream.panel.enabled')} />
        </div>
        <div className="setting">
          <div className="text">
            <b>{t('stream.panel.corner')}</b>
          </div>
          <Segmented<StreamCorner> value={panel.corner} onChange={(corner) => set({ panel: { corner } })} options={CORNERS.map((c) => ({ value: c, label: t(`stream.corner.${c}` as Key) }))} />
        </div>
        <Range label="stream.panel.width" value={panel.width} min={200} max={900} step={10} show={(n) => `${n} px`} onChange={(width) => set({ panel: { width } })} />
        <Range label="stream.panel.height" value={panel.height} min={120} max={1200} step={10} show={(n) => `${n} px`} onChange={(height) => set({ panel: { height } })} />
        <Range label="stream.panel.opacity" value={panel.opacity} min={0.2} max={1} step={0.05} show={(n) => `${Math.round(n * 100)} %`} onChange={(opacity) => set({ panel: { opacity } })} />
        <Range label="stream.panel.fontSize" value={panel.fontSize} min={10} max={32} step={1} show={(n) => `${n} px`} onChange={(fontSize) => set({ panel: { fontSize } })} />
        {os === 'windows' && <KeySetting value={panel.key} onChange={(key) => set({ panel: { key } })} />}
        <div className="setting">
          <div className="text">
            <b>{t('stream.panel.onStream')}</b>
            <span>{onStreamHint}</span>
          </div>
          <Switch on={st.capture === 'none' || panel.showOnStream} disabled={st.capture === 'none'} onChange={(v) => set({ panel: { showOnStream: v } })} label={t('stream.panel.onStream')} />
        </div>
        <div className="setting">
          <div className="stream-shows">
            <label>
              <Switch on={panel.chat} onChange={(v) => set({ panel: { chat: v } })} label={t('stream.panel.showChat')} />
              {t('stream.panel.showChat')}
            </label>
            <label>
              <Switch on={panel.alerts} onChange={(v) => set({ panel: { alerts: v } })} label={t('stream.panel.showAlerts')} />
              {t('stream.panel.showAlerts')}
            </label>
          </div>
        </div>
        <div className="setting stack">
          <div className="stream-preview">
            <StreamView panel={{ ...panel, fontSize: Math.min(panel.fontSize, 18) }} lines={feed.lines.slice(-8)} alerts={feed.alerts} empty />
          </div>
          <div className="row">
            <button className="btn sm" onClick={() => void api.stream.test()}>
              <Send /> {t('stream.panel.test')}
            </button>
          </div>
        </div>
      </div>

      <h3>{t('stream.obs.title')}</h3>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('stream.obs.enabled')}</b>
            <span>{t('stream.obs.enabledHint')}</span>
          </div>
          <Switch on={s.obs.enabled} onChange={(v) => set({ obs: { enabled: v } })} label={t('stream.obs.enabled')} />
        </div>
        {s.obs.enabled && (
          <div className="setting">
            {!s.enabled ? (
              <span className="hint">{t('stream.obs.off')}</span>
            ) : st.obsError ? (
              <span className="stream-state error">{t('stream.obs.error', { error: st.obsError })}</span>
            ) : st.obsUrl ? (
              <>
                <input className="input stream-url" readOnly value={st.obsUrl} onFocus={(e) => e.currentTarget.select()} />
                <div className="row">
                  <button className="btn sm primary" onClick={() => void copy(st.obsUrl!, t('stream.obs.copied'))}>
                    <Copy /> {t('stream.obs.copy')}
                  </button>
                  <button className="btn sm" title={t('stream.obs.resetHint')} onClick={() => void api.stream.obsReset().then(setSt, (e) => toast(streamError(e), 'error'))}>
                    <RefreshCw /> {t('stream.obs.reset')}
                  </button>
                </div>
              </>
            ) : (
              <span className="hint">{t('stream.obs.starting')}</span>
            )}
          </div>
        )}
      </div>

      <h3>{t('stream.ext.title')}</h3>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b>{t('stream.ext.enabled')}</b>
            <span>{t('stream.ext.enabledHint')}</span>
          </div>
          <Switch on={s.extensions.enabled} onChange={(v) => set({ extensions: { enabled: v } })} label={t('stream.ext.enabled')} />
        </div>
        {s.extensions.enabled && (
          <div className="setting">
            <div className="text">
              <b>{t('stream.ext.commands')}</b>
              <span>{t('stream.ext.commandsHint')}</span>
            </div>
            <Switch on={s.extensions.commands} onChange={(v) => set({ extensions: { commands: v } })} label={t('stream.ext.commands')} />
          </div>
        )}
        {s.extensions.enabled && (
          <div className="setting">
            {!s.enabled ? (
              <span className="hint">{t('stream.ext.off')}</span>
            ) : st.extensionsError ? (
              <span className="stream-state error">{t('stream.ext.error', { error: st.extensionsError })}</span>
            ) : st.extensionsUrl ? (
              <>
                <div className="text">
                  <input className="input stream-url" readOnly value={`${st.extensionsUrl}?key=${'•'.repeat(12)}`} aria-label={t('stream.ext.enabled')} />
                  <span>{t('stream.ext.keyHint')}</span>
                </div>
                <div className="row">
                  <button className="btn sm primary" onClick={() => void copy(`${st.extensionsUrl}?key=${s.extensions.key}`, t('stream.ext.copied'))}>
                    <Copy /> {t('stream.ext.copy')}
                  </button>
                  <button className="btn sm" onClick={() => void api.stream.extensionsTest().then(() => toast(t('stream.ext.tested'), 'success'), (e) => toast(streamError(e), 'error'))}>
                    <Send /> {t('stream.ext.test')}
                  </button>
                  <button className="btn sm" title={t('stream.ext.resetHint')} onClick={() => void api.stream.extensionsReset().then(setS, (e) => toast(streamError(e), 'error'))}>
                    <RefreshCw /> {t('stream.ext.reset')}
                  </button>
                </div>
              </>
            ) : (
              <span className="hint">{t('stream.ext.starting')}</span>
            )}
          </div>
        )}
      </div>

    </section>
  )
}
