/**
 * 诊断：读浏览器 localStorage 里的 daemon 状态（seq/boot），看持久化是否真的写进去了。
 * 用法：node test/diag-localstorage.mjs
 */
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const PORT = 9411
const BASE = 'http://127.0.0.1:3000'
const TOKEN = execSync(
  `journalctl --user -u dsh-web --no-pager -o cat | grep -oE 'token=[A-Za-z0-9_-]+' | tail -1`,
  { encoding: 'utf8' },
).trim().split('=')[1]

const chrome = spawn(
  'google-chrome',
  ['--headless=new', '--disable-gpu', '--window-size=1280,900',
    `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/li/harness-test/dsh-remote-keymap/.chrome-daemon', 'about:blank'],
  { stdio: 'ignore' },
)
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break } catch { await sleep(300) } }
const tab = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
const ws = new WebSocket(tab.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0
const pend = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
const send = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pend.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })) })
await send('Runtime.enable'); await send('Page.enable')
await send('Page.navigate', { url: `${BASE}/?token=${TOKEN}` }); await sleep(6500)

const ev = async (expr) => {
  const o = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
  if (o.exceptionDetails) throw new Error(JSON.stringify(o.exceptionDetails).slice(0, 300))
  return o.result.value
}

console.log('页面 localStorage 全量键值：')
console.log(JSON.stringify(await ev(`(() => {
  const out = {}
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); out[k] = localStorage.getItem(k) }
  return out
})()`), null, 2))

console.log('\ndaemon 当前 seq/boot：')
console.log(JSON.stringify(await (await fetch('http://127.0.0.1:8941/since?seq=0')).json()).slice(0, 120))

console.log('\n切到 daemon 源，等 3 秒后再看 localStorage：')
await ev(`(async()=>{const k=window.__dshRemoteKeymap;k.setConfig({...k.getConfig(),source:'daemon'});await new Promise(r=>setTimeout(r,3000));return 1})()`)
console.log(JSON.stringify(await ev(`localStorage.getItem('dsh-remote-keymap.daemon-state')`)))
console.log('config:', JSON.stringify(await ev(`localStorage.getItem('dsh-remote-keymap.config.v1')`)))

chrome.kill()
process.exit(0)
