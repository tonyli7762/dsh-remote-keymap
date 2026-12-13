// 回归：右侧面板滚动要落在「真正能滚」的那层（文件树的 explorerBody），不是外层 panelBody
import fs from 'node:fs'
const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const start = src.indexOf('  function rightScroller(panel)')
const end = src.indexOf('  function enterRightPanel() {')
if (start < 0) throw new Error('找不到 rightScroller')
const code = src.slice(start, end)

function el(cls, { left = 800, width = 600, height = 800, room = 0, overflowY = 'visible' } = {}) {
  return {
    className: cls,
    scrollHeight: height + room,
    clientHeight: height,
    getBoundingClientRect: () => ({ left, width, height, top: 0, right: left + width, bottom: height }),
    querySelectorAll() { return this.kids || [] },
  }
}

const inner = el('nArs4W_explorerBody', { left: 800, width: 600, height: 800, room: 1800, overflowY: 'auto' })
const outer = el('P3OORG_panelBody', { left: 780, width: 620, height: 900, room: 0, overflowY: 'visible' })
inner.kids = []; outer.kids = [inner]

const fn = new Function('getComputedStyle', 'window', `${code}; return rightScroller`)
const rightScroller = fn((e) => ({ overflowY: e.className.includes('explorerBody') ? 'auto' : 'visible' }), { innerWidth: 1400 })
const got = rightScroller(outer)
console.log(got === inner ? 'PASS 选到内部滚动容器' : 'FAIL 选错容器')
process.exit(got === inner ? 0 : 1)
