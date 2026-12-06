// 专门验证：OK 键（Enter）能绑成「发送消息」并真的把草稿发出去
import { markSessions, cleanupSessions } from './_sessions.mjs'
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
const SESSION_MARK = markSessions()
const PORT = 9388
const BASE = 'http://127.0.0.1:3000'
const TOKEN = execSync('journalctl --user -u dsh-web --no-pager -o cat | grep -oE "token=[A-Za-z0-9_-]+" | tail -1', { encoding: 'utf8' }).trim().split('=')[1]
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--window-size=1280,900', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/li/harness-test/dsh-remote-keymap/.chrome-enter', 'about:blank'], { stdio: 'ignore' })
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break } catch { await sleep(300) } }
const tab = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0; const pend = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
const send = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pend.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })) })
await send('Runtime.enable'); await send('Page.enable')
await send('Page.navigate', { url: `${BASE}/?token=${TOKEN}` }); await sleep(7000)
const ev = async (expr) => { const o = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (o.exceptionDetails) return 'EXC ' + JSON.stringify(o.exceptionDetails).slice(0, 300); return o.result.value }
const push = (kc) => fetch(`http://127.0.0.1:8941/push?keyCode=${kc}`).then((r) => r.text())
const out = []
const rec = (name, ok, extra = '') => { out.push(`${ok ? '✔' : '✘'} ${name}${extra ? '   [' + extra + ']' : ''}`); return ok }

// 新开会话，拿到输入框
await ev(`(async()=>{const b=[...document.querySelectorAll('button')].find(e=>/^新会话$/.test((e.getAttribute('aria-label')??e.textContent??'').trim()));if(b)b.click();await new Promise(r=>setTimeout(r,2500));return 1})()`)
await ev(`(()=>{const k=window.__dshRemoteKeymap;k.setConfig({...k.getConfig(),source:'daemon',bindings:{...k.getConfig().bindings}});return 1})()`)
await sleep(1200)

// 1) 学习模式绑 send <- Enter
await ev(`window.__dshRemoteKeymap.beginLearn('send')`)
await sleep(400)
await push(13)
await sleep(900)
const bindings = await ev(`window.__dshRemoteKeymap.getConfig().bindings`)
rec('OK 键能绑成「发送消息」', bindings?.send?.key === 'Enter', JSON.stringify(bindings?.send ?? null))

// 2) 草稿里打字后按 OK，草稿被发出去（清空）
await ev(`(()=>{const el=document.querySelector('[contenteditable="true"]');el.focus();return 1})()`)
await send('Input.insertText', { text: 'OK键发送测试' })
await sleep(700)
const before = await ev(`document.querySelector('[contenteditable="true"]')?.innerText ?? ''`)
rec('草稿已输入', /OK键发送测试/.test(before), JSON.stringify(before.trim()))
await push(13)
await sleep(1500)
const after = await ev(`document.querySelector('[contenteditable="true"]')?.innerText ?? ''`)
rec('按 OK 把草稿发出去了（输入框清空）', after.trim() === '', JSON.stringify(after.trim()))
const sentOk = await ev(`document.body.innerText.includes('OK键发送测试')`)
rec('消息出现在对话里', sentOk === true)

console.log(out.join('\n'))
const pass = out.filter((l) => l.startsWith('✔')).length
console.log(`\n${pass}/${out.length} 通过`)
try { const gone = cleanupSessions(SESSION_MARK); if (gone.length) console.log(`已清理本次测试创建的会话 ${gone.length} 个`) } catch {}
chrome.kill(); process.exit(pass === out.length ? 0 : 1)
