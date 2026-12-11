// 回归测试：左方向键的「先左移、到头才进侧栏」判定（composerCaretAtStart）
import fs from 'node:fs'

const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const start = src.indexOf('  /** 当前可编辑的输入面')
const end = src.indexOf('  function focusComposer() {')
if (start < 0 || end < 0) throw new Error('找不到 activeEditable / composerCaretAtStart 代码段')
const code = src.slice(start, end)

function build({ text = 'hello', caret = 0, focusIn = true, hasEditor = true, collapsed = true, selection = true } = {}) {
  const textNode = { nodeType: 3 }
  const el = {
    contains: (n) => n === el || n === textNode,
    getClientRects: () => [{}],
    getAttribute: (name) => (name === 'contenteditable' ? 'true' : null),
    focus() {},
  }
  const document = {
    querySelectorAll: () => (hasEditor ? [el] : []),
    activeElement: focusIn ? el : { nodeType: 1 },
    createRange: () => ({
      selectNodeContents() {},
      setEnd(_n, offset) { this._end = offset },
      toString() { return text.slice(0, this._end ?? 0) },
    }),
  }
  const window = {
    getSelection: () =>
      selection
        ? {
            rangeCount: 1,
            getRangeAt: () => ({ collapsed, startContainer: textNode, startOffset: caret }),
          }
        : { rangeCount: 0 },
  }
  return new Function('document', 'window', `${code}; return { composerCaretAtStart }`)(document, window)
}

let pass = 0, fail = 0
const ok = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}`) }

ok('光标在开头 → true（该进侧栏）', build({ caret: 0 }).composerCaretAtStart() === true)
ok('光标在中间 → false（先左移）', build({ caret: 3 }).composerCaretAtStart() === false)
ok('有选区/非折叠 → false（先收选区）', build({ caret: 3, collapsed: false }).composerCaretAtStart() === false)
ok('焦点不在编辑器 → null（照常进侧栏）', build({ focusIn: false }).composerCaretAtStart() === null)
ok('页面上没有编辑器且焦点也不在编辑器 → null', build({ hasEditor: false, focusIn: false }).composerCaretAtStart() === null)
ok('拿不到 selection 时按「最左」处理', build({ selection: false }).composerCaretAtStart() === true)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
