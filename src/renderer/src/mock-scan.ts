// The browser preview's mod scanner: one instance carries a stealer and a mod with a script, so Settings →
// Protection, the threat dialog and quarantine can be tried without the engine.
import type { Instance, Quarantined, ResinApi, Threat, ThreatReport } from '@shared/types'

type ScanApi = Pick<
  ResinApi['content'],
  'scanAll' | 'scanInstance' | 'scanFiles' | 'quarantine' | 'allowFiles' | 'quarantined' | 'restoreQuarantined' | 'deleteQuarantined' | 'openQuarantine' | 'threatNotify'
>

export function mockScan(instances: () => Instance[]): { api: ScanApi; onThreats: (cb: (e: ThreatReport) => void) => () => void } {
  const found: Threat[] = [
    { file: 'mods/skyblock-utils-2.4.1.jar', sha1: 'a3f1c0de55aa', level: 'malware', reasons: ['stealer', 'tokenGrab'] },
    {
      file: 'mods/fps-unlocker-pro.jar',
      sha1: '5c2e9a01bb77',
      level: 'malware',
      reasons: ['runsHiddenCommand', 'hiddenStrings'],
      evidence: [
        {
          reason: 'runsHiddenCommand',
          class: 'dev/fps/a/b',
          method: 'run()V',
          calls: ['java/lang/ProcessBuilder.<init>([Ljava/lang/String;)V', 'java/lang/ProcessBuilder.start()Ljava/lang/Process;'],
          strings: ['powershell -w hidden -enc SQBFAFgAIAAoAE4AZQB3AC0ATwBiAGoAZQBjAHQA'],
          code: [
            '0000 ldc_w "Zea]Xbe]u{{6"',
            '0003 invokestatic dev/fps/a/b.d(Ljava/lang/String;)Ljava/lang/String;',
            '0006 astore_0',
            '0007 new java/lang/ProcessBuilder',
            '0010 dup',
            '0011 iconst_1',
            '0012 anewarray java/lang/String',
            '0015 dup',
            '0016 iconst_0',
            '0017 aload_0',
            '0018 aastore',
            '0019 invokespecial java/lang/ProcessBuilder.<init>([Ljava/lang/String;)V',
            '0022 invokevirtual java/lang/ProcessBuilder.start()Ljava/lang/Process;',
            '0025 pop',
            '0026 return'
          ]
        }
      ]
    },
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
      // A mod's "Scan for malware": what was found in those files.
      scanFiles: (_id, files) => wait({ ...report('scan'), threats: threats.filter((t) => files.includes(t.file)) }),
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
