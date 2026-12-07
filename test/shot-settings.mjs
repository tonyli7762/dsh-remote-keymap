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

// 再来一张「整卡」的截图：把视口撑到 2600 高，滚到卡片顶部后截视口，
// 这样三步徽标和琥珀色扫描框一定在最上面（clip 版会被滚动位置截掉头部）
await send('Emulation.setDeviceMetricsOverride', { width: 900, height: 2600, deviceScaleFactor: 1, mobile: false })
await ev(`(() => {
  const h = [...document.querySelectorAll('h3')].find((el) => el.textContent.includes('遥控器'))
  const sec = h?.closest('section')
  if (!sec) return 0
  const top = sec.getBoundingClientRect().top + window.scrollY - 6
  window.scrollTo(0, Math.max(0, top))
  return 1
})()`)
await sleep(500)
const topShot = await send('Page.captureScreenshot', { format: 'png' })
const outTop = `/home/li/harness-test/dsh-remote-keymap/test/settings-card-top${LIGHT ? '-light' : ''}.png`
writeFileSync(outTop, Buffer.from(topShot.data, 'base64'))
console.log('已保存', outTop)
console.log('主题确认：', await ev(`JSON.stringify({ds:document.documentElement.dataset.dsThemeSource, bgBase:getComputedStyle(document.documentElement).getPropertyValue('--dsw-alias-bg-base').trim(), bodyBg:getComputedStyle(document.body).backgroundColor})`))

// 顺便把卡片的文字结构打出来（看有几块、每块几行）
console.log('--- 卡片文本 ---')
console.log(await ev(`(() => {
  const h = [...document.querySelectorAll('h3')].find((el) => el.textContent.includes('遥控器'))
  const sec = h?.closest('section') ?? h?.parentElement
  return sec ? sec.innerText : '(找不到卡片)'
})()`))

ws.close(); chrome.kill('SIGKILL')
try { const gone = cleanupSessions(SESSION_MARK); if (gone.length) console.log('清理会话：', gone.length) } catch {}
