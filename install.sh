#!/usr/bin/env bash
# 安装 dsh-remote-keymap 到当前 DSH 的 web profile。
#
#   bash install.sh            只安装（不重启，改动在下次重启后生效）
#   bash install.sh --restart  安装并重启 dsh-web（会中断正在跑的会话）
#   bash install.sh --dry-run  只打印将要做的事
#
# 安全：改 cordis.patch.yml 前自动备份；重复执行是幂等的（已存在则跳过）。
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NAME="dsh-remote-keymap"
PROFILE="${DSH_PROFILE_DIR:-$HOME/.dsh/profiles/web}"
DEST="$PROFILE/node_modules/$NAME"
PATCH="$PROFILE/cordis.patch.yml"
PKG="$PROFILE/package.json"
STAMP="$(date +%Y%m%d-%H%M%S)"

MODE="install"
for arg in "$@"; do
  case "$arg" in
    --restart) MODE="restart" ;;
    --dry-run) MODE="dry" ;;
    *) echo "未知参数：$arg" >&2; exit 2 ;;
  esac
done

say() { printf '%s\n' "$*"; }

say "源目录：$SRC"
say "目标：  $DEST"
[ -f "$SRC/lib/client.js" ] || { echo "✘ 没找到 lib/client.js，路径不对？" >&2; exit 1; }

if [ "$MODE" = "dry" ]; then
  say "[dry] 会复制 lib/ locale/ package.json README.md 到 $DEST"
  say "[dry] 会在 $PATCH 里插入插件块（已备份为 $PATCH.bak-keymap-$STAMP）"
  say "[dry] 会在 $PKG 里补上依赖 $NAME"
  exit 0
fi

# 1) 复制插件本体
mkdir -p "$DEST"
rm -rf "$DEST/lib" "$DEST/locale"
cp -r "$SRC/lib" "$SRC/locale" "$DEST/"
cp -f "$SRC/package.json" "$SRC/README.md" "$SRC/icon.svg" "$DEST/"
say "✔ 已复制到 $DEST"

# 2) 登记到 cordis.patch.yml（幂等）
if grep -q "name: '$NAME'" "$PATCH" 2>/dev/null; then
  say "• cordis.patch.yml 里已有 $NAME，跳过"
else
  cp -p "$PATCH" "$PATCH.bak-keymap-$STAMP"
  {
    printf '\n# == %s（遥控器按键映射，本机插件；%s）\n' "$NAME" "$(date +%Y-%m-%d)"
    printf -- '- insert:\n    - id: remote-keymap\n      name: '"'"'%s'"'"'\n' "$NAME"
  } >> "$PATCH"
  say "✔ 已登记到 cordis.patch.yml（备份 $PATCH.bak-keymap-$STAMP）"
fi

# 3) 补依赖（幂等；只是让下次 pnpm install 不会把它当成陌生人）
if grep -q "\"$NAME\"" "$PKG" 2>/dev/null; then
  say "• package.json 里已有依赖，跳过"
else
  cp -p "$PKG" "$PKG.bak-keymap-$STAMP"
  python3 - "$PKG" "$NAME" "$SRC" <<'PY'
import json, sys
path, name, src = sys.argv[1], sys.argv[2], sys.argv[3]
with open(path, encoding='utf-8') as fh:
    data = json.load(fh)
deps = data.setdefault('dependencies', {})
deps[name] = 'file:' + src
ordered = {k: deps[k] for k in sorted(deps)}
data['dependencies'] = ordered
with open(path, 'w', encoding='utf-8') as fh:
    json.dump(data, fh, ensure_ascii=False, indent=2)
    fh.write('\n')
PY
  say "✔ 已把 $NAME 写进 package.json（备份 $PKG.bak-keymap-$STAMP）"
fi

if [ "$MODE" = "restart" ]; then
  say "→ 重启 dsh-web（当前会话会中断，刷新页面即可回来）"
  systemctl --user restart dsh-web
  sleep 2
  systemctl --user is-active dsh-web || true
  say "刷新 http://127.0.0.1:3000 后，到 设置 → 通用 里找「遥控器按键映射」"
else
  say ""
  say "完成。要生效需要重启一次 dsh-web："
  say "  bash $SRC/install.sh --restart"
  say "（也可以自己执行： systemctl --user restart dsh-web）"
fi
