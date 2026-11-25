// Notifications page: one [role=listitem] with a link per notification, "Chưa đọc"/"Unread" first, the age last.
async (args) => {
  const limit = Math.min(Number(args.limit) || 10, 30)
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const items = () => [...document.querySelectorAll('[role=listitem]')].filter((li) => li.querySelector('a[href]'))
  for (let waited = 0; !items().length && waited < 6000; waited += 300) await sleep(300)
  const seen = new Map()
  for (let pass = 0; pass < 4; pass++) {
    for (const li of items()) {
      const lines = li.innerText.split('\n').map((l) => l.trim()).filter(Boolean)
      const unread = /^(Chưa đọc|Unread)$/i.test(lines[0] || '')
      if (unread) lines.shift()
      const time = lines.length > 1 ? lines.pop() : ''
      const text = lines.join(' ')
      if (text && !seen.has(text)) seen.set(text, { text, time, unread, url: li.querySelector('a[href]').href.slice(0, 150) })
    }
    if (seen.size >= limit) break
    scrollBy(0, innerHeight)
    await sleep(1200)
  }
  const list = [...seen.values()].slice(0, limit)
  return list.length ? list : 'Không thấy thông báo nào (trang có thể chưa tải hoặc đã đổi giao diện).'
}
