// Tests for shared instances' share links (src/renderer/src/shareLinks.ts, and resincraft://share/ in links.ts):
// which links are share links, which codes they carry, and that nothing else passes. Run: npx tsx tools/sharelink-test.ts
import assert from 'node:assert/strict'
import { parseLink } from '../src/renderer/src/links'
import { cleanShareCode, shareLinkOf, shareLinksIn } from '../src/renderer/src/shareLinks'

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

test('share codes as typed', () => {
  assert.equal(cleanShareCode('S-ABCD-EF23'), 'S-ABCD-EF23')
  assert.equal(cleanShareCode(' s-abcd-ef23 '), 'S-ABCD-EF23')
  assert.equal(cleanShareCode('ABCDEF23'), 'S-ABCD-EF23')
  assert.equal(cleanShareCode('S-ABCD-EF2'), undefined, 'too short')
  assert.equal(cleanShareCode('S-ABCD-EF234'), undefined, 'too long')
  assert.equal(cleanShareCode('S-ABCD-EF20'), undefined, 'no 0: it looks like O')
  assert.equal(cleanShareCode('S-ABCD-EFI3'), undefined, 'no I')
})

test('resincraft://share/ links', () => {
  assert.deepEqual(parseLink('resincraft://share/S-ABCD-EF23'), { kind: 'share', code: 'S-ABCD-EF23' })
  assert.deepEqual(parseLink('RESINCRAFT://share/s-abcd-ef23'), { kind: 'share', code: 'S-ABCD-EF23' })
  assert.deepEqual(parseLink('resincraft://share/S-ABCD-EF23/'), { kind: 'share', code: 'S-ABCD-EF23' }, 'a trailing slash')
  assert.deepEqual(parseLink('resincraft://share/ABCDEF23'), { kind: 'share', code: 'S-ABCD-EF23' })
  assert.deepEqual(parseLink('resincraft://share/S-ABCD-EF23?x=1'), { kind: 'share', code: 'S-ABCD-EF23' }, 'a query is ignored')
  assert.equal(parseLink('resincraft://share/'), undefined)
  assert.equal(parseLink('resincraft://share/S-ABCD-EF20'), undefined)
  assert.equal(parseLink('resincraft://share/S-ABCD-EF23/extra'), undefined, 'nothing after the code')
  assert.equal(parseLink('resincraft://share/%3Cscript%3E'), undefined)
  // The other kinds are untouched.
  assert.deepEqual(parseLink('resincraft://mod/AANobbMI'), { kind: 'mod', id: 'AANobbMI' })
  assert.deepEqual(parseLink('resincraft://friend/ABCD-EF23'), { kind: 'friend', code: 'ABCD-EF23' })
})

test('a chat link that is a share link', () => {
  assert.equal(shareLinkOf('https://rscraft.resincore.tech/share/S-ABCD-EF23'), 'S-ABCD-EF23')
  assert.equal(shareLinkOf('https://rscraft.resincore.tech/share/s-abcd-ef23/'), 'S-ABCD-EF23')
  assert.equal(shareLinkOf('http://www.rscraft.resincore.tech/share/ABCDEF23'), 'S-ABCD-EF23')
  assert.equal(shareLinkOf('resincraft://share/S-ABCD-EF23'), 'S-ABCD-EF23')
  assert.equal(shareLinkOf('https://rscraft.resincore.tech/mod/AANobbMI'), undefined, 'a mod link')
  assert.equal(shareLinkOf('https://evil.example/share/S-ABCD-EF23'), undefined, 'another site')
  assert.equal(shareLinkOf('https://rscraft.resincore.tech.evil.example/share/S-ABCD-EF23'), undefined, 'a look-alike host')
  assert.equal(shareLinkOf('https://evil.example/?https://rscraft.resincore.tech/share/S-ABCD-EF23'), undefined, 'not at the start')
  assert.equal(shareLinkOf('https://rscraft.resincore.tech/share/S-ABCD-EF23/more'), undefined, 'more path')
  assert.equal(shareLinkOf('https://rscraft.resincore.tech/share/S-ABCD-EF23?x=1'), undefined, 'a query')
  assert.equal(shareLinkOf('https://rscraft.resincore.tech/share/S-ABCD-EF20'), undefined, 'not a code')
})

test('share links in a message', () => {
  const text =
    'Join us: https://rscraft.resincore.tech/share/S-ABCD-EF23. Or resincraft://share/s-hjkm-np45, again https://rscraft.resincore.tech/share/S-ABCD-EF23!'
  assert.deepEqual(shareLinksIn(text), ['S-ABCD-EF23', 'S-HJKM-NP45'])
  assert.deepEqual(shareLinksIn('https://rscraft.resincore.tech/mod/S-ABCD-EF23 and https://other.example/share/S-ABCD-EF23'), [])
  assert.deepEqual(shareLinksIn('(https://rscraft.resincore.tech/share/S-ABCD-EF23)'), ['S-ABCD-EF23'], 'in brackets')
  assert.deepEqual(shareLinksIn('https://rscraft.resincore.tech/share/S-ABCD-EF20'), [], 'not a code')
  assert.deepEqual(shareLinksIn('https://rscraft.resincore.tech/share/S-ABCD-EF23-XYZ'), [], 'too long to be a code')
})

if (failed) {
  console.log(`\n${failed} failed`)
  process.exit(1)
}
console.log('\nall passed')
