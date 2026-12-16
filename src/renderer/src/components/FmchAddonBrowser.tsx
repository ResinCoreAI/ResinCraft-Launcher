// The local servers' add-on browser (AddonBrowser.tsx) for a FreeMcHosting server: the same search and Install
// buttons, searching Modrinth for what fits the server's software and version, installing each one through
// ResinCraft Relay (an install job, followed here until it's done).
import { useMemo } from 'react'
import type { AddonSource, FmchJob, FmchServer, ServerAddonHit } from '@shared/types'
import { api } from '../api'
import { t, type Key } from '../i18n'
import { fmchMessage, setFmch } from '../fmchState'
import AddonBrowser, { type AddonBackend } from './AddonBrowser'
import { fmchAddonKind } from './FmchAddons'

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** FMCH's errors in the player's words (the browser shows `message`). */
const plain = (e: unknown) => new Error(fmchMessage(e))

/** The relay's install job, followed until it's done; throws why when it fails. */
export async function followFmchJob(job: FmchJob): Promise<void> {
  let j = job
  for (;;) {
    setFmch((x) => ({ jobs: { ...x.jobs, [j.serverId]: j } }))
    if (j.stage === 'done') return
    if (j.stage === 'failed') {
      const key = `servers.fmch.error.${j.error ?? ''}` as Key
      throw new Error(j.error && t(key) !== key ? t(key) : t('servers.fmch.addons.failed'))
    }
    await sleep(1500)
    j = await api.fmch.job(j.id)
  }
}

export function useFmchAddonBackend(s: FmchServer): AddonBackend {
  return useMemo<AddonBackend>(
    () => ({
      key: `fmch:${s.id}:${s.software}:${s.minecraftVersion}`,
      plugins: fmchAddonKind(s) === 'plugins',
      subtitle: t('servers.fmch.addons.subtitle', { software: s.software, version: s.minecraftVersion }),
      sources: async () => ['modrinth'] as AddonSource[],
      search: async (query, _source, offset) => {
        // FMCH's search has no pages: one answer of the best 30.
        if (offset > 0) return { hits: [], total: 0 }
        if (!s.minecraftVersion) throw new Error(t('servers.fmch.addons.noVersion'))
        try {
          const hits: ServerAddonHit[] = (await api.fmch.addonSearch(s.id, query)).map((h) => ({
            id: h.projectId,
            title: h.title,
            description: h.description,
            iconUrl: h.iconUrl,
            author: h.author,
            downloads: h.downloads,
            source: h.source,
            url: h.url
          }))
          return { hits, total: hits.length }
        } catch (e) {
          throw plain(e)
        }
      },
      install: async (h) => {
        let job: FmchJob
        try {
          job = await api.fmch.install(s.id, [h.id], [])
        } catch (e) {
          throw plain(e)
        }
        await followFmchJob(job)
      }
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s.id, s.software, s.minecraftVersion]
  )
}

export default function FmchAddonBrowser({ s, installed, onInstalled, onClose }: { s: FmchServer; installed: Set<string>; onInstalled: () => void; onClose: () => void }) {
  const backend = useFmchAddonBackend(s)
  return <AddonBrowser backend={backend} installed={installed} onInstalled={onInstalled} onClose={onClose} />
}
