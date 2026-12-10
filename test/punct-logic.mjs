// 纯逻辑验证：标点判定（不依赖浏览器）
import { readFileSync } from 'node:fs'
const src = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
// 从源码里抠出两个纯函数，直接在 Node 里跑，保证测的就是线上那份实现
const grab = (name) => {
  const i = src.indexOf(`function ${name}(`)
  if (i < 0) throw new Error(`找不到 ${name}`)
  let depth = 0, j = src.indexOf('{', i)
  const start = j
  for (; j < src.length; j++) {
    if (src[j] === '{') depth++
    else if (src[j] === '}') { depth--; if (depth === 0) break }
  }
  return src.slice(i, j + 1)
}
const END_PUNCT = src.match(/const END_PUNCT = (\/.*?\/)\s*\n/)[1]
const needsPunct = new Function(`const END_PUNCT = ${END_PUNCT};${grab('needsPunct')}; return needsPunct`)()

const cases = [
  ['你好世界', '。', true, '普通句子末尾补'],
  ['你好世界。', '。', false, '已有句号不重复补'],
  ['你好世界？', '。', false, '已有问号不补'],
  ['你好世界…', '。', false, '省略号不补'],
  ['你好世界\n', '。', true, '结尾换行仍要补'],
  ['', '。', false, '空草稿不补'],
  ['   ', '。', false, '全空格不补'],
  ['你好世界', '', false, '关闭时不补'],
  ['你好世界', undefined, false, '未配置不补'],
  // 2026-12-10 核对：END_PUNCT 已把 ，、；： 也算句末标点，避免补成「好的，。」——期望改 false
  ['好的，', '。', false, '逗号/分号也算句末，不再补句号'],
  ['真的吗！', '？', false, '已有叹号就不再补问号'],
]
let pass = 0
for (const [text, mark, want, why] of cases) {
  const got = needsPunct(text, mark)
  const ok = got === want
  if (ok) pass++
  console.log(`${ok ? '✔' : '✘'} ${why}   [${JSON.stringify(text)} + ${JSON.stringify(mark)} → ${got}]`)
}
console.log(`\n${pass}/${cases.length} 通过`)
process.exit(pass === cases.length ? 0 : 1)
