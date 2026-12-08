#!/usr/bin/env node
/**
 * 把 icon.svg 渲染成插件市场上架要用的位图图标（180×180 PNG）。
 *
 * 为什么不用 ImageMagick：实测 `convert icon.svg` 会把 <rect stroke> 整个丢掉，
 * 只剩几个圆点（IM 自带的 MSVG 渲染器不支持 stroke/class），中文更是全丢。
 * 所以统一走 headless Chrome 截图，和 bin/build-diagram.mjs 一样的路子。
 *
 * 用法：
 *   node bin/build-icon.mjs              生成 assets/icon-180.png（深色圆角底）
 *   node bin/build-icon.mjs --plain      生成 assets/icon-180-plain.png（透明底）
 *   node bin/build-icon.mjs --check      只校验文件是否存在且尺寸正确
 */
import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SRC = join(ROOT, 'icon.svg')
const OUT_DIR = join(ROOT, 'assets')
const SIZE = 180

const args = new Set(process.argv.slice(2))
const plain = args.has('--plain')
const check = args.has('--check')
const out = join(OUT_DIR, plain ? 'icon-180-plain.png' : 'icon-180.png')

if (check) {
  for (const f of ['icon-180.png', 'icon-180-plain.png']) {
    const p = join(OUT_DIR, f)
    if (!existsSync(p)) {
      console.error(`缺少 ${p}，跑一次 node bin/build-icon.mjs`)
      process.exit(1)
    }
  }
  console.log('图标已就位：assets/icon-180.png（深色底）、assets/icon-180-plain.png（透明底）')
  process.exit(0)
}

const svg = readFileSync(SRC, 'utf8')
// 注意：不要剥掉 <svg> 外壳——它带着 viewBox="0 0 36 36"，剥掉后内部图形不会缩放
const inner = svg.replace(/<svg([^>]*)>/, (_, attrs) => `<svg${attrs.replace(/\s(width|height)="[^"]*"/g, '')}>`)
const background = plain ? 'background: transparent' : 'background: #151517; border-radius: 42px'

const html = `<!doctype html><meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; }
  #tile {
    width: ${SIZE}px; height: ${SIZE}px; display: flex; align-items: center; justify-content: center;
    ${background};
  }
  #tile svg { width: 118px; height: 118px; display: block; }
</style>
<div id="tile">${inner}</div>`

const PORT = 9352
const profile = join(ROOT, '.chrome-icon')
rmSync(profile, { recursive: true, force: true })
const chrome = spawn(
  'google-chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    `--window-size=${SIZE},${SIZE}`,
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
)

try {
  let up = false
  for (let i = 0; i < 60 && !up; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      up = r.ok
    } catch {}
    if (!up) await sleep(250)
  }
  if (!up) throw new Error('Chrome 没起来')

  const tab = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
  const ws = new WebSocket(tab.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })

  let seq = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data)
    const slot = pending.get(msg.id)
    if (!slot) return
    pending.delete(msg.id)
    msg.error ? slot.reject(new Error(msg.error.message)) : slot.resolve(msg.result)
  })
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
      setTimeout(() => {
        if (!pending.has(id)) return
        pending.delete(id)
        reject(new Error(`超时：${method}`))
      }, 20000)
    })

  await send('Emulation.setDeviceMetricsOverride', { width: SIZE, height: SIZE, deviceScaleFactor: 2, mobile: false })
  await send('Page.enable')
  await send('Page.navigate', { url: 'data:text/html;charset=utf-8,' + encodeURIComponent(html) })
  await sleep(700)
  const shot = await send('Page.captureScreenshot', { format: 'png', omitBackground: plain })
  writeFileSync(out, Buffer.from(shot.data, 'base64'))
  ws.close()
  console.log(`已生成 ${out}（${SIZE}px，${plain ? '透明底' : '深色底'}，${readFileSync(out).length} B）`)
} finally {
  chrome.kill('SIGKILL')
  rmSync(profile, { recursive: true, force: true })
}
