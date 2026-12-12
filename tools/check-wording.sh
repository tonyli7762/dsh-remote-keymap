#!/usr/bin/env bash
# 对外文案用词检查：禁止出现「电视 / 大屏 / 电视盒子 / 机顶盒」。
# 用法：bash tools/check-wording.sh  （发版门禁会自动调用）
set -uo pipefail
cd "$(dirname "$0")/.."
FILES=(
  README.md sponsor.html lib/client.js locale/zh.json locale/en.json
  docs/posts/v2ex.md docs/posts/reddit.md docs/posts/discussion.md
  docs/marketplace.md docs/awesome-pr/PR-BODY.md
  docs/awesome-pr/data-plugins-tonyli7762__dsh-remote-keymap.yml
)
bad=0
for f in "${FILES[@]}"; do
  [ -f "$f" ] || continue
  hits=$(grep -n "电视\|大屏\|机顶盒" "$f" | grep -v "禁用词\|禁止对外文案" || true)
  if [ -n "$hits" ]; then
    echo "⛔ $f 出现禁用词："
    echo "$hits" | sed 's/^/    /'
    bad=1
  fi
done
if [ "$bad" = 1 ]; then
  echo "⛔ 文案用词检查失败：对外文案统一用「谷歌遥控器」，不要写电视/大屏（见 RULES 第五十课）"
  exit 1
fi
echo "✅ 文案用词检查通过（无 电视/大屏/机顶盒）"
