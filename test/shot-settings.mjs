/** 截「设置-通用」里的插件卡片，用来肉眼检查有没有冗余/太长的内容。 */
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync, writeFileSync } from 'node:fs'
import { markSessions, cleanupSessions } from './_sessions.mjs'

const PORT = 9346
const PROFILE = '/home/li/harness-test/dsh-remote-keymap/.chrome-shot'
const SESSION_MARK = markSessions()
rmSync(PROFILE, { recursive: true, force: true })
const chrome = spawn(
  'google-chrome',
  ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--window-size=900,2400',
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank'],
  { stdio: 'ignore' },
)
const token = execSync(
  `journalctl --user -u dsh-web --no-pager -o cat | grep -oE 'token=[A-Za-z0-9_-]+' | tail -1`,
  { encoding: 'utf8', shell: '/bin/bash' },
).trim().split('=')[1]
for (let i = 0; i < 60; i += 1) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break } catch {} await sleep(250) }
const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let seq = 0; const pending = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { resolve: res, reject: rej }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('timeout ' + method)) } }, 20000) })
const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) return { __err: r.exceptionDetails.text }; return r.result.value }

await send('Runtime.enable'); await send('Page.enable')
await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 2400, deviceScaleFactor: 1, mobile: false })
await send('Page.navigate', { url: `http://127.0.0.1:3000/?token=${token}` })
await sleep(6000)

// 打开设置 → 通用
await ev(`(() => { const b = [...document.querySelectorAll('button')].find((el) => /账号菜单/.test(el.getAttribute('aria-label') ?? '')); b?.click(); return 1 })()`)
await sleep(800)
await ev(`(() => { const it = [...document.querySelectorAll('button,[role="menuitem"],[role="button"],a')].find((el) => /^(设置|Settings)$/.test((el.textContent ?? '').trim())); it?.click(); return 1 })()`)
await sleep(1500)
await ev(`(() => { const it = [...document.querySelectorAll('button,[role="tab"],[role="menuitem"],a')].find((el) => /通用设置|^通用$|General/.test((el.textContent ?? '').trim())); it?.click(); return 1 })()`)
await sleep(1500)

// 把两个折叠区都展开，截图才看得全
await ev(`(() => { document.querySelectorAll('details').forEach((d) => { d.open = true }); return 1 })()`)
// 设置页是「定高滚动容器」，不解除的话超出视口的部分截出来是黑的
await ev(`(() => {
  const h3 = [...document.querySelectorAll('h3')].find((el) => el.textContent.includes('遥控器'))
  let el = h3
  while (el) { el.style.maxHeight = 'none'; el.style.height = 'auto'; el.style.overflow = 'visible'; el = el.parentElement }
  return 1
})()`)
await sleep(600)
// 只截我们的卡片
const box = await ev(`(() => {
  const h = [...document.querySelectorAll('h3')].find((el) => el.textContent.includes('遥控器'))
  if (!h) return null
  const sec = h.closest('section') ?? h.parentElement
  sec.scrollIntoView({ block: 'start' })
  const r = sec.getBoundingClientRect()
  return { x: Math.max(0, r.x), y: Math.max(0, r.y), w: r.width, h: r.height }
})()`)
console.log('卡片尺寸：', JSON.stringify(box))
await sleep(400)
const shot = await send('Page.captureScreenshot', {
  format: 'png',
  captureBeyondViewport: true,
  ...(box ? { clip: { x: box.x, y: box.y, width: box.w, height: Math.min(box.h, 4000), scale: 1 } } : {}),
})
writeFileSync('/home/li/harness-test/dsh-remote-keymap/test/settings-card.png', Buffer.from(shot.data, 'base64'))
console.log('已保存 test/settings-card.png')

// 顺便把卡片的文字结构打出来（看有几块、每块几行）
console.log('--- 卡片文本 ---')
console.log(await ev(`(() => {
  const h = [...document.querySelectorAll('h3')].find((el) => el.textContent.includes('遥控器'))
  const sec = h?.closest('section') ?? h?.parentElement
  return sec ? sec.innerText : '(找不到卡片)'
})()`))

ws.close(); chrome.kill('SIGKILL')
try { const gone = cleanupSessions(SESSION_MARK); if (gone.length) console.log('清理会话：', gone.length) } catch {}
