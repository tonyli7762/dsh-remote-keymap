// 浏览器验证：语音说完自动补标点（用调试接口模拟「识别结果写进草稿」）
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
const PORT = 9407, BASE = 'http://127.0.0.1:3000'
const TOKEN = execSync('journalctl --user -u dsh-web --no-pager -o cat | grep -oE "token=[A-Za-z0-9_-]+" | tail -1', { encoding: 'utf8' }).trim().split('=')[1]
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--window-size=1280,900', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/li/harness-test/dsh-remote-keymap/.chrome-punct', 'about:blank'], { stdio: 'ignore' })
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break } catch { await sleep(300) } }
const tab = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0; const pend = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
const send = (m, p = {}) => new Promise((resolve, reject) => { const i = ++id; pend.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method: m, params: p })) })
await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url: `${BASE}/?token=${TOKEN}` }); await sleep(7000)
const ev = async (e) => { const o = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (o.exceptionDetails) return 'EXC ' + JSON.stringify(o.exceptionDetails).slice(0, 200); return o.result.value }
const draft = () => ev(`document.querySelector('[contenteditable="true"]')?.innerText ?? ''`)
const out = []; const rec = (n, ok, x = '') => out.push(`${ok ? '✔' : '✘'} ${n}${x ? '   [' + x + ']' : ''}`)

// 按钮真名是「新建会话」（不是「新会话」），找错会什么都不发生
const opened = await ev(`(async()=>{const b=[...document.querySelectorAll('button')].find(e=>/新建会话|新会话/.test((e.getAttribute('aria-label')??e.textContent??'').trim()));if(!b) return 'no-button';b.click();await new Promise(r=>setTimeout(r,3000));return document.querySelectorAll('[contenteditable="true"]').length})()`)
rec('新建会话后输入框就位', opened === 1, String(opened))

const typeInto = async (text) => {
  for (let i = 0; i < 3; i++) {
    await ev(`(()=>{document.querySelector('[contenteditable="true"]')?.focus();return 1})()`)
    await send('Input.insertText', { text }); await sleep(500)
    if ((await draft()).includes(text)) return true
  }
  return false
}
// 清空草稿（Ctrl+A → 退格），用真实按键让编辑器自己处理
const clearDraft = async () => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 })
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 })
  await sleep(400)
}
const setCfg = (c) => ev(`(()=>{const k=window.__dshRemoteKeymap;k.setConfig({...k.getConfig(),${c}});return 1})()`)

// 用例 1：默认「。」，识别结果写进草稿后补标点
await typeInto('这是语音识别的结果')
rec('① 插入前结尾没有标点', !/[。]$/.test((await draft()).trim()), JSON.stringify(await draft()))
rec('   判定需要补标点', (await ev('window.__dshRemoteKeymap.needsPunctNow()')) === true)
rec('   补标点成功', (await ev('window.__dshRemoteKeymap.appendPunctNow()')) === true)
const d1 = await draft(); rec('   草稿变成「…结果。」', /结果。$/.test(d1.trim()), JSON.stringify(d1))

// 用例 2：已有标点时不重复补
rec('② 结尾已有句号 → 不再补', (await ev('window.__dshRemoteKeymap.needsPunctNow()')) === false)
rec('   强插也不改动', (await ev('window.__dshRemoteKeymap.appendPunctNow()')) === false, JSON.stringify(await draft()))

// 用例 3：关掉补标点
await clearDraft(); await typeInto('换成不要标点')
await setCfg("autoPunct: ''")
rec('③ 关闭后判定为不需要', (await ev('window.__dshRemoteKeymap.needsPunctNow()')) === false)
rec('   关闭后强插不动草稿', (await ev('window.__dshRemoteKeymap.appendPunctNow()')) === false)

// 用例 4：换成问号
await setCfg("autoPunct: '？'")
await ev('window.__dshRemoteKeymap.appendPunctNow()')
const d4 = await draft(); rec('④ 选问号时补「？」', /不要标点？$/.test(d4.trim()), JSON.stringify(d4))

await clearDraft(); await setCfg("autoPunct: '。'")
console.log(out.join('\n'))
const pass = out.filter((l) => l.startsWith('✔')).length
console.log(`\n${pass}/${out.length} 通过`)
chrome.kill(); process.exit(pass === out.length ? 0 : 1)
