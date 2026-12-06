/** 临时诊断 2：先看页面上有哪些按钮/会话入口，再尝试进入会话，看 KeyBridge 是否渲染。 */
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync } from 'node:fs'
const PORT = 9335
const PROFILE = '/home/li/harness-test/dsh-remote-keymap/.chrome-debug2'
rmSync(PROFILE, { recursive: true, force: true })
const chrome = spawn('google-chrome', ['--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${PORT}`,`--user-data-dir=${PROFILE}`,'about:blank'], { stdio: 'ignore' })
const token = execSync(`journalctl --user -u dsh-web --no-pager -o cat | grep -oE 'token=[A-Za-z0-9_-]+' | tail -1`, { encoding: 'utf8', shell: '/bin/bash' }).trim().split('=')[1]
let version
for (let i = 0; i < 60; i += 1) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) { version = await r.json(); break } } catch {} await sleep(250) }
const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let seq = 0; const pending = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('timeout ' + method)) } }, 15000) })
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return { __error: r.exceptionDetails.text }; return r.result.value }
await send('Runtime.enable'); await send('Page.enable')
await send('Page.navigate', { url: `http://127.0.0.1:3000/?token=${token}` })
await sleep(5000)
console.log('--- debug:', JSON.stringify(await ev('window.__dshRemoteKeymap?.debug ?? null')))
console.log('--- 按钮清单:', JSON.stringify(await ev(`[...document.querySelectorAll('button,[role="button"]')].slice(0,25).map((el) => ((el.getAttribute('aria-label') ?? '') + '|' + (el.textContent ?? '').trim()).slice(0, 40))`), null, 0))
console.log('--- 视图区文本前 200 字:', JSON.stringify((await ev('document.body.innerText'))?.slice(0, 200)))
ws.close(); chrome.kill('SIGKILL')
