// 验证：语音结束后自动补标点（结尾已有标点不补；不补=关闭）
import { markSessions, cleanupSessions } from './_sessions.mjs'
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
const SESSION_MARK = markSessions()
const PORT = 9406, BASE = 'http://127.0.0.1:3000'
const TOKEN = execSync('journalctl --user -u dsh-web --no-pager -o cat | grep -oE "token=[A-Za-z0-9_-]+" | tail -1', { encoding: 'utf8' }).trim().split('=')[1]
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--window-size=1280,900', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/li/harness-test/dsh-remote-keymap/.chrome-punct', 'about:blank'], { stdio: 'ignore' })
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break } catch { await sleep(300) } }
const tab = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0; const pend = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
const send = (m, p = {}) => new Promise((resolve, reject) => { const i = ++id; pend.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method: m, params: p })) })
await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url: `${BASE}/?token=${TOKEN}` }); await sleep(7000)
const ev = async (e) => { const o = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (o.exceptionDetails) return 'EXC ' + JSON.stringify(o.exceptionDetails).slice(0, 300); return o.result.value }
const draft = () => ev(`document.querySelector('[contenteditable="true"]')?.innerText ?? ''`)
const out = []; const rec = (n, ok, x = '') => out.push(`${ok ? '✔' : '✘'} ${n}${x ? '   [' + x + ']' : ''}`)

await ev(`(async()=>{const b=[...document.querySelectorAll('button')].find(e=>/^新会话$/.test((e.getAttribute('aria-label')??e.textContent??'').trim()));b?.click();await new Promise(r=>setTimeout(r,3000));return 1})()`)
const key = (k, code, vk, mods = 0) => send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods })
const keyUp = (k, code, vk, mods = 0) => send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: mods })
const setText = async (t) => {
  await ev(`(()=>{document.querySelector('[contenteditable="true"]').focus();return 1})()`)
  await key('a', 'KeyA', 65, 2); await keyUp('a', 'KeyA', 65, 2)   // Ctrl+A 全选
  await sleep(200)
  await key('Backspace', 'Backspace', 8); await keyUp('Backspace', 'Backspace', 8)
  await sleep(400)
  await send('Input.insertText', { text: t }); await sleep(400)
  return draft()
}
const cfg = (p) => ev(`(()=>{const k=window.__dshRemoteKeymap;const c={...k.getConfig(),...${JSON.stringify(p)}};k.setConfig(c);return 1})()`)

await setText('今天天气不错')
rec('前提：草稿写进去了', (await draft()).includes('今天天气不错'), JSON.stringify(await draft()))
await cfg({ autoPunct: '。' })
const r1 = await ev(`window.__dshRemoteKeymap.appendPunctNow()`)
await sleep(300)
rec('结尾没标点 → 补上句号', r1 === true && (await draft()) === '今天天气不错。', JSON.stringify(await draft()))

await cfg({ autoPunct: '。' })
const r2 = await ev(`window.__dshRemoteKeymap.appendPunctNow()`)
await sleep(300)
rec('已经以句号结尾 → 不重复补', (await draft()) === '今天天气不错。', JSON.stringify(await draft()))

await setText('要开会吗')
await cfg({ autoPunct: '？' })
await ev(`window.__dshRemoteKeymap.appendPunctNow()`); await sleep(300)
rec('换成问号也能补', (await draft()) === '要开会吗？', JSON.stringify(await draft()))

await setText('这一段不用补')
await cfg({ autoPunct: '' })
const r3 = await ev(`window.__dshRemoteKeymap.appendPunctNow()`)
await sleep(300)
rec('设成「不补」时不动草稿', r3 === false && (await draft()) === '这一段不用补', JSON.stringify(await draft()))

// 光标在中间时插在光标处，而不是拽到结尾
await setText('ABCD')
await cfg({ autoPunct: '。' })
// 用真实左方向键把光标从结尾挪到中间（2 次 → 停在 CD 之间）
await key('ArrowLeft', 'ArrowLeft', 37); await keyUp('ArrowLeft', 'ArrowLeft', 37); await sleep(150)
await key('ArrowLeft', 'ArrowLeft', 37); await keyUp('ArrowLeft', 'ArrowLeft', 37); await sleep(300)
await ev(`window.__dshRemoteKeymap.appendPunctNow()`); await sleep(300)
rec('光标在中间 → 插在光标处', (await draft()).startsWith('AB。'), JSON.stringify(await draft()))

await cfg({ autoPunct: '。' })
console.log(out.join('\n'))
const pass = out.filter((l) => l.startsWith('✔')).length
console.log(`\n${pass}/${out.length} 通过`)
try { const gone = cleanupSessions(SESSION_MARK); if (gone.length) console.log(`已清理本次测试创建的会话 ${gone.length} 个`) } catch {}
chrome.kill(); process.exit(pass === out.length ? 0 : 1)
