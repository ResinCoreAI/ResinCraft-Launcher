// "Prepare and join" (Quick join → Join a friend): the friend's world's mods next to the player's, and getting a copy
// of the best matching instance (or a new one) ready before joining. Engine: src-tauri/src/friends/joinmods.rs.
import { useEffect, useState, type ReactNode } from 'react'
import { AlertTriangle, Check, ExternalLink, Loader2, Play, Wand2 } from 'lucide-react'
import type { FriendModNeed, FriendMods, FriendPrepared, FriendsJoined } from '@shared/types'
import { useStore } from '../store'
import { api } from '../api'
import { t } from '../i18n'
import '../join-mods.css'

const LOADERS: Record<string, string> = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge', legacyfabric: 'Legacy Fabric', ornithe: 'Ornithe', vanilla: 'Vanilla' }
const loaderName = (l: string) => LOADERS[l] ?? l

/** What the select shows: an instance by id, or a new one. */
type Choice = { kind: 'instance'; id: string } | { kind: 'new' }

function NeedRow({ need, take, onTake }: { need: FriendModNeed; take?: boolean; onTake?: (v: boolean) => void }) {
  return (
    <li className="jm-row">
      <span className="jm-name" title={need.file}>
        {need.name}
      </span>
      {need.replaces ? (
        <span className="hint">{t('joinmods.versions', { have: need.have ?? need.replaces, version: need.version ?? need.file })}</span>
      ) : (
        need.version && <span className="hint">{need.version}</span>
      )}
      <span className="spacer" />
      <span className={`chip jm-from ${need.source}`}>{t(`joinmods.from.${need.source}`)}</span>
      {need.source === 'host' && onTake && (
        <label className="jm-take">
          <input type="checkbox" checked={!!take} onChange={(e) => onTake(e.target.checked)} /> {t('joinmods.hostTake')}
        </label>
      )}
    </li>
  )
}

/** After preparing, what didn't go in: scanner findings, CurseForge-only files, files left out. */
function Problems({ result, onJoin }: { result: FriendPrepared; onJoin: () => void }) {
  return (
    <div className="jm-problems">
      <p className="hint warn">
        <AlertTriangle size={13} /> {t('joinmods.problems')}
      </p>
      <ul className="jm-list">
        {result.flagged.map((f) => (
          <li className="jm-row" key={`f-${f.name}`}>
            {t('joinmods.flagged', { name: f.name })}
          </li>
        ))}
        {result.manual.map((m) => (
          <li className="jm-row" key={`m-${m.name}`}>
            <span>{t('joinmods.manual', { name: m.name })}</span>
            <span className="spacer" />
            <button className="btn sm" onClick={() => void api.app.openExternal(m.url)}>
              <ExternalLink /> {t('joinmods.openCurseforge')}
            </button>
          </li>
        ))}
        {result.skipped.map((name) => (
          <li className="jm-row" key={`s-${name}`}>
            {t('joinmods.skipped', { name })}
          </li>
        ))}
      </ul>
      <div className="friends-row">
        <button className="btn primary sm" onClick={onJoin}>
          <Play /> {t('joinmods.joinAnyway')}
        </button>
      </div>
    </div>
  )
}

/**
 * The world's mods and what preparing changes. Without a list from the host (an older launcher), `fallback` (the
 * plain instance picker) shows instead.
 */
