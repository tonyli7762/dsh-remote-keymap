// 验收（用户 2026-12-11 要求）：默认绑定 → 图上编号，必须与「学习」显示的编号一致
import fs from 'node:fs'
const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

// 取编号函数段
const start = src.indexOf('  const KEY_NUMBERS = ')
const end = src.indexOf('  /**\n   * 算「删掉光标前 n 个字符」')
const { keyNumber } = new Function(`${src.slice(start, end)}; return { keyNumber }`)()

// 取默认绑定
const b = src.match(/bindings:\s*\{([\s\S]*?)\n\s*\},\n\s*\}\n/)
const bindings = new Function(`return ({${b[1].replace(/^\s*\/\/.*$/gm, '')}})`)()

// 图上实际位置（重排后）：1上 2左 3OK 4右 5音量+ 6下 7音量- 8返回 9主页 10静音 11YouTube 12Netflix 13电源 14确认
const want = { scrollUp: 1, sidebar: 2, send: 3, sidebarRight: 4, scrollDown: 6, deleteChar: 8, voice: 9 }
let pass = 0, fail = 0
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}`) }
for (const [action, num] of Object.entries(want)) {
  const sig = bindings[action]
  const got = sig ? keyNumber({ key: sig.key, keyCode: sig.keyCode, raw: sig.raw ?? 0 }) : 0
  ok(`${action} 默认绑定「${sig?.key}」→ 图上 ${num} 号（实际 ${got}）`, got === num)
}
ok('图上没有 15 号（黑键已删）', !Object.values(bindings).some((s) => s && keyNumber({ keyCode: s.keyCode }) === 15))
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
