#!/usr/bin/env bash
# 把仓库里的插件同步到 DSH profile 的 node_modules 副本（开发期"改完就能用"）。
# 用法：bin/deploy.sh [profile]   （默认 web）
# 说明：package.json 可能和仓库是硬链接，rsync 会直接跳过同一 inode；lib/ 等是独立副本，会被覆盖。
set -euo pipefail
PROFILE="${1:-web}"
SRC="$(cd "$(dirname "$0")/.." && pwd)"
DST="$HOME/.dsh/profiles/$PROFILE/node_modules/dsh-remote-keymap"
[ -d "$DST" ] || { echo "找不到 $DST —— 先装一次：dsh plugin --profile $PROFILE add dsh-remote-keymap"; exit 1; }
rsync -a --checksum \
  --exclude '.git' --exclude 'test' --exclude 'docs' --exclude 'backup' \
  --exclude 'node_modules' --exclude '.tmp-gh' --exclude '*.bak-*' --exclude '*.bak' \
  "$SRC/" "$DST/"
echo "已同步到 $DST"
node -e "console.log('副本版本:', require('$DST/package.json').version)"
