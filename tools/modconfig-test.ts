// Tests for Mod settings' in-place config editors (src/renderer/src/modconfig.ts): every format reads its settings
// with their comments, and changing one value changes only that value's text. Run: npx tsx tools/modconfig-test.ts
import assert from 'node:assert/strict'
import { parseConfig, setValue, type ConfigEntry, type ConfigFormat, type Scalar } from '../src/renderer/src/modconfig'

let failed = 0
function test(name: string, fn: () => void) {
  try {
    fn()
    console.log(`ok   ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL ${name}\n${(e as Error).message}\n`)
  }
}

function read(text: string, format: ConfigFormat) {
  const parsed = parseConfig(text, format)
  assert.equal(parsed.error, undefined, `parse error: ${parsed.error}`)
  return parsed.entries
}
const find = (entries: ConfigEntry[], path: string) => {
  const e = entries.find((x) => [...x.section, x.key].join('.') === path)
  assert.ok(e, `no setting ${path} in ${entries.map((x) => [...x.section, x.key].join('.')).join(', ')}`)
  return e
}
/** Changes one setting, checks the file is the expected text, and that it reads back with the same settings. */
function change(text: string, format: ConfigFormat, path: string, value: Scalar | Scalar[], expected: string) {
  const before = read(text, format)
  const out = setValue(text, format, find(before, path), value)
  assert.equal(out, expected)
  const after = read(out, format)
  assert.deepEqual(
    after.map((e) => [e.id, e.section, e.key, e.kind]),
    before.map((e) => [e.id, e.section, e.key, e.kind]),
    'the same settings after the change'
  )
  assert.deepEqual(find(after, path).value, value)
  return out
}

// ---------- json / json5 ----------

const JSON5 = `{
  // How far away leaves render fancy.
  "leaves_quality": 'DEFAULT',
    "enable_vignette":true,   // Darkens the edges.
  quality: {
    /* Clouds, 0 to 3. */
    clouds : 2,
    "scale": 1.0,
  },
  "list": ["a", "b"],
  "nums": [
    1,
    2
  ],
  "nothing": null,
  "tables": [{ "a": 1 }],
}
`

test('json5: reads settings, comments and nesting', () => {
  const e = read(JSON5, 'json')
  assert.deepEqual(
    e.map((x) => [[...x.section, x.key].join('.'), x.kind, x.value]),
    [
      ['leaves_quality', 'string', 'DEFAULT'],
      ['enable_vignette', 'bool', true],
      ['quality.clouds', 'number', 2],
      ['quality.scale', 'number', 1],
      ['list', 'list', ['a', 'b']],
      ['nums', 'list', [1, 2]],
      ['nothing', 'other', 'null'],
      ['tables', 'other', '[{ "a": 1 }]']
    ]
  )
  assert.equal(find(e, 'leaves_quality').help, 'How far away leaves render fancy.')
  assert.equal(find(e, 'enable_vignette').help, 'Darkens the edges.')
  assert.equal(find(e, 'quality.clouds').help, 'Clouds, 0 to 3.')
  assert.equal(find(e, 'list').help, undefined)
})

test('json5: changes one value and nothing else', () => {
  change(JSON5, 'json', 'enable_vignette', false, JSON5.replace('"enable_vignette":true,', '"enable_vignette":false,'))
  change(JSON5, 'json', 'leaves_quality', "FAN'CY", JSON5.replace("'DEFAULT'", "'FAN\\'CY'"))
  change(JSON5, 'json', 'quality.clouds', 3, JSON5.replace('clouds : 2', 'clouds : 3'))
  change(JSON5, 'json', 'quality.scale', 2, JSON5.replace('"scale": 1.0', '"scale": 2.0'))
  change(JSON5, 'json', 'list', ['a', 'b', 'c d'], JSON5.replace('["a", "b"]', '["a", "b", "c d"]'))
  change(JSON5, 'json', 'nums', [1, 2, 3], JSON5.replace('[\n    1,\n    2\n  ]', '[\n    1,\n    2,\n    3\n  ]'))
})

test('json: plain json, CRLF and a byte order mark-free file round-trip', () => {
  const text = '{\r\n\t"a": {\r\n\t\t"b": "x\\"y"\r\n\t},\r\n\t"n": -5e3\r\n}'
  const e = read(text, 'json')
  assert.equal(find(e, 'a.b').value, 'x"y')
  assert.equal(find(e, 'n').value, -5000)
  change(text, 'json', 'a.b', 'z', text.replace('"x\\"y"', '"z"'))
  change(text, 'json', 'n', 7, text.replace('-5e3', '7.0'))
})

test('json: a broken file is reported, not guessed at', () => {
  assert.ok(parseConfig('{ "a": 1, ', 'json').error)
})

// ---------- toml ----------

