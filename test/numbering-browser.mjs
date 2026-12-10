/**
 * 真实页面验证：连续语音输入的「分段编号」能不能真的写进 Lexical 编辑器。
 *
 * ⛔ 铁律（见 RULES 第二十二课）：本脚本**不点「新会话」**、**不点「发送」**。
 * 说明：这里验证的是「拆行 / 编号 / 清水词」三个原语在真实 Lexical 上的行为；
 *      「按遥控器说两段话」的完整链路必须由用户在真机上过一遍（无法用脚本伪造麦克风输入）。
 *    它只在一个**已经打开**的会话的输入框里写文字、读文字。
 *    写完把草稿清回原样（恢复原文本），不触发任何提交。
 *
 * 用法：node test/numbering-browser.mjs
 * 前置：dsh-web 在跑（127.0.0.1:3000）、插件已部署。
 */
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync } from 'node:fs'

const PORT = Number(process.env.NUM_PORT ?? 9451)
const PROFILE_DIR = '/home/li/harness-test/dsh-remote-keymap/.chrome-numbering'
const BASE = process.env.DSH_BASE ?? 'http://127.0.0.1:3000'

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

const token = readToken()
if (!token) {
  console.error('拿不到 dsh-web token，先确认 systemctl --user status dsh-web')
  process.exit(1)
}

// 端口占用预检：被别人占了会静默连到对方浏览器 → 页面状态不对
try {
  execSync(`ss -tln | grep -q ":${PORT} "`, { shell: '/bin/bash' })
  console.error(`端口 ${PORT} 已被占用，换一个：NUM_PORT=xxxx node test/numbering-browser.mjs`)
  process.exit(1)
} catch { /* 没被占用，正常 */ }

