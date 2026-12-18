// An instance's Resin Cosmetics switch (Settings → Performance card of the instance page): the mod that shows
// ResinCraft capes in game. On unless switched off; the launcher adds it when the game starts, where there's a
// release for the instance's version (src-tauri/src/content/cosmetics.rs), and removes it when it's switched off.
import { useEffect, useState } from 'react'
import type { Instance, InstancePatch } from '@shared/types'
import { api } from '../api'
import { t } from '../i18n'
import { Switch } from './ui'

const LOADERS = ['fabric', 'quilt', 'forge', 'neoforge']

export function CosmeticsSetting({ inst, save }: { inst: Instance; save: (patch: InstancePatch) => Promise<unknown> }) {
  const supported = LOADERS.includes(inst.loader)
  const on = supported && inst.resinCosmetics !== false
  return (
    <div className="setting">
      <div className="text">
        <b>{t('capes.mod.title')}</b>
        <span>{supported ? t('capes.mod.lead') : t('capes.mod.unsupported')}</span>
      </div>
      <Switch on={on} disabled={!supported} onChange={(v) => void save({ resinCosmetics: v })} label={t('capes.mod.title')} />
    </div>
  )
}

/**
 * The instance's ResinCraft Client switch: Resin HUD and Resin Tweaks with the Client page's settings, added when the
 * game starts (src-tauri/src/client). The Client page's own switch (off until the player turns it on) is for all
 * games; while it's on, this one is on unless switched off here. While it's off, this one says so.
 */
export function ClientSetting({ inst, save }: { inst: Instance; save: (patch: InstancePatch) => Promise<unknown> }) {
  const supported = LOADERS.includes(inst.loader)
  const on = supported && inst.resinClient !== false
  const [master, setMaster] = useState<boolean>()
  useEffect(() => {
    let live = true
    api.client.get().then(
      (p) => live && setMaster(p.enabled),
      () => undefined
    )
    return () => {
      live = false
    }
  }, [])
  return (
    <div className="setting">
      <div className="text">
        <b>{t('client.instance.title')}</b>
        <span>{!supported ? t('client.instance.unsupported') : master === false ? t('client.instance.masterOff') : t('client.instance.lead')}</span>
      </div>
      <Switch on={on} disabled={!supported} onChange={(v) => void save({ resinClient: v })} label={t('client.instance.title')} />
    </div>
  )
}
