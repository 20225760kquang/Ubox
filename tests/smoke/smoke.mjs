// Smoke test: launches the built app with a throwaway profile and checks the window over CDP.
// Usage: node tests/smoke/smoke.mjs [packaged-binary]   (no argument: runs out/ with the project's electron)
// Linux CI needs a display: xvfb-run -a pnpm smoke
/* global process, console, setTimeout, fetch, WebSocket */
import { spawn, execSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const PORT = Number(process.env.SMOKE_PORT ?? 9461) // not 9222/9333: a running Ubox may hold those
const bin = process.argv[2] ? resolve(process.argv[2]) : join(import.meta.dirname, '../../node_modules/.bin/electron')
const args = [...(process.argv[2] ? [] : ['.']), '--no-sandbox', `--remote-debugging-port=${PORT}`]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

if (execSync('ss -ltn').toString().includes(`:${PORT} `)) throw new Error(`port ${PORT} busy`)
const home = mkdtempSync(join(tmpdir(), 'ubox-smoke-'))
// shortcut: Linux only (XDG_CONFIG_HOME isolates the profile); add per-OS profile dirs if CI smokes Windows/macOS
const env = { ...process.env, XDG_CONFIG_HOME: home }
const appProc = spawn(bin, args, { cwd: join(import.meta.dirname, '../..'), env, stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''
appProc.stdout.on('data', (d) => (log += d))
appProc.stderr.on('data', (d) => (log += d))

const failures = []
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`)
  if (!ok) failures.push(name)
}
let ws
try {
  let target
  for (let i = 0; i < 60 && !target; i++) {
    await sleep(500)
    try {
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
      target = pages.find((t) => t.type === 'page' && t.url.endsWith('index.html'))
    } catch {
      // app still starting
    }
  }
  if (!target) throw new Error(`app window never appeared\n${log}`)

  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r, j) => { ws.addEventListener('open', r); ws.addEventListener('error', j) })
  let id = 0
  const pending = new Map()
  const errors = []
  ws.addEventListener('message', (m) => {
    const msg = JSON.parse(m.data)
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id) }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '))
  })
  const send = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })) })
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.result?.value
  await send('Runtime.enable')
  await sleep(4000)

  check('preload exposed electronTRPC', (await evaluate('typeof electronTRPC')) === 'object')
  const text = await evaluate('document.body.innerText')
  check('UI rendered', typeof text === 'string' && text.trim().length > 0)
  // The rail's service buttons are titled "<name> (<workspace or account>)" and come from the services.list IPC
  const services = await evaluate(`[...document.querySelectorAll('button[title]')].map(b => b.title).filter(t => /\\(/.test(t)).length`)
  check('services loaded over IPC', services > 0, `${services} in rail`)
  // Seeded services are platforms with a bundled logo: each rail button must show it, not the letter fallback
  const logos = await evaluate(`[...document.querySelectorAll('button[title]')].filter(b => /\\(/.test(b.title) && b.querySelector('img')).length`)
  check('service logos shown', logos === services, `${logos}/${services}`)
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 300))
} catch (err) {
  failures.push(String(err))
  console.error(err)
} finally {
  ws?.close()
  appProc.kill()
  await sleep(1000)
  rmSync(home, { recursive: true, force: true, maxRetries: 3 })
}
if (failures.length) {
  console.error(`smoke failed: ${failures.length} check(s)`)
  process.exit(1)
}
console.log('smoke passed')
