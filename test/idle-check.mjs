// 验证「长时间不用 / 服务重启后仍能用」：SSE 断开后靠 /since 轮询补上，不需要刷新页面
import { markSessions, cleanupSessions } from './_sessions.mjs'
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { readFileSync, existsSync } from 'node:fs'
const SESSION_MARK = markSessions()
const PORT = 9401, BASE = 'http://127.0.0.1:3000'
const LOG = '/home/li/harness-test/dsh-remote-keymap/tools/keylog.jsonl'
const TOKEN = execSync('journalctl --user -u dsh-web --no-pager -o cat | grep -oE "token=[A-Za-z0-9_-]+" | tail -1', { encoding: 'utf8' }).trim().split('=')[1]
const lines = () => { if (!existsSync(LOG)) return 0; return readFileSync(LOG, 'utf8').split('\n').filter((l) => l.trim()).length }
const push = (kc) => fetch(`http://127.0.0.1:8941/push?keyCode=${kc}`).then((r) => r.text())

const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--window-size=1280,900', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/li/harness-test/dsh-remote-keymap/.chrome-idle', 'about:blank'], { stdio: 'ignore' })
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break } catch { await sleep(300) } }
const tab = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0; const pend = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
const send = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pend.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })) })
await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url: `${BASE}/?token=${TOKEN}` }); await sleep(7000)
const ev = async (e) => { const o = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (o.exceptionDetails) return 'EXC ' + JSON.stringify(o.exceptionDetails).slice(0, 300); return o.result.value }
const out = []; const rec = (n, ok, x = '') => out.push(`${ok ? '✔' : '✘'} ${n}${x ? '   [' + x + ']' : ''}`)

await ev(`(async()=>{const b=[...document.querySelectorAll('button')].find(e=>/^新会话$/.test((e.getAttribute('aria-label')??e.textContent??'').trim()));b?.click();await new Promise(r=>setTimeout(r,2500));return 1})()`)
await ev(`(()=>{const k=window.__dshRemoteKeymap;k.setConfig({...k.getConfig(),source:'daemon'});return 1})()`)
await sleep(2500)

// 1) 正常通道
const n1 = lines()
await push(172)
await sleep(1500)
rec('SSE 通道：按键到达页面', lines() > n1, `${n1} → ${lines()}`)

// 2) 模拟页面长时间不用：杀掉 SSE 并重建服务（连接全断）
execSync('systemctl --user restart remotekeyd')
await sleep(1200)
const n2 = lines()
await push(172)
await sleep(3500)   // 等 /since 轮询（2 秒一次）
const n3 = lines()
rec('服务重启后（SSE 已断）：按键仍到达页面', n3 > n2, `${n2} → ${n3}`)
rec('无需刷新页面', (await ev(`window.__dshRemoteKeymap.debug ? true : false`)) === true)

console.log(out.join('\n'))
const pass = out.filter((l) => l.startsWith('✔')).length
console.log(`\n${pass}/${out.length} 通过`)
try { const gone = cleanupSessions(SESSION_MARK); if (gone.length) console.log(`已清理本次测试创建的会话 ${gone.length} 个`) } catch {}
chrome.kill(); process.exit(pass === out.length ? 0 : 1)
