// 验证「光标左移/右移」：先打字，再左移两格，然后删一个字，应该删掉中间那个
import { markSessions, cleanupSessions } from './_sessions.mjs'
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
const SESSION_MARK = markSessions()
const PORT = 9399, BASE = 'http://127.0.0.1:3000'
const TOKEN = execSync('journalctl --user -u dsh-web --no-pager -o cat | grep -oE "token=[A-Za-z0-9_-]+" | tail -1', { encoding: 'utf8' }).trim().split('=')[1]
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--window-size=1280,900', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/li/harness-test/dsh-remote-keymap/.chrome-caret', 'about:blank'], { stdio: 'ignore' })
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
await ev(`(()=>{const k=window.__dshRemoteKeymap;k.setConfig({...k.getConfig(),bindings:{caretLeft:{key:'ArrowLeft',code:'',keyCode:37},caretRight:{key:'ArrowRight',code:'',keyCode:39},deleteChar:{key:'BrowserBack',code:'',keyCode:166}}});return 1})()`)
await sleep(600)
const draft = () => ev(`document.querySelector('[contenteditable="true"]')?.innerText ?? ''`)
await ev(`document.querySelector('[contenteditable="true"]').focus()`)
await send('Input.insertText', { text: 'abcdef' })
await sleep(600)
rec('草稿已输入', (await draft()) === 'abcdef', JSON.stringify(await draft()))

await ev(`window.__dshRemoteKeymap.press('ArrowLeft', 37)`); await sleep(300)
await ev(`window.__dshRemoteKeymap.press('ArrowLeft', 37)`); await sleep(300)
await ev(`window.__dshRemoteKeymap.press('BrowserBack', 166)`); await sleep(500)
const t1 = await draft()
rec('左移两格再删 → 删掉倒数第三个（d）', t1 === 'abcef', JSON.stringify(t1))

await ev(`window.__dshRemoteKeymap.press('ArrowRight', 39)`); await sleep(300)
await ev(`window.__dshRemoteKeymap.press('BrowserBack', 166)`); await sleep(500)
const t2 = await draft()
rec('右移一格再删 → 删掉 e', t2 === 'abcf', JSON.stringify(t2))

console.log(out.join('\n'))
const pass = out.filter((l) => l.startsWith('✔')).length
console.log(`\n${pass}/${out.length} 通过`)
try { const gone = cleanupSessions(SESSION_MARK); if (gone.length) console.log(`已清理本次测试创建的会话 ${gone.length} 个`) } catch {}
chrome.kill(); process.exit(pass === out.length ? 0 : 1)
