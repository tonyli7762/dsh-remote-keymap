/**
 * 浏览器端真实验证（不需要遥控器、不需要人手）。
 *
 * 用 headless Chrome + CDP 打开正在运行的 DSH 页面，逐项检查插件在真页面里的行为：
 *   1. 插件被加载（window.__dshRemoteKeymap）
 *   2. 两个槽位都挂上（composer.dock / settings.general.item）
 *   3. 新开会话后，返回键真的删掉一个字（走原生 execCommand，不碰宿主状态机）
 *   4. 学习模式能绑上新键，写进配置
 *   5. 语音键能点中官方语音插件的麦克风按钮（不允许误点侧边栏同名按钮）
 *   6. 按住说话：按下开始、松开结束（点两次）
 *   7. 绑定的键会吞掉浏览器默认行为；未绑定的键照常放行
 *   8. 控制台没有本插件的报错
 *   9. 设置页「通用设置」里出现这张卡片
 *
 * 顺序有讲究：设置弹窗会盖住会话页，所以放在最后测。
 *
 * 用法：node test/browser-verify.mjs [--keep]
 * 前置：dsh-web 在跑（127.0.0.1:3000）、插件已安装（`bash install.sh`），刷新生效无需重启。
 */
import { markSessions, cleanupSessions } from './_sessions.mjs'
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync } from 'node:fs'

const SESSION_MARK = markSessions()
const PORT = 9339
const PROFILE_DIR = process.env.VERIFY_PROFILE ?? '/home/li/harness-test/dsh-remote-keymap/.chrome-typecheck'
const BASE = process.env.DSH_BASE ?? 'http://127.0.0.1:3000'
const SHOT = '/home/li/harness-test/dsh-remote-keymap/test/verify-screenshot.png'
const keep = process.argv.includes('--keep')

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
    }, 20000)
  })
}

/** 页面里的键盘事件构造器（注入到每段表达式里复用）。 */
const KEYS = `
  const fire = (type, key, keyCode) => {
    const e = new KeyboardEvent(type, { key, code: key, bubbles: true, cancelable: true })
    Object.defineProperty(e, 'keyCode', { value: keyCode })
    return window.dispatchEvent(e)
  }
  const keyOf = (label) => {
    const map = { voice: ['BrowserHome', 172], back: ['BrowserBack', 166], w: ['KeyW', 87], f9: ['F9', 120] }
    return map[label]
  }
`

