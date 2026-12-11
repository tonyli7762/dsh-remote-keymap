// 回归测试：默认绑定必须覆盖「浏览器看不到、只能靠本机服务」的键。
// 2026-12-11 真机事故：用户点「重置全部绑定与设置」后 OK 键发不出消息——
// 因为默认绑定里没有 send=Enter，而 remotekeyd --grab 让浏览器根本收不到 Enter。
import fs from 'node:fs'
import assert from 'node:assert'

const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const m = src.match(/bindings:\s*\{([\s\S]*?)\n\s*\},\n\s*\}\n/)
assert(m, '找不到 DEFAULT_CONFIG.bindings')

// 把对象字面量当数据读：去掉注释后 eval
const body = m[1].replace(/^\s*\/\/.*$/gm, '')
const bindings = new Function(`return ({${body}})`)()

const expect = {
  send: 'Enter',        // OK 键
  voice: 'BrowserHome', // 主页键
  deleteChar: 'BrowserBack',
  sidebar: 'ArrowLeft',
  sidebarRight: 'ArrowRight',
  scrollUp: 'ArrowUp',
  scrollDown: 'ArrowDown',
}

let pass = 0
let fail = 0
for (const [id, key] of Object.entries(expect)) {
  const ok = bindings[id]?.key === key
  console.log(`${ok ? 'PASS' : 'FAIL'} 默认绑定 ${id} = ${key}（实际 ${bindings[id]?.key ?? '缺失'}）`)
  ok ? pass++ : fail++
}

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
