'use strict'
// Resin Stream Actions' window. Everything happens in the app (src-tauri/src/app.rs); this page shows its state and
// saves settings. Viewer text only ever goes in with textContent.

const { invoke } = window.__TAURI__.core
const { listen } = window.__TAURI__.event

const KINDS = [
  ['chat', 'Chat message', 'All'],
  ['follow', 'Follow', 'Twitch (with sign-in), TikTok'],
  ['sub', 'New sub', 'Twitch, TikTok'],
  ['resub', 'Resub', 'Twitch'],
  ['giftsub', 'Gifted subs or memberships', 'Twitch, YouTube'],
  ['bits', 'Bits', 'Twitch'],
  ['raid', 'Raid', 'Twitch'],
  ['member', 'New member', 'YouTube'],
  ['milestone', 'Member milestone', 'YouTube'],
  ['superchat', 'Super Chat', 'YouTube'],
  ['supersticker', 'Super Sticker', 'YouTube'],
  ['gift', 'Gift', 'TikTok'],
  ['like', 'Likes', 'TikTok'],
  ['share', 'Share', 'TikTok'],
  ['join', 'Viewer joins', 'TikTok'],
  ['points', 'Channel point reward', 'Twitch (with sign-in)'],
  ['hypetrain', 'Hype train starts', 'Twitch (with sign-in)'],
  ['charity', 'Charity donation', 'Twitch (with sign-in)'],
  ['shoutout', 'Shoutout', 'Twitch (with sign-in)']
]
const KIND_NAME = Object.fromEntries(KINDS.map(([k, n]) => [k, n]))
const PLATFORM = { any: 'Any platform', twitch: 'Twitch', youtube: 'YouTube', tiktok: 'TikTok' }
const ERRORS = {
  'no-address': 'Paste the address from ResinCraft to connect.',
  refused: 'Can’t reach ResinCraft. Is it open, with Stream chat and the event feed on?',
  'wrong-key': 'ResinCraft turned down the key. Copy the address again (a new key makes the old one stop working).'
}

const $ = (id) => document.getElementById(id)
let view = null
let presets = []
let editing = null

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else if (k === 'text') e.textContent = v
    else e.setAttribute(k, v)
  }
  for (const c of children) if (c != null) e.append(c)
  return e
}

async function save(patch) {
  try {
    view = await invoke('save_settings', { settings: { ...view.settings, ...patch } })
    render()
  } catch (e) {
    alert(String(e))
  }
}

function minWord(kind) {
  switch (kind) {
    case 'gift': return ['Coins, at least', 'Gift name (empty: any)', 'Once for each gift']
    case 'bits': return ['Bits, at least', '', 'Once for each bit (at most 20)']
    case 'superchat': case 'supersticker': return ['Money, at least', '', '']
    case 'giftsub': return ['Gifts, at least', '', 'Once for each gift']
    case 'raid': return ['Raiders, at least', '', '']
    case 'like': return ['Likes in a batch, at least', '', '']
    case 'chat': return ['', 'Word in the message (like !tnt)', '']
    case 'points': return ['Points, at least', 'Reward name (empty: any)', '']
    case 'hypetrain': return ['Level, at least', '', '']
    default: return ['', '', '']
  }
}

function summary(r) {
  const [minLabel] = minWord(r.kind)
  const parts = [PLATFORM[r.platform] ?? r.platform, KIND_NAME[r.kind] ?? r.kind]
  if (r.min > 0 && minLabel) parts.push(`at least ${r.min}`)
  if (r.word) parts.push(`“${r.word}”`)
  if (r.repeat) parts.push('once each')
  if (r.cooldown) parts.push(`wait ${r.cooldown}s`)
  const n = r.commands.length
  return `${parts.join(' · ')} → ${n} command${n === 1 ? '' : 's'}`
}

