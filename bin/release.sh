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
# 只放「纯本地可复现」的测试：ime-check / type-check / idle-check / scroll-check / browser-verify
# 依赖实时 DSH 页面，偶发超时会让发版卡住，改为手动按需跑。
TESTS=(
  test/binding-numbers.mjs test/default-bindings.mjs test/key-numbers.mjs
  test/sidebar-nav.mjs test/sidebar-left-key.mjs test/sidebar-arrow-priority.mjs
  test/stop-button-fix.mjs test/scroll-step.mjs test/right-scroller.mjs test/filler-clean.mjs
  test/fillers-check.mjs test/tidy-check.mjs test/numbering-check.mjs test/punct-logic.mjs
)
for t in "${TESTS[@]}"; do
  [ -f "$t" ] || { echo "⛔ 缺少测试文件: $t"; exit 4; }
  node "$t" >/dev/null || { echo "⛔ 测试失败: $t（单独跑一次看详情）"; exit 4; }
done
echo "测试全绿（${#TESTS[@]} 个）"

# 对外文案用词红线（RULES 第五十课）
bash tools/check-wording.sh

# npm 包内容门禁：备份文件 / 投稿凭据 / 采集日志不能进 tarball
# ⚠️ npm 总会把 README* 收进包里（.gitignore、.npmignore、files 里的 !负向规则都拦不住，实测 2026-12-18），
#    所以根目录里不能留 README.md.bak-* 这种文件——只能挪到 .tmp-gh/bak/。
PACK_LIST=$(npm pack --dry-run 2>&1 | awk '/^npm notice [0-9]/ {sub(/^npm notice [0-9.]+[kMB]?B? /, ""); print}')
BAD=$(printf '%s\n' "$PACK_LIST" | grep -E '\.bak-|/\.secrets/|\.tmp-gh/|keylog\.jsonl' || true)
if [ -n "$BAD" ]; then
  echo "⛔ npm 包里混进了不该发布的文件："
  printf '%s\n' "$BAD"
  echo "   把备份挪到 .tmp-gh/bak/ 后重发（npm 会无条件带上 README*，ignore 规则拦不住）"
  exit 7
fi
echo "npm 包内容干净（$(printf '%s\n' "$PACK_LIST" | grep -c .) 个文件）"

git add -A
git commit -m "release: v$want" || echo "（无改动可提交）"
git push origin master:main

# npm 发布：遇到「staged 占位」不是失败，是上一次 publish 还在处理中，要等它落地/重试
publish_npm() {
  for i in 1 2 3 4 5 6; do
    if npm publish 2>&1 | tee /tmp/npm-publish.log | tail -n 2; then
      return 0
    fi
    if grep -q "previously staged" /tmp/npm-publish.log; then
      echo "… npm 说 $want 已被 staged 占用（上一次还在处理），等 30s 重试（$i/6）"
      sleep 30
      continue
    fi
    return 1
  done
  return 1
}
publish_npm || { echo "⛔ npm publish 失败，已停在本地提交+push（tag 未打）"; exit 5; }

# 发布后轮询 registry，确认版本真的可被安装（最多 3 分钟）
echo "… 等 registry 出现 $want"
for i in $(seq 1 18); do
  seen=$(curl -s -m 15 "https://registry.npmjs.org/dsh-remote-keymap?t=$(date +%s)" | node -e 'let t="";process.stdin.on("data",d=>t+=d).on("end",()=>{try{const j=JSON.parse(t);process.stdout.write(j.versions&&j.versions[process.argv[1]]?"yes":"no")}catch{process.stdout.write("no")}})' "$want")
  [ "$seen" = "yes" ] && { echo "✅ registry 已出现 $want"; break; }
  sleep 10
done
[ "$seen" = "yes" ] || { echo "⛔ 3 分钟内 registry 未出现 $want，先别关窗口，稍后手动核实"; exit 6; }

git tag "v$want"
git push origin "v$want"

# GitHub Release：gh CLI 走的就是网页端那套 API（RULES 第四十五课），免开浏览器。
# 发版说明优先读 docs/releases/v<版本>.md；没有就自动用提交清单兜底。
NOTES_FILE="docs/releases/v$want.md"
if [ -f "$NOTES_FILE" ]; then
  NOTES_ARGS=(--notes-file "$NOTES_FILE")
  # 标题沿用仓库旧风格：v<版本> · 一句话说清这版干了啥（取说明首行）
  HEADLINE=$(head -n 1 "$NOTES_FILE" | sed 's/^[[:space:]]*//')
  TITLE="v$want · $HEADLINE"
else
  PREV=$(git describe --tags --abbrev=0 "v$want^" 2>/dev/null || echo "")
  NOTES=$(git log --pretty='- %s' ${PREV:+"$PREV.."}"v$want" --no-merges)
  NOTES_ARGS=(--notes "$NOTES")
  TITLE="v$want"
fi
if command -v gh >/dev/null 2>&1; then
  if gh release view "v$want" >/dev/null 2>&1; then
    echo "（GitHub Release v$want 已存在，跳过）"
  else
    gh release create "v$want" --title "$TITLE" "${NOTES_ARGS[@]}" \
      && echo "✅ GitHub Release v$want 已建" \
      || echo "⚠️ GitHub Release 没建成，手动补：gh release create v$want --title v$want"
  fi
else
  echo "⚠️ 没装 gh，GitHub Release 要手动建：https://github.com/tonyli7762/dsh-remote-keymap/releases/new?tag=v$want"
fi
echo "✅ 已发布 v$want"
