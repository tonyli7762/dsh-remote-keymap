#!/usr/bin/env bash
# 卸载 dsh-remote-keymap：删插件目录 + 从 cordis.patch.yml 与 package.json 里摘掉登记。
# 改文件前都先备份；重复执行安全。
set -euo pipefail

NAME="dsh-remote-keymap"
PROFILE="${DSH_PROFILE_DIR:-$HOME/.dsh/profiles/web}"
DEST="$PROFILE/node_modules/$NAME"
PATCH="$PROFILE/cordis.patch.yml"
PKG="$PROFILE/package.json"
STAMP="$(date +%Y%m%d-%H%M%S)"

if [ -d "$DEST" ]; then
  rm -rf "$DEST"
  echo "✔ 已删除 $DEST"
else
  echo "• $DEST 不存在，跳过"
fi

if grep -q "name: '$NAME'" "$PATCH" 2>/dev/null; then
  cp -p "$PATCH" "$PATCH.bak-keymap-$STAMP"
  python3 - "$PATCH" <<'PY'
import re, sys
path = sys.argv[1]
text = open(path, encoding='utf-8').read()
# 抹掉本插件的注释行 + insert 块（两行）
text = re.sub(r"\n# == dsh-remote-keymap[^\n]*\n- insert:\n    - id: remote-keymap\n      name: 'dsh-remote-keymap'\n", "\n", text)
open(path, 'w', encoding='utf-8').write(text)
PY
  echo "✔ 已从 cordis.patch.yml 摘掉（备份 $PATCH.bak-keymap-$STAMP）"
else
  echo "• cordis.patch.yml 里没有登记，跳过"
fi

if grep -q "\"$NAME\"" "$PKG" 2>/dev/null; then
  cp -p "$PKG" "$PKG.bak-keymap-$STAMP"
  python3 - "$PKG" "$NAME" <<'PY'
import json, sys
path, name = sys.argv[1], sys.argv[2]
data = json.load(open(path, encoding='utf-8'))
deps = data.get('dependencies', {})
deps.pop(name, None)
data['dependencies'] = {k: deps[k] for k in sorted(deps)}
with open(path, 'w', encoding='utf-8') as fh:
    json.dump(data, fh, ensure_ascii=False, indent=2)
    fh.write('\n')
PY
  echo "✔ 已从 package.json 摘掉依赖（备份 $PKG.bak-keymap-$STAMP）"
else
  echo "• package.json 里没有依赖，跳过"
fi

echo ""
echo "重启后生效：systemctl --user restart dsh-web"
