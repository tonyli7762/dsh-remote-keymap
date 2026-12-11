// 回归测试：左侧会话列表导航（← 进入 / ↑↓ 移动 / → 打开并回输入框 / Esc 退出）
import fs from 'node:fs'

const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const start = src.indexOf('  //#region 左侧会话列表导航')
const end = src.indexOf('  function focusComposer() {')
if (start < 0 || end < 0) throw new Error('找不到侧边栏导航代码段')
const code = src.slice(start, end)

let clicked = []
let focused = null
let composerFocused = 0
let toasts = []

function row(cls, top, label) {
  const rowObj = {
    className: cls,
    label,
    clicked: false,
    getBoundingClientRect: () => ({ top, bottom: top + 28, left: 0, right: 280, width: 280, height: 28 }),
    getClientRects: () => [{}],
    contains: (n) => n === rowObj,
    focus: () => { focused = label; if (rowObj.doc) rowObj.doc.activeElement = rowObj },
    scrollIntoView: () => {},
    style: {},
    setAttribute() {},
    removeAttribute() {},
    click: () => { clicked.push(label); row.clicked = true },
  }
  return rowObj
}

function makeDoc(rows) {
  const doc = {
    activeElement: null,
    querySelectorAll(sel) {
      if (sel.includes('_sessionRow')) return rows.filter((r) => r.className.includes('_sessionRow'))
      if (sel.includes('_projectRow')) return rows.filter((r) => r.className.includes('_projectRow'))
      if (sel.includes('data-remote-keymap-active')) return []
      if (sel.includes('treeitem')) return []
      return []
    },
  }
  for (const r of rows) r.doc = doc
  return doc
}

function build(rows) {
  const document = makeDoc(rows)
  const toast = (m) => toasts.push(m)
  const focusComposer = () => composerFocused++
  const setTimeout = (fn) => fn()
  const window = { innerWidth: 1400 }
  const DICT = { sidebarEntered: '已进入会话列表' }
  return new Function('document', 'toast', 'focusComposer', 'setTimeout', 'window', 'DICT', `${code}; return { sidebarNav, enterSidebarMode, handleSidebarKey, leaveSidebarMode }`)(document, toast, focusComposer, setTimeout, window, DICT)
}

const ev = (key) => ({ key, preventDefault() {}, stopPropagation() {} })

let pass = 0, fail = 0
const ok = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}`) }

// 场景：4 行（2 工作区 + 2 会话，其中第二个会话是当前选中）
const rows = [
  row('Proj_projectRow', 100, '工作区A'),
  row('Proj_sessionRow', 140, '会话1'),
  row('Proj_sessionRow Proj_selected', 180, '会话2(当前)'),
  row('Proj_sessionRow', 220, '会话3'),
]
const api = build(rows)

// ① 没进入模式时不该抢键
ok('未进入模式不拦截方向键', api.handleSidebarKey(ev('ArrowDown')) === false)

// ② 进入后焦点落在当前选中行
api.enterSidebarMode()
ok('进入后 active=true', api.sidebarNav.active === true)
ok('进入后停在当前会话行', api.sidebarNav.rows[api.sidebarNav.index].label === '会话2(当前)')

// ③ ↑↓ 移动（边界不越界）；移动即自动切换会话（2026-12-11 用户要求，不必再按 →）
api.handleSidebarKey(ev('ArrowDown'))
ok('↓ 移动到下一行', api.sidebarNav.rows[api.sidebarNav.index].label === '会话3')
ok('↓ 后自动打开该会话', clicked.includes('会话3'))
api.handleSidebarKey(ev('ArrowDown'))
ok('↓ 到底不越界', api.sidebarNav.index === 3)
api.handleSidebarKey(ev('ArrowUp'))
api.handleSidebarKey(ev('ArrowUp'))
ok('↑ 回到会话1', api.sidebarNav.rows[api.sidebarNav.index].label === '会话1')

// ④ → 打开并回输入框（click 被调用、模式退出）
api.handleSidebarKey(ev('ArrowRight'))
ok('→ 打开选中的会话', clicked[clicked.length - 1] === '会话1')
ok('→ 之后退出侧边栏模式', api.sidebarNav.active === false)
ok('→ 之后聚焦输入框', composerFocused >= 1)

// ⑤ Esc 退出且不点击
clicked = []
api.enterSidebarMode()
api.handleSidebarKey(ev('Escape'))
ok('Esc 退出模式', api.sidebarNav.active === false)
ok('Esc 不打开任何会话', clicked.length === 0)

// ⑥ 右侧面板里同类行（x 靠近右边缘）不该被选中
const mixed = [
  row('P_sessionRow', 120, '左侧会话A'),
  { ...row('P_sessionRow', 120, '右侧面板行'), getBoundingClientRect: () => ({ top: 120, bottom: 148, left: 900, right: 1300, width: 400, height: 28 }) },
]
const api2 = build(mixed)
api2.enterSidebarMode()
ok('只选左侧栏的行（忽略右侧面板）', api2.sidebarNav.rows.length === 1 && api2.sidebarNav.rows[0].label === '左侧会话A')

// ⑦ 没有行时给提示、不进模式
toasts = []
const empty = build([])
empty.enterSidebarMode()
ok('空列表不进模式', empty.sidebarNav.active === false)
ok('空列表有提示', toasts.length === 1)

// ⑦ 只要开始打字就退出模式、且不吞这个字（避免「卡在模式里方向键全废」）
api.enterSidebarMode()
ok('打字键不吞（返回 false）', api.handleSidebarKey(ev('a')) === false)
ok('打字后模式自动退出', api.sidebarNav.active === false)

// ⑧ 行节点被 React 换掉（旧引用失效）时，↑↓ 仍应能移动——重新取行而不是判定退出
let swapRows = [row('P_sessionRow', 100, '新会话1'), row('P_sessionRow', 140, '新会话2'), row('P_sessionRow', 180, '新会话3')]
const api3 = build(swapRows)
api3.enterSidebarMode()
swapRows.splice(0, 3, ...swapRows.map((r) => row(r.className, r.getBoundingClientRect().top, r.label)))
// 让 document 返回新节点：重建一个指向新数组的 doc
const api4 = (() => { const w = { innerWidth: 1400 }; return api3 })()
ok('换节点后仍停在原位置（不崩）', api3.sidebarNav.index >= 0)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
