// Fake friends data for the browser preview (see mock.ts), shaped like src-tauri/src/friends/mod.rs.
import type { FriendModDiff, FriendModNeed, FriendMods, FriendsState, ResinApi } from '@shared/types'

// The host's world for "Prepare and join" (friends/joinmods.rs). `?joinmods=old`: a host whose launcher sends no list;
// `?joinmods=ready`: the player's mods already match.
const need = (name: string, version: string, source: FriendModNeed['source'], extra: Partial<FriendModNeed> = {}): FriendModNeed => ({
  sha1: `${name.toLowerCase().replace(/[^a-z]/g, '').padEnd(40, '0').slice(0, 40)}`,
  file: `${name.toLowerCase().replace(/[^a-z]+/g, '-')}-${version}.jar`,
  name,
  version,
  size: 1_200_000,
  source,
  ...extra
})
const HOST_ONLY = need("Steve's Tweaks", '1.0', 'host')
const ALL: FriendModNeed[] = [
  need('Create Fabric', '0.5.1.j', 'modrinth'),
  need('Fabric API', '0.119.2', 'modrinth'),
  need("Farmer's Delight Refabricated", '2.3.0', 'curseforge'),
  need('Lithium', '0.15.0', 'modrinth'),
  need('Waystones', '21.4.2', 'curseforge'),
  HOST_ONLY
]
function mockDiff(instanceId: string | null, ready: boolean): FriendModDiff {
  if (ready) return { same: ALL.length, missing: [], wrong: [], extra: [], clientSkipped: 3 }
  if (!instanceId) return { same: 0, missing: ALL, wrong: [], extra: [], clientSkipped: 3 }
  return {
    same: 3,
    missing: [ALL[0], ALL[2], HOST_ONLY],
    wrong: [{ ...ALL[3], replaces: 'lithium-fabric-0.14.3.jar', have: '0.14.3' }],
    extra: [{ file: 'mekanism-lite-1.2.jar', name: 'Mekanism Lite' }],
    clientSkipped: 3
  }
}

export function mockFriends(): Pick<ResinApi, 'friends'> & { onFriends: ResinApi['on']['friends'] } {
  let state: FriendsState = { worlds: [{ runId: 'mock-run', instanceId: 'fabric-survival', port: 51234, offline: false }] }
  const listeners = new Set<(s: FriendsState) => void>()
  const set = (next: FriendsState) => {
    state = next
    listeners.forEach((l) => l(state))
    return state
  }
  return {
    onFriends: (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    friends: {
      state: async () => state,
      invite: async (runId) => {
        await new Promise((r) => setTimeout(r, 900))
        const world = state.worlds.find((w) => w.runId === runId)
        if (!world) throw new Error('Open your world to LAN in the game first.')
        return set({
          ...state,
          invite: {
            runId,
            instanceId: world.instanceId,
            code: '0RK3N-7VQ2M-HX4TA-9CDZP-1WF8B-J6G5S-E2YNR-M3KQ7-V0T4H-XA9CD',
            expiresAt: Date.now() + 4 * 3600_000,
            connected: 1,
            router: 'upnp',
            publicAddress: '203.0.113.9:25580',
            port: 25580,
            relay: false,
            expired: false,
            offline: world.offline
          }
        })
      },
      stopInvite: async () => void set({ ...state, invite: undefined }),
      relayContinue: async () => {},
      shareJoin: async () => {},
      open: async () => {
        await new Promise((r) => setTimeout(r, 900))
        const joined = {
          address: '127.0.0.1:50311',
          route: 'direct' as const,
          status: { motd: 'Steve - New World', players: { online: 1, max: 8, sample: [] }, version: '1.21.4', latency: 24 },
          offline: false
        }
        set({ ...state, joined })
        return joined
      },
      join: async () => {},
      leave: async () => void set({ ...state, joined: undefined }),
      mods: async (req) => {
        await new Promise((r) => setTimeout(r, 700))
        const q = new URLSearchParams(location.search).get('joinmods')
        if (q === 'old') return { available: false, mcVersion: '', loader: '', total: 0, clientOnly: 0, instances: [], diff: { same: 0, missing: [], wrong: [], extra: [], clientSkipped: 0 } }
        const ready = q === 'ready'
        const instanceId = req?.fresh ? null : (req?.instanceId ?? 'survival')
        const out: FriendMods = {
          available: true,
          mcVersion: '1.21.4',
          loader: 'fabric',
          loaderVersion: '0.16.10',
          total: ALL.length,
          clientOnly: 3,
          instances: [{ id: 'survival', name: 'Cozy Survival', changes: ready ? 0 : 5 }],
          instanceId,
          diff: mockDiff(instanceId, ready)
        }
        return out
      },
      prepare: async (req) => {
        await new Promise((r) => setTimeout(r, 1800))
        const took = req.hostFiles.includes(HOST_ONLY.sha1)
        return {
          instanceId: req.instanceId ?? 'survival',
          installed: took ? 4 : 3,
          turnedOff: req.instanceId ? 1 : 0,
          flagged: [],
          manual: [],
          skipped: took ? [] : [HOST_ONLY.name]
        }
      }
    }
  }
}
