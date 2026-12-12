#!/usr/bin/env bash
# 发版：git 提交 + 推 GitHub + npm publish + 打 tag。
# ⛔ 只有用户明确说「把这个版本更新到仓库」才允许跑；默认 dry-run。
# 用法：bin/release.sh x.y.z [--yes]
set -euo pipefail
cd "$(dirname "$0")/.."

want="${1:-}"
yes="${2:-}"
[ -n "$want" ] || { echo "用法: bin/release.sh <版本号> [--yes]"; exit 2; }

have=$(node -p "require('./package.json').version")
echo "本地版本: $have  →  目标: $want"
if [ "$have" != "$want" ]; then
  echo "⛔ package.json 版本不是 $want，先改版本号再发"; exit 3
fi
if [ "$yes" != "--yes" ]; then
  echo "（dry-run）将执行："
  echo "  git add -A && git commit"
  echo "  git push origin master:main"
  echo "  npm publish"
  echo "  git tag v$want && git push origin v$want"
  echo "确认请加 --yes"
  exit 0
fi

node --check lib/client.js
# 只跑「稳定、纯本地」的回归测试；test/ 里还有一批调试脚本和联网脚本
# （debug-*.mjs / verify-market.mjs / smoke.mjs 等），它们依赖当时的环境，不能当发版门禁。
TESTS=(
  test/binding-numbers.mjs test/default-bindings.mjs test/key-numbers.mjs
  test/sidebar-nav.mjs test/sidebar-left-key.mjs test/sidebar-arrow-priority.mjs
  test/stop-button-fix.mjs test/scroll-step.mjs test/scroll-check.mjs
  test/fillers-check.mjs test/numbering-check.mjs test/punct-logic.mjs
  test/ime-check.mjs test/type-check.mjs test/idle-check.mjs test/shift-enter.mjs
)
for t in "${TESTS[@]}"; do
  [ -f "$t" ] || { echo "⛔ 缺少测试文件: $t"; exit 4; }
  node "$t" >/dev/null || { echo "⛔ 测试失败: $t（单独跑一次看详情）"; exit 4; }
done
echo "测试全绿（${#TESTS[@]} 个）"

git add -A
git commit -m "release: v$want" || echo "（无改动可提交）"
git push origin master:main
npm publish
git tag "v$want"
git push origin "v$want"
echo "✅ 已发布 v$want（GitHub Release 页面需在网页端创建）"
