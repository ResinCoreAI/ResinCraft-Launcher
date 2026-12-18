import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Blocks, Cloud, FileArchive, Glasses, Layers, Loader2, Package, Search, Server } from 'lucide-react'
import type {
  ContentSource,
  Instance,
  LoaderType,
  LoaderVersion,
  ProjectHit,
  ProjectVersion,
  ServerBuild,
  ServerCreated,
  ServerKind,
  ServerMachine,
  ServerSource
} from '@shared/types'
import { api, isConsole } from '../api'
import { InstallTo, useInstallTarget } from './GameLibraries'
import { useStore } from '../store'
import { compact, describe } from '../util'
import { t, type Key } from '../i18n'
import { BlockArt, Modal, Segmented } from './ui'
import { canHostBedrock } from '../platform'
import { HYBRID_SERVERS } from '@shared/types'
import { useRemotePc } from './RemotePcs'
import { remoteInstances, remoteMemoryMb } from '../remotePc'
import { FmchCreatePanel, FmchWhere, fmchSoftwareLabel, serverVersions, type FmchDraft, type FmchPage, type Place } from './FmchHosting'
import { GROUPS, INTENTS, SERVER_LABEL, SoftwarePicker, pickLabel, type Pick } from './SoftwarePicker'
import { LocalLimits, autoMemoryMb, limitsRequest, useLocalLimits } from './ServerLimits'
import { fmchMessage, fmtCredits, isBanned, setFmch, useFmch } from '../fmchState'
import type { HostInviteInfo } from './HostInvite'

type Mode = 'software' | 'modpack' | 'instance' | 'file'

export { SERVER_LABEL }

/** Server types whose version list comes from their own download site. */
const OWN_VERSIONS: ServerKind[] = ['paper', 'purpur', 'folia', 'spigot', 'leaf', 'pufferfish', 'craftbukkit', 'sponge', 'arclight', 'mohist', 'magma', 'catserver', 'crucible', 'spongeforge', 'cardboard', 'velocity', 'bungeecord', 'waterfall', 'travertine', 'waterdogpe', 'geyser', 'glowstone', 'cuberite', 'pumpkin', 'horizon', 'bedrock', 'pocketmine', 'nukkit', 'powernukkitx', 'nukkitpm1', 'canvas', 'divinemc', 'leaves', 'aspaper', 'pluto', 'youer', 'legacyfabric', 'velocityctd', 'loohplimbo', 'nanolimbo']
/** Types that come in builds to choose from (Arclight: one per mod loader). */
const WITH_BUILDS: ServerKind[] = ['arclight']
const LOADER_OF: Partial<Record<ServerKind, LoaderType>> = { fabric: 'fabric', quilt: 'quilt', forge: 'forge', neoforge: 'neoforge' }
const PACK_SOURCES: { value: ContentSource; label: string }[] = [
  { value: 'modrinth', label: 'Modrinth' },
  { value: 'curseforge', label: 'CurseForge' },
  { value: 'ftb', label: 'FTB' }
]