const TOML = `#Client-only settings

[client]
\t#Show item descriptions on Shift and controls on Ctrl.
\tenableTooltips = true
\t#Fan particle density.
\t#Range: 0.0 ~ 1.0
\tfanParticleDensity    =   0.5 # trailing
\t"quoted key" = 'literal'
\tdotted.inner = 3

[client.placementAssist]
\t#What the indicator looks like.
\t#Allowed Values: TEXTURE, TRIANGLE
\tindicatorType = "TEXTURE"
\tlist = [ "a", 'b' ]
\tmulti = [
\t\t1,
\t\t2,
\t]
\ttable = { x = 1 }
\twhen = 1979-05-27T07:32:00Z

[[servers]]
name = "one"
[[servers]]
name = "two"
`

test('toml: reads tables, comments, ranges and allowed values', () => {
  const e = read(TOML, 'toml')
  assert.deepEqual(
    e.map((x) => [[...x.section, x.key].join('.'), x.kind]),
    [
      ['client.enableTooltips', 'bool'],
      ['client.fanParticleDensity', 'number'],
      ['client.quoted key', 'string'],
      ['client.dotted.inner', 'number'],
      ['client.placementAssist.indicatorType', 'string'],
      ['client.placementAssist.list', 'list'],
      ['client.placementAssist.multi', 'list'],
      ['client.placementAssist.table', 'other'],
      ['client.placementAssist.when', 'other'],
      ['servers #1.name', 'string'],
      ['servers #2.name', 'string']
    ]
  )
  assert.equal(find(e, 'client.enableTooltips').help, 'Show item descriptions on Shift and controls on Ctrl.')
  const fan = find(e, 'client.fanParticleDensity')
  assert.deepEqual([fan.help, fan.min, fan.max], ['Fan particle density.', 0, 1])
  assert.deepEqual(find(e, 'client.placementAssist.indicatorType').options, ['TEXTURE', 'TRIANGLE'])
  assert.equal(find(e, 'client.dotted.inner').help, undefined)
})

test('toml: changes one value and nothing else', () => {
  change(TOML, 'toml', 'client.enableTooltips', false, TOML.replace('enableTooltips = true', 'enableTooltips = false'))
  change(TOML, 'toml', 'client.fanParticleDensity', 1, TOML.replace('=   0.5 # trailing', '=   1.0 # trailing'))
  change(TOML, 'toml', 'client.quoted key', 'lit"eral', TOML.replace("'literal'", "'lit\"eral'"))
  change(TOML, 'toml', 'client.quoted key', "it's", TOML.replace("'literal'", '"it\'s"'))
  change(TOML, 'toml', 'client.placementAssist.indicatorType', 'TRIANGLE', TOML.replace('"TEXTURE"\n', '"TRIANGLE"\n'))
  change(TOML, 'toml', 'client.placementAssist.list', ['a'], TOML.replace(`[ "a", 'b' ]`, `[ "a" ]`))
  change(TOML, 'toml', 'client.placementAssist.multi', [5], TOML.replace('[\n\t\t1,\n\t\t2,\n\t]', '[\n\t\t5,\n\t]'))
  change(TOML, 'toml', 'servers #2.name', 'three', TOML.replace('name = "two"', 'name = "three"'))
})

// ---------- properties / txt ----------

const PROPS =
  '# Lithium\r\n#\r\n\r\n# Turns pathing off.\r\nmixin.ai.pathing=false\r\n  spaced.key   =  hello world  \r\ncolon:12\r\n! bang comment\r\nescaped\\:key=a\\nb\r\nspace value\r\nlong=one \\\r\n  two\r\n'

test('properties: reads keys, separators, escapes and comments', () => {
  const e = read(PROPS, 'properties')
  assert.deepEqual(
    e.map((x) => [x.key, x.kind, x.value]),
    [
      ['mixin.ai.pathing', 'bool', false],
      ['spaced.key', 'string', 'hello world'],
      ['colon', 'number', 12],
      ['escaped:key', 'string', 'a\nb'],
      ['space', 'string', 'value'],
      ['long', 'other', 'one \\\r\n  two']
    ]
  )
  assert.equal(find(e, 'mixin.ai.pathing').help, 'Turns pathing off.')
  assert.equal(find(e, 'escaped:key').help, 'bang comment')
})

test('properties: changes one value and nothing else, CRLF kept', () => {
  change(PROPS, 'properties', 'mixin.ai.pathing', true, PROPS.replace('pathing=false', 'pathing=true'))
  change(PROPS, 'properties', 'spaced.key', 'bye', PROPS.replace('=  hello world  ', '=  bye  '))
  change(PROPS, 'properties', 'colon', 13, PROPS.replace('colon:12', 'colon:13'))
  change(PROPS, 'properties', 'escaped:key', 'c\\d', PROPS.replace('a\\nb', 'c\\\\d'))
})

test('txt: key:value lines', () => {
  const text = 'ignoreUpdate:0\nminimap:true\nzoom:1.5\n'
  change(text, 'properties', 'zoom', 2, 'ignoreUpdate:0\nminimap:true\nzoom:2.0\n')
})

// ---------- ini / cfg ----------

