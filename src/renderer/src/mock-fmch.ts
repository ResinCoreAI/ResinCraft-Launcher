// FreeMcHosting in the browser preview, like the engine's own stand-in (fmch/mock.rs): open the Servers page with
// ?fmch (or ?fmch=banned, ?fmch=token, ?fmch=down, ?fmch=offline for an account that isn't a Microsoft one).
// Pretend data only; nothing is sent anywhere.
import type { FmchAccount, FmchConsoleLine, FmchServer, ResinApi } from '@shared/types'

export function mockFmch(): Pick<ResinApi, 'fmch'> {
  const params = new URLSearchParams(location.search)
  const on = params.has('fmch')
  const kase = params.get('fmch') ?? ''
  let linked: FmchAccount | null = null
  let n = 0
  const servers: { s: FmchServer; since: number; log: FmchConsoleLine[] }[] = []
  const wait = <T>(v: T, ms = 200) => new Promise<T>((r) => setTimeout(() => r(v), ms))
  const fail = (code: string) => Promise.reject(new Error(`fmch:${code}`))
  const gate = () => (kase === 'banned' ? fail('bannedIp') : kase === 'down' ? fail('unreachable') : linked ? null : fail('notLinked'))
  const push = (x: (typeof servers)[number], text: string) => x.log.push({ seq: (x.log.at(-1)?.seq ?? 0) + 1, text })
  const settle = () => {
    for (const x of servers) {
      const after = Date.now() - x.since
      const next =
        x.s.status === 'creating' && after > 3000 ? 'offline' : x.s.status === 'starting' && after > 3000 ? 'online' : x.s.status === 'stopping' && after > 2000 ? 'offline' : null
      if (!next) continue
      push(x, next === 'online' ? '[Server thread/INFO]: Done (2.913s)! For help, type "help"' : next === 'offline' && x.s.status === 'creating' ? '[FMCH] Server created.' : '[FMCH] Server stopped.')
      x.s = { ...x.s, status: next }
      x.since = Date.now()
    }
  }
  const find = (id: string) => servers.find((x) => x.s.id === id)
  return {
    fmch: {
      status: () => wait(on ? { enabled: true, mock: true, signedIn: true, canCreate: kase !== 'offline', linked } : { enabled: false }, 50),
      createAccount: () => {
        if (kase === 'banned') return fail('bannedIp')
        linked = { id: 'acc_mock', name: 'Puirkle' }
        return wait(linked, 400)
      },
      linkStart: () =>
        kase === 'banned'
          ? fail('bannedIp')
          : wait(kase === 'token' ? { method: 'token' as const, url: 'https://fmch.invalid/account/link', state: '' } : { method: 'authorize' as const, url: 'https://fmch.invalid/authorize', state: 'mock' }),
      linkFinish: (code) => {
        if (kase === 'token' && code.trim().length < 6) return fail("api:invalidLink: That link code isn't valid or has expired.")
        linked = { id: 'acc_mock', name: 'MockPlayer' }
        return wait(linked)
      },
      unlink: () => {
        linked = null
        return wait(undefined)
      },
      servers: () => gate() ?? (settle(), wait(servers.map((x) => x.s))),
      create: (req) => {
        const g = gate()
        if (g) return g
        if (servers.length >= 2) return fail('notEnoughCredits')
        n += 1
        const port = 25565 + n
        const s: FmchServer = { id: `srv_mock${n}`, name: req.name, status: 'creating', address: 'free.fmch.invalid', port, joinAddress: `free.fmch.invalid:${port}`, minecraftVersion: req.minecraftVersion, software: req.software, tier: 'free', playersOnline: 0, maxPlayers: 10 }
        servers.push({ s, since: Date.now(), log: [{ seq: 1, text: '[FMCH] Creating server…' }] })
        return wait(s, 400)
      },
      start: (id) => {
        const x = find(id)
        if (x?.s.status === 'offline') {
          x.s = { ...x.s, status: 'starting' }
          x.since = Date.now()
          push(x, '[FMCH] Starting server…')
        }
        return gate() ?? wait(undefined)
      },
      stop: (id) => {
        const x = find(id)
        if (x && (x.s.status === 'online' || x.s.status === 'starting')) {
          x.s = { ...x.s, status: 'stopping' }
          x.since = Date.now()
          push(x, '[Server thread/INFO]: Stopping the server')
        }
        return gate() ?? wait(undefined)
      },
      console: (id, after = 0) => gate() ?? (settle(), wait((find(id)?.log ?? []).filter((l) => l.seq > after), 80)),
      command: (id, command) => {
        const x = find(id)
        if (x) push(x, `> ${command}`)
        return gate() ?? wait(undefined)
      },
      credits: () => gate() ?? wait({ balance: 120 }),
      earn: () => gate() ?? wait('https://fmch.invalid/rewards?login=mock')
    }
  }
}
