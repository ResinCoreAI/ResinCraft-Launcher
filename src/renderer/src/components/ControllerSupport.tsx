import { useEffect, useState } from 'react'
import { Check, Gamepad2, Loader2 } from 'lucide-react'
import type { ContentItem, Instance, ProjectVersion } from '@shared/types'
import { api } from '../api'
import { useInstanceTask, useStore } from '../store'
import { describe } from '../util'
import { t } from '../i18n'
import { Switch } from './ui'
import { markControllerChosen } from '../controllerAuto'

/**
 * The controller mods ResinCraft knows, best first. Resin Controller is ResinCraft's own (github.com/ResinCoreAI/
 * ResinController); its release files name every Minecraft version and loader they run on. From 0.2.0 that is 1.8.9
 * to 26.x on Fabric, Legacy Fabric, Forge and NeoForge (1.12.2 to 1.21.x, 26.x). It's offered whenever a release, or
 * for Dev players its Dev build, has a file for the instance; only what it doesn't cover (Ornithe, versions it skips)
 * falls back to Controlify, then MidnightControls, then Controllable on Forge, found by name on CurseForge.
 */
const RESIN = { id: 'gh:ResinCoreAI/ResinController', name: 'Resin Controller' }
const MODRINTH = [
  { id: 'DOUdJVEm', name: 'Controlify' },
  { id: 'bXX9h73M', name: 'MidnightControls' }
]
const KNOWN = /resin ?controller|controlify|midnightcontrols|controllable/i
const FABRIC_API = { id: 'P7dR8mSH', file: /fabric-api/i }
const FRAMEWORK = { slug: 'framework', file: /^framework-/i }

/**
 * The libraries Resin Controller needs on this version and loader. Before 0.2.0, every Fabric build needed Fabric API
 * (the Controlify builds used to get it through YACL, which Resin Controller no longer uses: its settings screens are
 * built in) and the Controllable builds (1.19.4 Forge, 1.20.1, 1.20.4) needed MrCrayfish's Framework (CurseForge only);
 * Forge 1.12.2 and the NeoForge builds needed nothing. 0.2.0 and newer, written from scratch, need nothing at all.
 * `version`: the release's version text ("Resin Controller 0.1.1", "0.2.0 (Dev)"); unknown counts as old.
 */
export function resinNeeds(mcVersion: string, loader: string, version = '') {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(version)
  if (m && (Number(m[1]) > 0 || Number(m[2]) >= 2)) return { framework: false, fabricApi: false }
  const [major, minor = 0] = mcVersion.split('.').map(Number)
  const step = major >= 26 ? 99 : minor
  const fabric = loader === 'fabric' || loader === 'quilt'
  const controllable = mcVersion === '1.20.1' || mcVersion === '1.20.4' || (mcVersion === '1.19.4' && !fabric)
  return { framework: controllable, fabricApi: fabric && step >= 14 }
}

type Pick = { projectId: string; name: string; versionId: string; versionNumber?: string }

/** A release first, else the newest beta: the versions are already the ones for this instance's game and loader. */
function best(versions: ProjectVersion[], inst: Instance): ProjectVersion | undefined {
  const fits = versions.filter((v) => v.gameVersions.includes(inst.mcVersion))
  return fits.find((v) => v.type === 'release') ?? fits[0]
}

/** A CurseForge project by its slug, with its file for this instance. */
async function curseforgePick(inst: Instance, query: string, slug: string): Promise<Pick | undefined> {
  const found = await api.content
    .search({ query, kind: 'mod', source: 'curseforge', gameVersion: inst.mcVersion, loader: inst.loader, limit: 10 })
    .catch(() => undefined)
  const hit = found?.hits.find((h) => h.slug === slug)
  const v = hit && best(await api.content.versions(hit.id, inst.id).catch(() => []), inst)
  return hit && v ? { projectId: hit.id, name: hit.title, versionId: v.id } : undefined
}

/** Installs what Resin Controller needs and the instance doesn't have yet (GitHub installs bring no dependencies). */
async function addResinLibraries(inst: Instance, version: string) {
  const have = await api.content.list(inst.id, 'mod').catch(() => [])
  const has = (file: RegExp, projectId?: string) => have.some((m) => (projectId && m.projectId === projectId) || file.test(m.filename))
  const modrinth = async (lib: { id: string; file: RegExp }) => {
    if (has(lib.file, lib.id)) return
    const v = best(await api.content.versions(lib.id, inst.id).catch(() => []), inst)
    if (v) await api.content.install(inst.id, lib.id, 'mod', v.id)
  }
  const needs = resinNeeds(inst.mcVersion, inst.loader, version)
  if (needs.fabricApi) await modrinth(FABRIC_API)
  if (needs.framework && !has(FRAMEWORK.file)) {
    const fw = await curseforgePick(inst, 'Framework', FRAMEWORK.slug)
    if (fw) await api.content.install(inst.id, fw.projectId, 'mod', fw.versionId)
  }
}

