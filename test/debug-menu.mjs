import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync } from 'node:fs'
const PORT = 9334
const DIR = '/home/li/harness-test/dsh-remote-keymap/.chrome-menu'
const BASE = 'http://127.0.0.1:3000'
rmSync(DIR, { recursive: true, force: true })
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--window-size=1280,900', `--remote-debugging-port=${PORT}`, `--user-data-dir=${DIR}`, 'about:blank'], { stdio: 'ignore' })
const sleep2 = sleep
let ws, seq = 0
const pending = new Map()
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++seq
  pending.set(id, { resolve, reject })
  ws.send(JSON.stringify({ id, method, params }))
})
async function main() {
  for (let i = 0; i < 60; i += 1) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break } catch {}
    await sleep2(250)
  }
  const t = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
  ws = new WebSocket(t.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r, { once: true }))
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) }
  })
  await send('Runtime.enable'); await send('Page.enable')
  const token = execSync(`journalctl --user -u dsh-web --no-pager -o cat | grep -oE 'token=[A-Za-z0-9_-]+' | tail -1`, { encoding: 'utf8', shell: '/bin/bash' }).trim().split('=')[1]
  await send('Page.navigate', { url: `${BASE}/?token=${token}` })
  await sleep2(6000)
  const ev = async (expr) => {
    const out = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
    if (out.exceptionDetails) throw new Error(JSON.stringify(out.exceptionDetails).slice(0, 300))
    return out.result.value
  }
  const dup = await ev(`(async () => {
    window.__dshRemoteKeymap.setConfig({ voiceMode: 'toggle' })
    const clicks = []
    const t0 = performance.now()
    const onClick = (e) => {
      const el = e.target?.closest?.('button,[role="button"]')
      if (!el) return
      const label = String(el.getAttribute('aria-label') ?? '').trim()
      if (label) clicks.push({ label, dt: Math.round(performance.now() - t0), cls: el.className.slice(0, 30) })
    }
    document.addEventListener('click', onClick, true)
    const e = new KeyboardEvent('keydown', { key: 'BrowserHome', code: 'BrowserHome', bubbles: true, cancelable: true })
    Object.defineProperty(e, 'keyCode', { value: 172 })
    window.dispatchEvent(e)
    await new Promise((r) => setTimeout(r, 1200))
    document.removeEventListener('click', onClick, true)
    const overlay = [...document.querySelectorAll('button')].map((el) => (el.getAttribute('aria-label') ?? '') + '/' + (el.textContent ?? '').trim()).filter((x) => /录音|转写|取消/.test(x))
    return { clicks, overlay, runs: (window.__dshRemoteKeymap.debug?.runs ?? []).slice(-3) }
  })()`)
  console.log('单击探测：', JSON.stringify(dup).slice(0, 900))
  const report = await ev(`(() => {
    const vis = [...document.querySelectorAll('button,[role="button"],[role="menuitem"],[role="tab"],a,li,div[role="menuitem"]')]
      .filter((el) => el.offsetParent !== null)
      .map((el) => ({ tag: el.tagName, role: el.getAttribute('role') ?? '', text: (el.textContent ?? '').trim().slice(0, 30), label: (el.getAttribute('aria-label') ?? '').slice(0, 30) }))
    const withSettings = vis.filter((x) => /设置|Settings/.test(x.text + x.label))
    return { total: vis.length, withSettings, sample: vis.slice(0, 25) }
  })()`)
  console.log(JSON.stringify(report, null, 1).slice(0, 3000))
}
try { await main() } catch (e) { console.log('ERR', e.message) } finally { try { ws?.close() } catch {} chrome.kill('SIGKILL'); process.exit(0) }
