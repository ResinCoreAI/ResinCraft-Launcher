import { useEffect, useState } from 'react'
import { Check, Glasses, Loader2 } from 'lucide-react'
import type { ContentItem, Instance, ProjectVersion, VrRuntimes } from '@shared/types'
import { api } from '../api'
import { useInstanceTask, useStore } from '../store'
import { describe } from '../util'
import { t } from '../i18n'
import { Switch } from './ui'

/**
 * VR play through Resin VR, ResinCraft's own VR mod (github.com/ResinCoreAI/ResinVR, written from scratch,
 * AGPL-3.0-only): its release files name every version and loader, and it opens the game straight in VR when the
 * launcher's VR mode says a VR runtime is running. Where it has no build: Resin VR 1.x (the earlier Vivecraft fork,
 * github.com/ResinCoreAI/ResinVR-Vivecraft, LGPL-3.0: Forge and Minecraft 1.18.2 - 1.20.x), then Vivecraft
 * (github.com/Vivecraft/VivecraftMod) from Modrinth, then CurseForge (same slug). Both cover Fabric, Quilt, Forge and NeoForge from Minecraft 1.18.2 on and need no other mod.
 * They reach the headset through SteamVR or the active OpenXR runtime, which the engine looks for (game/vr.rs) so the
 * player hears plainly when this PC has neither.
 */
const RESIN = { id: 'gh:ResinCoreAI/ResinVR', name: 'Resin VR' }
const RESIN_1 = { id: 'gh:ResinCoreAI/ResinVR-Vivecraft', name: 'Resin VR' }
const VIVECRAFT = { id: 'wGoQDPN5', slug: 'vivecraft', name: 'Vivecraft' }
const KNOWN = /vivecraft|resin ?vr/i

type Pick = { projectId: string; name: string; versionId: string }

/** Vivecraft publishes one build per loader (Fabric and Quilt share one): the one for this loader, a release first. */
function best(versions: ProjectVersion[], inst: Instance): ProjectVersion | undefined {
  const loaders = inst.loader === 'quilt' ? ['quilt', 'fabric'] : [inst.loader]
  const fits = versions.filter((v) => v.gameVersions.includes(inst.mcVersion) && (!v.loaders?.length || v.loaders.some((l) => loaders.includes(l))))
  return fits.find((v) => v.type === 'release') ?? fits[0]
}

async function findVrMod(inst: Instance): Promise<Pick | undefined> {
  // A Resin VR release that has a file for this instance's version and loader (content/github.rs `pick`).
  const resin = best(await api.content.versions(RESIN.id, inst.id).catch(() => []), inst)
  if (resin) return { projectId: RESIN.id, name: RESIN.name, versionId: resin.id }
  const resin1 = best(await api.content.versions(RESIN_1.id, inst.id).catch(() => []), inst)
  if (resin1) return { projectId: RESIN_1.id, name: RESIN_1.name, versionId: resin1.id }
  const v = best(await api.content.versions(VIVECRAFT.id, inst.id).catch(() => []), inst)
  if (v) return { projectId: VIVECRAFT.id, name: VIVECRAFT.name, versionId: v.id }
  const found = await api.content
    .search({ query: VIVECRAFT.name, kind: 'mod', source: 'curseforge', gameVersion: inst.mcVersion, loader: inst.loader, limit: 10 })
    .catch(() => undefined)
  const hit = found?.hits.find((h) => h.slug === VIVECRAFT.slug)
  const cf = hit && best(await api.content.versions(hit.id, inst.id).catch(() => []), inst)
  return hit && cf ? { projectId: hit.id, name: hit.title, versionId: cf.id } : undefined
}

/** The runtimes the engine found, as one readable list ("SteamVR, Meta Quest Link"). */
function runtimeNames(r: VrRuntimes): string {
  const names: string[] = []
  if (r.steamvr) names.push('SteamVR')
  if (r.oculus) names.push('Meta Quest Link')
  if (r.openxr && !names.some((n) => n.toLowerCase() === r.openxr!.toLowerCase())) names.push(`OpenXR: ${r.openxr}`)
  return names.join(', ')
}

