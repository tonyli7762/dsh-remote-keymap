// 回归测试：findStopButton 不能把「停止生成」（中止运行中回合）当成「停止录音」。
// 做法：从 lib/client.js 里抠出 findStopButton 源码，在最小假 DOM 上跑。
import fs from 'node:fs'

const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const start = src.indexOf('  function findStopButton(selectors) {')
const end = src.indexOf('  /**\n   * 用浏览器原生的编辑命令改草稿', start)
if (start < 0 || end < 0) throw new Error('findStopButton 源码定位失败')
const code = src.slice(start, end)
const build = (doc) => new Function('document', `${code}; return findStopButton`)(doc)

function el({ label = '', disabled = false, hidden = false, voiceScope = false, nav = false } = {}) {
  const attrs = {}
  if (label) attrs['aria-label'] = label
  const node = {
    disabled, attrs, tag: 'BUTTON',
    getClientRects: () => (hidden ? [] : [{}]),
    getAttribute: (k) => attrs[k] ?? null,
    get textContent() { return label },
    closest(sel) {
      if (sel.includes('data-voice-activity')) return voiceScope ? { el: 'scope' } : null
      if (sel.includes('nav') || sel.includes('menu')) return nav ? { el: 'nav' } : null
      return null
    },
    id: label,
  }
  return node
}

function makeDocument() {
  const buttons = []
  return {
    _buttons: buttons,
    add: (b) => (buttons.push(b), b),
    querySelectorAll(sel) {
      if (sel === 'button,[role="button"]') return buttons
      const m = /aria-label\^?="([^"]+)"\]/.exec(sel)
      if (!m) return []
      const key = m[1]
      const prefix = sel.includes('^=')
      return buttons.filter((b) => {
        const l = b.attrs['aria-label'] ?? ''
        return prefix ? l.startsWith(key) : l === key
      })
    },
  }
}

let pass = 0, fail = 0
function check(name, elNode, expected) {
  const doc = makeDocument()
  if (elNode) doc.add(elNode)
  const got = build(doc)([])
  const ok = (got === null) === (expected === null)
  ok ? pass++ : fail++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} → ${got ? 'found:' + got.id : 'null'}`)
}

// ① 运行中回合的「停止生成」不能被当成录音停止
check('agentStop 停止生成', el({ label: '停止生成' }), null)
check('agentStop 停止回答', el({ label: '停止回答' }), null)
check('agentStop 停止运行', el({ label: '停止运行' }), null)
check('agentStop Stop generating', el({ label: 'Stop generating' }), null)
// ② 录音停止仍然要找到
check('voiceStop 停止并转写', el({ label: '停止并转写' }), 'found')
check('voiceStop 停止并识别', el({ label: '停止并识别' }), 'found')
check('voiceStop 停止录音', el({ label: '停止录音' }), 'found')
// ③ 语音容器里的「停止」也算
check('scoped 停止', el({ label: '停止', voiceScope: true }), 'found')
// ④ 隐藏按钮、导航里的按钮都不能命中
check('hidden 停止录音', el({ label: '停止录音', hidden: true }), null)
check('nav 停止录音', el({ label: '停止录音', nav: true }), null)
// ⑤ 两个都在：必须选录音那个
{
  const doc = makeDocument()
  doc.add(el({ label: '停止生成' }))
  doc.add(el({ label: '停止并转写' }))
  const got = build(doc)([])
  const ok = got && got.id === '停止并转写'
  ok ? pass++ : fail++
  console.log(`${ok ? 'PASS' : 'FAIL'} 同时存在时选录音按钮 → ${got ? got.id : 'null'}`)
}

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
