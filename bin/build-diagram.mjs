#!/usr/bin/env node
/**
 * 用「用户实拍/给的遥控器照片」生成带内置按键编号的示意图，并内联进 lib/client.js。
 *
 * 为什么要脚本生成而不是直接用 SVG：
 *  客户端插件只能加载单文件（window.__ModuleLoader__.load），运行时读不到外部图片，
 *  所以图必须以 data URI 的形式内嵌在 client.js 里。照片是唯一图源（docs/remote-photo.png），
 *  编号坐标写在本文件 KEYS 里 —— 换照片时只改坐标，不要手改生成的字符串。
 *
 * 用法：
 *   node bin/build-diagram.mjs            生成 docs/remote-keys.jpg 并写进 client.js
 *   node bin/build-diagram.mjs --check    只校验 client.js 里的图是否与重新生成的一致
 *   node bin/build-diagram.mjs --no-photo 不启动浏览器，只校验坐标范围（快速语法检查）
 */
import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PHOTO = join(ROOT, 'docs/remote-photo.png')
const OUT_JPG = join(ROOT, 'docs/remote-keys.jpg')
const CLIENT = join(ROOT, 'lib/client.js')
const BEGIN = '/* <remote-diagram> */'
const END = '/* </remote-diagram> */'

// 照片原始尺寸（改照片就改这里）
const SRC_W = 812
const SRC_H = 1796
// 裁掉顶部空白和右下角水印；保留遥控器本体
const CROP = { x: 0, y: 230, w: 812, h: 1430 }
// 输出宽度（越大越清晰、data URI 越大；640 在面板里显示 320，正好 2 倍图）
const OUT_W = 640

/** 编号位置 = 照片原始坐标系（不是裁剪后的），由网格图量得。 */
const KEYS = [
  // 方向环（D-pad 圆环没有实体箭头，编号贴在环的上下左右）
  { code: '103', x: 250, y: 322, name: '方向上' },
  { code: '108', x: 250, y: 642, name: '方向下' },
  { code: '105', x: 92, y: 482, name: '方向左' },
  { code: '106', x: 408, y: 482, name: '方向右' },
  { code: '353', x: 248, y: 466, name: 'OK' },
  // 正面四排
  { code: '158', x: 140, y: 766, name: '返回' },
  { code: '—', x: 357, y: 756, name: '语音（不发按键事件）', small: true },
  { code: '172', x: 137, y: 946, name: '主页' },
  { code: '113', x: 355, y: 936, name: '静音' },
  { code: '588', x: 133, y: 1126, name: 'YouTube' },
  { code: '589', x: 357, y: 1123, name: 'NETFLIX' },
  // 底部一排
  { code: '152', x: 130, y: 1300, name: '电源' },
  { code: '426', x: 355, y: 1300, name: '输入源' },
  // 右侧面：一根音量拨杆，上下两半分别是 + 和 −
  { code: '115', x: 738, y: 543, name: '侧面 音量+' },
  { code: '114', x: 738, y: 648, name: '侧面 音量−' },
]

/** 生成标注图的 HTML（照片 + 编号圆标）。导出是为了 --no-photo 也能做坐标自检。 */
export function buildHtml(photoDataUri) {
  const scale = OUT_W / CROP.w
  const badges = KEYS.map((k) => {
    const left = (k.x - CROP.x) * scale
    const top = (k.y - CROP.y) * scale
    const size = (k.small ? 46 : 52) * scale
    const font = (k.small ? 26 : 28) * scale
    return `<span class="badge" title="${k.name}" style="left:${left.toFixed(1)}px;top:${top.toFixed(1)}px;width:${size.toFixed(1)}px;height:${size.toFixed(1)}px;font-size:${font.toFixed(1)}px">${k.code}</span>`
  }).join('')
  const w = (CROP.w * scale).toFixed(1)
  const h = (CROP.h * scale).toFixed(1)
  return `<!doctype html><meta charset="utf-8">
<style>
  html,body{margin:0;background:#fff}
  #stage{position:relative;width:${w}px;height:${h}px;overflow:hidden;background:#f7f7f8}
  #stage img{position:absolute;left:${(-CROP.x * scale).toFixed(1)}px;top:${(-CROP.y * scale).toFixed(1)}px;width:${(SRC_W * scale).toFixed(1)}px}
  .badge{position:absolute;transform:translate(-50%,-50%);display:flex;align-items:center;justify-content:center;
         border-radius:999px;background:#1f6feb;color:#fff;font:700 20px/1 -apple-system,"Segoe UI",Roboto,sans-serif;
         box-shadow:0 0 0 3px #fff,0 2px 6px rgba(0,0,0,.35)}
</style>
<div id="stage"><img src="${photoDataUri}">${badges}</div>`
}

function fail(message) {
  console.error(message)
  process.exitCode = 1
}

