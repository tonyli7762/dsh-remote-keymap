/** 临时诊断 3：确认 keydown 监听是否真的在、事件是否到达。 */
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync } from 'node:fs'
const PORT = 9336
const PROFILE = '/home/li/harness-test/dsh-remote-keymap/.chrome-debug3'
rmSync(PROFILE, { recursive: true, force: true })
const chrome = spawn('google-chrome', ['--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${PORT}`,`--user-data-dir=${PROFILE}`,'about:blank'], { stdio: 'ignore' })
const token = execSync(`journalctl --user -u dsh-web --no-pager -o cat | grep -oE 'token=[A-Za-z0-9_-]+' | tail -1`, { encoding: 'utf8', shell: '/bin/bash' }).trim().split('=')[1]
for (let i = 0; i < 60; i += 1) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break } catch {} await sleep(250) }
const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let seq = 0; const pending = new Map(); const logs = []
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return } if (m.method === 'Runtime.consoleAPICalled') logs.push(`[${m.params.type}] ` + m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200)) })
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('timeout ' + method)) } }, 15000) })
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return { __err: r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description ?? '') }; return r.result.value }
await send('Runtime.enable'); await send('Page.enable')
await send('Page.navigate', { url: `http://127.0.0.1:3000/?token=${token}` })
await sleep(6000)
console.log('A. 自建监听是否收到自派发事件:', await ev(`(() => { let hit = 0; const f = () => hit++; window.addEventListener('keydown', f, true); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' })); window.removeEventListener('keydown', f, true); return hit })()`))
console.log('B. 插件 debug:', JSON.stringify(await ev('window.__dshRemoteKeymap?.debug ?? null')))
console.log('C. 派发 BrowserBack 后 debug:', JSON.stringify(await ev(`(() => { const e = new KeyboardEvent('keydown', { key: 'BrowserBack', code: 'BrowserBack', bubbles: true, cancelable: true }); Object.defineProperty(e, 'keyCode', { value: 166 }); window.dispatchEvent(e); return window.__dshRemoteKeymap?.debug ?? null })()`)))
console.log('D. 换到正文元素上派发:', JSON.stringify(await ev(`(() => { const e = new KeyboardEvent('keydown', { key: 'BrowserBack', code: 'BrowserBack', bubbles: true, cancelable: true }); Object.defineProperty(e, 'keyCode', { value: 166 }); document.body.dispatchEvent(e); return window.__dshRemoteKeymap?.debug ?? null })()`)))
console.log('E. 控制台全部:', logs.slice(-8).join('\n'))
ws.close(); chrome.kill('SIGKILL')
