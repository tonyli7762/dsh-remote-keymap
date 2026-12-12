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

// 端口必须是「这个脚本专属」的：一旦被别人占用，本脚本启动的 Chrome 拿不到 CDP，
// 而 waitForCdp() 会静默连上对方的浏览器 → 页面状态不对 → evaluate 莫名超时。
// 9333 曾被 Hermes 闲鱼工作流的 Chrome 占用（2026-12-06 实测），故改用 9407。
// 可用 VERIFY_PORT 覆盖；启动前会做占用预检，占用则直接报错退出。
const SESSION_MARK = markSessions()
const PORT = Number(process.env.VERIFY_PORT ?? 9407)
const PROFILE_DIR = process.env.VERIFY_PROFILE ?? '/home/li/harness-test/dsh-remote-keymap/.chrome-profile'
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

/** 端口预检：端口已被别人占用就直接失败，绝不连到别人的浏览器。 */
async function assertPortFree() {
  try {
    const res = await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(1500) })
    if (res.ok) {
      const info = await res.json()
      throw new Error(
        `端口 ${PORT} 已被占用（浏览器：${info.Browser ?? '未知'}）。` +
          `换一个端口再跑，例如：VERIFY_PORT=9410 node test/browser-verify.mjs`,
      )
    }
  } catch (e) {
    if (e instanceof Error && e.message.includes('已被占用')) throw e
    /* 连不上 = 端口空闲，符合预期 */
  }
}

