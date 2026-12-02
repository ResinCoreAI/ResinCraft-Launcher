// The browser preview's mod scanner: one instance carries a stealer and a mod with a script, so Settings →
// Protection, the threat dialog and quarantine can be tried without the engine.
import type { Instance, Quarantined, ResinApi, Threat, ThreatReport } from '@shared/types'

type ScanApi = Pick<
  ResinApi['content'],
  'scanAll' | 'scanInstance' | 'quarantine' | 'allowFiles' | 'quarantined' | 'restoreQuarantined' | 'deleteQuarantined' | 'openQuarantine' | 'threatNotify'
>

export function mockScan(instances: () => Instance[]): { api: ScanApi; onThreats: (cb: (e: ThreatReport) => void) => () => void } {
  const found: Threat[] = [
    { file: 'mods/skyblock-utils-2.4.1.jar', sha1: 'a3f1c0de55aa', level: 'malware', reasons: ['stealer', 'tokenGrab'] },
    { file: 'mods/better-fps-boost.jar', sha1: '0b9e2271cc10', level: 'suspicious', reasons: ['script'], inside: 'META-INF/jars/helper.jar' }
  ]
  let threats = [...found]
  let jail: Quarantined[] = []
  const listeners = new Set<(e: ThreatReport) => void>()
  const report = (when: ThreatReport['when']): ThreatReport => {
    const inst = instances()[0]
    return { instanceId: inst?.id ?? 'demo', instanceName: inst?.name ?? 'Demo', when, threats: [...threats] }
  }
  const take = (files: string[]) => {
    const picked = threats.filter((t) => files.includes(t.file))
    threats = threats.filter((t) => !files.includes(t.file))
    return picked
  }
  const wait = <T>(v: T, ms = 400) => new Promise<T>((r) => setTimeout(() => r(v), ms))
  return {
    api: {
      scanAll: () => {
        const r = report('scan')
        return wait({ instances: instances().length, files: 214, reports: r.threats.length ? [r] : [], pc: [] }, 1200)
      },
      scanInstance: () => wait(report('scan')),
      quarantine: async (instanceId, files) => {
        const name = instances().find((i) => i.id === instanceId)?.name ?? ''
        jail = [
          ...take(files).map((t, n) => ({
            id: `${Date.now()}-${n}`,
            instanceId,
            instanceName: name,
            file: t.file,
            sha1: t.sha1,
            level: t.level,
            reasons: t.reasons,
            at: Date.now()
          })),
          ...jail
        ]
        await wait(undefined, 300)
      },
      allowFiles: async (_i, files) => void take(files),
      quarantined: async () => jail,
      restoreQuarantined: async (id) => {
        const q = jail.find((x) => x.id === id)
        jail = jail.filter((x) => x.id !== id)
        if (q) await wait(undefined, 200)
      },
      deleteQuarantined: async (id) => void (jail = jail.filter((x) => x.id !== id)),
      openQuarantine: async () => {},
      threatNotify: async () => false
    },
    onThreats: (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    }
  }
}