function renderRules() {
  const box = $('rules')
  box.replaceChildren()
  const rules = view.settings.rules
  if (!rules.length) {
    box.append(el('div', { class: 'empty', text: 'No rules yet. Add one, or start from a ready-made one.' }))
    return
  }
  rules.forEach((r, i) => {
    const sw = el('button', { class: 'switch', role: 'switch', 'aria-checked': String(r.on), 'aria-label': `${r.name} on`, onclick: () => {
      const next = rules.map((x, j) => (j === i ? { ...x, on: !x.on } : x))
      void save({ rules: next })
    } })
    box.append(el('div', { class: `rule${r.on ? '' : ' off'}` },
      sw,
      el('div', { class: 'text' }, el('b', { text: r.name || 'Rule' }), el('span', { text: summary(r) })),
      el('button', { class: 'btn sm', text: 'Try', title: 'Runs it now with a pretend event', onclick: () => invoke('try_rule', { id: r.id }).catch((e) => alert(String(e))) }),
      el('button', { class: 'btn sm', text: 'Edit', onclick: () => openEditor(r) }),
      el('button', { class: 'btn sm danger', text: 'Delete', onclick: () => { if (confirm(`Delete “${r.name}”?`)) void save({ rules: rules.filter((_, j) => j !== i) }) } })
    ))
  })
}

function renderAllow() {
  const box = $('allow')
  box.replaceChildren()
  const allow = view.settings.allow
  for (const a of allow) {
    box.append(el('span', { class: 'chip' }, `/${a}`, el('button', { 'aria-label': `Remove ${a}`, text: '×', onclick: () => void save({ allow: allow.filter((x) => x !== a) }) })))
  }
  const input = el('input', { class: 'input', placeholder: 'Add a command…', spellcheck: 'false' })
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    const v = input.value.trim().replace(/^\//, '').split(/\s+/)[0].toLowerCase()
    if (v && !allow.includes(v)) void save({ allow: [...allow, v] })
    input.value = ''
  })
  box.append(input)
}

function renderLog() {
  const box = $('log')
  box.replaceChildren()
  if (!view.log.length) {
    box.append(el('div', { class: 'empty', text: 'Nothing yet. What rules run shows here.' }))
    return
  }
  for (const l of view.log) {
    const time = new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    box.append(el('div', { class: `log-line ${l.kind}` },
      el('span', { class: 'muted', text: time }),
      el('span', { class: 'kind', text: l.kind }),
      el('span', { class: 'detail', text: l.rule ? `${l.rule}: ${l.detail}` : l.detail })
    ))
  }
}

function render() {
  if (!view) return
  const s = view.settings
  $('conn').textContent = view.connected ? `Connected to ResinCraft ${view.launcher ?? ''}` : ERRORS[view.error] ?? `Not connected: ${view.error ?? ''}`
  $('conn').className = view.connected ? '' : 'error'

  const plat = $('platforms')
  plat.replaceChildren()
  if (view.connected && view.platforms) {
    for (const p of ['twitch', 'youtube', 'tiktok']) {
      const st = view.platforms[p]
      if (st && st.connected) plat.append(el('span', { class: `pill ${st.state}`, text: PLATFORM[p], title: `${PLATFORM[p]}: ${st.state}` }))
    }
  }

  const pause = $('pause')
  pause.textContent = s.paused ? 'Resume' : 'Pause'
  pause.classList.toggle('paused', s.paused)

  const notice = $('notice')
  const why = !view.connected ? '' : !view.commands ? 'ResinCraft has “Let extensions run commands” off. Turn it on in Settings → Streaming → Extensions, or rules can’t run anything.' : s.paused ? 'Paused: no rule runs until you press Resume.' : ''
  notice.hidden = !why
  notice.textContent = why

  const address = $('address')
  if (document.activeElement !== address) address.value = s.address

  const target = $('target')
  const targets = Array.isArray(view.targets) ? view.targets : []
  const options = targets.length ? targets : [{ id: s.target, name: '', running: false }]
  target.replaceChildren(...options.map((t) => el('option', { value: t.id, text: t.id === 'game' ? `The game you play${t.running ? '' : ' (not running)'}` : `Server: ${t.name || t.id.slice(7)}${t.running ? '' : ' (stopped)'}` })))
  if (!options.some((t) => t.id === s.target)) target.append(el('option', { value: s.target, text: s.target }))
  target.value = s.target

  const player = $('player')
  if (document.activeElement !== player) player.value = s.player
  const perMinute = $('perMinute')
  if (document.activeElement !== perMinute) perMinute.value = s.perMinute
  const queue = $('queue')
  if (document.activeElement !== queue) queue.value = s.queue
  $('queued').textContent = view.queued ? `${view.queued} waiting` : ''

  renderRules()
  renderAllow()
  renderLog()
}

// ---------- The rule editor ----------

