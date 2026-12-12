// 回归测试：语音阶段观察器（2026-12-13）——不依赖按键路径也能触发拆行/编号
import fs from 'node:fs'

const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const start = src.indexOf('    watchVoicePhase() {')
const end = src.indexOf('    startDaemon() {')
if (start < 0 || end < 0) throw new Error('找不到 watchVoicePhase')
const code = src.slice(start, end).replace(/\},?\s*$/, '}').replace('watchVoicePhase() {', 'function watchVoicePhase() {', 1)

let phase = 'idle'
let draft = ''
let ticks = []
let punctCalls = 0
const engine = {
  voiceDraftBefore: null,
  voiceStartedAt: 0,
  voiceStoppedAt: 0,
  punctArmedAt: 0,
  expectVoicePunct() { punctCalls += 1 },
}
const document = {
  querySelectorAll: () => [{ getClientRects: () => [{}], getAttribute: () => phase }],
}
const readDraft = () => draft
let timerFn = null
const setInterval = (fn) => { timerFn = fn; return 1 }

const run = new Function('engine', 'document', 'readDraft', 'setInterval',
  `${code}; return watchVoicePhase`)(engine, document, readDraft, setInterval)
run()
const tick = (p) => { phase = p; timerFn() }

let pass = 0, fail = 0
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}`) }

// ① 开始录音时快照草稿
draft = '1. 第一段。'
tick('recording')
ok('进入录音态：记下草稿快照', engine.voiceDraftBefore === '1. 第一段。')

// ② 结束录音 → 触发收尾
tick('idle')
ok('退出录音态：触发 expectVoicePunct', punctCalls === 1)

// ③ 1.5 秒内重复退出不重复触发（防抖）
tick('recording')
tick('idle')
ok('1.5s 内不重复触发', punctCalls === 1)

// ④ 超过 1.5 秒后可以再次触发
engine.punctArmedAt = Date.now() - 5000
tick('recording')
tick('idle')
ok('超过 1.5s 后可再次触发', punctCalls === 2)

// ⑤ idle→idle 不触发
const before = punctCalls
tick('idle')
tick('idle')
ok('idle→idle 不触发', punctCalls === before)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
