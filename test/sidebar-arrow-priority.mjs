// 回归：方向键已绑动作（↑↓=翻历史）时，侧栏模式必须仍先拿到 ↑↓
import fs from 'node:fs'
const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const m = src.match(/    handleDaemonArrow\(sig\) \{([\s\S]*?)\n    \},\n/)
if (!m) throw new Error('找不到 handleDaemonArrow')
const body = m[1]
let sidebarCalls = 0, rightCalls = 0, actionForCalls = 0
const fake = {
  actionFor() { actionForCalls++; return { id: 'scrollUp' } }, // 模拟「↑ 已绑滚动」
}
const handleSidebarKey = () => { sidebarCalls++; return true }
const handleRightKey = () => { rightCalls++; return true }
const activeEditable = () => ({})
const composerCaretAtStart = () => false
const enterSidebarMode = () => {}
const moveCaret = () => true
const sidebarNav = { active: true }
const rightNav = { active: false }
const fn = new Function('sidebarNav', 'rightNav', 'handleSidebarKey', 'handleRightKey', 'activeEditable', 'composerCaretAtStart', 'enterSidebarMode', 'moveCaret', `return function(sig){${body}}`)
const call = fn(sidebarNav, rightNav, handleSidebarKey, handleRightKey, activeEditable, composerCaretAtStart, enterSidebarMode, moveCaret)
const r = call.call(fake, { key: 'ArrowUp' })
let pass = 0, fail = 0
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}`) }
ok('侧栏模式优先于已绑动作', r === true && sidebarCalls === 1)
ok('没有先走 actionFor', actionForCalls === 0)
ok('非模式才看绑定', (sidebarNav.active = false, call.call(fake, { key: 'ArrowUp' }) === false && actionForCalls === 1))
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
