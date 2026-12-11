import { useEffect, useState } from 'react'
import { Check, Glasses, Loader2 } from 'lucide-react'
import type { ContentItem, Instance, ProjectVersion, VrModChoice, VrRuntimes } from '@shared/types'
import { api } from '../api'
import { useInstanceTask, useStore } from '../store'
import { describe, LOADER_LABEL } from '../util'
import { t } from '../i18n'
import { Segmented, Switch } from './ui'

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
const RESIN_FILE = /resin[ _-]?vr/i
const VIVECRAFT_FILE = /vivecraft/i

/** Which VR mod a mod is (game/vr.rs `VrMod::of_file`): Resin VR first, since a Resin VR 1 file may say Vivecraft too. */
function vrModOf(m: ContentItem): VrModChoice | undefined {
  const names = `${m.title ?? ''} ${m.filename}`
  return RESIN_FILE.test(names) ? 'resinvr' : VIVECRAFT_FILE.test(names) ? 'vivecraft' : undefined
}

/**
 * The VR mod this instance plays with (game/vr.rs `wanted`): the player's pick; automatic, Vivecraft when a mod needs
 * it (Resin VR 2 isn't Vivecraft, so Vivecraft add-ons don't load with it) or the player added it; else Resin VR.
 */
function wantedVrMod(mods: ContentItem[], pick: VrModChoice | undefined, needing: string[]): VrModChoice {
  return pick ?? (needing.length || mods.some((m) => vrModOf(m) === 'vivecraft') ? 'vivecraft' : 'resinvr')
}

type Pick = { projectId: string; name: string; versionId: string }

/** Vivecraft publishes one build per loader (Fabric and Quilt share one): the one for this loader, a release first. */
function best(versions: ProjectVersion[], inst: Instance): ProjectVersion | undefined {
  const loaders = inst.loader === 'quilt' ? ['quilt', 'fabric'] : [inst.loader]
  const fits = versions.filter((v) => v.gameVersions.includes(inst.mcVersion) && (!v.loaders?.length || v.loaders.some((l) => loaders.includes(l))))
  return fits.find((v) => v.type === 'release') ?? fits[0]
}

async function findVrMod(inst: Instance, want: VrModChoice): Promise<Pick | undefined> {
  if (want === 'vivecraft') return findVivecraft(inst)
  // A Resin VR release that has a file for this instance's version and loader (content/github.rs `pick`).
  const resin = best(await api.content.versions(RESIN.id, inst.id).catch(() => []), inst)
  if (resin) return { projectId: RESIN.id, name: RESIN.name, versionId: resin.id }
  const resin1 = best(await api.content.versions(RESIN_1.id, inst.id).catch(() => []), inst)
  if (resin1) return { projectId: RESIN_1.id, name: RESIN_1.name, versionId: resin1.id }
  return findVivecraft(inst)
}

