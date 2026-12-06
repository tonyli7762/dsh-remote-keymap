/** 临时诊断：打开页面 → 派发 BrowserBack → 把 debug 全部打出来。 */
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync } from 'node:fs'

const PORT = 9334
const PROFILE = '/home/li/harness-test/dsh-remote-keymap/.chrome-debug'
rmSync(PROFILE, { recursive: true, force: true })
const chrome = spawn('google-chrome', ['--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${PORT}`,`--user-data-dir=${PROFILE}`,'about:blank'], { stdio: 'ignore' })
const token = execSync(`journalctl --user -u dsh-web --no-pager -o cat | grep -oE 'token=[A-Za-z0-9_-]+' | tail -1`, { encoding: 'utf8', shell: '/bin/bash' }).trim().split('=')[1]

let version
for (let i = 0; i < 60; i += 1) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) { version = await r.json(); break } } catch {} await sleep(250) }
const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(`http://127.0.0.1:3000/?token=${token}`)}`, { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let seq = 0; const pending = new Map(); const logs = []
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data)
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return }
  if (m.method === 'Runtime.consoleAPICalled') logs.push(`[${m.params.type}] ` + m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300))
})
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('timeout ' + method)) } }, 15000) })
const evaluate = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value }

await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url: `http://127.0.0.1:3000/?token=${token}` })
await sleep(5000)

console.log('--- marker:', JSON.stringify(await evaluate('window.__dshRemoteKeymap ?? null')))
console.log('--- 输入框存在:', await evaluate(`!!document.querySelector('[contenteditable="true"]')`))

const out = await evaluate(`(async () => {
  const editor = document.querySelector('[contenteditable="true"]')
  editor.focus()
  document.execCommand('insertText', false, '遥控器测试文本')
  await new Promise((r) => setTimeout(r, 400))
  const before = editor.innerText
  const ev = new KeyboardEvent('keydown', { key: 'BrowserBack', code: 'BrowserBack', bubbles: true, cancelable: true })
  Object.defineProperty(ev, 'keyCode', { value: 166 })
  window.dispatchEvent(ev)
  await new Promise((r) => setTimeout(r, 600))
  return { before, after: editor.innerText, debug: window.__dshRemoteKeymap?.debug ?? null }
})()`)
console.log('--- before/after:', JSON.stringify({ before: out.before, after: out.after }))
console.log('--- debug:', JSON.stringify(out.debug, null, 1))
console.log('--- 控制台:', logs.filter((l) => /keymap|remotemap|Error/i.test(l)).slice(0, 5).join('\n'))
ws.close(); chrome.kill('SIGKILL')
