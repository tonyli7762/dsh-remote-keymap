/**
 * 诊断：daemon 通道到底收到几次按键、seq 怎么变。
 * 复现 daemon-e2e 的流程，但在每一步打印 state / downs / debug.runs。
 * 用法：node test/diag-daemon-race.mjs
 */
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const PORT = 9413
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
const ev = async (expr) => { const o = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (o.exceptionDetails) throw new Error(JSON.stringify(o.exceptionDetails).slice(0, 300)); return o.result.value }

const dump = async (label) => {
  const state = await ev(`localStorage.getItem('dsh-remote-keymap.daemon-state')`)
  const downs = await ev(`JSON.stringify(window.__dshRemoteKeymap?.debug?.downs ?? [])`)
  const runs = await ev(`JSON.stringify(window.__dshRemoteKeymap?.debug?.runs ?? [])`)
  console.log(`\n--- ${label} ---`)
  console.log('  state:', state)
  console.log('  downs:', downs)
  console.log('  runs :', runs)
}

await ev(`(async()=>{const b=[...document.querySelectorAll('button')].find(e=>/^新会话$/.test((e.textContent??'').trim()));b&&b.click();await new Promise(r=>setTimeout(r,1500));return 1})()`)
console.log('页面初始 state:', await ev(`localStorage.getItem('dsh-remote-keymap.daemon-state')`))

await ev(`(async()=>{const k=window.__dshRemoteKeymap;k.setConfig({...k.getConfig(),source:'daemon'});await new Promise(r=>setTimeout(r,900));return 1})()`)
await dump('切到 daemon 后 0.9s')

await ev(`(async()=>{const ed=document.querySelector('[contenteditable="true"]');if(!ed)return 'no-editor';ed.focus();return 'ok'})()`)
await send('Input.insertText', { text: '遥控器测试文本' }); await sleep(700)
console.log('\n草稿:', await ev(`document.querySelector('[contenteditable="true"]').innerText.trim()`))
await dump('输入后')

await fetch('http://127.0.0.1:8941/push?keyCode=166'); await sleep(900)
console.log('\n推返回后草稿:', await ev(`document.querySelector('[contenteditable="true"]').innerText.trim()`))
await dump('推返回后')

chrome.kill()
process.exit(0)