function fillKinds(platform) {
  const select = $('kindSelect')
  const current = select.value
  select.replaceChildren(...KINDS.filter(([, , where]) => platform === 'any' || where === 'All' || where.toLowerCase().includes(platform)).map(([k, n]) => el('option', { value: k, text: n })))
  if ([...select.options].some((o) => o.value === current)) select.value = current
}

function syncLabels() {
  const f = $('ruleForm')
  const [minLabel, wordLabel, repeatLabel] = minWord(f.kind.value)
  $('minLabel').textContent = minLabel || 'At least'
  f.min.closest('label').hidden = !minLabel
  $('wordLabel').textContent = wordLabel || 'Word'
  f.word.closest('label').hidden = !wordLabel
  $('repeatLabel').textContent = repeatLabel || 'Once for each one'
  f.repeat.closest('label').hidden = !repeatLabel
}

function openEditor(rule) {
  editing = rule ?? { id: '', name: '', on: true, platform: 'any', kind: 'gift', min: 0, word: '', repeat: false, cooldown: 0, commands: [] }
  const f = $('ruleForm')
  $('editorTitle').textContent = rule ? 'Edit rule' : 'New rule'
  f.name.value = editing.name
  f.platform.value = editing.platform
  fillKinds(editing.platform)
  f.kind.value = editing.kind
  f.min.value = editing.min || ''
  f.word.value = editing.word
  f.repeat.checked = editing.repeat
  f.cooldown.value = editing.cooldown || ''
  f.commands.value = editing.commands.join('\n')
  $('ruleError').hidden = true
  syncLabels()
  $('editor').showModal()
}

$('ruleForm').platform.addEventListener('change', (e) => { fillKinds(e.target.value); syncLabels() })
$('ruleForm').kind.addEventListener('change', syncLabels)

$('editor').addEventListener('close', () => {
  if ($('editor').returnValue !== 'save' || !editing) return
  const f = $('ruleForm')
  const kind = f.kind.value
  const [minLabel, wordLabel, repeatLabel] = minWord(kind)
  const rule = {
    ...editing,
    name: f.name.value.trim() || `${KIND_NAME[kind]} rule`,
    platform: f.platform.value,
    kind,
    min: minLabel ? Math.max(0, Number(f.min.value) || 0) : 0,
    word: wordLabel ? f.word.value.trim() : '',
    repeat: repeatLabel ? f.repeat.checked : false,
    cooldown: Math.max(0, Math.min(3600, Math.round(Number(f.cooldown.value) || 0))),
    commands: f.commands.value.split('\n').map((c) => c.trim()).filter(Boolean)
  }
  const rules = view.settings.rules
  const next = editing.id ? rules.map((r) => (r.id === editing.id ? rule : r)) : [...rules, rule]
  editing = null
  void save({ rules: next })
})

$('saveRule').addEventListener('click', (e) => {
  const f = $('ruleForm')
  if (!f.commands.value.trim()) {
    e.preventDefault()
    $('ruleError').textContent = 'Add at least one command.'
    $('ruleError').hidden = false
  }
})

// ---------- Controls ----------

$('saveAddress').addEventListener('click', () => void save({ address: $('address').value.trim() }))
$('address').addEventListener('keydown', (e) => { if (e.key === 'Enter') void save({ address: $('address').value.trim() }) })
$('target').addEventListener('change', (e) => void save({ target: e.target.value }))
$('player').addEventListener('change', (e) => void save({ player: e.target.value }))
$('perMinute').addEventListener('change', (e) => void save({ perMinute: Number(e.target.value) || 30 }))
$('queue').addEventListener('change', (e) => void save({ queue: Number(e.target.value) || 50 }))
$('pause').addEventListener('click', () => void save({ paused: !view.settings.paused }))
$('addRule').addEventListener('click', () => openEditor(null))
$('clearQueue').addEventListener('click', async () => { view = await invoke('clear_queue'); render() })
$('clearLog').addEventListener('click', async () => { view = await invoke('clear_log'); render() })
$('preset').addEventListener('change', (e) => {
  const p = presets[Number(e.target.value)]
  e.target.value = ''
  if (p) void save({ rules: [...view.settings.rules, { ...p }] })
})

async function start() {
  presets = await invoke('presets')
  $('preset').append(...presets.map((p, i) => el('option', { value: String(i), text: p.name })))
  view = await invoke('state')
  render()
  await listen('state', (e) => {
    view = e.payload
    if (!$('editor').open) render()
  })
}

void start()
