// 验证：语音键的 toggle 流程
//   ① 空闲 → 按主页键 → 点「开始录音」
//   ② 录音中 → 按主页键 → 点「停止并识别」（这就是「再按一次结束」）
//   ③ 转写中 → 按主页键 → 安静跳过，不报错
//   ④ 按住说话：松开时只点「停止并识别」，不点「开始录音」
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { markSessions, cleanupSessions } from './_sessions.mjs'
const SESSION_MARK = markSessions()
const PORT = 9414, BASE = 'http://127.0.0.1:3000'
const TOKEN = execSync('journalctl --user -u dsh-web --no-pager -o cat | grep -oE "token=[A-Za-z0-9_-]+" | tail -1', { encoding: 'utf8' }).trim().split('=')[1]
const chrome = spawn('google-chrome', ['--headless=new', '--disable-gpu', '--window-size=1280,900', `--remote-debugging-port=${PORT}`, '--user-data-dir=/home/li/harness-test/dsh-remote-keymap/.chrome-vt', 'about:blank'], { stdio: 'ignore' })
for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${PORT}/json/version`); break } catch { await sleep(300) } }
const tab = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r, { once: true }))
let id = 0; const pend = new Map()
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result) } })
const send = (m, p = {}) => new Promise((resolve, reject) => { const i = ++id; pend.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method: m, params: p })) })
await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url: `${BASE}/?token=${TOKEN}` }); await sleep(7000)
const ev = async (e) => { const o = await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (o.exceptionDetails) return 'EXC ' + JSON.stringify(o.exceptionDetails).slice(0, 300); return o.result.value }
const out = []; const rec = (n, ok, x = '') => out.push(`${ok ? '✔' : '✘'} ${n}${x ? '   [' + x + ']' : ''}`)

await ev(`(async()=>{const b=[...document.querySelectorAll('button')].find(e=>/^新会话$/.test((e.getAttribute('aria-label')??e.textContent??'').trim()));b?.click();await new Promise(r=>setTimeout(r,3000));return 1})()`)

// 装一个假的语音插件：状态机由我们自己控制，记录被点了哪个按钮
await ev(`(()=>{
  window.__fake = { phase:'idle', clicks:[], state:'idle' };
  const root = document.createElement('div');
  root.id='fake-voice';
  root.style.cssText='position:fixed;left:400px;top:600px;z-index:99999';
  root.innerHTML = '<button id="fb-start" aria-label="开始录音">S</button>';
  document.body.appendChild(root);
  window.__fakeRender = () => {
    const r=document.getElementById('fake-voice'); r.innerHTML='';
    const mk=(lbl,id)=>{const b=document.createElement('button');b.setAttribute('aria-label',lbl);b.id=id;
      b.onclick=()=>{window.__fake.clicks.push(lbl); if(id==='fb-start'){window.__fake.state='recording';} else if(id==='fb-stop'){window.__fake.state='done';} window.__fakeRender();};
      r.appendChild(b); return b;};
    if(window.__fake.state==='idle') mk('开始录音','fb-start');
    else if(window.__fake.state==='recording'){ const c=document.createElement('div'); c.id='fake-act'; c.setAttribute('data-voice-activity','recording'); r.appendChild(c); mk('取消','fb-cancel'); mk('停止并识别','fb-stop'); }
    else if(window.__fake.state==='transcribing'){ const c=document.createElement('div'); c.setAttribute('data-voice-activity','transcribing'); r.appendChild(c); }
    else if(window.__fake.state==='done'){ const c=document.createElement('div'); c.setAttribute('data-voice-activity','feedback'); r.appendChild(c); mk('取消','fb-cancel2'); mk('重新录音','fb-retry'); }
  };
  window.__fakeRender();
  // 让官方真按钮别干扰：只藏官方的（排除我们注入的 #fake-voice 里的假按钮）
  for(const b of document.querySelectorAll('button')){
    if(b.closest('#fake-voice')) continue;
    const l=String(b.getAttribute('aria-label')??'');
    if(/^(开始录音|打开语音输入引导|听写|语音输入)$/.test(l)){b.setAttribute('data-hide-me','1'); b.style.display='none';}
  }
  return 1})()`)

const press = async () => {
  await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',code:'BrowserHome',keyCode:172,bubbles:true,cancelable:true}))`)
  await sleep(500)
}
const clicks = () => ev(`JSON.stringify(window.__fake.clicks)`)