/**
 * Instance → Settings: "Play in VR", one switch. On: adds Vivecraft made for this instance's version and loader, or turns
 * back on the copy it already has. Off: turns Vivecraft off without deleting it, so the game starts flat and switching back
 * is instant. Under it, which VR runtime this PC has, or plainly that it has none.
 */
export function InstanceVr({ inst }: { inst: Instance }) {
  const { toast, games } = useStore()
  const task = useInstanceTask(inst.id)
  // undefined: still looking; null: none installed.
  const [mod, setMod] = useState<ContentItem | null>()
  const [busy, setBusy] = useState<'on' | 'off'>()
  const [runtimes, setRuntimes] = useState<VrRuntimes | null>()
  // A vanilla instance plays in VR too: its VR game starts with Fabric and the VR mod alone (game/vr.rs). Not with
  // OptiFine on vanilla, which starts through launchwrapper.
  const vanilla = inst.loader === 'vanilla'
  const modded = inst.loader !== 'horizon' && !(vanilla && inst.optifine)
  const running = games[inst.id] === 'running' || games[inst.id] === 'preparing'
  const on = !!mod?.enabled

  const look = () =>
    api.content
      .list(inst.id, 'mod')
      .then((mods) => setMod(mods.find((x) => KNOWN.test(x.title ?? '') || KNOWN.test(x.filename)) ?? null))
      .catch(() => setMod(null))

  useEffect(() => {
    if (modded) void look()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inst.id, modded, task])

  useEffect(() => {
    void api.vr.runtimes().then(setRuntimes, () => setRuntimes(null))
  }, [])

  const set = async (want: boolean) => {
    setBusy(want ? 'on' : 'off')
    try {
      if (mod) {
        if (mod.enabled !== want) await api.content.toggle(inst.id, 'mod', mod.filename)
        toast(want ? t('vr.turnedOn', { name: mod.title ?? mod.filename }) : t('vr.turnedOff', { name: mod.title ?? mod.filename }), 'success')
      } else if (want && vanilla) {
        toast(t('vr.added', { name: await api.vr.install(inst.id) }), 'success')
      } else if (want) {
        const pick = await findVrMod(inst)
        if (!pick) {
          toast(t('vr.none', { what: describe(inst) }), 'error')
          return
        }
        await api.content.install(inst.id, pick.projectId, 'mod', pick.versionId)
        toast(t('vr.added', { name: pick.name }), 'success')
      }
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(undefined)
      await look()
    }
  }
  const usable = modded && !running && !busy && !task && mod !== undefined

  const status = !modded
    ? t(vanilla ? 'vr.optifine' : 'vr.needsLoader')
    : running
      ? t('vr.running')
      : busy === 'on' && !mod
        ? t('vr.installing')
        : mod
          ? on
            ? t('vr.on', { name: mod.title ?? mod.filename })
            : t('vr.off', { name: mod.title ?? mod.filename })
          : t('vr.hint')
  const found = runtimes && (runtimes.steamvr || runtimes.oculus || !!runtimes.openxr)

  return (
    <div className="settings-section" data-guide="inst-vr">
      <h3>{t('vr.title')}</h3>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b className="row" style={{ gap: 8 }}>
              <Glasses size={16} /> {t('vr.switch')}
            </b>
            <span>{status}</span>
            {modded && vanilla && <div className="hint">{t('vr.vanilla')}</div>}
            {modded && runtimes !== undefined && (
              <div className={found ? 'hint' : 'hint warn'}>
                {found ? t('vr.runtime.found', { names: runtimeNames(runtimes!) }) : t('vr.runtime.none')}
              </div>
            )}
          </div>
          <div className="row" style={{ gap: 10 }}>
            {busy && <Loader2 className="spin" size={16} aria-hidden />}
            {on && !busy && (
              <span className="chip success compact">
                <Check /> {t('vr.ready')}
              </span>
            )}
            <Switch on={busy ? busy === 'on' : on} disabled={!usable} onChange={(v) => void set(v)} label={t('vr.switch')} />
          </div>
        </div>
      </div>
    </div>
  )
}
