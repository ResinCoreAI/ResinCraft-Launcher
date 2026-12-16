// A sample ResinCraft stream extension (Node.js 22 or newer, nothing to install).
// Prints every event from ResinCraft's event feed, and shows where to do your own action on a gift, bits or a
// Super Chat. The address: the first argument, else RESIN_FEED, else it asks (and keeps it in address.txt).
//
//   node print-events.js "ws://127.0.0.1:47621/events?key=..."

'use strict'
const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')

const saved = path.join(path.dirname(process.execPath.endsWith('node.exe') ? __filename : process.execPath), 'address.txt')

async function address() {
  const given = process.argv[2] || process.env.RESIN_FEED || (fs.existsSync(saved) ? fs.readFileSync(saved, 'utf8').trim() : '')
  if (given) return given
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  const typed = await new Promise((done) => rl.question('Paste the address from ResinCraft (Settings > Streaming > Extensions > Copy address): ', done))
  rl.close()
  fs.writeFileSync(saved, typed.trim())
  return typed.trim()
}

function onEvent(e) {
  const what = e.text ?? e.amount ?? ''
  console.log(`${e.test ? '[test] ' : ''}${e.platform} ${e.kind} ${e.user || '(anonymous)'}${e.count ? ` x${e.count}` : ''} ${what}`)
  if (e.kind === 'gift' || e.kind === 'bits' || e.kind === 'superchat') {
    console.log('  -> do your action here')
  }
}

async function main() {
  const url = await address()
  const connect = () => {
    const ws = new WebSocket(url)
    ws.onopen = () => console.log('Connected to ResinCraft. Waiting for events (Ctrl+C to stop)...')
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data)
      if (msg.type === 'event') onEvent(msg)
    }
    ws.onclose = () => {
      console.log('Not connected. Is ResinCraft open with Stream chat and the event feed on? Trying again...')
      setTimeout(connect, 3000)
    }
    ws.onerror = () => {}
  }
  connect()
}

main()
