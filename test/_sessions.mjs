// 测试辅助：自动清掉本次测试顺手创建的会话（只删「空会话」——体积小于 80KB、且是本次运行之后新建的）
import { readdirSync, statSync, rmSync } from 'node:fs'
import { join } from 'node:path'
const ROOT = '/home/li/.dsh/sessions/--home-li-harness-test--'
const snapshot = () => new Set(safeList())
function safeList() {
  try { return readdirSync(ROOT).filter((n) => n.startsWith('session-')) } catch { return [] }
}
export function markSessions() { return snapshot() }
export function cleanupSessions(before) {
  const removed = []
  for (const name of safeList()) {
    if (before.has(name)) continue
    const dir = join(ROOT, name)
    const file = join(dir, 'session.v4.jsonl.zstd')
    try {
      const size = statSync(file).size
      if (size > 80_000) continue // 有真实对话，绝不动
      rmSync(dir, { recursive: true, force: true })
      removed.push(name)
    } catch { /* 文件不存在就算了 */ }
  }
  return removed
}
