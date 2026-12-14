/**
 * 离线测试：语音口水词清理（用户 2026-12-10 需求）。
 * 只验纯逻辑（stripFillers / parseFillerWords），不碰真实页面。
 *
 * 跑法：node test/fillers-check.mjs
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

const { stripFillers: clean, parseFillerWords: parse } = mod.__test
const results = []
function check(name, ok, extra = '') {
  results.push({ name, ok, extra })
}

const list = parse('嗯,呃,额,唔,哎,唉,哦,噢,欸,诶')
check('词表解析：10 个词', list.length === 10, JSON.stringify(list))
check('词表解析：去重', parse('嗯,嗯，嗯;呃').length === 2, JSON.stringify(parse('嗯,嗯，嗯;呃')))
check('词表解析：长词优先', parse('呃,呃呃')[0] === '呃呃', JSON.stringify(parse('呃,呃呃')))

check('句首「嗯，」+ 正文', clean('嗯，我今天去超市', list) === '我今天去超市', clean('嗯，我今天去超市', list))
check('句首「嗯」不带标点', clean('嗯我明天再试', list) === '我明天再试', clean('嗯我明天再试', list))
check('句中「，嗯，」', clean('我觉得，嗯，这个不错', list) === '我觉得，这个不错', clean('我觉得，嗯，这个不错', list))
check('句尾「嗯」', clean('就这样吧嗯', list) === '就这样吧', clean('就这样吧嗯', list))
check('连续水词「嗯，呃，」', clean('嗯，呃，然后呢', list) === '然后呢', clean('嗯，呃，然后呢', list))
check('❗不碰词中间：额度', clean('额度不够用', list) === '额度不够用', clean('额度不够用', list))
check('❗不碰词中间：额头', clean('额头有点疼', list) === '额头有点疼', clean('额头有点疼', list))
check('❗不碰词中间：哦豁', clean('哦豁完了', list) === '哦豁完了', clean('哦豁完了', list))
// 【2026-12-14 改契约·二】原来断言「全是水词 → 保留原文（不删空）」，
// 用户实测报告「勾了清理口水词，语音里的嗯/呃还在输入框里」→ 那是 `out || src` 把原文退回来了。
// 中间版本改成「整段清空」，但用户 2026-12-14 又拍板：「一是改成保留一个标点吧」。
// 现在的行为：整段只有水词 → **保留一个标点**（水词没了，这一段仍然存在，
// 换行/编号逻辑才拿得到它，不会看着像「这段丢了」）。
check('全是水词 → 保留一个标点', clean('嗯嗯', list) === '。', JSON.stringify(clean('嗯嗯', list)))
check('整段只有一个水词+标点 → 保留一个标点', clean('呃。', list) === '。', JSON.stringify(clean('呃。', list)))
check('整段只有水词（带问号）→ 保留问号', clean('嗯？', list) === '？', JSON.stringify(clean('嗯？', list)))
check('空串安全', clean('', list) === '', JSON.stringify(clean('', list)))
check('自定义词表「那个」', clean('那个，我想问一下', parse('那个')) === '我想问一下', clean('那个，我想问一下', parse('那个')))
check('自定义词表「就是说」', clean('就是说，这个得改', parse('就是说')) === '这个得改', clean('就是说，这个得改', parse('就是说')))
check('词表为空 → 原样返回', clean('嗯，你好', []) === '嗯，你好', clean('嗯，你好', []))
check('不影响正常文本', clean('把文件发我', list) === '把文件发我', clean('把文件发我', list))

let failed = 0
for (const r of results) {
  if (!r.ok) failed += 1
  console.log(`${r.ok ? '✔' : '✘'} ${r.name}${r.extra ? `   [${r.extra}]` : ''}`)
}
console.log(`\n${results.length - failed}/${results.length} 通过`)
process.exit(failed ? 1 : 0)
