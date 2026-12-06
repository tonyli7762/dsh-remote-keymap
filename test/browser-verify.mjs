/**
 * 浏览器端真实验证（不需要遥控器、不需要人手）。
 *
 * 用 headless Chrome + CDP 打开正在运行的 DSH 页面，检查：
 *   1. 插件是否真的被加载（window.__dshRemoteKeymap）；
 *   2. 两个槽位是否都挂上（composer.dock / settings.general.item）；
 *   3. 设置页里有没有出现「遥控器按键映射」这张卡片；
 *   4. 关键链路：往草稿里打字 → 派发 BrowserBack 键 → 草稿真的少一个字；
 *   5. 页面控制台有没有报错。
 *
 * 用法：node test/browser-verify.mjs [--keep]
 * 前置条件：dsh-web 在跑（127.0.0.1:3000），且插件已安装并重启过。
 */
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync } from 'node:fs'

const PORT = 9333
const PROFILE_DIR = '/home/li/harness-test/dsh-remote-keymap/.chrome-profile'
const BASE = process.env.DSH_BASE ?? 'http://127.0.0.1:3000'
const keep = process.argv.includes('--keep')

/** 从 journal 里取当前 token。 */
function readToken() {
  try {
    const line = execSync(
      `journalctl --user -u dsh-web --no-pager -o cat | grep -oE 'token=[A-Za-z0-9_-]+' | tail -1`,
      { encoding: 'utf8', shell: '/bin/bash' },
    ).trim()
    return line.split('=')[1] ?? ''
  } catch {
    return ''
  }
}

const results = []
function record(name, ok, extra = '') {
  results.push({ name, ok, extra })
  console.log(`${ok ? '✔' : '✘'} ${name}${extra ? `   [${extra}]` : ''}`)
}

// ---- 启动 Chrome ----
rmSync(PROFILE_DIR, { recursive: true, force: true })
const chrome = spawn(
  'google-chrome',
  [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1280,900',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE_DIR}`,
    'about:blank',
  ],
  { stdio: 'ignore', detached: false },
)

/** 等 CDP 端口起来。 */
async function waitForCdp() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      if (res.ok) return await res.json()
    } catch {
      /* 还没起来 */
    }
    await sleep(250)
  }
  throw new Error('Chrome 的 CDP 端口没起来')
}

let ws
let seq = 0
const pending = new Map()
const consoleErrors = []

function send(method, params = {}, sessionId) {
  const id = ++seq
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id)
        reject(new Error(`CDP 超时：${method}`))
      }
    }, 15000)
  })
}