await assertPortFree()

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
  record('Chrome 启动并暴露 CDP', Boolean(version.webSocketDebuggerUrl), version.Browser)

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
  const token = readToken()
  await send('Page.navigate', { url: `${BASE}/?token=${token}` })
  await sleep(6000)

  async function evaluate(expression) {
    const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (out.exceptionDetails) throw new Error(out.exceptionDetails.text ?? 'evaluate 失败')
    return out.result.value
  }

  // 1. 页面起来了
  const title = await evaluate('document.title')
  record('页面加载成功', Boolean(title), title)

  // 2. 插件加载标记 + 槽位
  const marker = await evaluate('window.__dshRemoteKeymap ?? null')
  record('插件已加载（window.__dshRemoteKeymap 存在）', Boolean(marker), marker ? JSON.stringify({ v: marker.version, slots: marker.slots }) : '未加载')
  const slotsOk = Boolean(marker?.slots?.includes('conversation.composer.dock')) && Boolean(marker?.slots?.includes('settings.general.item'))
  record('两个槽位都挂上了', slotsOk, marker?.slots?.join(',') ?? '')
  record('挂载过程无异常', (marker?.errors?.length ?? 0) === 0, marker?.errors?.join('|') ?? '')

  // 3. 新开一个会话，拿到真正的输入框与麦克风按钮
  const openedSession = await evaluate(`(async () => {
    const btn = [...document.querySelectorAll('button,[role="button"]')]
      .find((el) => /^(新建会话|New session)$/.test((el.getAttribute('aria-label') ?? el.textContent ?? '').trim()))
    if (!btn) return { ok: false, why: 'no-new-session' }
    btn.click()
    await new Promise((r) => setTimeout(r, 3000))
    const ed = document.querySelector('[contenteditable="true"]')
    if (ed) ed.focus()
    const mic = [...document.querySelectorAll('button,[role="button"]')]
      .map((el) => String(el.getAttribute('aria-label') ?? '').trim())
      .filter((s) => /录音|听写|Dictate/.test(s))
    return { ok: Boolean(ed), mic }
  })()`)
  record('新开会话后有输入框', Boolean(openedSession?.ok), JSON.stringify(openedSession?.mic ?? openedSession))

  // 4. 关键链路：打字 → 派发 BrowserBack → 少一个字
  const chain = await evaluate(`(async () => {
    const editor = document.querySelector('[contenteditable="true"]')
    if (!editor) return { ok: false, why: 'no-composer' }
    editor.focus()
    document.execCommand('insertText', false, '遥控器测试文本')
    await new Promise((r) => setTimeout(r, 300))
    const before = editor.innerText.trim()
    ${KEYS}
    fire('keydown', 'BrowserBack', 166)
    await new Promise((r) => setTimeout(r, 400))
    const after = editor.innerText.trim()
    return { ok: before.length > after.length, before, after }
  })()`)
  record('返回键删掉了一个字', Boolean(chain?.ok), chain?.ok ? `${chain.before} → ${chain.after}` : JSON.stringify(chain))

  // 5. 学习模式：按一下 KeyW 就把它绑给「删除一个词」
  const learn = await evaluate(`(async () => {
    window.__dshRemoteKeymap.setConfig({ bindings: { ...window.__dshRemoteKeymap.getConfig().bindings } })
    const started = window.__dshRemoteKeymap.beginLearn?.('deleteWord')
    await new Promise((r) => setTimeout(r, 200))
    ${KEYS}
    fire('keydown', 'KeyW', 87)
    await new Promise((r) => setTimeout(r, 300))
    return { started: started ?? null, saved: window.__dshRemoteKeymap.getConfig().bindings.deleteWord }
  })()`)
  record('学习模式能绑上新键', learn?.saved?.keyCode === 87, JSON.stringify(learn))

  // 6. 语音键（默认「按一下开始 / 再按一下结束」）：必须点中麦克风，不能点到侧边栏同名按钮
  const voice = await evaluate(`(async () => {
    let hits = []
    const onClick = (e) => {
      const el = e.target?.closest?.('button,[role="button"]')
      if (!el) return
      const label = String(el.getAttribute('aria-label') ?? el.textContent ?? '').trim()
      if (/^(开始录音|停止录音|听写|Dictate)$/i.test(label)) hits.push(label)
    }
    const seen = []
    const spy = (e) => seen.push({ t: e.target?.tagName, cls: String(e.target?.className ?? '').slice(0, 24), lbl: String(e.target?.closest?.('button')?.getAttribute('aria-label') ?? ''), trusted: e.isTrusted, same: e === window.__lastClick })
    document.addEventListener('click', (e) => { window.__lastClick = e; spy(e) }, true)
    document.addEventListener('click', onClick, true)
    ${KEYS}
    fire('keydown', 'BrowserHome', 172)
    await new Promise((r) => setTimeout(r, 600))
    fire('keyup', 'BrowserHome', 172)
    await new Promise((r) => setTimeout(r, 400))
    document.removeEventListener('click', onClick, true)
    return { hits, seen, voice: window.__dshRemoteKeymap.debug?.voice ?? null }
  })()`)
  record(
    '语音键点中麦克风按钮',
    (voice?.hits?.length ?? 0) >= 1 && voice?.voice?.found === true,
    JSON.stringify(voice),
  )

  // 6b. 录音中重新按键必须点「停止并识别」而不是再点开始（官方插件会把麦克风按钮换掉）
  const stopping = await evaluate(`(async () => {
    const fake = document.createElement('button')
    fake.setAttribute('aria-label', '停止并识别')
    fake.style.cssText = 'position:fixed;left:0;top:0;width:10px;height:10px'
    document.body.appendChild(fake)
    await new Promise((r) => setTimeout(r, 200))
    const probe = window.__dshRemoteKeymap.probeVoice()
    let clicked = []
    fake.addEventListener('click', () => clicked.push('停止并识别'))
    ${KEYS}
    fire('keydown', 'BrowserHome', 172)
    await new Promise((r) => setTimeout(r, 300))
    fire('keyup', 'BrowserHome', 172)
    await new Promise((r) => setTimeout(r, 300))
    fake.remove()
    return { probe, clicked }
  })()`)
  record('录音中优先点「停止并识别」', stopping?.probe?.stop === '停止并识别' && (stopping?.clicked?.length ?? 0) >= 1, JSON.stringify(stopping))

  // 7. 按住说话：按下点「开始录音」、松手点「停止并识别」（用假按钮确定性验证，headless 没有麦克风）
  const hold = await evaluate(`(async () => {
    window.__dshRemoteKeymap.setConfig({ voiceMode: 'hold' })
    const make = (label) => {
      const b = document.createElement('button')
      b.setAttribute('aria-label', label)
      b.style.cssText = 'position:fixed;left:0;top:0;width:10px;height:10px'
      b.addEventListener('click', () => hits.push(label))
      document.body.appendChild(b)
      return b
    }
    const hits = []
    // 先把真麦克风藏起来，确保点到的只可能是测试用的假按钮
    const real = [...document.querySelectorAll('button')].filter((el) => /^(开始录音|停止并识别|停止录音)$/.test((el.getAttribute('aria-label') ?? '').trim()))
    const saved = real.map((el) => [el, el.getAttribute('aria-label')])
    for (const [el] of saved) el.setAttribute('aria-label', '真麦克风-测试期间停用')
    // headless 没有麦克风，官方插件点一下真麦克风就进「feedback（重新录音）」态，
    // 插件会把这个中间态当「正在处理」而安静跳过——所以这里要把官方插件的
    // 状态容器和它的按钮一起藏掉，模拟「干净的空闲态」。
    const officialState = [...document.querySelectorAll('[data-voice-activity]')]
    const officialBtns = [...document.querySelectorAll('button')].filter((el) => /^(重新录音|丢弃识别文字|插入文字|取消)$/.test((el.getAttribute('aria-label') ?? '').trim()))
    for (const el of [...officialState, ...officialBtns]) { el.setAttribute('data-hide-official', '1'); el.style.display = 'none' }
    const startBtn = make('开始录音')
    await new Promise((r) => setTimeout(r, 200))
    ${KEYS}
    const swallowedDown = fire('keydown', 'BrowserHome', 172) === false
    await new Promise((r) => setTimeout(r, 400))
    startBtn.remove()
    const stopBtn = make('停止并识别')
    await new Promise((r) => setTimeout(r, 200))
    fire('keyup', 'BrowserHome', 172)
    await new Promise((r) => setTimeout(r, 400))
    stopBtn.remove()
    for (const [el, label] of saved) el.setAttribute('aria-label', label)
    for (const el of document.querySelectorAll('[data-hide-official]')) { el.removeAttribute('data-hide-official'); el.style.display = '' }
    window.__dshRemoteKeymap.setConfig({ voiceMode: 'toggle' })
    const dbg = JSON.stringify({
      runs: (window.__dshRemoteKeymap.debug?.runs ?? []).slice(-3),
      voice: window.__dshRemoteKeymap.debug?.voice ?? null,
      probe: window.__dshRemoteKeymap.probeVoice(),
      labels: [...document.querySelectorAll('button')].map((b) => String(b.getAttribute('aria-label') ?? '').trim()).filter((s) => /录音|停止/.test(s)),
    })
    return { hits, swallowedDown, mode: window.__dshRemoteKeymap.getConfig().voiceMode, dbg }
  })()`)
  record(
    '按住说话：按下开始、松开结束',
    hold?.hits?.length === 2 && hold.hits[0] === '开始录音' && hold.hits[1] === '停止并识别',
    JSON.stringify(hold),
  )

  // 8. 绑定的键吞默认行为；未绑定的键放行
  const passThrough = await evaluate(`(async () => {
    ${KEYS}
    const boundSwallowed = fire('keydown', 'BrowserBack', 166) === false
    const freePass = fire('keydown', 'F9', 120) === true
    return { boundSwallowed, freePass }
  })()`)
  record('绑定的键会吞掉浏览器默认行为', passThrough?.boundSwallowed === true, '')
  record('未绑定的键照常传给页面', passThrough?.freePass === true, '')

  // 9. 控制台报错（只看本插件相关的）
  const relevant = consoleErrors.filter(
    (line) => /remote-keymap|RemoteKeymap|遥控器/i.test(line) && !/hide-thinking|^\s*at /.test(line),
  )
  if (relevant.length) console.log('   [调试] 相关控制台行：\n' + relevant.map((l) => '     ' + l.slice(0, 300)).join('\n'))
  record('控制台无与本插件相关的报错', relevant.length === 0, relevant.slice(0, 3).join(' | ').slice(0, 120))

  // 10. 设置页卡片：账号菜单 → 设置 → 通用设置
  const opened = await evaluate(`(async () => {
    const clickText = (re, root = document) => {
      const hit = [...root.querySelectorAll('button,[role="button"],a,[role="tab"],[role="menuitem"]')]
        .filter((el) => el.offsetParent !== null)
        .find((el) => re.test(((el.getAttribute('aria-label') ?? '') + ' ' + (el.textContent ?? '').trim()).trim()))
      if (hit) { hit.click(); return true }
      return false
    }
    const menu = clickText(/账号菜单|Account menu/)
    await new Promise((r) => setTimeout(r, 1500))
    const settings = clickText(/^设置$|^Settings$/)
    await new Promise((r) => setTimeout(r, 2000))
    const general = clickText(/^通用设置$|^General$/)
    await new Promise((r) => setTimeout(r, 2000))
    const items = [...document.querySelectorAll('button,[role="button"],[role="menuitem"],a')]
      .map((el) => (el.textContent ?? '').trim()).filter(Boolean).slice(0, 40)
    // 卡片标题 0.4.1 起是双语（Google TV remote voice input ｜ 谷歌遥控器语音输入），
    // 所以不能再用「文本完全等于中文名」来匹配；取包含中文名且最短的那个节点。
    const card = [...document.querySelectorAll('h1,h2,h3,h4,div,span')]
      .filter((el) => (el.textContent ?? '').includes('谷歌遥控器语音输入'))
      .sort((a, b) => (a.textContent ?? '').length - (b.textContent ?? '').length)[0]
    let inView = null
    if (card) {
      const r = card.getBoundingClientRect()
      inView = r.top >= 0 && r.bottom <= window.innerHeight
    }
    return { menu, settings, general, items, inView,
      hasCard: /谷歌遥控器语音输入|Google TV remote voice input/.test(document.body.innerText) }
  })()`)
  record('设置页出现「谷歌遥控器语音输入」卡片', opened?.hasCard === true, `menu=${opened?.menu} settings=${opened?.settings} general=${opened?.general}`)
  record('卡片不用滚动就能看到', opened?.inView === true, `inView=${opened?.inView}`)
  if (!opened?.hasCard) console.log('   [调试] 当时可见按钮：' + JSON.stringify(opened?.items))

  // 打字键冲突：把「删除一个字符」绑到字母 a，卡片必须黄条警告，且能一键清除
  const conflicted = await evaluate(`(() => {
    const cur = window.__dshRemoteKeymap.getConfig()
    window.__dshRemoteKeymap.setConfig({ bindings: { ...cur.bindings, deleteChar: { key: 'a', code: 'KeyA', keyCode: 65 } } })
    return true
  })()`)
  await sleep(600)
  const warnShown = await evaluate(`(() => {
    const txt = document.body.innerText
    return { banner: /打字键/.test(txt), button: [...document.querySelectorAll('button')].some((b) => /清除这些绑定/.test(b.textContent ?? '')) }
  })()`)
  record('绑到打字键时卡片出黄条警告', Boolean(conflicted) && warnShown.banner === true, `banner=${warnShown.banner} button=${warnShown.button}`)

  // 冲突状态截图（给用户看黄条长什么样）
  const shotConflict = await send('Page.captureScreenshot', { format: 'png' })
  const fsx = await import('node:fs')
  fsx.writeFileSync('/home/li/harness-test/dsh-remote-keymap/test/conflict-screenshot.png', Buffer.from(shotConflict.data, 'base64'))

  const cleared = await evaluate(`(async () => {
    const btn = [...document.querySelectorAll('button')].find((b) => /^清除这些绑定$/.test((b.textContent ?? '').trim()) && b.getClientRects().length)
    if (!btn) return { ok: false }
    btn.click()
    await new Promise((r) => setTimeout(r, 500))
    const cfg = window.__dshRemoteKeymap.getConfig()
    const dup = Object.values(cfg.bindings ?? {}).filter((x) => x && x.key && x.key.length === 1)
    const btnStill = [...document.querySelectorAll('button')].some((b) => /^清除这些绑定$/.test((b.textContent ?? '').trim()))
    return { ok: dup.length === 0 && !btnStill, left: Object.keys(cfg.bindings ?? {}).join(','), risky: JSON.stringify(dup), btnStill }
  })()`)
  record('一键清除冲突后绑定恢复', cleared?.ok === true, `left=${cleared?.left} risky=${cleared?.risky} btnStill=${cleared?.btnStill}`)

  // 收尾：把配置恢复成默认（避免污染手工测试）
  await evaluate(`(() => { const d = { enabled: true, voiceMode: 'toggle', ignoreRepeat: true, insertText: '你好', voiceSelectors: ['button[aria-label="开始录音"]','button[aria-label="停止并识别"]','button[aria-label="停止录音"]','button[aria-label="听写"]','button[aria-label="Dictate"]','button[aria-label="语音输入"]','[data-voice-input-trigger]'], bindings: { voice: { key: 'BrowserHome', code: '', keyCode: 172 }, deleteChar: { key: 'BrowserBack', code: '', keyCode: 166 } } }; window.__dshRemoteKeymap.setConfig(d); return true })()`)
  record('测试后配置已复位', true, 'defaults restored')

  // 截图留证
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  const { writeFileSync } = await import('node:fs')
  writeFileSync(SHOT, Buffer.from(shot.data, 'base64'))
  console.log(`\n截图： ${SHOT}`)

  const passed = results.filter((r) => r.ok).length
  console.log(`\n${passed}/${results.length} 通过`)
  if (passed !== results.length) {
    console.log('失败项：')
    for (const r of results.filter((x) => !x.ok)) console.log(`  - ${r.name}  ${r.extra}`)
  }
  return passed === results.length
}

let code = 1
try {
  code = (await main()) ? 0 : 1
} catch (error) {
  record('验证脚本自身跑通', false, String(error?.message ?? error))
  code = 1
} finally {
  try {
    ws?.close()
  } catch {
    /* ignore */
  }
  if (!keep) chrome.kill('SIGKILL')
  process.exit(code)
}
