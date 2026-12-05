// Preview stand-in for content/send.rs: what an instance can send, packing chosen things, and looking over and
// adding what came in chat. The rules match the engine's: everything but worlds by default; mods with a source go
// as a link to their version, other mods as their jar, packs/shaders/worlds as .resinrp/.resinshader/.rcworld.
import type { ContentItem, Instance, ResinApi, SendCategory, SendContents, SendIncoming, SendItem, SendMisfit, SendReceived, SendSelection } from '@shared/types'
import { mockEngine } from './mock-engine'

const wait = <T>(v: T, ms = 250) => new Promise<T>((r) => setTimeout(() => r(v), ms))
const EXT: Partial<Record<SendCategory, string>> = { resourcepacks: 'resinrp', shaders: 'resinshader', worlds: 'rcworld' }
const SHARE = 'C:\\Users\\you\\AppData\\Roaming\\ResinCraft Launcher\\cache\\chat-send\\'

const extras: SendItem[] = [
  { category: 'resourcepacks', key: 'Faithful 32x - 1.20.1.zip', name: 'Faithful 32x', version: '1.20.1-r2', bytes: 18_400_000, projectId: 'faithful-32x', versionId: 'f32-1201' },
  { category: 'resourcepacks', key: 'Fresh Animations.zip', name: 'Fresh Animations', bytes: 2_900_000 },
  { category: 'shaders', key: 'ComplementaryReimagined_r5.2.zip', name: 'Complementary Reimagined', version: 'r5.2', bytes: 1_100_000, projectId: 'complementary', versionId: 'cr-52' },
  { category: 'worlds', key: 'New World', name: 'Riverside Homestead', bytes: 48_200_000, folder: true },
  { category: 'worlds', key: 'Creative Build', name: 'Castle Plans', bytes: 12_700_000, folder: true },
  { category: 'config', key: 'config', name: 'config', bytes: 840_000, folder: true },
  { category: 'config', key: 'options.txt', name: 'options.txt', bytes: 5_200 }
]

/** The engine's default: everything but worlds. */
export function defaultSelection(items: SendItem[]): SendSelection {
  const sel: SendSelection = { mods: [], resourcepacks: [], shaders: [], worlds: [], config: [] }
  for (const i of items) if (i.category !== 'worlds') sel[i.category]!.push(i.key)
  return sel
}

function misfits(r: SendReceived, inst: Instance): SendMisfit[] {
  const out: SendMisfit[] = []
  if ((r.category === 'mods' || r.category === 'worlds') && r.gameVersions.length && !r.gameVersions.includes(inst.mcVersion)) out.push({ what: 'mc', madeFor: r.gameVersions, instance: inst.mcVersion })
  const loaders = r.loaders.filter((l) => ['fabric', 'quilt', 'forge', 'neoforge'].includes(l))
  const runs = inst.loader === 'quilt' ? ['quilt', 'fabric'] : [inst.loader]
  if (r.category === 'mods' && loaders.length && !loaders.some((l) => runs.includes(l as Instance['loader']))) out.push({ what: 'loader', madeFor: loaders, instance: inst.loader })
  return out
}

/** A received thing, as the preview makes it up from its name. */
function describe(i: SendIncoming): SendReceived {
  if (i.type === 'link') return { category: 'mods', name: i.projectId === 'AANobbMI' ? 'Sodium' : i.projectId, version: '0.5.11+mc1.20.1', bytes: 0, projectId: i.projectId, gameVersions: ['1.20.1'], loaders: ['fabric', 'quilt'], misfits: [] }
  const ext = i.name.split('.').pop()?.toLowerCase()
  const name = i.name.replace(/\.[^.]+$/, '')
  if (ext === 'jar') return { category: 'mods', name, bytes: 412_000, gameVersions: [], loaders: ['forge'], misfits: [] }
  const category: SendCategory = ext === 'resinrp' ? 'resourcepacks' : ext === 'resinshader' ? 'shaders' : 'worlds'
  return { category, name, bytes: category === 'worlds' ? 48_200_000 : 18_400_000, gameVersions: category === 'worlds' ? ['1.21.4'] : [], loaders: [], misfits: [] }
}

export function mockShare(instances: () => Instance[], contentOf: (id: string) => ContentItem[]): ResinApi['share'] {
  const contents = (id: string): SendContents => {
    const inst = instances().find((i) => i.id === id)
    const mods: SendItem[] = contentOf(id)
      .filter((m) => m.kind === 'mod')
      .map((m) => ({ category: 'mods', key: m.filename, name: m.title || m.filename.replace(/\.jar(\.disabled)?$/, ''), version: m.versionNumber, bytes: m.size, projectId: m.projectId, versionId: m.versionId }))
    const items = [...mods, ...extras]
    return { mc: inst?.mcVersion ?? '1.20.1', loader: inst?.loader ?? 'fabric', modsFolder: 'mods', items, defaults: defaultSelection(items) }
  }
  return {
    instanceContents: (id) => wait(contents(id)),
    async packItems(id, picks) {
      const all = contents(id).items
      const out = []
      for (const p of picks) {
        const item = all.find((i) => i.category === p.category && i.key === p.key)
        if (!item) continue
        if (item.category === 'mods') {
          out.push(item.projectId && item.versionId ? { ...item, link: { projectId: item.projectId, versionId: item.versionId }, temp: false } : { ...item, path: `C:\\…\\mods\\${item.key}`, temp: false })
        } else if (EXT[item.category]) {
          await mockEngine.download({ key: 'backup.sharing', text: `Packing ${item.name}`, params: { name: item.name } })
          out.push({ ...item, path: `${SHARE}${item.name}.${EXT[item.category]}`, temp: true })
        }
      }
      return out
    },
    inspect: async (items, instanceId) => {
      const inst = instances().find((i) => i.id === instanceId)
      return wait(items.map((i) => {
        const r = describe(i)
        return inst ? { ...r, misfits: misfits(r, inst) } : r
      }), 400)
    },
    async accept(items) {
      await mockEngine.download({ key: 'backup.addingShare', text: 'Adding {name}', params: { name: describe(items[0]).name } })
      return { added: items.map((i) => describe(i).name), failed: [] }
    },
    saveZip: async (_path, name) => wait(`C:\\Users\\you\\Downloads\\${name.replace(/\.[^.]+$/, '')}.zip`)
  }
}
