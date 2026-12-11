// 回归测试：按键编号 1..15 与学习结果标签一致
import fs from 'node:fs'
const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const start = src.indexOf('  const KEY_NUMBERS = ')
const end = src.indexOf('  /**\n   * 算「删掉光标前 n 个字符」')
const code = src.slice(start, end)
const { keyNumber, labelOf } = new Function(`${code}; return { keyNumber, labelOf }`)()

let pass = 0, fail = 0
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}`) }

ok('主页键 172 → 10', keyNumber({ key: 'BrowserHome', keyCode: 172 }) === 10)
ok('返回键 158 → 9', keyNumber({ key: 'BrowserBack', keyCode: 158 }) === 9)
ok('OK 键 353 → 3', keyNumber({ keyCode: 353 }) === 3)
ok('音量+ 115 → 5', keyNumber({ keyCode: 115 }) === 5)
ok('未知键 → 0', keyNumber({ key: 'F19', keyCode: 200 }) === 0)
ok('只给键名也能认（BrowserHome）', keyNumber({ key: 'BrowserHome', keyCode: 0 }) === 10)
ok('标签带编号：按键 10', labelOf({ key: 'BrowserHome', keyCode: 172 }).startsWith('按键 10'))
ok('未知键不带编号', !labelOf({ key: 'F19', keyCode: 200 }).startsWith('按键'))
ok('1..15 全覆盖', new Set(Object.values(new Function(`return ${code.match(/const KEY_NUMBERS = (\{[^}]*\})/)[1]}`)())).size === 15)

console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
