// 验证：daemon 通道（按键来自本机服务，ev === null）下的「按住说话」
//
// 背景（真机故障）：
//   1. remotekeyd 只上报「按下」（EV_KEY value==1），从不上报「松开」（value==0）。
//   2. lib/client.js 的 hold 模式：按下 → 开始录音；松开 → 点「停止并识别」。
//      松开只由 window 的 keyup 事件驱动，而 daemon 通道的按键走 engine.handle(sig, null)，
//      根本不会产生 keyup → 录音永远不会结束 → 用户看到的「语音键没反应」。
//
// 本脚本直接复现 daemon 通道：调 engine.handle(sig, null)，检查录音能不能停下来。
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { markSessions, cleanupSessions } from './_sessions.mjs'
const SESSION_MARK = markSessions()
const PORT = 9416, BASE = 'http://127.0.0.1:3000'
const TOKEN = execSync('journalctl --user -u dsh-web --no-pager -o cat | grep -oE "token=[A-Za-z0-9_-]+" | tail -1', { encoding: 'utf8' }).trim().split('=')[1]
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--window-size=1280,900', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/li/harness-test/dsh-remote-keymap/.chrome-vhd', 'about:blank'], { stdio: 'ignore' })
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break } catch { await sleep(300) } }
const tab = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0; const pend = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
const send = (m, p = {}) => new Promise((resolve, reject) => { const i = ++id; pend.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method: m, params: p })) })
await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url: `${BASE}/?token=${TOKEN}` }); await sleep(7000)
const ev = async (e) => { const o = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (o.exceptionDetails) return 'EXC ' + JSON.stringify(o.exceptionDetails).slice(0, 400); return o.result.value }
const out = []; const rec = (n, ok, x = '') => { out.push(`${ok ? '✔' : '✘'} ${n}${x ? '   [' + x + ']' : ''}`); console.log(out[out.length - 1]) }

await ev(`(async()=>{const b=[...document.querySelectorAll('button')].find(e=>/^新会话$/.test((e.getAttribute('aria-label')??e.textContent??'').trim()));b?.click();await new Promise(r=>setTimeout(r,3000));return 1})()`)

// 假语音插件：状态机自己控制，记录点了哪些按钮
await ev(`(()=>{
  window.__fake = { phase:'idle', clicks:[], state:'idle' };
  const root = document.createElement('div');
  root.id='fake-voice';
  root.style.cssText='position:fixed;left:400px;top:600px;z-index:99999';
  document.body.appendChild(root);
  window.__fakeRender = () => {
    const r=document.getElementById('fake-voice'); r.innerHTML='';
    const mk=(lbl,id)=>{const b=document.createElement('button');b.setAttribute('aria-label',lbl);b.id=id;
      b.onclick=()=>{window.__fake.clicks.push(lbl); if(id==='fb-start'){window.__fake.state='recording';} else if(id==='fb-stop'){window.__fake.state='done';} window.__fakeRender();};
      r.appendChild(b); return b;};
    if(window.__fake.state==='idle') mk('开始录音','fb-start');
    else if(window.__fake.state==='recording'){ const c=document.createElement('div'); c.setAttribute('data-voice-activity','recording'); r.appendChild(c); mk('取消','fb-cancel'); mk('停止并识别','fb-stop'); }
    else if(window.__fake.state==='done'){ const c=document.createElement('div'); c.setAttribute('data-voice-activity','feedback'); r.appendChild(c); mk('取消','fb-cancel2'); mk('重新录音','fb-retry'); }
  };
  window.__fakeRender();
  for(const b of document.querySelectorAll('button')){
    if(b.closest('#fake-voice')) continue;
    const l=String(b.getAttribute('aria-label')??'');
    if(/^(开始录音|打开语音输入引导|听写|语音输入)$/.test(l)){b.setAttribute('data-hide-me','1'); b.style.display='none';}
  }
  return 1})()`)

// 切到 hold 模式 + daemon 通道
await ev(`(()=>{const k=window.__dshRemoteKeymap;const c=k.getConfig();k.setConfig({...c,enabled:true,source:'daemon',voiceMode:'hold',bindings:{...c.bindings,voice:{key:'BrowserHome',code:'BrowserHome',keyCode:172}}});return 1})()`)
await sleep(500)

const state = () => ev(`JSON.stringify({state:window.__fake.state,clicks:window.__fake.clicks})`)
const voiceHeld = () => ev(`String(window.__dshRemoteKeymap?.debug?.voiceHeld ?? 'n/a')`)

// daemon 通道的按键：走 engine.handle(sig, null)，ev 为 null
// （window.__dshRemoteKeymap.press 内部就是 engine.handle(sig, null)，与 daemon 通道同一条路）
const daemonPress = async () => {
  await ev(`(()=>{window.__dshRemoteKeymap.press('BrowserHome',172);return 1})()`)
  await sleep(600)
}

rec('配置：voiceMode=hold, source=daemon', (await ev(`window.__dshRemoteKeymap.getConfig().voiceMode`)) === 'hold')

// ① daemon 按下 → 应开始录音
await daemonPress()
let s1 = await state()
const downDbg = await ev(`JSON.stringify((window.__dshRemoteKeymap?.debug?.runs||[]).slice(-3))`)
rec('daemon 按下 → 点「开始录音」', s1.includes('开始录音'), s1 + ' | runs=' + downDbg)

// ② daemon 通道的「松开」事件（remotekeyd 现在会转发物理键的 value==0）
//    → 应点「停止并识别」，录音结束
await ev(`(()=>{window.__dshRemoteKeymap.release('BrowserHome',172);return 1})()`)
await sleep(600)
const s2 = await state()
const relDbg = await ev(`JSON.stringify((window.__dshRemoteKeymap?.debug?.runs||[]).filter(r=>r.actionId==='voice-release').slice(-3))`)
rec('daemon 松开 → 点「停止并识别」（录音结束）', s2.includes('停止并识别'), s2 + ' | release=' + relDbg)

// ③ 松开后再按一次 → 应重新开始录音（hold 模式的 voiceHeld 复位了）
await ev(`(()=>{window.__fake.clicks=[];window.__fake.state='idle';window.__fakeRender();return 1})()`)
await sleep(200)
await daemonPress()
const s3 = await state()
rec('松开后再按 → 点「开始录音」（能重来）', s3.includes('开始录音'), s3)

// ④ 按住不放：不自己停（daemon 不会凭空发松开）
await ev(`(()=>{window.__fake.clicks=[];window.__fake.state='idle';window.__fakeRender();return 1})()`)
await sleep(200)
await daemonPress()
await sleep(1500)
const s4 = await state()
rec('按住不放 → 保持录音中（不自己停）', s4.includes('开始录音') && !s4.includes('停止并识别'), s4)

console.log('\n' + out.join('\n'))
console.log(`\n结果：${out.filter((x) => x.startsWith('✔')).length}/${out.length} 通过`)
await cleanupSessions(SESSION_MARK)
ws.close(); chrome.kill()
process.exit(out.some((x) => x.startsWith('✘')) ? 1 : 0)
