/** 截「设置-通用」里的插件卡片，用来肉眼检查有没有冗余/太长的内容。
 *  用法：node test/shot-settings.mjs [light]  —— 传 light 时在文档脚本执行前把
 *  <html data-ds-theme-source> 改成 light，验证浅色外观下的配色（服务端配置仍是 dark）。 */
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync, writeFileSync } from 'node:fs'
import { markSessions, cleanupSessions } from './_sessions.mjs'

const LIGHT = process.argv.includes('light')
const PORT = LIGHT ? 9347 : 9346
const PROFILE = `/home/li/harness-test/dsh-remote-keymap/.chrome-shot${LIGHT ? '-light' : ''}`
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

// 浅色：DSH 的暗色 token 全靠 body[data-ds-dark-theme] 这个属性切换（见 body 上的内联 <style>），
// 去掉它就是真浅色，不用改服务端配置、也不用重启。
const goLight = async () => ev(`(() => { document.body.removeAttribute('data-ds-dark-theme'); document.documentElement.style.colorScheme = 'light'; return 1 })()`)
if (LIGHT) await goLight()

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
// 只截我们的卡片：设置页的滚动容器会把卡片顶部吃掉，所以克隆一份放到 body 顶部单独截，
// 这样从标题第一个像素到最后一个像素都在图里（克隆不带走事件，截图够用）。
const box = await ev(`(() => {
  const h = [...document.querySelectorAll('h3')].find((el) => el.textContent.includes('遥控器'))
  const sec = h?.closest('section') ?? h?.parentElement
  if (!sec) return null
  document.getElementById('__shot')?.remove()
  const wrap = document.createElement('div')
  wrap.id = '__shot'
  wrap.style.cssText = 'position:absolute;left:0;top:0;width:760px;padding:16px;background:var(--dsw-alias-bg-base);z-index:99999'
  wrap.appendChild(sec.cloneNode(true))
  document.body.appendChild(wrap)
  window.scrollTo(0, 0)
  const r = wrap.getBoundingClientRect()
  return { x: 0, y: 0, w: Math.ceil(r.width), h: Math.ceil(r.height) }
})()`)
console.log('卡片尺寸：', JSON.stringify(box))
if (LIGHT) await goLight()
await sleep(400)
const shot = await send('Page.captureScreenshot', {
  format: 'png',
  captureBeyondViewport: true,
  ...(box ? { clip: { x: box.x, y: box.y, width: box.w, height: Math.min(box.h, 4000), scale: 1 } } : {}),
})
const out = `/home/li/harness-test/dsh-remote-keymap/test/settings-card${LIGHT ? '-light' : ''}.png`
writeFileSync(out, Buffer.from(shot.data, 'base64'))
console.log('已保存', out)

// 头部特写：只要前 900px，方便看清三步徽标和琥珀色扫描框
if (box) {
  const headShot = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: box.w, height: Math.min(box.h, 900), scale: 1 },
  })
  const outHead = `/home/li/harness-test/dsh-remote-keymap/test/settings-card-head${LIGHT ? '-light' : ''}.png`
  writeFileSync(outHead, Buffer.from(headShot.data, 'base64'))
  console.log('已保存', outHead)
}

ws.close(); chrome.kill('SIGKILL')
try { const gone = cleanupSessions(SESSION_MARK); if (gone.length) console.log('清理会话：', gone.length) } catch {}