export function PrepareJoin({ joined, blocked, fallback }: { joined: FriendsJoined; blocked: boolean; fallback: ReactNode }) {
  const { instances, joinFriend, games, toast, refreshInstances } = useStore()
  const [mods, setMods] = useState<FriendMods | null>()
  const [choice, setChoice] = useState<Choice>()
  const [take, setTake] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<FriendPrepared>()

  // A new connection: ask again from the start.
  useEffect(() => {
    let live = true
    setMods(undefined)
    setChoice(undefined)
    setResult(undefined)
    setTake(new Set())
    api.friends
      .mods()
      .then((m) => live && setMods(m))
      .catch(() => live && setMods(null))
    return () => {
      live = false
    }
  }, [joined.address])

  const pick = (next: Choice) => {
    setChoice(next)
    setResult(undefined)
    void api.friends
      .mods(next.kind === 'new' ? { fresh: true } : { instanceId: next.id })
      .then(setMods)
      .catch((e) => toast((e as Error).message, 'error'))
  }

  if (mods === undefined) {
    return (
      <p className="hint">
        <Loader2 className="spin" size={13} /> {t('joinmods.checking')}
      </p>
    )
  }
  if (mods === null || !mods.available) {
    return (
      <>
        <p className="hint">{t('joinmods.noList')}</p>
        {fallback}
      </>
    )
  }

  const d = mods.diff
  const loader = loaderName(mods.loader)
  const chosenId = mods.instanceId ?? undefined
  const chosen = chosenId ? instances.find((i) => i.id === chosenId) : undefined
  const ready = !!chosenId && d.missing.length === 0 && d.wrong.length === 0 && d.extra.length === 0
  const hostOnly = [...d.missing, ...d.wrong].filter((n) => n.source === 'host')
  const starting = chosenId !== undefined && games[chosenId] === 'preparing'

  // A different choice makes the last result stale: Prepare and join comes back.
  const takeFile = (sha1: string, on: boolean) => {
    setTake((s) => toggled(s, sha1, on))
    setResult(undefined)
  }

  const join = async (id: string) => {
    setResult(undefined)
    await joinFriend(id)
  }

  const prepare = async () => {
    setBusy(true)
    try {
      const name = chosen ? t('joinmods.copyName', { name: chosen.name }) : t('joinmods.newName', { version: mods.mcVersion })
      const r = await api.friends.prepare({ instanceId: chosenId ?? null, name, hostFiles: [...take] })
      await refreshInstances()
      if (r.flagged.length || r.manual.length || r.skipped.length) {
        setResult(r)
      } else {
        toast(t('joinmods.done', { count: r.installed }), 'success')
        await join(r.instanceId)
      }
    } catch (e) {
      toast((e as Error).message, 'error')
    }
    setBusy(false)
  }

  return (
    <div className="jm">
      <p className="hint">{t('joinmods.world', { version: mods.mcVersion, loader, count: mods.total })}</p>
      {mods.clientOnly > 0 && <p className="hint">{t('joinmods.clientOnly', { count: mods.clientOnly })}</p>}
      <label className="jm-pick">
        <span>{t('joinmods.playWith')}</span>
        <select
          className="select"
          value={chosenId ?? 'new'}
          disabled={busy}
          onChange={(e) => pick(e.target.value === 'new' ? { kind: 'new' } : { kind: 'instance', id: e.target.value })}
        >
          {mods.instances.map((i) => (
            <option key={i.id} value={i.id}>
              {i.changes === 0 ? t('joinmods.instanceReady', { name: i.name }) : t('joinmods.instanceChanges', { name: i.name, count: i.changes })}
            </option>
          ))}
          <option value="new">{t('joinmods.newInstance')}</option>
        </select>
      </label>
      {mods.instances.length === 0 && <p className="hint">{t('joinmods.noFit', { version: mods.mcVersion, loader })}</p>}

      {ready ? (
        <p className="hint ok">
          <Check size={13} /> {t('joinmods.ready')}
        </p>
      ) : (
        <>
          {d.missing.length > 0 && (
            <section className="jm-group">
              <h4>
                {t('joinmods.missing')} <span className="chip">{d.missing.length}</span>
              </h4>
              <ul className="jm-list">
                {d.missing.map((n) => (
                  <NeedRow key={n.sha1} need={n} take={take.has(n.sha1)} onTake={(v) => takeFile(n.sha1, v)} />
                ))}
              </ul>
            </section>
          )}
          {d.wrong.length > 0 && (
            <section className="jm-group">
              <h4>
                {t('joinmods.wrong')} <span className="chip">{d.wrong.length}</span>
              </h4>
              <ul className="jm-list">
                {d.wrong.map((n) => (
                  <NeedRow key={n.sha1} need={n} take={take.has(n.sha1)} onTake={(v) => takeFile(n.sha1, v)} />
                ))}
              </ul>
            </section>
          )}
          {d.extra.length > 0 && (
            <section className="jm-group">
              <h4>
                {t('joinmods.extra')} <span className="chip">{d.extra.length}</span>
              </h4>
              <p className="hint">{t('joinmods.extraHint')}</p>
              <ul className="jm-list">
                {d.extra.map((e) => (
                  <li className="jm-row" key={e.file}>
                    <span className="jm-name" title={e.file}>
                      {e.name}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {hostOnly.length > 0 && (
            <p className="hint warn">
              <AlertTriangle size={13} /> {t('joinmods.hostWarn')}
            </p>
          )}
          <p className="hint">{chosen ? t('joinmods.copyNote', { name: chosen.name }) : t('joinmods.newNote', { version: mods.mcVersion, loader })}</p>
        </>
      )}

      {result ? (
        <Problems result={result} onJoin={() => void join(result.instanceId)} />
      ) : (
        <div className="friends-row">
          {ready && chosenId ? (
            <button className="btn primary sm" disabled={blocked || starting} onClick={() => void join(chosenId)}>
              <Play /> {t('friends.join.play')}
            </button>
          ) : (
            <>
              <button className="btn primary sm" disabled={blocked || busy || starting} onClick={() => void prepare()}>
                {busy ? <Loader2 className="spin" /> : <Wand2 />} {t('joinmods.prepare')}
              </button>
              {chosenId && (
                <button className="btn sm" disabled={blocked || busy || starting} onClick={() => void join(chosenId)}>
                  {t('joinmods.joinAsIs')}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

function toggled(s: Set<string>, key: string, on: boolean): Set<string> {
  const next = new Set(s)
  if (on) next.add(key)
  else next.delete(key)
  return next
}