/** Vivecraft from Modrinth, else CurseForge (same slug). */
async function findVivecraft(inst: Instance): Promise<Pick | undefined> {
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
 * Instance → Settings: "Play in VR", one switch. On: adds the VR mod made for this instance's version and loader, or
 * turns back on the copy it already has. Off: turns it off without deleting it, so the game starts flat and switching back
 * is instant. Under it, which VR mod to play with (Resin VR or Vivecraft: only one can be on) and which VR runtime this PC
 * has, or plainly that it has none.
 */
export function InstanceVr({ inst }: { inst: Instance }) {
  const { toast, games, refreshInstances } = useStore()
  const task = useInstanceTask(inst.id)
  // undefined: still looking; null: none installed.
  const [mod, setMod] = useState<ContentItem | null>()
  // Every VR mod in the mods folder, Resin VR and Vivecraft, on or off.
  const [vrMods, setVrMods] = useState<ContentItem[]>([])
  const [busy, setBusy] = useState<'on' | 'off'>()
  const [runtimes, setRuntimes] = useState<VrRuntimes | null>()
  // The mods that are on and need Vivecraft (their titles, else file names).
  const [needing, setNeeding] = useState<string[]>([])
  // A vanilla instance plays in VR too: its VR game starts with Fabric and the VR mod alone (game/vr.rs). Not with
  // OptiFine on vanilla, which starts through launchwrapper.
  const vanilla = inst.loader === 'vanilla'
  // No VR mod is made for Legacy Fabric or Ornithe (old versions).
  const modded = inst.loader !== 'horizon' && inst.loader !== 'legacyfabric' && inst.loader !== 'ornithe' && !(vanilla && inst.optifine)
  const running = games[inst.id] === 'running' || games[inst.id] === 'preparing'
  const on = !!mod?.enabled

  const look = (pick = inst.vrMod) =>
    Promise.all([api.content.list(inst.id, 'mod'), api.vr.needsVivecraft(inst.id).catch(() => [] as string[])])
      .then(([all, files]) => {
        // An add-on that needs Vivecraft may be named like it; it isn't a VR mod of its own.
        const vr = all.filter((m) => vrModOf(m) && !files.includes(m.filename))
        const names = files.map((f) => all.find((m) => m.filename === f)?.title ?? f)
        const want = wantedVrMod(vr, pick, names)
        setNeeding(names)
        const mine = vr.filter((m) => vrModOf(m) === want)
        setVrMods(vr)
        setMod(mine.find((m) => m.enabled) ?? mine[0] ?? null)
      })
      .catch(() => setMod(null))
  const want = wantedVrMod(vrMods, inst.vrMod, needing)
  /** The other VR mod's copies that are on: off they go, only one VR mod can be on. */
  const others = (w: VrModChoice) => vrMods.filter((m) => m.enabled && vrModOf(m) !== w)

  useEffect(() => {
    if (modded) void look()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inst.id, inst.vrMod, modded, task])

  useEffect(() => {
    void api.vr.runtimes().then(setRuntimes, () => setRuntimes(null))
  }, [])

  const set = async (turnOn: boolean, w: VrModChoice = want, have: ContentItem | null | undefined = mod) => {
    setBusy(turnOn ? 'on' : 'off')
    try {
      // On: the other VR mod goes off. Off: every VR mod that's on goes off.
      const off = turnOn ? others(w) : vrMods.filter((m) => m.enabled && m.filename !== have?.filename)
      for (const o of off) await api.content.toggle(inst.id, 'mod', o.filename)
      if (have) {
        if (have.enabled !== turnOn) await api.content.toggle(inst.id, 'mod', have.filename)
        toast(turnOn ? t('vr.turnedOn', { name: have.title ?? have.filename }) : t('vr.turnedOff', { name: have.title ?? have.filename }), 'success')
      } else if (turnOn && vanilla) {
        toast(t('vr.added', { name: await api.vr.install(inst.id) }), 'success')
      } else if (turnOn) {
        const pick = await findVrMod(inst, w)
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
      await look(w === want ? inst.vrMod : w)
    }
  }

  /** Picks the VR mod; with VR on, the other one goes off and this one comes on (added when it isn't there). */
  const choose = async (choice: 'auto' | VrModChoice) => {
    try {
      await api.instances.update(inst.id, { vrMod: choice === 'auto' ? null : choice })
      await refreshInstances()
    } catch (e) {
      toast((e as Error).message, 'error')
      return
    }
    const w = choice === 'auto' ? wantedVrMod(vrMods, undefined, needing) : choice
    if (on && w !== vrModOf(mod!)) {
      const mine = vrMods.filter((m) => vrModOf(m) === w)
      await set(true, w, mine.find((m) => m.enabled) ?? mine[0] ?? null)
    }
  }
  const usable = modded && !running && !busy && !task && mod !== undefined

  const status = !modded
    ? inst.loader === 'legacyfabric' || inst.loader === 'ornithe'
      ? t('vr.legacyFabric', { loader: LOADER_LABEL[inst.loader] })
      : t(vanilla ? 'vr.optifine' : 'vr.needsLoader')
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
            {modded && !needing.length && vrMods.some((m) => vrModOf(m) === 'vivecraft') && !inst.vrMod && want === 'vivecraft' && (
              <div className="hint">{t('vr.keptVivecraft')}</div>
            )}
            {modded && needing.length > 0 && inst.vrMod !== 'resinvr' && <div className="hint">{t('vr.neededBy', { names: needing.join(', ') })}</div>}
            {modded && needing.length > 0 && inst.vrMod === 'resinvr' && <div className="hint warn">{t('vr.neededByWarn', { names: needing.join(', ') })}</div>}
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
        {modded && (
          <div className="setting">
            <div className="text">
              <b>{t('vr.mod')}</b>
              <span>{t('vr.mod.hint')}</span>
            </div>
            <Segmented<'auto' | VrModChoice>
              value={inst.vrMod ?? 'auto'}
              onChange={(v) => void choose(v)}
              options={[
                { value: 'auto', label: t('vr.mod.auto'), disabled: !usable },
                { value: 'resinvr', label: 'Resin VR', disabled: !usable },
                { value: 'vivecraft', label: 'Vivecraft', disabled: !usable }
              ]}
            />
          </div>
        )}
      </div>
    </div>
  )
}
