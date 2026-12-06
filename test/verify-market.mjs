#!/usr/bin/env node
/**
 * 上架前的外观验证：插件市场里那一行有没有标题/描述/图标，图标能不能解码。
 *
 * 走 headless Chrome 的 CDP，不依赖人手；产物是两张截图 + 一段断言输出。
 *
 * 用法：node test/verify-market.mjs
 */
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync, writeFileSync, readFileSync } from 'node:fs'

const PORT = 9341
const PROFILE = '/home/li/harness-test/dsh-remote-keymap/.chrome-market'
const ROOT = '/home/li/harness-test/dsh-remote-keymap/test'
const results = []
const record = (name, ok, detail = '') => {
  results.push({ name, ok })
  console.log(`${ok ? '✔' : '✘'} ${name}${detail ? `   [${detail}]` : ''}`)
}

rmSync(PROFILE, { recursive: true, force: true })
const chrome = spawn(
  'google-chrome',
  ['--headless=new', '--disable-gpu', '--no-first-run', `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank'],
  { stdio: 'ignore' },
)
const token = execSync(
  `journalctl --user -u dsh-web --no-pager -o cat | grep -oE 'token=[A-Za-z0-9_-]+' | tail -1`,
  { encoding: 'utf8', shell: '/bin/bash' },
)
  .trim()
  .split('=')[1]

for (let i = 0; i < 60; i += 1) {
  try {
    const probe = await fetch(`http://127.0.0.1:${PORT}/json/version`)
    if (probe.ok) break
  } catch {
    /* 还没起来 */
  }
  await sleep(250)
}

const target = await (
  await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })
).json()
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }))
let seq = 0
const pending = new Map()
ws.addEventListener('message', (event) => {
  const message = JSON.parse(event.data)
  if (message.id && pending.has(message.id)) {
    const entry = pending.get(message.id)
    pending.delete(message.id)
    message.error ? entry.reject(new Error(message.error.message)) : entry.resolve(message.result)
  }
})
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++seq
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id)
        reject(new Error(`timeout ${method}`))
      }
    }, 20000)
  })
const evaluate = async (expression) => {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text)
  return result.result.value
}

try {
  await send('Runtime.enable')
  await send('Page.enable')

  // 1. 图标本身能解码，且尺寸合规（在空白页里解码，别被后续导航打断）
  const svg = readFileSync('/home/li/harness-test/dsh-remote-keymap/icon.svg')
  record('图标体积在 256 KiB 内', svg.byteLength < 256 * 1024, `${svg.byteLength} B`)
  const iconSize = await evaluate(`new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
    img.onerror = () => resolve(null)
    img.src = 'data:image/svg+xml;base64,${svg.toString('base64')}'
  })`)
  record('图标能被浏览器解码', Boolean(iconSize?.w), JSON.stringify(iconSize))

  // 2. 打开插件管理页，找我们这一行
  await send('Page.navigate', { url: `http://127.0.0.1:3000/?token=${token}` })
  await sleep(6000)
  const opened = await evaluate(`(() => {
    const btn = [...document.querySelectorAll('button,[role="button"]')]
      .find((el) => /^插件$|^Plugins?$/.test((el.getAttribute('aria-label') ?? el.textContent ?? '').trim()))
    if (!btn) return 'no-button'
    btn.click()
    return 'clicked'
  })()`)
  await sleep(2000)
  const row = await evaluate(`(() => {
    const all = [...document.querySelectorAll('div,li,tr,article')]
    const hit = all.reverse().find((el) => (el.textContent ?? '').includes('遥控器按键映射') && (el.textContent ?? '').includes('映射'))
    if (!hit) return null
    const img = hit.querySelector('img')
    return {
      text: (hit.textContent ?? '').replace(/\\s+/g, ' ').slice(0, 160),
      img: img ? img.currentSrc || img.src : null,
      decoded: img ? img.naturalWidth > 0 : null,
    }
  })()`)
  // 先点插件页的「刷新」，让宿主重新读一遍清单
  await evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((el) => (el.textContent ?? '').trim() === '刷新'); b?.click(); return Boolean(b) })()`)
  await sleep(2500)

  // 列表可能很长：滚到底再看
  for (let i = 0; i < 8; i += 1) {
    await evaluate(`(() => { const sc = [...document.querySelectorAll('*')].find((el) => el.scrollHeight > el.clientHeight + 200 && el.clientHeight > 300); if (sc) sc.scrollTop += sc.clientHeight * 0.9; window.scrollBy(0, 900); return true })()`)
    await sleep(300)
  }
  const fullText = await evaluate('document.body.innerText')
  console.log('页面含「遥控器」:', /遥控器/.test(fullText ?? ''), '| 文本长度', (fullText ?? '').length)
  console.log('片段：', JSON.stringify((fullText ?? '').slice(-400)))
  record('插件管理页出现本插件行', Boolean(row), `${opened} ${row ? row.text.slice(0, 60) : ''}`)
  record('该行显示了自己的图标', Boolean(row?.img && row.decoded !== false), row?.img ? row.img.slice(-60) : 'no-img')

  const shot = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(`${ROOT}/market-screenshot.png`, Buffer.from(shot.data, 'base64'))
  console.log(`\n截图：${ROOT}/market-screenshot.png`)
} catch (error) {
  record('验证脚本自身跑通', false, String(error && error.message))
} finally {
  const bad = results.filter((r) => !r.ok)
  console.log(`\n${results.length - bad.length}/${results.length} 通过`)
  try {
    ws?.close()
  } catch {
    /* ignore */
  }
  chrome.kill('SIGTERM')
  await sleep(400)
  chrome.kill('SIGKILL')
  process.exit(bad.length ? 1 : 0)
}
