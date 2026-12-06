/**
 * 输入法上屏是否会丢字（对比插件启用 / 停用）。
 * 用 CDP 的 Input.imeSetComposition + Input.insertText 模拟真实输入法上屏。
 * 用法：node test/ime-check.mjs
 */
import { markSessions, cleanupSessions } from './_sessions.mjs'
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync } from 'node:fs'

const SESSION_MARK = markSessions()
const PORT = 9343
const PROFILE = '/home/li/harness-test/dsh-remote-keymap/.chrome-ime'
const BASE = 'http://127.0.0.1:3000'
const token = execSync(`journalctl --user -u dsh-web --no-pager -o cat | grep -oE 'token=[A-Za-z0-9_-]+' | tail -1`, { encoding: 'utf8' }).trim().split('=')[1]
rmSync(PROFILE, { recursive: true, force: true })
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--window-size=1280,900', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank'], { stdio: 'ignore' })
let ws, id = 0
const pending = new Map()
const send = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })) })
const results = []
const record = (name, ok, extra = '') => { results.push({ name, ok }); console.log(`${ok ? '✔' : '✘'} ${name}${extra ? `   [${extra}]` : ''}`) }

for (let i = 0; i < 40; i++) { try { const v = await fetch(`http://127.0.0.1:${PORT}/json/version`).then((r) => r.json()); if (v.webSocketDebuggerUrl) break } catch { await sleep(300) } }
const target = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
await send('Runtime.enable'); await send('Page.enable')
await send('Page.navigate', { url: `${BASE}/?token=${token}` })
await sleep(6000)
const ev = async (expr) => { const o = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (o.exceptionDetails) throw new Error(JSON.stringify(o.exceptionDetails).slice(0, 300)); return o.result.value }
const draft = () => ev('(document.querySelector("[contenteditable=true]")?.innerText ?? "")')

await ev(`(async () => { const b=[...document.querySelectorAll('button,[role="button"]')].find((el)=>/^(新建会话|New session)$/.test((el.getAttribute('aria-label')??el.textContent??'').trim())); if(b) b.click(); await new Promise(r=>setTimeout(r,3000)); const ed=document.querySelector('[contenteditable="true"]'); if(ed) ed.focus(); return !!ed })()`)

async function imeCommit(pinyin, hanzi) {
  await send('Input.imeSetComposition', { text: pinyin, selectionStart: pinyin.length, selectionEnd: pinyin.length })
  await sleep(120)
  await send('Input.imeSetComposition', { text: hanzi, selectionStart: hanzi.length, selectionEnd: hanzi.length })
  await sleep(120)
  await send('Input.insertText', { text: hanzi })
  await sleep(400)
}

for (const enabled of [true, false]) {
  await ev(`window.__dshRemoteKeymap.setConfig({ ...window.__dshRemoteKeymap.getConfig(), enabled: ${enabled}, bindings: { voice: { key: 'BrowserHome', code: '', keyCode: 172 }, deleteChar: { key: 'BrowserBack', code: '', keyCode: 166 } } })`)
  await ev(`(() => { const ed=document.querySelector('[contenteditable="true"]'); ed.focus(); const r=document.createRange(); const sel=getSelection(); r.selectNodeContents(ed); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); return true })()`)
  await imeCommit('women', '我们')
  const a = await draft()
  await imeCommit('xuexi', '学习')
  const b = await draft()
  await imeCommit('hanyu', '汉语')
  const c = await draft()
  record(`插件${enabled ? '启用' : '停用'}时，连续三段上屏不丢字`, a.includes('我们') && b.includes('学习') && c.includes('汉语'), JSON.stringify([a, b, c]))
  // 清空，进入下一轮
  await ev(`(() => { const ed=document.querySelector('[contenteditable="true"]'); ed.focus(); const r=document.createRange(); const sel=getSelection(); r.selectNodeContents(ed); sel.removeAllRanges(); sel.addRange(r); document.execCommand('delete'); return true })()`)
  await sleep(300)
}
chrome.kill()
const bad = results.filter((r) => !r.ok).length
console.log(`\n${results.length - bad}/${results.length} 通过`)
process.exit(bad ? 1 : 0)
