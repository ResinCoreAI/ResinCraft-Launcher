// ResinCraft's reader for a TikTok LIVE page (stream/tiktok/page.rs). It runs inside TikTok's own page, which the
// launcher opens off-screen (in English, `?lang=en`): the page connects and signs its own requests as it does in any
// browser, and this script only reads what the page shows in its chat list (chat lines, gifts, joins, follows, shares)
// and its like counter. Nothing here talks to TikTok. Events go to the launcher as a navigation to resincraft.invalid,
// which the launcher stops and reads; the page itself stays where it is. Written for ResinCraft from what the page
// shows, not from any TikTok library.
(() => {
  if (window.top !== window || window.__resinTikTok) return
  window.__resinTikTok = true
  const OUT = 'https://resincraft.invalid/tiktok#'
  const queue = []
  let status = ''
  let seq = 0
  let made = 0

  const flush = () => {
    if (!queue.length && !status) return
    const events = queue.splice(0, 40)
    const msg = { seq: ++seq, events }
    if (status) {
      msg.status = status
      status = ''
    }
    try {
      location.href = OUT + encodeURIComponent(JSON.stringify(msg))
    } catch {}
  }
  setInterval(flush, 400)
  const push = (e) => {
    e.id = `p-${Date.now()}-${made++}`
    if (queue.length < 500) queue.push(e)
  }
  const say = (s) => {
    status = s
  }

  // The streamer hears their game, not their own LIVE: every video and sound on the page stays muted and paused.
  const quiet = () =>
    document.querySelectorAll('video,audio').forEach((v) => {
      v.muted = true
      v.volume = 0
      if (!v.paused) v.pause()
    })
  setInterval(quiet, 1000)
  document.addEventListener('play', quiet, true)

  const OWNER = '[data-e2e="message-owner-name"]'
  // The text after the name: a chat message, "sent Rose × 5", "joined", "followed the host"…
  const after = (item, owner) => {
    const walk = document.createTreeWalker(item, NodeFilter.SHOW_TEXT)
    let out = ''
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (owner.contains(n)) continue
      if (owner.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) out += ' ' + n.textContent
    }
    return out.replace(/\s+/g, ' ').trim()
  }
  const badges = (item) => {
    const src = [...item.querySelectorAll('img')].map((i) => i.src || '').join(' ')
    return { moderator: /moderat/i.test(src), follower: /fans/i.test(src), subscriber: /subscri|sub_badge/i.test(src) }
  }
  const who = (owner) => owner.textContent.trim()

  const done = new WeakSet()
  let lastLiker = ''
  const GIFT = /^sent (.+?) ?× ?(\d+)/i

  const read = (item) => {
    const owner = item.querySelector(OWNER)
    if (!owner || done.has(owner)) return
    done.add(owner)
    const name = who(owner)
    if (!name) return
    const base = { user: name, nickname: name, ...badges(item) }
    const kind = item.getAttribute('data-e2e') || item.querySelector('[data-e2e]')?.getAttribute('data-e2e')
    if (kind === 'chat-message') {
      const text = after(item, owner)
      if (text) push({ type: 'chat', text, ...base })
      return
    }
    if (kind === 'enter-message') return push({ type: 'join', ...base })
    const text = after(item, owner)
    if (GIFT.test(text)) {
      // A combo's count climbs on the same line: it's read once it has stood still for a moment.
      let last = text
      let still = 0
      const check = () => {
        const now = after(item, owner)
        if (now === last && ++still >= 2) {
          const m = GIFT.exec(now)
          if (m) push({ type: 'gift', gift: m[1].trim(), count: Number(m[2]) || 1, ...base })
          return
        }
        if (now !== last) still = 0
        last = now
        setTimeout(check, 1200)
      }
      setTimeout(check, 1200)
      return
    }
    if (/liked/i.test(text)) {
      lastLiker = name
      return
    }
    if (/\bfollow/i.test(text)) return push({ type: 'follow', ...base, follower: true })
    if (/\bshared?\b/i.test(text)) return push({ type: 'share', ...base })
    if (/subscri/i.test(text)) return push({ type: 'subscribe', ...base, subscriber: true })
  }

  const scan = (node) => {
    if (node.nodeType !== 1) return
    if (node.matches?.(OWNER)) node = node.parentElement?.closest('[data-e2e="chat-message"],[data-e2e="enter-message"]') || node.parentElement?.parentElement || node
    const items = new Set()
    node.querySelectorAll?.(OWNER).forEach((o) => {
      items.add(o.closest('[data-e2e="chat-message"],[data-e2e="enter-message"]') || o.parentElement?.parentElement?.parentElement || o.parentElement)
    })
    items.forEach((i) => i && read(i))
  }

  // Likes: TikTok's counter ("12", "373.4K"); what it gained is one like event (to the nearest 100 once it shows K).
  let likes = -1
  const likeCount = () => {
    const t = document.querySelector('[data-e2e="room-header-like-count"]')?.textContent?.trim()
    if (!t) return -1
    const m = /^([\d.,]+)\s*([KMB])?$/i.exec(t)
    if (!m) return -1
    const n = parseFloat(m[1].replace(/,/g, ''))
    const mul = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] || '').toUpperCase()] || 1
    return Math.round(n * mul)
  }
  setInterval(() => {
    const n = likeCount()
    if (n < 0) return
    if (likes >= 0 && n > likes && n - likes < 1e6) push({ type: 'like', user: lastLiker, nickname: lastLiker, count: n - likes })
    if (n >= likes || likes < 0) likes = n
  }, 2000)

  // The chat list can come and go (the page loads in parts): watch it whenever it's there. What was in it already
  // came before the launcher connected, so it's left alone.
  let watched = null
  let observer = null
  let seen = 0
  setInterval(() => {
    const box = document.querySelector('[data-e2e="live-chat-container"]')
    if (box && box !== watched) {
      observer?.disconnect()
      box.querySelectorAll(OWNER).forEach((o) => done.add(o))
      observer = new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach(scan)))
      observer.observe(box, { childList: true, subtree: true })
      watched = box
      say('live')
    }
    if (!box) {
      seen++
      // No chat list after a while: the account isn't live (or TikTok wants a check the streamer has to pass).
      if (seen % 15 === 5) say(document.querySelector('iframe[src*="captcha"],#captcha-verify-container,[id*="captcha"]') ? 'check' : 'waiting')
    }
  }, 1000)
})()
