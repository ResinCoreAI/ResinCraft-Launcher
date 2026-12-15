// An instance's Resin Cosmetics switch (Settings → Performance card of the instance page): the mod that shows
// ResinCraft capes in game. On unless switched off; the launcher adds it when the game starts, where there's a
// release for the instance's version (src-tauri/src/content/cosmetics.rs), and removes it when it's switched off.
import type { Instance, InstancePatch } from '@shared/types'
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
