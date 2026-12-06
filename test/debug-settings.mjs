/** 临时诊断 4：打开设置，看我们的卡片在不在、在哪个分区。 */
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync } from 'node:fs'
const PORT = 9337
const PROFILE = '/home/li/harness-test/dsh-remote-keymap/.chrome-debug4'
rmSync(PROFILE, { recursive: true, force: true })
const chrome = spawn('google-chrome', ['--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${PORT}`,`--user-data-dir=${PROFILE}`,'about:blank'], { stdio: 'ignore' })
const token = execSync(`journalctl --user -u dsh-web --no-pager -o cat | grep -oE 'token=[A-Za-z0-9_-]+' | tail -1`, { encoding: 'utf8', shell: '/bin/bash' }).trim().split('=')[1]
for (let i = 0; i < 60; i += 1) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break } catch {} await sleep(250) }
const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let seq = 0; const pending = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('timeout ' + method)) } }, 15000) })
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return { __err: r.exceptionDetails.text }; return r.result.value }
await send('Runtime.enable'); await send('Page.enable')
await send('Page.navigate', { url: `http://127.0.0.1:3000/?token=${token}` })
await sleep(5500)

// 点「账号菜单」，dump 出来的菜单项
console.log('1) 账号菜单:', await ev(`(() => { const b = [...document.querySelectorAll('button')].find((el) => /账号菜单/.test(el.getAttribute('aria-label') ?? '')); if (!b) return 'no-btn'; b.click(); return 'clicked' })()`))
await sleep(800)
console.log('   menu 文本:', JSON.stringify((await ev('document.body.innerText')).slice(0, 300)))
const clicked = await ev(`(() => { const items = [...document.querySelectorAll('button,[role="menuitem"],[role="button"]')]; const hit = items.find((el) => /^(设置|Settings)$/.test((el.textContent ?? '').trim()) || /设置/.test(el.getAttribute('aria-label') ?? '')); if (!hit) return 'no-settings-entry'; hit.click(); return 'clicked' })()`)
console.log('2) 设置入口:', clicked)
await sleep(1500)
const text = await ev('document.body.innerText')
const clickedGeneral = await ev(`(() => { const items = [...document.querySelectorAll('button,[role="tab"],[role="menuitem"],a')]; const hit = items.find((el) => /通用设置/.test((el.textContent ?? '').trim())); if (!hit) return 'no-general'; hit.click(); return 'clicked' })()`)
await sleep(1500)
const general = await ev('document.body.innerText')
console.log('2b) 通用设置:', clickedGeneral)
console.log('3) 通用设置文本尾部:', JSON.stringify((general ?? '').slice(-600)))
console.log('4) 含「遥控器」:', /遥控器/.test(text ?? ''))
console.log('5) 含「按键映射」:', /按键映射/.test(text ?? ''))
ws.close(); chrome.kill('SIGKILL')