rmProfile()
const chrome = spawn('google-chrome', [
  '--headless=new', '--disable-gpu', '--window-size=1280,900',
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE_DIR}`, 'about:blank',
], { stdio: 'ignore' })

let ws
let msgId = 0
const pending = new Map()

async function waitForCdp() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      return await r.json()
    } catch { await sleep(300) }
  }
  throw new Error('Chrome 的 CDP 端口没起来')
}

/** 直接连标签页自己的 WebSocket（不 attach session，省一层）。 */
async function connect(url) {
  ws = new WebSocket(url)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id)
      pending.delete(m.id)
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result)
    }
  })
}

function send(method, params = {}) {
  const id = ++msgId
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id)
        reject(new Error(`CDP 超时：${method}`))
      }
    }, 20000)
  })
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', {
    expression, awaitPromise: true, returnByValue: true,
  })
  if (r.exceptionDetails) {
    const d = r.exceptionDetails
    const desc = d.exception?.description ?? d.text ?? 'eval error'
    throw new Error(`页面异常：${String(desc).slice(0, 400)}`)
  }
  return r.result?.value
}

function rmProfile() {
  // Chrome 退出时可能还在写目录 → 删不掉不算失败（收尾动作，不影响断言结果）
  try { rmSync(PROFILE_DIR, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
  catch { /* ignore */ }
}

try {
  await waitForCdp()
  const tab = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(BASE + '?token=' + token)}`, { method: 'PUT' }).then((r) => r.json())
  await connect(tab.webSocketDebuggerUrl)
  await send('Page.enable')
  await send('Runtime.enable')
  await sleep(6000)

  // 1. 页面里有没有插件、有没有编辑器
  const probe = await evaluate(`(() => {
    const marker = window.__dshRemoteKeymap
    const ed = document.querySelector('[contenteditable="true"]')
    return { hasPlugin: Boolean(marker), hasEditor: Boolean(ed), editorText: ed?.innerText ?? '', slots: marker?.slots ?? [] }
  })()`)
  record('插件已加载', Boolean(probe?.hasPlugin), JSON.stringify(probe?.slots ?? []))
  record('页面有输入框', Boolean(probe?.hasEditor), JSON.stringify(probe?.editorText ?? '').slice(0, 60))

  if (!probe?.hasEditor) {
    console.log('\n没有输入框 → 页面可能停在一个不合适的视图。改用「离线沙箱」验证。')
  }

  // 2. 写入两段文本（用换行键的 beforeinput 通道，模拟两段语音结果）
  const write = await evaluate(`(async () => {
    const ed = document.querySelector('[contenteditable="true"]')
    if (!ed) return { ok: false, why: 'no-editor' }
    const original = ed.innerText
    ed.focus()
    const sel0 = window.getSelection()
    for (let i = 0; i < 2; i++) {
      const r0 = document.createRange(); r0.selectNodeContents(ed); sel0.removeAllRanges(); sel0.addRange(r0)
      ed.dispatchEvent(new InputEvent('beforeinput', { inputType:'deleteContentBackward', bubbles:true, cancelable:true, composed:true }))
      await new Promise((r) => setTimeout(r, 150))
    }
    // 清空
    const sel = window.getSelection()
    const r = document.createRange()
    r.selectNodeContents(ed)
    sel.removeAllRanges(); sel.addRange(r)
    document.execCommand('insertText', false, '')
    // 第一段
    document.execCommand('insertText', false, '第一段')
    // 换行（用插件同款 beforeinput 通道）
    ed.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertLineBreak', bubbles: true, cancelable: true, composed: true }))
    // 第二段
    document.execCommand('insertText', false, '第二段')
    await new Promise((r) => setTimeout(r, 300))
    const text = ed.innerText
    const html = ed.innerHTML
    // 恢复原样
    ed.focus()
    const r2 = document.createRange()
    r2.selectNodeContents(ed)
    sel.removeAllRanges(); sel.addRange(r2)
    document.execCommand('insertText', false, original)
    await new Promise((r) => setTimeout(r, 200))
    return { ok: true, text, html, restored: ed.innerText, original }
  })()`)

  record('两段文本写进编辑器（含真实换行）', String(write?.text ?? '').includes('第一段') && String(write?.text ?? '').includes('第二段'),
    JSON.stringify(write?.text ?? ''))
  record('换行是真的换行（不是字面 \\n）', String(write?.html ?? '').includes('<br') || String(write?.text ?? '').includes('\n'),
    String(write?.html ?? '').slice(0, 160))

  // 3. 直接调用插件里的编号逻辑（插件自己的 applyVoiceNumbering），验证它能真的写进 Lexical
  const numbered = await evaluate(`(async () => {
    const ed = document.querySelector('[contenteditable="true"]')
    if (!ed) return { ok: false, why: 'no-editor' }
    const T = window.__dshRemoteKeymap?.__test
    if (!T?.applyVoiceNumbering) return { ok: false, why: 'no-plugin-api' }
    const original = ed.innerText
    const sel = window.getSelection()
    const selAll = () => { const r = document.createRange(); r.selectNodeContents(ed); sel.removeAllRanges(); sel.addRange(r) }
    // ⛔ 清空草稿只能用 beforeinput(deleteContentBackward)，execCommand('insertText','') 删不掉（见 RULES 第二十课）
    const clearDraft = async () => {
      for (let i = 0; i < 2; i++) {
        selAll()
        ed.dispatchEvent(new InputEvent('beforeinput', { inputType:'deleteContentBackward', bubbles:true, cancelable:true, composed:true }))
        await new Promise((r) => setTimeout(r, 150))
      }
    }

    // 造三段：逐段 insertText + beforeinput 换行（与插件同款通道）
    await clearDraft()
    const parts = ['第一段', '第二段', '第三段']
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) ed.dispatchEvent(new InputEvent('beforeinput', { inputType:'insertLineBreak', bubbles:true, cancelable:true, composed:true }))
      document.execCommand('insertText', false, parts[i])
    }
    await new Promise((r) => setTimeout(r, 250))
    const before = ed.innerText
    const beforeHtml = ed.innerHTML

    // ★ 调插件真正的实现：给前 2 段编号，第 3 段不该被编号
    const ok = T.applyVoiceNumbering(2)
    await new Promise((r) => setTimeout(r, 250))
    const after = ed.innerText
    const html = ed.innerHTML

    // 幂等：再调一次，应该没有任何改动
    T.applyVoiceNumbering(2)
    await new Promise((r) => setTimeout(r, 250))
    const after2 = ed.innerText

    // 恢复原样（原草稿可能是空的 → 空编辑器在 Lexical 里是一个空段落）
    await clearDraft()
    if (original && original.trim()) {
      // ⛔ 恢复也要逐段写：execCommand('insertText', 带换行的文本) 会吞掉换行符
      const origParts = original.split('\\n')
      selAll()
      for (let i = 0; i < origParts.length; i++) {
        if (i > 0) ed.dispatchEvent(new InputEvent('beforeinput', { inputType:'insertLineBreak', bubbles:true, cancelable:true, composed:true }))
        if (origParts[i]) document.execCommand('insertText', false, origParts[i])
      }
      await new Promise((r) => setTimeout(r, 150))
    }
    const restoredText = ed.innerText
    // 原草稿可能是空的（Lexical 里空编辑器 = 一个空段落，innerText 读出来是空行）
    const originalBlank = !original || !original.trim()
    const restoredOk = originalBlank ? !restoredText.trim() : restoredText === original
    return { ok, before, beforeHtml, after, html, after2, idempotent: after2 === after, restored: restoredOk, restoredText, original }
  })()`)

  // 3b. 只有 1 段语音时不编号（用户 2026-12-09 确认的规则）
  const single = await evaluate(`(async () => {
    const ed = document.querySelector('[contenteditable="true"]')
    if (!ed) return { ok: false, why: 'no-editor' }
    const T = window.__dshRemoteKeymap?.__test
    if (!T?.applyVoiceNumbering) return { ok: false, why: 'no-plugin-api' }
    const sel = window.getSelection()
    const selAll = () => { const r = document.createRange(); r.selectNodeContents(ed); sel.removeAllRanges(); sel.addRange(r) }
    const clearDraft = async () => {
      for (let i = 0; i < 2; i++) {
        selAll()
        ed.dispatchEvent(new InputEvent('beforeinput', { inputType:'deleteContentBackward', bubbles:true, cancelable:true, composed:true }))
        await new Promise((r) => setTimeout(r, 150))
      }
    }
    await clearDraft()
    selAll()
    document.execCommand('insertText', false, '只有一段')
    await new Promise((r) => setTimeout(r, 200))
    const before = ed.innerText
    T.applyVoiceNumbering(2)
    await new Promise((r) => setTimeout(r, 300))
    const after = ed.innerText
    await clearDraft()
    if (before && before.trim()) {
      const parts = before.split('\\n')
      selAll()
      for (let i = 0; i < parts.length; i++) {
        if (i > 0) ed.dispatchEvent(new InputEvent('beforeinput', { inputType:'insertLineBreak', bubbles:true, cancelable:true, composed:true }))
        if (parts[i]) document.execCommand('insertText', false, parts[i])
      }
      await new Promise((r) => setTimeout(r, 150))
    }
    return { before, after, unchanged: before === after }
  })()`)
  record('只有 1 段时不加编号', single?.unchanged === true, JSON.stringify(single))

  const after = String(numbered?.after ?? '')
  record('编号写进真实编辑器', after.includes('1. 第一段') && after.includes('2. 第二段'), JSON.stringify(after))
  record('没被编号的段保持原样（第 3 段）', after.includes('第三段') && !after.includes('3. 第三段'), JSON.stringify(after))
  record('内容没有叠加', after.split('\n').length === 3 && !/第二段第一段|第三段第一段/.test(after), JSON.stringify(after))
  record('编辑器结构没被拆坏（仍 <p>/<span>）', String(numbered?.html ?? '').includes('<p') && String(numbered?.html ?? '').includes('<span'),
    String(numbered?.html ?? '').slice(0, 200))
  record('幂等：再跑一次不重复加编号', numbered?.idempotent === true, String(numbered?.idempotent))
  record('草稿已恢复原样', numbered?.restored === true,
    `restored=${JSON.stringify(numbered?.restored)} 原=${JSON.stringify(numbered?.original)} 现在=${JSON.stringify(numbered?.restoredText)}`)

  // 3b. 口水词清理（用户 2026-12-10 需求）：真的写进 Lexical，且不碰词中间的字
  const fillers = await evaluate(`(async () => {
    const ed = document.querySelector('[contenteditable="true"]')
    const T = window.__dshRemoteKeymap?.__test
    if (!ed || !T?.cleanLastSegmentFillers) return { ok: false, why: 'no-api' }
    const original = ed.innerText
    const sel = window.getSelection()
    const selAll = () => { const r = document.createRange(); r.selectNodeContents(ed); sel.removeAllRanges(); sel.addRange(r) }
    const clearDraft = async () => {
      for (let i = 0; i < 2; i++) {
        selAll()
        ed.dispatchEvent(new InputEvent('beforeinput', { inputType:'deleteContentBackward', bubbles:true, cancelable:true, composed:true }))
        await new Promise((r) => setTimeout(r, 150))
      }
    }
    await clearDraft()
    selAll()
    document.execCommand('insertText', false, '嗯，额度不够用')
    await new Promise((r) => setTimeout(r, 200))
    const before = ed.innerText
    const ok1 = T.cleanLastSegmentFillers(ed, '嗯,呃,额,唔,哎,唉,哦,噢,欸,诶')
    await new Promise((r) => setTimeout(r, 250))
    const after = ed.innerText
    // 恢复
    await clearDraft()
    if (original) document.execCommand('insertText', false, original)
    await new Promise((r) => setTimeout(r, 200))
    return { before, after, changed: ok1, restored: ed.innerText === original }
  })()`)
  record('口水词清理写进真实编辑器', /^额度不够用/.test(String(fillers?.after ?? '')), JSON.stringify(fillers?.after ?? ''))
  record('清理不碰词中间的字（额度）', String(fillers?.after ?? '').includes('额度'), JSON.stringify(fillers?.after ?? ''))
  record('清理后草稿已恢复原样', fillers?.restored === true, String(fillers?.restored))

  // 3c. 关键修复：第二段被追加在同一行里时，先拆行再编号（真机上编号一直不出现的根因）
  const splitCase = await evaluate(`(async () => {
    const ed = document.querySelector('[contenteditable="true"]')
    const T = window.__dshRemoteKeymap?.__test
    if (!ed || !T?.splitAppendedSegment) return { ok: false, why: 'no-api', has: Boolean(T) }
try {
    const original = ed.innerText
    const sel = window.getSelection()
    const selAll = () => { const r = document.createRange(); r.selectNodeContents(ed); sel.removeAllRanges(); sel.addRange(r) }
    const clearDraft = async () => {
      for (let i = 0; i < 2; i++) {
        selAll()
        ed.dispatchEvent(new InputEvent('beforeinput', { inputType:'deleteContentBackward', bubbles:true, cancelable:true, composed:true }))
        await new Promise((r) => setTimeout(r, 150))
      }
    }
    await clearDraft()
    selAll()
    document.execCommand('insertText', false, '第一段第二段')
    await new Promise((r) => setTimeout(r, 200))
    const merged = ed.innerText
    const before = '第一段'
    const after = merged
    const okSplit = T.splitAppendedSegment(ed, before, after)
    await new Promise((r) => setTimeout(r, 300))
    const splitText = ed.innerText
    T.applyVoiceNumbering(2)
    await new Promise((r) => setTimeout(r, 300))
    const numberedText = ed.innerText
    await clearDraft()
    if (original) document.execCommand('insertText', false, original)
    await new Promise((r) => setTimeout(r, 200))
    return { merged, okSplit, splitText, numberedText, restored: ed.innerText === original }
    } catch (e) { return { ok: false, err: String(e && e.message || e) } }
  })()`)
  record('粘成一行的两段被拆成两行', String(splitCase?.splitText ?? '').split('\n').filter((l) => l.trim()).length === 2,
    JSON.stringify(splitCase?.splitText ?? ''))
  record('拆行后两段都能编号', /1\.\s*第一段/.test(String(splitCase?.numberedText ?? '')) && /2\.\s*第二段/.test(String(splitCase?.numberedText ?? '')),
    JSON.stringify(splitCase?.numberedText ?? ''))
  record('拆行用例草稿已恢复', splitCase?.restored === true, String(splitCase?.restored))

  // 3e. 真机路径复现：**唯一一次** finishVoiceSegment（内部自己拆行），中间不人为等待
  const realPath = await evaluate(`(async () => {
    const ed = document.querySelector('[contenteditable="true"]')
    const T = window.__dshRemoteKeymap?.__test
    if (!ed || !T?.finishVoiceSegment) return { ok: false, why: 'no-api' }
    const original = ed.innerText
    const sel = window.getSelection()
    const selAll = () => { const r = document.createRange(); r.selectNodeContents(ed); sel.removeAllRanges(); sel.addRange(r) }
    const clearDraft = async () => {
      for (let i = 0; i < 2; i++) {
        selAll()
        ed.dispatchEvent(new InputEvent('beforeinput', { inputType:'deleteContentBackward', bubbles:true, cancelable:true, composed:true }))
        await new Promise((r) => setTimeout(r, 150))
      }
    }
    await clearDraft()
    selAll()
    document.execCommand('insertText', false, '第一段')
    await new Promise((r) => setTimeout(r, 250))
    T.resetVoiceNumbering?.()
    await T.finishVoiceSegment('', '第一段')          // 第 1 段：只计数 + 补标点
    await new Promise((r) => setTimeout(r, 500))
    const afterFirst = ed.innerText
    // 第 2 段：像远端语音那样**追加到末尾**（不换行）
    const r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); sel.removeAllRanges(); sel.addRange(r)
    document.execCommand('insertText', false, '嗯，第二段')
    await new Promise((r) => setTimeout(r, 250))
    const merged = ed.innerText
    await T.finishVoiceSegment(afterFirst, merged)     // 真机就是这一次调用：拆行 + 清水词 + 编号
    await new Promise((r) => setTimeout(r, 900))
    const finalText = ed.innerText
    await clearDraft()
    if (original) document.execCommand('insertText', false, original)
    await new Promise((r) => setTimeout(r, 200))
    return { afterFirst, merged, finalText, restored: ed.innerText === original }
  })()`)
  record('真机路径：一次调用完成 拆行+清水词+编号', /^\s*1[.、]\s*第一段/.test(String(realPath?.finalText ?? '')) && /2[.、]\s*第二段/.test(String(realPath?.finalText ?? '')) && !String(realPath?.finalText ?? '').includes('嗯'),
    JSON.stringify(realPath?.finalText ?? ''))
  record('真机路径用例草稿已恢复', realPath?.restored === true, String(realPath?.restored))

  // 4. 控制台无本插件报错
  const errs = await evaluate(`(window.__dshRemoteKeymap?.errors ?? []).length`)
  record('插件无报错', Number(errs) === 0, String(errs))
} finally {
  try { chrome.kill('SIGKILL') } catch { /* ignore */ }
  await sleep(300)
  rmProfile()
}

const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} 通过`)
process.exit(failed ? 1 : 0)
