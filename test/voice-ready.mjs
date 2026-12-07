// 验证：语音按钮处于「未就绪」状态时，提示应为「语音还没准备好」，而不是「没找到，换个选择器」
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
const PORT = 9408, BASE = 'http://127.0.0.1:3000'
const TOKEN = execSync('journalctl --user -u dsh-web --no-pager -o cat | grep -oE "token=[A-Za-z0-9_-]+" | tail -1', { encoding: 'utf8' }).trim().split('=')[1]
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--window-size=1280,900', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/li/harness-test/dsh-remote-keymap/.chrome-vr', 'about:blank'], { stdio: 'ignore' })
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break } catch { await sleep(300) } }
const tab = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0; const pend = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
const send = (m, p = {}) => new Promise((resolve, reject) => { const i = ++id; pend.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method: m, params: p })) })
await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url: `${BASE}/?token=${TOKEN}` }); await sleep(7000)
const ev = async (e) => { const o = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (o.exceptionDetails) return 'EXC ' + JSON.stringify(o.exceptionDetails).slice(0, 200); return o.result.value }
const out = []; const rec = (n, ok, x = '') => out.push(`${ok ? '✔' : '✘'} ${n}${x ? '   [' + x + ']' : ''}`)

await ev(`(async()=>{const b=[...document.querySelectorAll('button')].find(e=>/^新会话$/.test((e.getAttribute('aria-label')??e.textContent??'').trim()));b?.click();await new Promise(r=>setTimeout(r,3000));return 1})()`)

// 场景 A：真实麦克风按钮在（应能找到）
const realBtn = await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(e=>/^(开始录音|打开语音输入引导|听写|语音输入)$/.test(String(e.getAttribute('aria-label')??'')));
 return b?b.getAttribute('aria-label'):null})()`)
rec('页面里能找到语音按钮', Boolean(realBtn), String(realBtn))

// 场景 B：把真按钮换成「未就绪」文案，按主页键 → 应提示「语音还没准备好」
await ev(`(()=>{const b=[...document.querySelectorAll('button')].find(e=>/^(开始录音|打开语音输入引导|听写|语音输入)$/.test(String(e.getAttribute('aria-label')??'')));
 if(b){b.setAttribute('data-old-label',b.getAttribute('aria-label'));b.setAttribute('aria-label','打开语音输入引导')}return 1})()`)
await ev(`(()=>{const k=window.__dshRemoteKeymap;k.setConfig({...k.getConfig(),voice:{key:'BrowserHome',code:'',keyCode:172}});return 1})()`)
await sleep(400)
await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',code:'BrowserHome',keyCode:172,bubbles:true,cancelable:true}))`)
await sleep(700)
const toastTxt = await ev(`(()=>{const t=[...document.querySelectorAll('[role="status"],[role="alert"],div')].map(e=>e.textContent||'').find(x=>/语音还没准备好|没找到/.test(x));return t?String(t).slice(0,80):''})()`)
rec('未就绪时提示「语音还没准备好」而不是「没找到」', /语音还没准备好/.test(toastTxt) && !/没找到/.test(toastTxt), toastTxt)

// 场景 C：完全移除所有语音按钮 → 应提示「没找到，换个选择器」
await ev(`(()=>{document.querySelectorAll('button').forEach(b=>{const l=String(b.getAttribute('aria-label')??'');if(/^(开始录音|打开语音输入引导|听写|语音输入)$/.test(l))b.setAttribute('aria-label','zzz-hidden')});return 1})()`)
await sleep(300)
await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',code:'BrowserHome',keyCode:172,bubbles:true,cancelable:true}))`)
await sleep(700)
const toastTxt2 = await ev(`(()=>{const t=[...document.querySelectorAll('[role="status"],[role="alert"],div')].map(e=>e.textContent||'').find(x=>/语音还没准备好|没找到/.test(x));return t?String(t).slice(0,80):''})()`)
rec('按钮真的不在时才提示「没找到」', /没找到/.test(toastTxt2), toastTxt2)

console.log(out.join('\n'))
const pass = out.filter((l) => l.startsWith('✔')).length
console.log(`\n${pass}/${out.length} 通过`)
chrome.kill(); process.exit(pass === out.length ? 0 : 1)
