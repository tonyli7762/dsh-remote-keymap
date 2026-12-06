#!/usr/bin/env bash
# 安装「本机按键服务」：把遥控器按键从 /dev/input 直接读出来，绕开输入法劫持。
# 用法： bash tools/install-daemon.sh [--port 8941] [--grab] [--restart]
set -euo pipefail

PORT=8941
GRAB=0
RESTART=0
HERE="$(cd "$(dirname "$0")" && pwd)"
UNIT_DIR="$HOME/.config/systemd/user"
UNIT="$UNIT_DIR/remotekeyd.service"
LOG_DIR="$HOME/.dsh-remote-keymap/logs"

while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    --grab) GRAB=1; shift ;;
    --restart) RESTART=1; shift ;;
    -h|--help) sed -n '2,5p' "$0"; exit 0 ;;
    *) echo "未知参数：$1" >&2; exit 2 ;;
  esac
done

command -v python3 >/dev/null || { echo "缺 python3" >&2; exit 1; }

# 1) 输入组权限：读 /dev/input/event* 需要 input 组
if ! id -nG | tr ' ' '\n' | grep -qx input; then
  cat <<MSG
需要把当前用户加进 input 组才能读遥控器设备：
  sudo usermod -aG input "$(id -un)"
然后注销重新登录（或重新执行本脚本，脚本会用 sg 临时提权）。
MSG
fi

mkdir -p "$UNIT_DIR" "$LOG_DIR"

# 2) 写 systemd 用户单元
GRAB_ARG=""
[ "$GRAB" = 1 ] && GRAB_ARG=" --grab"
cat > "$UNIT" <<UNITEOF
[Unit]
Description=Remote key daemon (Chromecast remote -> browser keys)
After=graphical-session.target

[Service]
Type=simple
# sg input：已运行进程不会自动获得新组身份，这里显式用 input 组启动
ExecStart=/usr/bin/sg input -c "/usr/bin/python3 $HERE/remotekeyd.py --port $PORT$GRAB_ARG"
Restart=always
RestartSec=3
StandardOutput=append:$LOG_DIR/remotekeyd.log
StandardError=append:$LOG_DIR/remotekeyd.log

[Install]
WantedBy=default.target
UNITEOF

systemctl --user daemon-reload
if [ "$RESTART" = 1 ]; then
  systemctl --user restart remotekeyd.service
else
  systemctl --user enable --now remotekeyd.service
fi
sleep 1
systemctl --user --no-pager status remotekeyd.service | head -6 || true
echo
echo "健康检查： curl -s http://127.0.0.1:$PORT/healthz"
curl -s --max-time 3 "http://127.0.0.1:$PORT/healthz" || echo "(服务未响应，看日志： tail -20 $LOG_DIR/remotekeyd.log)"