/** 启动 headless Chrome，把 HTML 渲染成 JPEG（data URI 片段）。 */
async function renderJpeg(html, outPath) {
  const PORT = 9371
  const PROFILE = '/home/li/harness-test/dsh-remote-keymap/.chrome-diagram'
  rmSync(PROFILE, { recursive: true, force: true })
  const chrome = spawn('google-chrome', [
    '--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
    `--window-size=${OUT_W + 40},${Math.round((CROP.h / CROP.w) * OUT_W) + 40}`,
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, 'about:blank',
  ], { stdio: 'ignore' })
  try {
    for (let i = 0; i < 80; i += 1) {
      try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break } catch { /* 还没起来 */ }
      await sleep(250)
    }
    const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json()
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((r) => ws.addEventListener('open', r, { once: true }))
    let seq = 0
    const pending = new Map()
    ws.addEventListener('message', (e) => {
      const m = JSON.parse(e.data)
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id)
        pending.delete(m.id)
        m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result)
      }
    })
    const send = (method, params = {}) => new Promise((res, rej) => {
      const id = ++seq
      pending.set(id, { resolve: res, reject: rej })
      ws.send(JSON.stringify({ id, method, params }))
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error(`timeout ${method}`)) } }, 20000)
    })
    await send('Runtime.enable')
    await send('Page.enable')
    await send('Emulation.setDeviceMetricsOverride', { width: OUT_W, height: Math.round((CROP.h / CROP.w) * OUT_W), deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url: 'data:text/html;charset=utf-8,' + encodeURIComponent(html) })
    await sleep(900)
    const shot = await send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 88,
      clip: { x: 0, y: 0, width: OUT_W, height: Math.round((CROP.h / CROP.w) * OUT_W), scale: 1 },
    })
    const base64 = shot.data
    writeFileSync(outPath, Buffer.from(base64, 'base64'))
    ws.close()
    // 一定要带 data URI 前缀：少了它 <img src> 拿到的是裸 base64，浏览器当相对路径处理 → 图裂
    return 'data:image/jpeg;base64,' + base64
  } finally {
    chrome.kill('SIGKILL')
  }
}

/** 把 data URI 写进 client.js 的两个标记之间；<remote-diagram> 之前的内容不动。 */
function inline(dataUri) {
  const source = readFileSync(CLIENT, 'utf8')
  const begin = source.indexOf(BEGIN)
  const end = source.indexOf(END)
  if (begin < 0 || end < 0) throw new Error(`lib/client.js 里找不到 ${BEGIN} / ${END} 标记`)
  const line = `${BEGIN}\n  const REMOTE_IMG = ${JSON.stringify(dataUri)}\n  ${END}`
  const next = source.slice(0, begin) + line + source.slice(end + END.length)
  writeFileSync(CLIENT, next)
  return { before: source.length, after: next.length }
}

const args = new Set(process.argv.slice(2))

if (args.has('--no-photo')) {
  const outside = KEYS.filter((k) => k.x < CROP.x || k.x > CROP.x + CROP.w || k.y < CROP.y || k.y > CROP.y + CROP.h)
  if (outside.length) fail(`有 ${outside.length} 个编号落在裁剪区外：${outside.map((k) => k.name).join('、')}`)
  else console.log(`坐标自检通过（${KEYS.length} 个编号都在 ${CROP.w}×${CROP.h} 裁剪区内）`)
  process.exit(process.exitCode ?? 0)
}

if (!existsSync(PHOTO)) {
  fail(`缺少图源 ${PHOTO}（用户给的正面+侧面照片）`)
  process.exit(1)
}

const photoDataUri = 'data:image/png;base64,' + readFileSync(PHOTO).toString('base64')
const html = buildHtml(photoDataUri)

if (args.has('--check')) {
  const current = readFileSync(CLIENT, 'utf8')
  const begin = current.indexOf(BEGIN)
  const end = current.indexOf(END)
  if (begin < 0 || end < 0) { fail('client.js 里没有图（标记缺失）'); process.exit(1) }
  const embedded = current
    .slice(begin, end)
    .split('\n')
    .find((line) => line.includes('const REMOTE_IMG ='))
    ?.replace(/^\s*const REMOTE_IMG = /, '')
    .replace(/;$/, '')
  if (!embedded) { fail('client.js 里没有 REMOTE_IMG'); process.exit(1) }
  if (!JSON.parse(embedded).startsWith('data:image/')) { fail('REMOTE_IMG 少了 data:image 前缀，<img> 会裂'); process.exit(1) }
  const dataUri = JSON.parse(embedded)
  const fresh = await renderJpeg(html, '/tmp/remote-keys-check.jpg')
  if (fresh === dataUri) {
    console.log(`已同步（${Math.round(dataUri.length / 1024)} KB data URI）`)
  } else {
    fail('图与 client.js 里的不一致，跑一次 node bin/build-diagram.mjs 重新生成')
  }
  process.exit(process.exitCode ?? 0)
}

const dataUri = await renderJpeg(html, OUT_JPG)
const sizes = inline(dataUri)
console.log(`已生成 ${OUT_JPG}（${OUT_W}px 宽，JPEG ${Math.round((dataUri.length * 0.75) / 1024)} KB）`)
console.log(`已内联进 client.js：${sizes.before} → ${sizes.after} B（+${sizes.after - sizes.before}）`)