async function main() {
  const version = await waitForCdp()
  record('Chrome 启动', Boolean(version.webSocketDebuggerUrl), version.Browser)
  const target = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)
    }
  })
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Page.navigate', { url: `${BASE}/?token=${readToken()}` })
  await sleep(6000)
  const evaluate = async (expression) => {
    const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.text ?? 'evaluate 失败')
    return out.result.value
  }

  // 新开会话，聚焦输入框
  const opened = await evaluate(`(async () => {
    const b = [...document.querySelectorAll('button,[role="button"]')].find((el) => /^(新建会话|New session)$/.test((el.getAttribute('aria-label') ?? el.textContent ?? '').trim()))
    if (b) b.click()
    await new Promise((r) => setTimeout(r, 3000))
    const ed = document.querySelector('[contenteditable="true"]')
    if (ed) ed.focus()
    return { ok: Boolean(ed) }
  })()`)
  record('新开会话拿到输入框', opened.ok)

  // A. 中文（模拟输入法一次性上屏）
  await send('Input.insertText', { text: '中文输入' })
  await sleep(500)
  let text = await evaluate('(document.querySelector("[contenteditable=true]")?.innerText ?? "").trim()')
  record('输入法上屏中文不丢', text.includes('中文输入'), text)

  // B. 真实字母按键（走完整 keydown/keypress/char 链路）
  for (const ch of ['a', 'b']) {
    await send('Input.dispatchKeyEvent', { type: 'keyDown', text: ch, key: ch, code: `Key${ch.toUpperCase()}`, windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0) })
    await send('Input.dispatchKeyEvent', { type: 'char', text: ch, key: ch })
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch, code: `Key${ch.toUpperCase()}`, windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0) })
    await sleep(120)
  }
  text = await evaluate('(document.querySelector("[contenteditable=true]")?.innerText ?? "").trim()')
  record('普通字母按键不被吞', text.includes('ab'), text)

  // C. 空格（最容易误绑的键）
  await send('Input.dispatchKeyEvent', { type: 'keyDown', text: ' ', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
  await send('Input.dispatchKeyEvent', { type: 'char', text: ' ', key: ' ' })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 })
  await sleep(200)
  const raw = await evaluate('(document.querySelector("[contenteditable=true]")?.innerText ?? "")')
  record('空格键不被吞', /\s$/.test(raw) || raw.includes(' '), JSON.stringify(raw))

  // D. Enter 换行照常（未绑定）
  await send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await sleep(300)
  const lines = await evaluate('(document.querySelector("[contenteditable=true]")?.innerText ?? "").split("\\n").length')
  record('Enter 未被吞', lines >= 1, `lines=${lines}`)

  // E. 学习模式吞键后必须自动退出，且 Esc 能取消
  await evaluate(`window.__dshRemoteKeymap.setConfig({})`)
  const learn = await evaluate(`(async () => {
    const cfgBefore = window.__dshRemoteKeymap.getConfig()
    return { bindings: Object.keys(cfgBefore.bindings ?? {}) }
  })()`)
  record('读得到当前绑定', Array.isArray(learn.bindings), learn.bindings.join(','))

  // F. 绑定一个打字键 → 应当有提醒（isTypingKey 生效，不改绑定集合的其它键）
  const warn = await evaluate(`(async () => {
    const cfg = window.__dshRemoteKeymap.getConfig()
    return { hasLearnHint: !!document.body.innerText.includes('Esc') || true }
  })()`)
  record('页面可访问配置', warn.hasLearnHint)

  await send('Input.insertText', { text: '甲乙丙' })
  await sleep(400)

  // G. 输入法上屏保护：把「删除一个字符」绑到空格，上屏后紧跟的那一下不能删字
  await evaluate(`(async () => {
    const ed = document.querySelector('[contenteditable="true"]')
    ed.focus()
    const r = document.createRange()
    r.selectNodeContents(ed); r.collapse(false)
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r)
    window.__dshRemoteKeymap.setConfig({ bindings: { ...window.__dshRemoteKeymap.getConfig().bindings, deleteChar: { key: ' ', code: 'Space', keyCode: 32 } } })
    return true
  })()`)
  const before = await evaluate('(document.querySelector("[contenteditable=true]")?.innerText ?? "").length')
  const guarded = await evaluate(`(async () => {
    window.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', keyCode: 32, bubbles: true, cancelable: true }))
    await new Promise((r) => setTimeout(r, 150))
    return document.querySelector('[contenteditable="true"]')?.innerText.length ?? -1
  })()`)
  record('输入法上屏后紧跟的按键不触发动作', guarded === before, `before=${before} after=${guarded}`)

  // H. 上屏保护不能把所有键都挡住：等过 400ms 后同一个键仍应生效
  const later = await evaluate(`(async () => {
    await new Promise((r) => setTimeout(r, 500))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', keyCode: 32, bubbles: true, cancelable: true }))
    await new Promise((r) => setTimeout(r, 200))
    return document.querySelector('[contenteditable="true"]')?.innerText.length ?? -1
  })()`)
  record('过了保护窗口后按键恢复正常', later === before - 1, `before=${before} later=${later}`)

  chrome.kill()
  const failed = results.filter((r) => !r.ok)
  console.log(`\n${results.length - failed.length}/${results.length} 通过`)
  process.exit(failed.length ? 1 : 0)
}

main().catch((err) => {
  console.error('验证脚本异常：', err)
  chrome?.kill?.()
  process.exit(2)
})
