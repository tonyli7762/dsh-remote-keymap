import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync, readFileSync } from 'node:fs'
const PORT = 9342
const PROFILE = '/home/li/harness-test/dsh-remote-keymap/.chrome-icon'
rmSync(PROFILE, { recursive: true, force: true })
const chrome = spawn('google-chrome', ['--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${PORT}`,`--user-data-dir=${PROFILE}`,'about:blank'], { stdio: 'ignore' })
for (let i = 0; i < 60; i += 1) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break } catch {} await sleep(250) }
const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let seq = 0; const pending = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('timeout ' + method)) } }, 15000) })
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return { __err: r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description ?? '') }; return r.result.value }
await send('Runtime.enable')
const b64 = readFileSync('/home/li/harness-test/dsh-remote-keymap/icon.svg').toString('base64')
console.log('base64 长度', b64.length)
console.log('解码结果:', JSON.stringify(await ev(`new Promise((res) => { const i = new Image(); i.onload = () => res({ ok: true, w: i.naturalWidth, h: i.naturalHeight }); i.onerror = (e) => res({ ok: false, e: String(e.type) }); i.src = 'data:image/svg+xml;base64,${b64}' })`)))
console.log('file:// 加载:', JSON.stringify(await ev(`(async () => { const r = await fetch('file:///home/li/harness-test/dsh-remote-keymap/icon.svg').then((x) => x.text()).catch((e) => 'ERR ' + e.message); return r.slice(0, 80) })()`)))
ws.close(); chrome.kill('SIGKILL')