const INI = '; JEI\n[advanced]\n# Show the bookmark list.\nbookmarkOverlayEnabled = true\nmaxColumns=9\n\n[search]\nmodNameSearchMode = REQUIRE_PREFIX\n'
const CFG =
  '# Configuration file\n\ngeneral {\n    # Enable the thing.\n    B:enabled=true\n\n    I:"max count"=64\n    D:scale=1.0\n    S:name=hello\n\n    S:list <\n        a\n        b\n     >\n}\n'

test('ini: sections and comments', () => {
  const e = read(INI, 'ini')
  assert.deepEqual(
    e.map((x) => [[...x.section, x.key].join('.'), x.kind, x.value]),
    [
      ['advanced.bookmarkOverlayEnabled', 'bool', true],
      ['advanced.maxColumns', 'number', 9],
      ['search.modNameSearchMode', 'string', 'REQUIRE_PREFIX']
    ]
  )
  assert.equal(find(e, 'advanced.bookmarkOverlayEnabled').help, 'Show the bookmark list.')
  change(INI, 'ini', 'advanced.maxColumns', 12, INI.replace('maxColumns=9', 'maxColumns=12'))
})

test('cfg: Forge 1.12 blocks and typed keys', () => {
  const e = read(CFG, 'ini')
  assert.deepEqual(
    e.map((x) => [[...x.section, x.key].join('.'), x.kind]),
    [
      ['general.enabled', 'bool'],
      ['general.max count', 'number'],
      ['general.scale', 'number'],
      ['general.name', 'string'],
      ['general.list', 'other']
    ]
  )
  assert.equal(find(e, 'general.enabled').help, 'Enable the thing.')
  change(CFG, 'ini', 'general.enabled', false, CFG.replace('B:enabled=true', 'B:enabled=false'))
  change(CFG, 'ini', 'general.scale', 2, CFG.replace('D:scale=1.0', 'D:scale=2.0'))
  change(CFG, 'ini', 'general.name', 'bye', CFG.replace('S:name=hello', 'S:name=bye'))
})

// ---------- yaml ----------

const YAML = `# EssentialsX configuration
settings:
  # Lets players go to the End.
  allow-end: true
  shutdown-message: 'Server closed'   # shown on stop
  motd: "Hello \\"you\\""
  plain: some text
  nested:
    depth: 3
spawn-limits:
  monsters: 70
worlds:
  - world
  - "world_nether"
flow: [1, 2]
block: |
  line one
  line two
people:
  - name: a
    age: 1
after: yes
`

test('yaml: reads nesting, comments, quoting and lists', () => {
  const e = read(YAML, 'yaml')
  assert.deepEqual(
    e.map((x) => [[...x.section, x.key].join('.'), x.kind, x.value]),
    [
      ['settings.allow-end', 'bool', true],
      ['settings.shutdown-message', 'string', 'Server closed'],
      ['settings.motd', 'string', 'Hello "you"'],
      ['settings.plain', 'string', 'some text'],
      ['settings.nested.depth', 'number', 3],
      ['spawn-limits.monsters', 'number', 70],
      ['worlds', 'list', ['world', 'world_nether']],
      ['flow', 'list', [1, 2]],
      ['block', 'other', '|\n  line one\n  line two'],
      ['people', 'other', '  - name: a\n    age: 1'],
      ['after', 'bool', true]
    ]
  )
  assert.equal(find(e, 'settings.allow-end').help, 'Lets players go to the End.')
  assert.equal(find(e, 'settings.shutdown-message').help, undefined)
})

test('yaml: changes one value and nothing else', () => {
  change(YAML, 'yaml', 'settings.allow-end', false, YAML.replace('allow-end: true', 'allow-end: false'))
  change(YAML, 'yaml', 'settings.shutdown-message', "Bye, it's late", YAML.replace("'Server closed'", "'Bye, it''s late'"))
  change(YAML, 'yaml', 'settings.motd', 'Hi', YAML.replace('"Hello \\"you\\""', '"Hi"'))
  change(YAML, 'yaml', 'settings.plain', 'true', YAML.replace('plain: some text', 'plain: "true"'))
  change(YAML, 'yaml', 'settings.plain', 'other text', YAML.replace('plain: some text', 'plain: other text'))
  change(YAML, 'yaml', 'spawn-limits.monsters', 50, YAML.replace('monsters: 70', 'monsters: 50'))
  change(YAML, 'yaml', 'worlds', ['world', 'world_nether', 'end'], YAML.replace('  - "world_nether"\n', '  - "world_nether"\n  - end\n'))
  change(YAML, 'yaml', 'worlds', [], YAML.replace('  - world\n  - "world_nether"\n', '    []\n'))
  change(YAML, 'yaml', 'flow', [1], YAML.replace('flow: [1, 2]', 'flow: [1]'))
  change(YAML, 'yaml', 'after', false, YAML.replace('after: yes', 'after: no'))
})

if (failed) {
  console.log(`\n${failed} failed`)
  process.exit(1)
}
console.log('\nall passed')
