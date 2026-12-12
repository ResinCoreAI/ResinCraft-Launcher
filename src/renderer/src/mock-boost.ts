// Web preview: Resin Boost. The plan depends on the instance's loader; Resin HUD/Tweaks aren't released yet.
import type { BoostGroup, BoostPlan, BoostPick, BoostSkip, Instance, InstallManyResult } from '@shared/types'

const LIST: Record<BoostGroup, [string, string][]> = {
  speed: [['AANobbMI', 'Sodium'], ['gvQqBUqZ', 'Lithium'], ['uXXizFIs', 'FerriteCore'], ['5ZwdcRci', 'ImmediatelyFast'], ['NNAgCjsB', 'Entity Culling'], ['nmDcB62a', 'ModernFix'], ['LQ3K71Q1', 'Dynamic FPS']],
  looks: [['YL57xq9U', 'Iris Shaders'], ['yBW8D80W', 'LambDynamicLights'], ['1IjD5062', 'Continuity']],
  handy: [['gh:ResinCoreAI/ResinTweaks', 'Resin Tweaks'], ['gh:ResinCoreAI/ResinHUD', 'Resin HUD'], ['mOgUt4GM', 'Mod Menu'], ['EsAfCjCV', 'AppleSkin'], ['aC3cM3Vq', 'Mouse Tweaks'], ['nvQzSEkH', 'Jade']],
  pvp: [
    ['gh:ResinCoreAI/ResinHUD', 'Resin HUD'],
    ['gh:ResinCoreAI/ResinTweaks', 'Resin Tweaks'],
    ['2ecVyZ49', 'Ksyxis'],
    ['GAqJA6ia', 'FPS Plus'],
    ['eACKl8af', 'MenuFPSUnlocker'],
    ['9ZPMzrQQ', 'Low Fire Reborn'],
    ['ZcR9weSm', 'Dynamic Crosshair'],
    ['GfoMZ9Ly', 'Shield Statuses'],
    ['T9R7YTnA', 'TotemCounter']
  ],
  skyblock: [['gh:ResinCoreAI/ResinSkyblock', 'Resin Skyblock'], ['gh:ResinCoreAI/ResinHUD', 'Resin HUD'], ['Wb5oqrBJ', 'Chat Heads'], ['8qkXwOnk', 'More Chat History']]
}
/** Picks with builds for old versions (1.8.9 on Legacy Fabric or Ornithe), and picks with only those. */
const OLD_TOO = ['2ecVyZ49']
const OLD_ONLY = ['GAqJA6ia', 'eACKl8af']
const added = new Map<string, Set<string>>()

export function mockBoostPlan(inst: Instance | undefined, groups: BoostGroup[], have: string[]): BoostPlan {
  const add: BoostPick[] = []
  const skip: BoostSkip[] = []
  const old = inst?.loader === 'legacyfabric' || inst?.loader === 'ornithe'
  const done = added.get(inst?.id ?? '') ?? new Set()
  const seen = new Set<string>()
  for (const group of groups) {
    for (const [id, title] of LIST[group]) {
      if (seen.has(id)) continue
      seen.add(id)
      const base = { id, title, group }
      if (!inst || inst.loader === 'vanilla' || inst.loader === 'horizon') skip.push({ ...base, reason: 'noLoader' })
      else if (done.has(id) || have.some((h) => h.toLowerCase() === title.toLowerCase())) skip.push({ ...base, reason: 'have' })
      else if (inst.optifine && (id === 'AANobbMI' || id === 'YL57xq9U')) skip.push({ ...base, reason: 'clash', with: 'OptiFine' })
      else if (id.startsWith('gh:') || (old ? !OLD_TOO.includes(id) && !OLD_ONLY.includes(id) : OLD_ONLY.includes(id)) || (inst.loader === 'forge' && ['AANobbMI', 'gvQqBUqZ', 'YL57xq9U', 'yBW8D80W', 'mOgUt4GM'].includes(id))) skip.push({ ...base, reason: 'noBuild' })
      else add.push(base)
    }
  }
  return { add, skip, installed: [...done] }
}

export function mockBoostInstall(inst: Instance | undefined, groups: BoostGroup[], have: string[]): InstallManyResult {
  const plan = mockBoostPlan(inst, groups, have)
  const set = added.get(inst?.id ?? '') ?? new Set<string>()
  plan.add.forEach((p) => set.add(p.id))
  added.set(inst?.id ?? '', set)
  return { installed: plan.add.map((p) => p.id), failed: [] }
}

export function mockBoostRemove(id: string): number {
  const n = added.get(id)?.size ?? 0
  added.delete(id)
  return n
}
