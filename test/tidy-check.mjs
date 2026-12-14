// 口语整理规则的纯函数回归（不依赖浏览器）
import { readFileSync } from 'node:fs'
import assert from 'node:assert'

const src = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const start = src.indexOf('  const FILLER_SEP')
const end = src.indexOf('  /** 把刚回填的那一段从上一段里拆到独立一行')
assert.ok(start > 0 && end > start, 'slice anchors not found')
const code = src.slice(start, end)
const api = new Function(`${code}; return {
  stripFillers, parseFillerWords, tidySpoken, splitSentences, mergeTinySentences,
  stripConnectors, stripEnglishFillers, dedupeRepeated, normalizePunctuation,
}`)()

const FILLERS = '嗯,呃,额,唔,哎,唉,哦,噢,欸,诶'
const CONNECTORS = '然后呢,然后,那么,这个呢,那么呢,接下来呢,就是说,怎么说呢'
const tidy = (t) => api.tidySpoken(t, { fillerWords: FILLERS, connectors: CONNECTORS })

let pass = 0, fail = 0
const check = (name, got, want) => {
  if (got === want) { pass++; console.log(`✔ ${name}   [${JSON.stringify(got)}]`) }
  else { fail++; console.log(`✘ ${name}\n    得到 ${JSON.stringify(got)}\n    期望 ${JSON.stringify(want)}`) }
}

// ① 用户真实那段话（2026-12-14）
check('用户那段话整体整理',
  tidy('我再发一段话呃。我。我再发一段话。然后呢，你把我这段话里面你来分析一下。哪些是还可以再优化的？你把优化完的。Oh。发出来。然后呢，并把这个进入到一个看看提炼成一个什么规则。'),
  '我再发一段话。你把我这段话里面你来分析一下。哪些是还可以再优化的？你把优化完的发出来。并把这个进入到一个看看提炼成一个什么规则。')

// ② 水词
check('句首水词 + 正文', tidy('嗯，我今天去超市。'), '我今天去超市。')
check('句中水词', tidy('我觉得，嗯，这个不错。'), '我觉得，这个不错。')
check('紧贴正文的水词', tidy('我说呃。'), '我说。')
// 【2026-12-14 用户决定】整段只有水词 → 保留一个标点（不整段清空）
check('整段只有水词 → 保留一个标点', tidy('呃。'), '。')

// ③ 英文水词
check('英文水词单独成句 → 删', tidy('这是重点。Oh。'), '这是重点。')
check('英文水词混在正文里 → 保留', tidy('我说 OK 了。'), '我说 OK 了。')

// ④ 重复句
check('完全相同的句子只留最后一次', tidy('我去超市。我去超市。'), '我去超市。')
check('短句重复要保留', tidy('好。好。'), '好。好。')

// ⑤ 句首连接词
check('句首「然后呢」删掉', tidy('然后呢，你把优化完的发出来。'), '你把优化完的发出来。')
check('句中的「然后」保留', tidy('我想然后去。'), '我想然后去。')

// ⑥ 碎句合并
check('孤立碎片并回前句', tidy('这是重点。我。'), '这是重点。')
check('半截句 + 后续句合并', tidy('你把优化完的。发出来。'), '你把优化完的发出来。')
check('完整句不被碎片污染', tidy('我再发一段话。我。'), '我再发一段话。')

// ⑦ 标点
check('重复标点归一', tidy('真的吗？？'), '真的吗？')
check('逗号接句号', tidy('好，。行。'), '好。行。')

// ⑧ 不误伤
check('额度不被当水词', tidy('额度还剩多少。'), '额度还剩多少。')
check('额外的费用', tidy('这是额外的费用。'), '这是额外的费用。')
check('哎呦不错哦', tidy('哎呦不错哦。'), '哎呦不错哦。')
check('正常长句不动', tidy('把文件发我，我马上处理。'), '把文件发我，我马上处理。')
check('空串安全', tidy(''), '')

console.log(`\n${pass}/${pass + fail} 通过`)
process.exit(fail ? 1 : 0)