// ① 空闲 → 按 → 应点「开始录音」
await ev(`(()=>{const k=window.__dshRemoteKeymap;const c=k.getConfig();k.setConfig({...c,enabled:true,source:'browser',voiceMode:'toggle',bindings:{...c.bindings,voice:{key:'BrowserHome',code:'',keyCode:172}}});return 1})()`)
await sleep(400)
await press()
let c1 = await clicks()
const dbg1 = await ev(`JSON.stringify((window.__dshRemoteKeymap?.debug?.runs||[]).slice(-2))`)
const pv1 = await ev(`JSON.stringify(window.__dshRemoteKeymap.probeVoice())`)
rec('空闲时按主页键 → 点「开始录音」', c1.includes('开始录音'), c1 + ' | runs=' + dbg1 + ' | probe=' + pv1)

// ② 录音中 → 按 → 应点「停止并识别」，且不应再点「开始录音」
await ev(`(()=>{window.__fake.clicks=[];window.__fake.state='recording';window.__fakeRender();return 1})()`)
await sleep(200)
await press()
let c2 = await clicks()
rec('录音中按主页键 → 点「停止并识别」', c2.includes('停止并识别'), c2)
rec('录音中按主页键 → 不会误点「开始录音」', !c2.includes('开始录音'), c2)

// ③ 转写中 → 按 → 安静跳过，不报错、不点任何按钮
await ev(`(()=>{window.__fake.clicks=[];window.__fake.state='transcribing';window.__fakeRender();return 1})()`)
await sleep(200)
await press()
let c3 = await clicks()
const toast3 = await ev(`(()=>{const t=[...document.querySelectorAll('div,span')].map(e=>e.textContent||'').find(x=>/没找到|语音还没准备好/.test(x)&&x.length<80);return t||''})()`)
rec('转写中按主页键 → 安静跳过（不点按钮）', c3 === '[]', c3)
rec('转写中按主页键 → 不弹「没找到」', !/没找到/.test(toast3), toast3.slice(0, 40))

// ④ 按住说话：松开时点「停止并识别」
await ev(`(()=>{const k=window.__dshRemoteKeymap;const c=k.getConfig();k.setConfig({...c,voiceMode:'hold'});return 1})()`)
await sleep(300)
await ev(`(()=>{window.__fake.clicks=[];window.__fake.state='idle';window.__fakeRender();return 1})()`)
await sleep(200)
await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Home',code:'BrowserHome',keyCode:172,bubbles:true,cancelable:true}))`)
await sleep(400)
await ev(`document.dispatchEvent(new KeyboardEvent('keyup',{key:'Home',code:'BrowserHome',keyCode:172,bubbles:true,cancelable:true}))`)
await sleep(400)
let c4 = await clicks()
rec('按住说话：按下点「开始录音」', c4.includes('开始录音'), c4)
rec('按住说话：松开点「停止并识别」', c4.includes('停止并识别'), c4)
rec('按住说话：松开后没有再点一次「开始录音」', c4.split('开始录音').length - 1 === 1, c4)

// 清理
await ev(`(()=>{document.getElementById('fake-voice')?.remove();for(const b of document.querySelectorAll('[data-hide-me]')){b.removeAttribute('data-hide-me');b.style.display='';}return 1})()`)
await ev(`(()=>{const k=window.__dshRemoteKeymap;const c=k.getConfig();k.setConfig({...c,voiceMode:'toggle'});return 1})()`)

console.log(out.join('\n'))
const pass = out.filter((l) => l.startsWith('✔')).length
console.log(`\n${pass}/${out.length} 通过`)
try { const gone = cleanupSessions(SESSION_MARK); if (gone.length) console.log(`已清理测试会话：${gone.length} 个`) } catch {}
chrome.kill(); process.exit(pass === out.length ? 0 : 1)
