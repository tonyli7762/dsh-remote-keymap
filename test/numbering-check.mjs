/**
 * 离线测试：连续语音输入的分段编号算法（用户 2026-12-09 第 5 条需求）。
 *
 * 只验纯逻辑（numberVoiceSegments），不碰真实 DSH 页面 ——
 * 见 RULES 第二十二课：⛔ 不要在真实页面上点「新会话」这类改状态的按钮。
 *
 * 跑法：node test/numbering-check.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const src = readFileSync(join(here, '../lib/client.js'), 'utf8')

const storage = new Map()
let mod = null
globalThis.window = {
  localStorage: {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
  },
  addEventListener() {},
  __ModuleLoader__: {
    load({ id, factory }) {
      const fakeReact = {
        createElement: (...a) => a,
        useState: (v) => [v, () => {}],
        useEffect: () => {},
        useRef: (v) => ({ current: v }),
      }
      mod = factory((name) => (name === 'react' ? fakeReact : {}))
    },
  },
}
new Function('window', 'require', 'document', src)(
  globalThis.window,
  (n) => (n === 'react' ? {} : {}),
  {
    createElement: () => ({}),
    querySelector: () => null,
    querySelectorAll: () => [],
    head: { appendChild() {} },
    body: { appendChild() {} },
    addEventListener() {},
    removeEventListener() {},
  },
)

const { numberVoiceSegments: num } = mod.__test
const results = []
function check(name, ok, extra = '') {
  results.push({ name, ok, extra })
}

// 1. 只有一段时不该编号（还没到第 2 段）
check('单段不编号', num('第一段', 1) === null, String(num('第一段', 1)))

// 2. 两段 → 两段都编号
check('两段都编号', num('第一段\n第二段', 2) === '1. 第一段\n2. 第二段', String(num('第一段\n第二段', 2)))

// 3. 三段 → 三段都编号
check(
  '三段都编号',
  num('甲\n乙\n丙', 3) === '1. 甲\n2. 乙\n3. 丙',
  String(num('甲\n乙\n丙', 3)),
)

// 4. 幂等：已经有编号的再跑一次，不会变成「1. 1. 1.」
check(
  '幂等（已有编号不重复加）',
  num('1. 第一段\n2. 第二段', 2) === null,
  String(num('1. 第一段\n2. 第二段', 2)),
)

// 5. 部分已有编号：补上缺的
check(
  '部分已有编号 → 只补缺的那个',
  num('1. 第一段\n第二段', 2) === '1. 第一段\n2. 第二段',
  String(num('1. 第一段\n第二段', 2)),
)

// 6. 幂等的第二种形态：反复调用不产生变化
const once = num('甲\n乙', 2)
const twice = num(once, 2)
check('连续两次结果一致（不累加）', once === '1. 甲\n2. 乙' && twice === null, `${once} / ${twice}`)

// 7. 空行原样保留，且空行不算一段
check(
  '空行保留且不占编号',
  num('甲\n\n乙', 2) === '1. 甲\n\n2. 乙',
  JSON.stringify(num('甲\n\n乙', 2)),
)

// 8. 超过 n 段的不编号（用户手打的部分）
check(
  '超出段数不编号',
  num('甲\n乙\n丙', 2) === '1. 甲\n2. 乙\n丙',
  JSON.stringify(num('甲\n乙\n丙', 2)),
)

// 9. 空草稿 / 只有空白 → 不动
check('空草稿不编号', num('', 2) === null, String(num('', 2)))
check('纯空白不编号', num('   \n  ', 2) === null, JSON.stringify(num('   \n  ', 2)))

// 10. 中文顿号「、」和全角句点「．」也认
check(
  '认全角句点「．」',
  num('1．甲\n乙', 2) === '1．甲\n2. 乙',
  JSON.stringify(num('1．甲\n乙', 2)),
)
check(
  '认顿号「、」',
  num('1、甲\n乙', 2) === '1、甲\n2. 乙',
  JSON.stringify(num('1、甲\n乙', 2)),
)

// 11. 编号后行数不变（不插入多余空行）
const numbered = num('甲\n乙', 2)
check('编号后行数不变', numbered.split('\n').length === 2, JSON.stringify(numbered))

// 输出
let failed = 0
for (const r of results) {
  if (!r.ok) failed += 1
  console.log(`${r.ok ? '✔' : '✘'} ${r.name}${r.extra ? `   [${r.extra}]` : ''}`)
}
console.log(`\n${results.length - failed}/${results.length} 通过`)
process.exit(failed ? 1 : 0)