async function main() {
  const version = await waitForCdp()
  record('Chrome 启动并暴露 CDP', Boolean(version.webSocketDebuggerUrl), version.Browser)

  // 新开一个标签页指向 DSH
  const token = readToken()
  const url = token ? `${BASE}/?token=${token}` : `${BASE}/`
  const created = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
  const target = await created.json()

  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)
      return
    }
    if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
      consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '))
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(`EXCEPTION ${msg.params.exceptionDetails?.text ?? ''}`)
    }
  })

  await send('Runtime.enable')
  await send('Page.enable')
  await send('Page.navigate', { url })
  await sleep(5000)

  /** 在页面里求值，返回 JSON 可序列化结果。 */
  async function evaluate(expression) {
    const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.text ?? 'evaluate 失败')
    return out.result.value
  }

  // 1. 页面起来了
  const title = await evaluate('document.title')
  record('页面加载成功', Boolean(title), title)

  // 2. 插件加载标记
  const marker = await evaluate('window.__dshRemoteKeymap ?? null')
  record('插件已加载（window.__dshRemoteKeymap 存在）', Boolean(marker), marker ? JSON.stringify(marker) : '未加载')
  record(
    '两个槽位都挂上了',
    Boolean(marker?.slots?.includes('conversation.composer.dock')) && Boolean(marker?.slots?.includes('settings.general.item')),
    marker?.slots?.join(',') ?? '',
  )
  record('挂载过程无异常', (marker?.errors?.length ?? 0) === 0, marker?.errors?.join('|') ?? '')

  // 3. 设置页有没有这张卡片：账号菜单 → 设置 → 通用设置
  const opened = await evaluate(`(() => {
    const byLabel = (re) => [...document.querySelectorAll('button,[role="button"],a,[role="menuitem"]')]
      .find((el) => re.test((el.getAttribute('aria-label') ?? '') + ' ' + (el.textContent ?? '').trim()))
    byLabel(/账号菜单|Account menu|账号/)?.click()
    return 'menu'
  })()`)
  await sleep(700)
  const openedSettings = await evaluate(`(() => {
    const hits = [...document.querySelectorAll('button,[role="button"],a,[role="menuitem"]')]
    const hit = hits.find((el) => /^(设置|Settings)$/.test((el.textContent ?? '').trim()))
    if (!hit) return 'no-settings'
    hit.click()
    return 'settings'
  })()`)
  await sleep(1200)
  const openedGeneral = await evaluate(`(() => {
    const hits = [...document.querySelectorAll('button,[role="button"],a,[role="tab"],[role="menuitem"]')]
    const hit = hits.find((el) => /通用设置|General/.test((el.textContent ?? '').trim()))
    if (!hit) return 'no-general'
    hit.click()
    return 'general'
  })()`)
  await sleep(1200)
  const hasCard = await evaluate(`/遥控器按键映射|Remote key mapping/.test(document.body.innerText)`)
  record('设置页出现「遥控器按键映射」卡片', hasCard === true, `${opened}→${openedSettings}→${openedGeneral}`)

  // 4. 关键链路：打字 → 派发 BrowserBack → 少一个字
  const chain = await evaluate(`(async () => {
    const editor = document.querySelector('[contenteditable="true"]')
    if (!editor) return { ok: false, why: 'no-composer' }
    editor.focus()
    // 用真实的输入事件写入文字
    const text = '遥控器测试文本'
    document.execCommand('insertText', false, text)
    await new Promise((r) => setTimeout(r, 300))
    const before = editor.innerText.trim()
    const ev = new KeyboardEvent('keydown', { key: 'BrowserBack', code: 'BrowserBack', keyCode: 166, bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'keyCode', { value: 166 })
    window.dispatchEvent(ev)
    await new Promise((r) => setTimeout(r, 400))
    const after = editor.innerText.trim()
    return { ok: before.length > after.length, before, after }
  })()`)
  record(
    '返回键删掉了一个字',
    Boolean(chain?.ok),
    chain?.ok ? `${chain.before} → ${chain.after}` : JSON.stringify(chain),
  )

  // 5. 控制台报错
  // 只看我自己插件名下的报错；别的插件（如 hide-thinking）的 warning 不算
  // 先剔除别的插件自己吐的 warning（它们的堆栈里会带整串 bundle URL，会误命中本插件名）
  const relevant = consoleErrors
    .filter((line) => !/^\[(hide-thinking|local-cues|dsh-[a-z-]+)\b/.test(line))
    .filter((line) => /remote-keymap|\[remote-keymap\]|React is not defined/i.test(line))
  record('控制台无与本插件相关的报错', relevant.length === 0, relevant.slice(0, 3).join(' | '))

  // 6. 学习模式：点「删除一个词」那行的「学习」，再按一个键，绑定应写进 localStorage
  const learn = await evaluate(`(async () => {
    const rows = [...document.querySelectorAll('tr,div,li')].filter((el) => (el.textContent ?? '').includes('删除一个词'))
    const row = rows[rows.length - 1]
    const btn = row ? [...row.querySelectorAll('button')].find((el) => (el.textContent ?? '').trim() === '学习') : null
    if (!btn) return { ok: false, why: 'no-learn-button', rows: rows.length }
    btn.click()
    await new Promise((r) => setTimeout(r, 400))
    const ev = new KeyboardEvent('keydown', { key: 'KeyW', code: 'KeyW', bubbles: true, cancelable: true })
    Object.defineProperty(ev, 'keyCode', { value: 87 })
    window.dispatchEvent(ev)
    await new Promise((r) => setTimeout(r, 400))
    const saved = JSON.parse(localStorage.getItem('dsh-remote-keymap.config.v1') ?? '{}')
    return { ok: saved?.bindings?.deleteWord?.keyCode === 87, saved: saved?.bindings?.deleteWord ?? null }
  })()`)
  record('学习模式能绑上新键', Boolean(learn?.ok), JSON.stringify(learn))

  // 7. 语音键真的点了语音按钮（默认「按一下开始/再按一下结束」）
  const voice = await evaluate(`(async () => {
    let hits = 0
    const onClick = (e) => {
      const el = e.target?.closest?.('button,[role="button"]')
      const label = el ? (el.getAttribute('aria-label') ?? '') + (el.textContent ?? '') : ''
      if (/开始录音|停止录音|听写|Dictate/.test(label)) hits += 1
    }
    document.addEventListener('click', onClick, true)
    const down = new KeyboardEvent('keydown', { key: 'BrowserHome', code: 'BrowserHome', bubbles: true, cancelable: true })
    Object.defineProperty(down, 'keyCode', { value: 172 })
    window.dispatchEvent(down)
    await new Promise((r) => setTimeout(r, 500))
    const up = new KeyboardEvent('keyup', { key: 'BrowserHome', code: 'BrowserHome', bubbles: true, cancelable: true })
    Object.defineProperty(up, 'keyCode', { value: 172 })
    window.dispatchEvent(up)
    await new Promise((r) => setTimeout(r, 300))
    document.removeEventListener('click', onClick, true)
    return { ok: hits >= 1, hits }
  })()`)
  record('语音键触发语音插件按钮', Boolean(voice?.ok), JSON.stringify(voice))

  // 截图留证
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  const { writeFileSync } = await import('node:fs')
  const shotPath = '/home/li/harness-test/dsh-remote-keymap/test/verify-screenshot.png'
  writeFileSync(shotPath, Buffer.from(shot.data, 'base64'))
  console.log(`\n截图：${shotPath}`)
}

try {
  await main()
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
  if (!keep) {
    chrome.kill('SIGTERM')
    await sleep(500)
    chrome.kill('SIGKILL')
  }
  process.exit(bad.length ? 1 : 0)
}
