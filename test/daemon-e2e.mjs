/**
 * 方案 B 端到端验证：真浏览器 + 真 daemon(127.0.0.1:8941) + /push 假装按键。
 * 验证点：① 切到「本机服务」后 EventSource 连上；② /push 返回键 → 草稿少一个字。
 */
import { markSessions, cleanupSessions } from './_sessions.mjs'
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'

const SESSION_MARK = markSessions()
const PORT = 9361
const BASE = 'http://127.0.0.1:3000'
const TOKEN = execSync(`journalctl --user -u dsh-web --no-pager -o cat | grep -oE 'token=[A-Za-z0-9_-]+' | tail -1`, { encoding: 'utf8' }).trim().split('=')[1]

const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--window-size=1280,900',
  `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/li/harness-test/dsh-remote-keymap/.chrome-daemon', 'about:blank'], { stdio: 'ignore' })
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

let pass = 0, fail = 0
const record = (name, ok, info = '') => { ok ? pass++ : fail++; console.log(`${ok ? '✔' : '✘'} ${name}${info ? '   [' + info + ']' : ''}`) }

// 新开会话
await ev(`(async()=>{const b=[...document.querySelectorAll('button')].find(e=>/^新会话$/.test((e.textContent??'').trim()));b&&b.click();await new Promise(r=>setTimeout(r,1500));return !!b})()`)

// 切到本机服务
const switched = await ev(`(async()=>{const k=window.__dshRemoteKeymap;if(!k)return 'no-api';k.setConfig({...k.getConfig(),source:'daemon'});await new Promise(r=>setTimeout(r,900));return k.getConfig().source})()`)
record('切到「本机服务」', switched === 'daemon', String(switched))

// 输入草稿
await ev(`(async()=>{const ed=document.querySelector('[contenteditable="true"]');if(!ed)return 'no-editor';ed.focus();return 'ok'})()`)
await send('Input.insertText', { text: '遥控器测试文本' }); await sleep(700)
const before = await ev(`document.querySelector('[contenteditable="true"]').innerText.trim()`)
record('草稿已输入', before === '遥控器测试文本', before)

// 通过 daemon 推一个「返回」键
await fetch('http://127.0.0.1:8941/push?keyCode=166'); await sleep(900)
const after = await ev(`document.querySelector('[contenteditable="true"]').innerText.trim()`)
record('daemon 推「返回」→ 真删掉一个字', after === '遥控器测试文', `${before} → ${after}`)

// 推「主页」→ 应去点麦克风（headless 无麦克风，只要求不报错、不改变草稿）
const before2 = after
await fetch('http://127.0.0.1:8941/push?keyCode=172'); await sleep(900)
const after2 = await ev(`document.querySelector('[contenteditable="true"]').innerText.trim()`)
record('daemon 推「主页」不破坏草稿', after2 === before2, `${before2} → ${after2}`)

// 复位
await ev(`(()=>{const k=window.__dshRemoteKeymap;k.setConfig({...k.getConfig(),source:'browser'});return 'ok'})()`)
console.log(`\n${pass}/${pass + fail} 通过`)
chrome.kill()
process.exit(fail === 0 ? 0 : 1)
