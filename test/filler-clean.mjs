// 回归：口水词清理的纯函数（stripFillers）
// 2026-12-14 用户实测「设置里勾了清理口水词，语音里的『嗯/呃』还在」→ 修了两处：
//   ① Lexical 异步提交 → cleanLastSegmentFillers 改为 await 后回读校验；
//   ② stripFillers 里 `out || src` 让「整段只有一个水词」清不掉 → 改为区分两种「空」。
import fs from 'node:fs'
const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const code = src.slice(src.indexOf('  const FILLER_SEP'), src.indexOf('  /** 把刚回填的那一段'))
const { stripFillers } = new Function(`${code}; return { stripFillers }`)()

const WORDS = '嗯,呃,额,唔,哎,唉,哦,噢,欸,诶'
const cases = [
  ['呃。那个我看设置页里面。', '那个我看设置页里面。'],
  ['嗯，那个我看设置页里面。', '那个我看设置页里面。'],
  ['呃那个我看设置页里面', '那个我看设置页里面'],
  // 【2026-12-14 用户决定】整段只有水词 → 保留一个标点（水词没了，这一段仍在）
  ['呃。', '。'],
  ['嗯，', '。'],
  ['嗯。测试', '测试'],
  ['呃呃呃测试', '测试'],
  ['嗯我是来查这个的', '我是来查这个的'],
  // 不能误删真词
  ['额度还剩多少', '额度还剩多少'],
  ['额外的费用', '额外的费用'],
  ['哎呦不错哦', '哎呦不错哦'],
]
let fail = 0
for (const [input, want] of cases) {
  const got = stripFillers(input, WORDS)
  const ok = got === want
  if (!ok) fail += 1
  console.log(`${ok ? 'PASS' : 'FAIL'} ${JSON.stringify(input)} → ${JSON.stringify(got)}${ok ? '' : ` (期望 ${JSON.stringify(want)})`}`)
}
console.log(fail ? `\n${fail} 条失败` : '\n全部通过')
process.exit(fail ? 1 : 0)
