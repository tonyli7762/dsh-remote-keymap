// 验证：绑了 Enter=发送 之后，Shift+Enter 仍然是「换行」——修饰键必须参与按键匹配
import { markSessions, cleanupSessions } from './_sessions.mjs'
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
const SESSION_MARK = markSessions()
const PORT = 9405, BASE = 'http://127.0.0.1:3000'
const TOKEN = execSync('journalctl --user -u dsh-web --no-pager -o cat | grep -oE "token=[A-Za-z0-9_-]+" | tail -1', { encoding: 'utf8' }).trim().split('=')[1]
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--window-size=1280,900', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/li/harness-test/dsh-remote-keymap/.chrome-shift2', 'about:blank'], { stdio: 'ignore' })
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break } catch { await sleep(300) } }
const tab = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0; const pend = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
const send = (m, p = {}) => new Promise((resolve, reject) => { const i = ++id; pend.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method: m, params: p })) })
await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url: `${BASE}/?token=${TOKEN}` }); await sleep(7000)
const ev = async (e) => { const o = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (o.exceptionDetails) return 'EXC ' + JSON.stringify(o.exceptionDetails).slice(0, 300); return o.result.value }
const draft = () => ev(`document.querySelector('[contenteditable="true"]')?.innerText ?? ''`)
const enter = (mods, type) => send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, modifiers: mods })
const out = []
const rec = (n, ok, x = '') => out.push(`${ok ? '✔' : '✘'} ${n}${x ? '   [' + x + ']' : ''}`)

// 新建一个会话，确保输入框可用
await ev(`(async()=>{const b=[...document.querySelectorAll('button')].find(e=>/^新会话$/.test((e.getAttribute('aria-label')??e.textContent??'').trim()));b?.click();await new Promise(r=>setTimeout(r,3000));return 1})()`)

const type = async (text) => {
  for (let i = 0; i < 3; i++) {
    await ev(`(()=>{const el=document.querySelector('[contenteditable="true"]');el?.focus();return 1})()`)
    await send('Input.insertText', { text })
    await sleep(500)
    if ((await draft()).includes(text)) return true
  }
  return false
}

const trial = async (label, cfg) => {
  await ev(`(()=>{window.__dshRemoteKeymap.setConfig(${JSON.stringify(cfg)});return 1})()`)
  await sleep(600)
  const typed = await type('AAA')
  if (!typed) return rec(label, false, '输入框没拿到焦点，文本没输进去')
  await enter(8, 'keyDown'); await enter(8, 'keyUp'); await sleep(900)
  const d = await draft()
  rec(label, /AAA/.test(d) && d.includes(String.fromCharCode(10)), JSON.stringify(d))
  // 清场：把草稿发出去，避免影响下一轮
  await enter(0, 'keyDown'); await enter(0, 'keyUp'); await sleep(900)
}

await trial('绑了 Enter=发送 后，Shift+Enter 仍是换行', { enabled: true, source: 'browser', bindings: { send: { key: 'Enter', code: 'NumpadEnter', keyCode: 13 } } })
await trial('插件关闭时基线正常（Shift+Enter=换行）', { enabled: false, source: 'browser' })

console.log(out.join('\n'))
const pass = out.filter((l) => l.startsWith('✔')).length
console.log(`\n${pass}/${out.length} 通过`)
try { const gone = cleanupSessions(SESSION_MARK); if (gone.length) console.log(`已清理本次测试创建的会话 ${gone.length} 个`) } catch {}
chrome.kill(); process.exit(pass === out.length ? 0 : 1)