async function findControllerMod(inst: Instance): Promise<Pick | undefined> {
  const resin = best(await api.content.versions(RESIN.id, inst.id).catch(() => []), inst)
  if (resin) return { projectId: RESIN.id, name: RESIN.name, versionId: resin.id, versionNumber: resin.versionNumber }
  for (const m of MODRINTH) {
    const v = best(await api.content.versions(m.id, inst.id).catch(() => []), inst)
    if (v) return { projectId: m.id, name: m.name, versionId: v.id }
  }
  if (inst.loader === 'forge' || inst.loader === 'neoforge') return curseforgePick(inst, 'Controllable', 'controllable')
  return undefined
}

/** The instance's controller mod (on or off), or null when it has none. */
export async function installedControllerMod(inst: { id: string }): Promise<ContentItem | null> {
  const mods = await api.content.list(inst.id, 'mod')
  return mods.find((x) => KNOWN.test(x.title ?? '') || KNOWN.test(x.filename)) ?? null
}

/**
 * Turns this instance's controller mod on, adding one made for its version and loader first if it has none (with
 * what Resin Controller needs). The name of the mod, whether it was added, and whether it was off before; undefined
 * when there is no controller mod for this game.
 */
export async function turnControllerModOn(inst: Instance): Promise<{ name: string; added: boolean; wasOff: boolean } | undefined> {
  const mod = await installedControllerMod(inst)
  if (mod) {
    const wasOff = !mod.enabled
    if (wasOff) await api.content.toggle(inst.id, 'mod', mod.filename)
    return { name: mod.title ?? mod.filename, added: false, wasOff }
  }
  const pick = await findControllerMod(inst)
  if (!pick) return undefined
  await api.content.install(inst.id, pick.projectId, 'mod', pick.versionId)
  if (pick.projectId === RESIN.id) await addResinLibraries(inst, pick.versionNumber ?? '')
  return { name: pick.name, added: true, wasOff: true }
}

/** The controller mod switch's state and action (Instance → Settings, and big screen mode's instance page). */
export function useControllerMod(inst: Instance) {
  const { toast, games } = useStore()
  const task = useInstanceTask(inst.id)
  // undefined: still looking; null: none installed.
  const [mod, setMod] = useState<ContentItem | null>()
  const [busy, setBusy] = useState<'on' | 'off'>()
  const modded = inst.loader !== 'vanilla' && inst.loader !== 'horizon'
  const running = games[inst.id] === 'running' || games[inst.id] === 'preparing'
  const on = !!mod?.enabled

  const look = () =>
    installedControllerMod(inst)
      .then(setMod)
      .catch(() => setMod(null))

  useEffect(() => {
    if (modded) void look()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inst.id, modded, task])

  const set = async (want: boolean) => {
    setBusy(want ? 'on' : 'off')
    try {
      if (mod) {
        // Already there: just switch it.
        if (mod.enabled !== want) await api.content.toggle(inst.id, 'mod', mod.filename)
        toast(want ? t('controller.turnedOn', { name: mod.title ?? mod.filename }) : t('controller.turnedOff', { name: mod.title ?? mod.filename }), 'success')
      } else if (want) {
        const done = await turnControllerModOn(inst)
        if (!done) {
          toast(t('controller.none', { what: describe(inst) }), 'error')
          return
        }
        toast(t('controller.added', { name: done.name }), 'success')
      }
      // The player chose: controller mode's automatic switch leaves this instance alone from now on.
      markControllerChosen(inst.id)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(undefined)
      await look()
    }
  }
  /** Whether the switch can be used now. */
  const usable = modded && !running && !busy && !task && mod !== undefined
  return { mod, busy, modded, running, on, set, usable }
}

/**
 * Instance → Settings: "Play with a controller", one switch. On: adds a controller mod made for this instance's version
 * and loader (Resin Controller, or the closest one), or turns back on the one it already has. Off: turns that mod off without
 * deleting it, so switching back is instant.
 */
export function InstanceController({ inst }: { inst: Instance }) {
  const { mod, busy, modded, running, on, set, usable } = useControllerMod(inst)

  const status = !modded
    ? t('controller.needsLoader')
    : running
      ? t('controller.running')
      : busy === 'on' && !mod
        ? t('controller.installing')
        : mod
          ? on
            ? t('controller.on', { name: mod.title ?? mod.filename })
            : t('controller.off', { name: mod.title ?? mod.filename })
          : t('controller.hint')

  return (
    <div className="settings-section" data-guide="inst-controller">
      <h3>{t('controller.title')}</h3>
      <div className="card">
        <div className="setting">
          <div className="text">
            <b className="row" style={{ gap: 8 }}>
              <Gamepad2 size={16} /> {t('controller.switch')}
            </b>
            <span>{status}</span>
          </div>
          <div className="row" style={{ gap: 10 }}>
            {busy && <Loader2 className="spin" size={16} aria-hidden />}
            {on && !busy && (
              <span className="chip success compact">
                <Check /> {t('controller.ready')}
              </span>
            )}
            <Switch
              on={busy ? busy === 'on' : on}
              disabled={!usable}
              onChange={(v) => void set(v)}
              label={t('controller.switch')}
            />
          </div>
        </div>
      </div>
    </div>
  )
}
