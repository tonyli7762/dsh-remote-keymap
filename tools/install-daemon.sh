#!/usr/bin/env bash
# 给「最终用户」装本机按键服务（remotekeyd），一行搞定：
#
#   curl -fsSL https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/tools/install-daemon.sh | bash
#
# 与 tools/install-daemon.sh（给开发者从源码装）的区别：
#   - 本脚本**自己下载** remotekeyd.py，不假定源码在本机
#   - 默认**不 --grab**（独占设备；抓错会让键盘打字全废，要用户自己显式加 --grab）
#   - 装到 ~/.local/share/dsh-remote-keymap/，日志在 ~/.dsh-remote-keymap/logs/
#
# 参数（走 curl | bash 时用 bash -s -- 传）：
#   --grab      独占设备（更可靠，但抓错设备会让键盘失灵；装完可随时改）
#   --port N    端口，默认 8941
#   --uninstall 卸载（停服务、删单元与文件；不动 input 组）
#   --no-systemd 只下载文件，不装服务（自己手动跑）
set -euo pipefail

PORT=8941
GRAB=0
UNINSTALL=0
NO_SYSTEMD=0

while [ $# -gt 0 ]; do
  case "$1" in
    --grab) GRAB=1; shift ;;
    --port) PORT="${2:-8941}"; shift 2 ;;
    --uninstall) UNINSTALL=1; shift ;;
    --no-systemd) NO_SYSTEMD=1; shift ;;
    -h|--help) sed -n '2,18p' "$0"; exit 0 ;;
    *) echo "未知参数：$1" >&2; exit 2 ;;
  esac
done

NAME="dsh-remote-keymap"
HOME_DIR="$HOME/.local/share/$NAME"
LOG_DIR="$HOME/.dsh-remote-keymap/logs"
BIN="$HOME_DIR/remotekeyd.py"
UNIT_DIR="$HOME/.config/systemd/user"
UNIT="$UNIT_DIR/remotekeyd.service"
RAW_BASE="https://raw.githubusercontent.com/tonyli7762/dsh-remote-keymap/main/tools"

say() { printf '%s\n' "$*"; }
warn() { printf '⚠ %s\n' "$*" >&2; }
die() { printf '✘ %s\n' "$*" >&2; exit 1; }

# ── 卸载 ────────────────────────────────────────────────────────────
if [ "$UNINSTALL" = 1 ]; then
  say "卸载本机按键服务…"
  systemctl --user stop remotekeyd.service 2>/dev/null || true
  systemctl --user disable remotekeyd.service 2>/dev/null || true
  rm -f "$UNIT"
  systemctl --user daemon-reload 2>/dev/null || true
  rm -rf "$HOME_DIR"
  say "✔ 已卸载（日志保留在 $LOG_DIR，不需要可自行删除）"
  say "  想把用户移出 input 组：sudo gpasswd -d \"$(id -un)\" input"
  exit 0
fi

# ── 前置检查 ────────────────────────────────────────────────────────
[ "$(uname -s)" = "Linux" ] || die "本脚本只支持 Linux（读 /dev/input 需要它）。当前：$(uname -s)"
command -v python3 >/dev/null || die "缺 python3，请先装： sudo apt install python3"

if ! command -v curl >/dev/null && ! command -v wget >/dev/null; then
  die "缺 curl 或 wget，请先装： sudo apt install curl"
fi

mkdir -p "$HOME_DIR" "$LOG_DIR"

# ── 下载 daemon ─────────────────────────────────────────────────────
say "下载 remotekeyd.py …"
TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT
URL1="$RAW_BASE/remotekeyd.py"
URL2="https://cdn.jsdelivr.net/gh/tonyli7762/dsh-remote-keymap@main/tools/remotekeyd.py"
ok=0
for u in "$URL1" "$URL2"; do
  say "  尝试 $u"
  if command -v curl >/dev/null; then
    if curl -fsSL --max-time 30 "$u" -o "$TMP" 2>/dev/null && [ -s "$TMP" ]; then ok=1; break; fi
  else
    if wget -q -T 30 -O "$TMP" "$u" 2>/dev/null && [ -s "$TMP" ]; then ok=1; break; fi
  fi
done
[ "$ok" = 1 ] || die "两条源都下不来。请检查网络，或改用 npm 版： npx --yes dsh-remote-keymap-install-daemon"

python3 -c "import ast,sys; ast.parse(open(sys.argv[1],encoding='utf-8').read())" "$TMP" \
  || die "下载到的 remotekeyd.py 语法不对，可能被劫持或代理改写了，已中止"
install -m 0755 "$TMP" "$BIN"
say "✔ 已装到 $BIN"

# ── input 组 ────────────────────────────────────────────────────────
if id -nG | tr ' ' '\n' | grep -qx input; then
  say "✔ 当前用户已在 input 组"
else
  warn "当前用户不在 input 组，读不到 /dev/input。请执行（需要密码）："
  say "    sudo usermod -aG input \"$(id -un)\""
  say "  执行完**注销重新登录**（或重启）才生效。"
  say "  服务会先用 sg input 启动，但权限仍以组身份为准。"
fi

if [ "$NO_SYSTEMD" = 1 ]; then
  say ""
  say "已跳过 systemd。手动启动："
  say "  python3 $BIN --port $PORT"
  exit 0
fi

# ── systemd 用户单元 ────────────────────────────────────────────────
command -v systemctl >/dev/null || die "没有 systemctl，请用 --no-systemd 手动装"

GRAB_ARG=""
[ "$GRAB" = 1 ] && GRAB_ARG=" --grab"

mkdir -p "$UNIT_DIR"
cat > "$UNIT" <<UNITEOF
[Unit]
Description=Remote key daemon (Chromecast remote -> browser keys)
After=graphical-session.target

[Service]
Type=simple
# sg input：已运行的进程不会自动获得新组身份，这里显式用 input 组启动
ExecStart=/usr/bin/sg input -c "/usr/bin/python3 $BIN --port $PORT$GRAB_ARG"
Restart=always
RestartSec=3
StandardOutput=append:$LOG_DIR/remotekeyd.log
StandardError=append:$LOG_DIR/remotekeyd.log

[Install]
WantedBy=default.target
UNITEOF

systemctl --user daemon-reload
systemctl --user enable remotekeyd.service >/dev/null 2>&1 || true
systemctl --user restart remotekeyd.service
sleep 1

if systemctl --user is-active --quiet remotekeyd.service; then
  say "✔ 服务已启动，并设为开机自启"
else
  warn "服务没起来，最近日志："
  tail -15 "$LOG_DIR/remotekeyd.log" 2>/dev/null || true
  say "  手动排查： systemctl --user status remotekeyd"
  exit 1
fi

say ""
say "健康检查："
if command -v curl >/dev/null; then
  curl -s --max-time 3 "http://127.0.0.1:$PORT/healthz" || warn "(暂时没响应，看日志： tail -20 $LOG_DIR/remotekeyd.log)"
  say ""
fi
say ""
say "下一步：回到 DSH 设置页 →「遥控器按键映射」→ 把「按键来源」选成「本机服务」。"
say "不需要重启 DSH。"
if [ "$GRAB" = 0 ]; then
  say ""
  say "提示：本脚本默认没有独占设备。若发现按键仍被别处抢走，可改用："
  say "  curl -fsSL $RAW_BASE/install-daemon.sh | bash -s -- --grab --restart"
  say "（--grab 会让本服务独占遥控器设备；抓错设备可能让键盘失灵，随时可用 --uninstall 撤销）"
fi