export default function NewServerModal({
  fromInstance,
  fmch = false,
  place: startPlace,
  onClose,
  onCreated,
  onInvite
}: {
  fromInstance?: string
  /** FreeMcHosting is on (Settings → fmch, on this PC): the window asks where the server runs first. */
  fmch?: boolean
  /** Where it runs, when that's picked already (New here in a group of the server list). */
  place?: Place
  onClose: () => void
  /** `from`: the instance it was made from (Host this instance), so the page can show the invite step. */
  onCreated: (r: ServerCreated, from?: string) => void
  /** A FreeMcHosting server made from an instance has its files uploaded: the invite step. */
  onInvite?: (i: HostInviteInfo) => void
}) {
  const { instances: here, info, toast, go } = useStore()
  // Where it runs: without FreeMcHosting always this PC (or the other PC that's open).
  const [place, setPlace] = useState<Place | null>(fmch ? (startPlace ?? null) : 'pc')
  const onFmch = place === 'fmch'
  const fmchState = useFmch()
  const [draft, setDraft] = useState<FmchDraft>({})
  // FreeMcHosting asks in two pages: the software and name, then the resources (FmchHosting.tsx).
  const [fmchPage, setFmchPage] = useState<FmchPage>(1)
  const [sending, setSending] = useState(false)
  // On another PC the server is made there: from its instances, and not from a file on this PC.
  const pc = useRemotePc()
  const [there, setThere] = useState<Instance[]>()
  useEffect(() => {
    if (!pc) return setThere(undefined)
    remoteInstances().then(
      (list) => setThere(list?.map((i) => ({ ...i, loader: i.loader as Instance['loader'] }) as Instance)),
      () => setThere([])
    )
  }, [pc])
  const instances = pc ? (there ?? []) : here
  const [mode, setMode] = useState<Mode>(fromInstance ? 'instance' : 'software')
  const [name, setName] = useState('')
  // Support VR players: VR's server side goes in once the server is made (api.server.setVr).
  const [vr, setVr] = useState(false)
  const [error, setError] = useState<string>()
  // RAM, storage and CPU on this PC (ServerLimits.tsx): empty is automatic RAM, no storage or CPU limit.
  const [limits, setLimits] = useLocalLimits()
  const [pcMem, setPcMem] = useState<number>()
  useEffect(() => void remoteMemoryMb().then(setPcMem), [pc?.id])
  // This PC asks in two pages too: what it runs, then the resources, with the most this PC has.
  const [localPage, setLocalPage] = useState<1 | 2>(1)
  // Which drive (game library, Settings → Storage) the server's folder goes on. Only for this PC's own servers.
  const [library, setLibrary, libraries] = useInstallTarget()
  const drives = !pc && !isConsole
  const [machine, setMachine] = useState<ServerMachine>()
  useEffect(() => {
    if (pc) return
    api.server.machine().then(setMachine, () => undefined)
  }, [pc])
  const most: Partial<ServerMachine> | undefined = pc ? (pcMem ? { ramMb: pcMem } : undefined) : (machine ?? (info?.totalMemMb ? { ramMb: info.totalMemMb } : undefined))

  // Server software, all on one page (SoftwarePicker): the pick.
  const [kind, setKind] = useState<Pick>('paper')
  const serverKind: ServerKind = kind === 'snapshot' ? 'vanilla' : kind
  const [versions, setVersions] = useState<string[]>()
  const [mc, setMc] = useState<string>()
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersion[]>()
  const [loaderVersion, setLoaderVersion] = useState<string>()
  const [builds, setBuilds] = useState<ServerBuild[]>()
  const [build, setBuild] = useState<string>()

  // Modpack
  const [packSource, setPackSource] = useState<ContentSource>('modrinth')
  const [query, setQuery] = useState('')
  const [packs, setPacks] = useState<ProjectHit[]>()
  const [pack, setPack] = useState<ProjectHit>()
  const [packVersions, setPackVersions] = useState<ProjectVersion[]>()
  const [packVersion, setPackVersion] = useState<string>()

  // Instance
  const [instanceId, setInstanceId] = useState<string | undefined>(fromInstance ?? instances[0]?.id)
  // The other PC's list comes a moment later.
  useEffect(() => {
    if (there && !there.some((i) => i.id === instanceId)) setInstanceId(there[0]?.id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [there])
  const instance = instances.find((i) => i.id === instanceId)
  // Host this instance on FreeMcHosting: FMCH starts server.jar only, so vanilla and Fabric (src-tauri/src/fmch/host.rs).
  const hosting = onFmch && mode === 'instance' && !!instance
  const hostable = !!instance && (instance.loader === 'vanilla' || instance.loader === 'fabric')

  useEffect(() => {
    let live = true
    setVersions(undefined)
    setMc(undefined)
    const want = kind === 'snapshot' ? 'snapshot' : 'release'
    const load =
      kind !== 'snapshot' && OWN_VERSIONS.includes(kind)
        ? serverVersions(kind)
        : api.versions.list().then((list) => list.filter((v) => v.type === want).map((v) => v.id))
    load
      .then((list) => {
        if (!live) return
        setVersions(list)
        setMc(list[0])
      })
      .catch((e) => live && (setVersions([]), setError((e as Error).message)))
    return () => {
      live = false
    }
  }, [kind])

  const loader = LOADER_OF[serverKind]
  // Forge for Minecraft 1.6 and older isn't supported (its files are gone).
  const ancientForge = !!mc && /^1\.[0-6](\.|$)/.test(mc)
  useEffect(() => {
    setBuilds(undefined)
    setBuild(undefined)
    if (!mc || !WITH_BUILDS.includes(serverKind)) return
    let live = true
    api.server
      .builds(serverKind, mc)
      .then((list) => {
        if (!live) return
        setBuilds(list)
        setBuild((list.find((b) => b.stable) ?? list[0])?.id)
      })
      .catch(() => live && setBuilds([]))
    return () => {
      live = false
    }
  }, [mc, serverKind])

  useEffect(() => {
    setLoaderVersions(undefined)
    setLoaderVersion(undefined)
    if (!mc || !loader) return
    let live = true
    api.versions
      .loaders(loader, mc)
      .then((list) => {
        if (!live) return
        setLoaderVersions(list)
        setLoaderVersion((list.find((l) => l.stable) ?? list[0])?.version)
      })
      .catch(() => live && setLoaderVersions([]))
    return () => {
      live = false
    }
  }, [mc, loader])

  // Modpack search (debounced).
  useEffect(() => {
    if (mode !== 'modpack') return
    let live = true
    setPacks(undefined)
    const timer = setTimeout(() => {
      api.content
        .search({ query, kind: 'modpack', source: packSource, sort: query.trim() ? 'relevance' : 'downloads', limit: 20 })
        .then((r) => live && setPacks(r.hits))
        .catch((e) => live && (setPacks([]), setError((e as Error).message)))
    }, 300)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [mode, query, packSource])

  useEffect(() => {
    setPackVersions(undefined)
    setPackVersion(undefined)
    if (!pack) return
    let live = true
    api.content
      .versions(pack.id)
      .then((list) => {
        if (!live) return
        setPackVersions(list)
        setPackVersion(list[0]?.id)
      })
      .catch(() => live && setPackVersions([]))
    return () => {
      live = false
    }
  }, [pack])

  // The groups this PC can host, and what a search finds across all of them (by name or description).
  const groups = useMemo(() => GROUPS.map((g) => ({ ...g, types: g.types.filter((k) => canHostBedrock || k !== 'bedrock') })), [])
  const intents = INTENTS.map((i) => (i.pick === 'bedrock' && !canHostBedrock ? { ...i, pick: 'pocketmine' as Pick } : i))
  const choose = (k: Pick) => {
    setKind(k)
    setError(undefined)
  }
  const placeholder =
    mode === 'software'
      ? t('servers.create.defaultName', { type: pickLabel(kind), version: mc ?? '' })
      : mode === 'modpack'
        ? (pack?.title ?? t('servers.create.packName'))
        : mode === 'instance'
          ? t('servers.create.instanceName', { name: instance?.name ?? '' })
          : t('servers.create.packName')

  // The RAM a server gets when none is typed: as server/create.rs picks it.
  const modded = mode === 'software' ? !!loader || serverKind === 'legacyfabric' || HYBRID_SERVERS.includes(serverKind) : mode === 'instance' ? !!instance && instance.loader !== 'vanilla' : true
  const autoMb = autoMemoryMb(modded, pc ? pcMem : (pcMem ?? info?.totalMemMb), mode === 'instance' ? (instance?.memoryMb ?? undefined) : undefined)
  // Bedrock runs a program of its own, without a RAM setting.
  const withRam = !(mode === 'software' && kind === 'bedrock')
  const limitReq = limitsRequest(limits, withRam, most?.ramMb)

  const picked =
    (mode === 'software'
      ? !!mc && (!loader || !!loaderVersion) && (!WITH_BUILDS.includes(serverKind) || !!build)
      : mode === 'modpack'
        ? !!pack
        : mode === 'instance'
          ? !!instance
          : true)
  const ready = limitReq.ok && picked

  // VR's server side fits mod servers (Fabric, Quilt, Forge, NeoForge) and plugin servers (Paper and its family); a
  // modpack or instance becomes a mod server, mostly. The engine says so plainly when the server can't have it.
  const vrPossible =
    mode !== 'software' || ['fabric', 'quilt', 'forge', 'neoforge', 'paper', 'purpur', 'folia', 'spigot', 'leaf', 'pufferfish', 'craftbukkit', 'canvas', 'divinemc', 'leaves', 'aspaper', 'pluto'].includes(serverKind)

  // On FreeMcHosting the window waits for FMCH's answer (not enough credits, a name it refuses, …) and says it here.
  const createFmch = async () => {
    if (!draft.req) return
    setSending(true)
    setError(undefined)
    try {
      const s = await api.fmch.create(draft.req)
      toast(t('servers.fmch.created', { name: s.name }))
      onClose()
      // FMCH puts Paper on every new server: other software goes on once it's made (waits for FMCH to finish).
      const soft = !hosting ? draft.software : undefined
      // FMCH's Paper stays: its page says Paper at once (the version is read from its files once it has run).
      if (!hosting && !soft) await api.fmch.setSoftware(s.id, 'paper', '').catch(() => undefined)
      if (soft) {
        const label = fmchSoftwareLabel(soft.software)
        api.fmch.changeSoftware(s.id, soft.software, soft.version).then(
          (r) => {
            toast(t('servers.fmch.switched', { name: s.name, software: label, version: r.version }), 'success')
            void fmchState.load()
          },
          (e) => toast(t('servers.fmch.switchFailed', { name: s.name, software: label, error: fmchMessage(e) }), 'error')
        )
      }
      // The instance's files go up in the background, shown as a task on the instance; then the invite step.
      if (hosting && instance) {
        const inst = instance
        api.fmch.host(s.id, inst.id).then(
          (h) => {
            toast(t('together.host.uploaded', { name: s.name }), 'success')
            void fmchState.load()
            onInvite?.({ serverId: `fmch:${s.id}`, name: s.name, instanceId: inst.id, place: 'fmch', dropped: h.dropped })
          },
          (e) => toast(t('together.host.failed', { name: s.name, error: fmchMessage(e) }), 'error')
        )
      }
      await fmchState.load()
      go({ page: 'servers', id: `fmch:${s.id}` })
    } catch (e) {
      setSending(false)
      if (isBanned(e)) setFmch({ banned: true })
      setError(fmchMessage(e))
    }
  }

  // The dialog closes right away: downloading and installing goes on in the background, shown at the bottom right.
  const create = () => {
    let source: ServerSource | undefined
    if (mode === 'modpack' && pack) source = { kind: 'modpack', projectId: pack.id, versionId: packVersion }
    if (mode === 'instance' && instance) source = { kind: 'instance', instanceId: instance.id }
    if (mode === 'file') source = { kind: 'file' }
    const request = api.server.create({
      name: name.trim() || (mode === 'file' ? '' : placeholder),
      type: mode === 'software' ? serverKind : undefined,
      mcVersion: mode === 'software' ? mc : undefined,
      loaderVersion: mode === 'software' ? (loader ? loaderVersion : build) : undefined,
      memoryMb: limitReq.memoryMb,
      storageLimitMb: limitReq.storageLimitMb,
      cpuLimitPercent: limitReq.cpuLimitPercent,
      source,
      library: drives ? library : undefined
    })
    onClose()
    const from = mode === 'instance' ? instance?.id : undefined
    request.then(
      (r) => {
        onCreated(r, from)
        if (vr)
          void api.server.setVr(r.server.id, true).then(
            () => toast(t('servers.vr.on'), 'success'),
            (e) => toast((e as Error).message, 'error')
          )
      },
      (e) => toast((e as Error).message, 'error')
    )
  }

  return (
    <Modal
      title={t('servers.create.title')}
      subtitle={
        pc
          ? t('servers.create.subtitleOn', { pc: pc.name })
          : !fmch
            ? t('servers.create.subtitle')
            : t(place === 'pc' ? 'servers.place.subPc' : place === 'fmch' ? 'servers.place.subFmch' : 'servers.place.subPick')
      }
      onClose={onClose}
      wide
      footer={
        onFmch && !hosting && fmchPage === 1 ? (
          <>
            <span className="sv-sum" style={{ marginRight: 'auto' }}>
              {draft.label && <b>{draft.label}</b>}
              {draft.label && ' · '}
              {t('servers.place.onFmch')}
            </span>
            <button className="btn ghost" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button className="btn primary" disabled={!draft.softwareOk} onClick={() => setFmchPage(2)}>
              {t('servers.place.next')} <ArrowRight />
            </button>
          </>
        ) : onFmch ? (
          <>
            <span className="sv-sum" style={{ marginRight: 'auto' }}>
              {!hosting && draft.label && (
                <>
                  <b>{draft.label}</b>
                  {' · '}
                </>
              )}
              <b>{t('servers.place.onFmch')}</b>
              {draft.now != null && ` · ${t('servers.place.creditsNow', { count: fmtCredits(draft.now) })}`}
            </span>
            {!hosting && (
              <button className="btn ghost" disabled={sending} onClick={() => setFmchPage(1)}>
                <ArrowLeft /> {t('servers.place.back')}
              </button>
            )}
            <button className="btn ghost" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button className="btn primary" disabled={!draft.req || sending || (hosting && !hostable)} onClick={() => void createFmch()}>
              {sending ? <Loader2 className="spin" /> : <Cloud />} {t(hosting ? 'together.host.create' : 'servers.create.create')}
            </button>
          </>
        ) : (
        <>
          {fmch && !place && (
            <span className="sv-sum sv-sum-need">{t('servers.place.pickFirst')}</span>
          )}
          {mode === 'software' && mc && (
            <span className="sv-sum">
              <b>
                {pickLabel(kind)} {mc}
              </b>
              {loader && loaderVersion ? ` · ${loaderVersion}` : build ? ` · ${builds?.find((b) => b.id === build)?.label ?? build}` : ''}
            </span>
          )}
          {localPage === 2 && vrPossible && (
            <label className="row" style={{ gap: 6, marginRight: 'auto' }} title={t('servers.vr.hint')}>
              <input type="checkbox" checked={vr} onChange={(e) => setVr(e.target.checked)} />
              <Glasses size={16} /> {t('servers.create.vr')}
            </label>
          )}
          {localPage === 1 && <span style={{ marginRight: 'auto' }} />}
          {localPage === 2 && (
            <button className="btn ghost" onClick={() => setLocalPage(1)}>
              <ArrowLeft /> {t('servers.place.back')}
            </button>
          )}
          <button className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          {localPage === 1 ? (
            <button className="btn primary" disabled={!picked || !place} onClick={() => setLocalPage(2)}>
              {t('servers.place.next')} <ArrowRight />
            </button>
          ) : (
            <button className="btn primary" disabled={!ready || !place} onClick={create}>
              {mode === 'file' ? t('servers.create.chooseAndCreate') : t('servers.create.create')}
            </button>
          )}
        </>
        )
      }
    >
      {fmch && (
        <FmchWhere
          place={place}
          onPlace={(p) => {
            setPlace(p)
            setFmchPage(1)
            setLocalPage(1)
            setError(undefined)
          }}
        />
      )}
      {hosting && instance && (
        <div className={`callout ${hostable ? '' : 'danger'}`}>
          {hostable ? <Cloud /> : <Server />}
          <span className="grow">{t(hostable ? 'together.host.fmchHint' : 'together.host.fmchNo', { name: instance.name })}</span>
          {!hostable && (
            <button className="btn sm" onClick={() => setPlace('pc')}>
              {t('together.host.onPc')}
            </button>
          )}
        </div>
      )}
      {onFmch && <FmchCreatePanel onDraft={setDraft} defaultName={hosting && instance ? instance.name : ''} hosting={hosting} page={hosting ? 2 : fmchPage} />}
      {!onFmch && place && localPage === 2 && (
        <div className="fmch-res">
          <div className="fmch-pages">
            <span className="chip">{t('servers.limits.step1')}</span>
            <span className="chip accent">{t('servers.place.stepResources')}</span>
          </div>
          <LocalLimits value={limits} onChange={setLimits} autoMb={autoMb} modded={modded} withRam={withRam} remote={!!pc} machine={most} />
          {drives &&
            (libraries && libraries.length > 1 ? (
              <InstallTo value={library} onChange={setLibrary} needBytes={mode === 'modpack' ? 2 * (1 << 30) : 1 << 30} libs={libraries} />
            ) : (
              <p className="hint sv-drive-hint">
                {t('servers.create.otherDrive')}{' '}
                <button
                  className="btn sm ghost"
                  onClick={() => {
                    onClose()
                    go({ page: 'settings', section: 'storage' })
                  }}
                >
                  {t('servers.create.addDrive')}
                </button>
              </p>
            ))}
        </div>
      )}
      {!onFmch && localPage === 1 && (
      <>
      {place && (
        <div className="fmch-pages">
          <span className="chip accent">{t('servers.limits.step1')}</span>
          <span className="chip">{t('servers.place.stepResources')}</span>
        </div>
      )}
      <div className="sv-modes">
          <Segmented<Mode>
            value={mode}
            onChange={(m) => {
              setMode(m)
              setError(undefined)
            }}
            options={[
              { value: 'software', label: t('servers.create.mode.software') },
              { value: 'modpack', label: t('servers.create.mode.modpack') },
              { value: 'instance', label: t('servers.create.mode.instance') },
              ...(pc ? [] : [{ value: 'file' as Mode, label: t('servers.create.mode.file') }])
            ]}
          />
      </div>

      {mode === 'software' && (
        <SoftwarePicker groups={groups} intents={intents} kind={kind} onChoose={choose}>
          {kind === 'spigot' && <div className="callout">{t('servers.create.spigotSlow')}</div>}
          {(kind === 'forge' || kind === 'neoforge') && <div className="callout">{t('servers.create.forgeSlow')}</div>}
          {kind === 'snapshot' && <div className="callout">{t('servers.create.snapshotHint')}</div>}
          {kind === 'arclight' && <div className="callout">{t('servers.create.arclightHint')}</div>}
          {kind === 'bedrock' && <div className="callout">{t('servers.create.bedrockHint')}</div>}

          <div className="field">
            <label htmlFor="srv-version">{t(kind === 'bedrock' ? 'servers.create.bedrockVersion' : 'servers.create.mcVersion')}</label>
            {versions?.length === 0 ? (
              <div className="hint">{t('servers.create.noVersions')}</div>
            ) : (
              <select id="srv-version" className="select" value={mc ?? ''} disabled={!versions} onChange={(e) => setMc(e.target.value)}>
                {!versions && <option>{t('common.loading')}</option>}
                {versions?.map((v, i) => (
                  <option key={v} value={v}>
                    {i === 0 ? t('servers.create.latestOption', { version: v }) : v}
                  </option>
                ))}
              </select>
            )}
          </div>

          {WITH_BUILDS.includes(serverKind) && mc && (
            <div className="field">
              <label htmlFor="srv-build">{t('servers.create.build', { type: SERVER_LABEL[serverKind] })}</label>
              {builds?.length === 0 ? (
                <div className="callout danger">{t('servers.create.loaderUnavailable', { loader: SERVER_LABEL[serverKind], version: mc })}</div>
              ) : (
                <select id="srv-build" className="select" value={build ?? ''} disabled={!builds} onChange={(e) => setBuild(e.target.value)}>
                  {!builds && <option>{t('common.loading')}</option>}
                  {builds?.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                      {b.stable ? '' : ` (${t('servers.create.unstable')})`}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {loader && (
            <div className="field">
              <label htmlFor="srv-loader">{t('servers.create.loaderVersion', { loader: SERVER_LABEL[serverKind] })}</label>
              {loaderVersions?.length === 0 ? (
                <div className="callout danger">
                  {serverKind === 'forge' && ancientForge
                    ? t('servers.create.ancientForge')
                    : t('servers.create.loaderUnavailable', { loader: SERVER_LABEL[serverKind], version: mc ?? '' })}
                </div>
              ) : (
                <select
                  id="srv-loader"
                  className="select"
                  value={loaderVersion ?? ''}
                  disabled={!loaderVersions}
                  onChange={(e) => setLoaderVersion(e.target.value)}
                >
                  {!loaderVersions && <option>{t('common.loading')}</option>}
                  {loaderVersions?.map((l) => (
                    <option key={l.version} value={l.version}>
                      {l.version}
                      {l.stable ? '' : ` (${t('servers.create.unstable')})`}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          <div className="field">
          <label htmlFor="srv-name">{t('servers.create.name')}</label>
          <input id="srv-name" className="input" placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        </SoftwarePicker>
      )}

      {mode !== 'software' && (
        <div className="field">
          <label htmlFor="srv-name">{t('servers.create.name')}</label>
          <input id="srv-name" className="input" placeholder={placeholder} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
      )}

      {mode === 'modpack' && (
        <>
          <div className="row">
            <Segmented<ContentSource>
              value={packSource}
              onChange={(s) => {
                setPackSource(s)
                setPack(undefined)
              }}
              options={PACK_SOURCES.map((s) => ({ value: s.value, label: s.label, disabled: s.value === 'curseforge' && info?.curseforge === false }))}
            />
            <div className="search grow">
              <Search />
              <input className="input" placeholder={t('servers.create.searchPacks')} value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
            </div>
          </div>
          <div className="sv-pick-list">
            {!packs && (
              <div className="empty" style={{ padding: 24 }}>
                <Loader2 className="spin" />
              </div>
            )}
            {packs?.length === 0 && (
              <div className="hint" style={{ padding: 12 }}>
                {t('servers.create.noPacks')}
              </div>
            )}
            {packs?.map((p) => (
              <button key={p.id} className={`sv-pick ${pack?.id === p.id ? 'on' : ''}`} onClick={() => setPack(p)}>
                <span className="ico">{p.iconUrl ? <img loading="lazy" decoding="async" src={p.iconUrl} alt="" /> : <Package />}</span>
                <span className="grow">
                  <b className="ellipsis">{p.title}</b>
                  <span className="ellipsis">{p.description}</span>
                </span>
                <span className="faint">{compact(p.downloads)}</span>
              </button>
            ))}
          </div>
          {pack && (
            <div className="field">
              <label htmlFor="srv-packver">{t('servers.create.packVersion')}</label>
              <select id="srv-packver" className="select" value={packVersion ?? ''} disabled={!packVersions} onChange={(e) => setPackVersion(e.target.value)}>
                {!packVersions && <option>{t('common.loading')}</option>}
                {packVersions?.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.versionNumber || v.name}
                    {v.gameVersions.length ? ` · ${v.gameVersions.slice(0, 3).join(', ')}` : ''}
                  </option>
                ))}
              </select>
              <span className="hint">{t('servers.create.packHint')}</span>
            </div>
          )}
        </>
      )}

      {mode === 'instance' && (
        <>
          {instances.length === 0 ? (
            <div className="callout">{t('servers.create.noInstances')}</div>
          ) : (
            <div className="sv-pick-list">
              {instances.map((i: Instance) => (
                <button key={i.id} className={`sv-pick ${i.id === instanceId ? 'on' : ''}`} onClick={() => setInstanceId(i.id)}>
                  <span className="ico">{i.iconUrl ? <img loading="lazy" decoding="async" src={i.iconUrl} alt="" /> : <BlockArt seed={i.id} color={i.color} />}</span>
                  <span className="grow">
                    <b className="ellipsis">{i.name}</b>
                    <span className="ellipsis">
                      {describe(i)}
                      {i.loaderVersion ? ` ${i.loaderVersion}` : ''}
                    </span>
                  </span>
                  {i.loader === 'vanilla' ? <Layers className="faint" /> : <Blocks className="faint" />}
                </button>
              ))}
            </div>
          )}
          <div className="callout">
            <Server />
            <span>{t('servers.create.instanceHint')}</span>
          </div>
        </>
      )}

      {mode === 'file' && (
        <div className="callout">
          <FileArchive />
          <span>{t('servers.create.fileHint')}</span>
        </div>
      )}

      </>
      )}

      {error && <div className="callout danger">{error}</div>}
    </Modal>
  )
}
