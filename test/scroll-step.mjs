// 回归测试：主会话 ↑↓ 的翻页幅度锁在 30%（2026-12-11 用户：50% 一下跳太多、中间有断档）
import fs from 'node:fs'
const src = fs.readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const m = src.match(/body\.clientHeight \* (0\.\d+) \* \(actionId === 'scrollUp'/)
let pass = 0, fail = 0
const ok = (n, c) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}`) }
ok('能找到翻页幅度常量', Boolean(m))
const ratio = m ? parseFloat(m[1]) : 0
ok(`幅度在 0.25~0.35 之间（实际 ${ratio}）`, ratio >= 0.25 && ratio <= 0.35)
ok('滚动用 instant，避免连按叠加速度', src.includes("body.scrollBy({ top: delta, behavior: 'auto' })"))
// 模拟：可视高度 800 → 单次 240px，与 800 有 70% 重叠
const px = 800 * ratio
ok(`可视 800px 时单次翻 ${px}px（重叠 ${800 - px}px）`, Math.abs(px - 240) < 1)
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
