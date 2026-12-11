// 验证方向键绑定「消息区向上翻/向下翻」后真的能滚动对话正文
import { markSessions, cleanupSessions } from './_sessions.mjs'
import { spawn, execSync } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
const PORT=9398, BASE='http://127.0.0.1:3000'
const TOKEN=execSync(`journalctl --user -u dsh-web --no-pager -o cat | grep -oE 'token=[A-Za-z0-9_-]+' | tail -1`,{encoding:'utf8'}).trim().split('=')[1]
const chrome=spawn('google-chrome',['--headless=new','--disable-gpu','--window-size=1280,900',`--remote-debugging-port=${PORT}`,'--user-data-dir=/home/li/harness-test/dsh-remote-keymap/.chrome-vs2','about:blank'],{stdio:'ignore'})
for(let i=0;i<40;i++){try{await fetch(`http://127.0.0.1:${PORT}/json/version`);break}catch{await sleep(300)}}
const tab=await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`,{method:'PUT'}).then(r=>r.json())
const ws=new WebSocket(tab.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}))
let id=0;const pend=new Map()
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.reject(new Error(m.error.message)):p.resolve(m.result)}})
const send=(method,params={})=>new Promise((resolve,reject)=>{const i=++id;pend.set(i,{resolve,reject});ws.send(JSON.stringify({id:i,method,params}))})
await send('Runtime.enable');await send('Page.enable');await send('Page.navigate',{url:`${BASE}/?token=${TOKEN}`});await sleep(6500)
const ev=async e=>{const o=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});if(o.exceptionDetails)return 'EXC '+JSON.stringify(o.exceptionDetails).slice(0,300);return o.result.value}
await ev(`(async()=>{const row=[...document.querySelectorAll('*')].find(e=>e.children.length<=3 && (e.innerText||'').trim()==='语音输入插件' && e.getClientRects().length);row?.click();await new Promise(r=>setTimeout(r,4000));return 1})()`)
await ev(`(()=>{const k=window.__dshRemoteKeymap;k.setConfig({...k.getConfig(),bindings:{scrollUp:{key:'ArrowUp',code:'',keyCode:38},scrollDown:{key:'ArrowDown',code:'',keyCode:40}}});return 1})()`)
await sleep(600)
const st = async () => (await ev(`window.__dshRemoteKeymap.whichScroller()`)) ?? { top: 0, max: 0 }
const a = await st()
// 会话打开时通常停在顶部，先往下翻再往上翻，两个方向才都能测到
await ev(`window.__dshRemoteKeymap.press('ArrowDown', 40)`); await sleep(800)
const b = await st()
await ev(`window.__dshRemoteKeymap.press('ArrowUp', 38)`); await sleep(800)
const c = await st()
console.log('起点', JSON.stringify(a)); console.log('按下', JSON.stringify(b)); console.log('按上', JSON.stringify(c))
if (a.max === 0) { console.log('SKIP: 打开的会话没有可滚动内容'); chrome.kill(); process.exit(0) }
console.log(b.top > a.top + 50 ? '✔ 向下翻有效' : '✘ 向下翻无效')
console.log(c.top < b.top - 50 ? '✔ 向上翻有效' : '✘ 向上翻无效')
const ok = (b.top > a.top + 50) && (c.top < b.top - 50)
console.log(ok ? '\n2/2 通过' : '\n0/2 通过')
try { const gone = cleanupSessions(SESSION_MARK); if (gone.length) console.log(`已清理本次测试创建的会话 ${gone.length} 个`) } catch {}
chrome.kill(); process.exit(ok ? 0 : 1)
