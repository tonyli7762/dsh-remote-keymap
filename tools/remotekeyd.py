#!/usr/bin/env python3
"""
遥控器按键守护（方案 B）：直接读 /dev/input/event*，把「物理键」翻译成浏览器里同名的按键，
通过 SSE 推给 DSH 网页里的 dsh-remote-keymap 插件。

为什么要它：
  浏览器路径下，输入法（ibus）会把遥控器的多数按键吃掉（keyCode 229 / Process），
  返回键在英文态则会变成 Backspace 去删字。读设备这一层拿到的永远是真键名。

用法：
  sg input -c "/usr/bin/python3 remotekeyd.py --grab --port 8941"
  curl -N http://127.0.0.1:8941/events      # 看实时按键流

--grab 会用 EVIOCGRAB 把设备独占：系统不再收到这些键（否则返回键仍会退格删字）。
"""
import argparse, collections, json, os, queue, select, struct, subprocess, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

EVENT_FMT = 'llHHi'
EVENT_SIZE = struct.calcsize(EVENT_FMT)  # 24 on x86_64
EV_KEY = 1
EVIOCGRAB = 0x40044590

# 实测（2026-12-06，Chromecast Remote 的 Keyboard 接口）：
#   Linux keycode -> 浏览器里「本应是」的按键
KEYMAP = {
    158: ('BrowserBack', 'BrowserBack', 166),      # 返回
    172: ('BrowserHome', 'BrowserHome', 172),      # 主页
    353: ('Enter', 'NumpadEnter', 13),             # OK
    103: ('ArrowUp', 'ArrowUp', 38),
    108: ('ArrowDown', 'ArrowDown', 40),
    105: ('ArrowLeft', 'ArrowLeft', 37),
    106: ('ArrowRight', 'ArrowRight', 39),
    113: ('AudioVolumeMute', 'AudioVolumeMute', 173),   # 静音
    115: ('AudioVolumeUp', 'AudioVolumeUp', 175),        # 音量+
    114: ('AudioVolumeDown', 'AudioVolumeDown', 174),    # 音量-
    588: ('Key588', 'Key588', 588),                # YouTube
    589: ('Key589', 'Key589', 589),                # NETFLIX
    152: ('Key152', 'Key152', 152),                # 电源
    426: ('Key426', 'Key426', 426),                # 输入源
}
LABEL = {158: '返回', 172: '主页', 353: 'OK', 103: '上', 108: '下', 105: '左', 106: '右',
         113: '静音', 115: '音量+', 114: '音量-', 588: 'YouTube', 589: 'NETFLIX',
         152: '电源', 426: '输入源'}
VOLUME_STEP = {'AudioVolumeUp': '+5%', 'AudioVolumeDown': '-5%'}

subs = {}          # cid -> Queue（cid 由页面生成，便于自检连接是否还活着）
subs_lock = threading.Lock()
SEQ = 0            # 递增序号：页面用它判断有没有漏事件
BOOT = os.urandom(4).hex()   # 本次进程标识：服务重启后序号归零，页面据此重置
RING = collections.deque(maxlen=300)   # 最近 300 条，供 /since 补发
last = {'at': None, 'name': None, 'code': None, 'grabbed': False, 'device': None}


def publish(payload):
    global SEQ
    SEQ += 1
    payload = {**payload, 'seq': SEQ, 'boot': BOOT}
    data = json.dumps(payload, ensure_ascii=False)
    with subs_lock:
        RING.append(payload)
        dead = []
        for cid, q in subs.items():
            try:
                q.put_nowait(data)
            except queue.Full:
                dead.append(cid)
        for cid in dead:
            subs.pop(cid, None)


def set_volume(spec):
    try:
        subprocess.run(['pactl', 'set-sink-volume', '@DEFAULT_SINK@', spec],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2)
    except Exception:
        pass


def device_is_video_remote(name):
    """
    判断是不是「Chromecast 四键电视遥控器」—— 它和遥控器语音键必须区分开。

    2026-12-09 实测（用户报「电脑把鼠标误认成遥控器语音输入设备」）：
    本机有两个名字里都带 `remote` 的设备：
      - `/dev/input/event15`  `Chromecast Remote Keyboard` ← 真身，语音键在这里（`KEY_BROWSER_HOME` 172）
      - `/dev/input/event17`  `Chromecast Remote`          ← 四键电视遥控器，key 能力位 **全 0**，只有按键，
                                                             不是键盘、没有语音键
    光按名字匹配 `remote` 会先撞上 event15（文件名排序），但一旦遥控器重枚举或换名，
    就会落到 event17 上 → 语音键永远收不到，表现为「遥控器语音键偶尔失灵」。

    判定：同名族里只有 **兼容性向上声明了 kbd** 的节点才是语音键节点
    （event15 `Handlers=sysrq kbd event15 leds`；event17 是 `Handlers=event17`，没有 kbd）。

    设备节点的 **名字** 必须从 `/proc/bus/input/devices` 读：`/sys/class/input/eventN/device/name`
    实际会穿透到父设备（event15/event16 都读成 "Chromecast Remote"，等于问不出这是哪个节点）。
    `ev` 能力字 = bit0 SYN + bit1 KEY(2) + bit2 REL(4) + bit3 ABS(8)，本函数不依赖它。
    """
    basename = os.path.basename(str(name))
    try:
        with open('/proc/bus/input/devices') as fh:
            blocks = fh.read().split('\n\n')
    except OSError:
        return False
    for blk in blocks:
        name_line = handle = None
        for line in blk.splitlines():
            if line.startswith('N: Name="'):
                name_line = line[len('N: Name="'):].rstrip('"')
            elif line.startswith('H: Handlers='):
                handle = line[len('H: Handlers='):]
        if not name_line or handle is None:
            continue
        tokens = handle.split()
        if basename not in tokens or 'kbd' not in tokens:
            continue
        if 'remote' in name_line.lower() or 'chromecast' in name_line.lower():
            return True
    return False


def device_is_keyboard(name):
    """
    判断一个 event 节点是不是「普通键盘」。

    为什么要判断：daemon 默认带 --grab，会**独占**设备 —— 被独占的设备，
    系统和其他程序再也收不到它的按键。如果误抓到笔记本/外接键盘，
    用户的打字就全废了（键进了遥控器通道，浏览器拿不到）。

    ★ 电视遥控器（event17 / event15）**不算**普通键盘：它们本来就是 daemon 要独占的对象，
    而且都在 /proc/bus/input/devices 里带 `sysrq kbd` 兼容性（event17 还声明了 KEY_ENTER），
    用「有没有 A/Z/Enter」判必然误杀。所以遥控器节点先走 device_is_video_remote() 放行。
    """
    try:
        with open(f'/sys/class/input/{name}/device/capabilities/key') as fh:
            caps = fh.read().strip()
    except OSError:
        # 有的节点（如 event17 Chromecast Remote）没有 capabilities/key（key 全 0）
        return False
    # capabilities 是空格分隔的多个 64 位十六进制字，**从高位到低位**排列，
    # 所以最后一个字才是 keycode 0..63（KEY_ENTER=28 / KEY_A=30 / KEY_Z=44 都在这一段）。
    try:
        words = caps.split()
        if not words:
            return False
        low = int(words[-1], 16)
    except (ValueError, IndexError):
        return False
    # KEY_A(30) / KEY_Z(44) / KEY_ENTER(28) 都有 → 是完整键盘
    has_a = bool(low >> 30 & 1)
    has_z = bool(low >> 44 & 1)
    has_enter = bool(low >> 28 & 1)
    return has_a and has_z and has_enter


def list_input_devices():
    """列出所有 event 设备：[(设备路径, 设备名)]。"""
    out = []
    try:
        names = sorted(os.listdir('/dev/input'))
    except OSError:
        return out
    for name in names:
        if not name.startswith('event'):
            continue
        path = f'/dev/input/{name}'
        if not os.path.exists(path):
            continue
        label = ''
        try:
            with open(f'/sys/class/input/{name}/device/name') as fh:
                label = fh.read().strip()
        except OSError:
            pass
        out.append((path, label))
    return out


# 遥控器设备名关键字（Chromecast Remote 匹配 remote/chromecast）
REMOTE_HINTS = ('remote', 'chromecast')
# ★ 必须**排除**的：AiMouse（鼠标语音输入）。它有自己的守护进程 + 自己的大模型，
#   名字里没有 remote，但用户报过「电脑把鼠标当成遥控器语音输入设备」——
#   一旦名字匹配逻辑被放宽，这里兜住，绝不让它进遥控器通道。
MOUSE_HINTS = ('aimouse', 'mouse')


def pick_input_device(explicit=None):
    """
    选一个按键设备。

    以前这里写死 /dev/input/event15，设备号一变（重插 USB、重启、蓝牙重连）
    就再也收不到任何按键了 —— 遥控器表现为「完全没反应」。

    现在分三档：
      ① 显式指定 --device → 用它（用户说了算）；
      ② 名字像遥控器（remote/chromecast）、**不是鼠标**、且是带 kbd 的那个节点 → 用它；
      ③ 都不满足 → **返回 None，一个都不抓**。
    第③档是硬要求：daemon 会独占设备，误抓普通键盘 = 用户打字全废。
    宁可收不到按键（报错明显），也不能悄悄抢走键盘。

    ★ 2026-12-09 用户报「把鼠标当成了遥控器语音输入设备」后补的三道闸：
      - AiMouse / *Mouse 一律跳过（鼠标的语音键走它自己的守护进程 + 自己的模型，不进这里）；
      - 「Chromecast Remote Mouse」(event16) 名字带 Mouse，被上一条挡掉；
      - 带 remote 名字但**没有 kbd** 的「Chromecast Remote」(event17，四键电视遥控器) 也跳过。
      全部命中才返回 event15「Chromecast Remote Keyboard」。
    """
    if explicit:
        return explicit
    devices = list_input_devices()
    if not devices:
        return None
    for path, label in devices:
        low = label.lower()
        if not any(h in low for h in REMOTE_HINTS):
            continue
        if any(h in low for h in MOUSE_HINTS) or label.lower().strip() == 'chromecast remote':
            continue
        return path
    return None


def reader(device, grab):
    fd = None
    while True:
        if fd is None:
            if not device:
                device = pick_input_device(None)
                if not device:
                    last['device'] = '(遥控器未连接：没找到名字像 remote/chromecast 的设备)'
                    last['grabbed'] = False
                    print(f'[remotekeyd] {last["device"]}，5 秒后重试', flush=True)
                    time.sleep(5)
                    continue
                # 兜底安全阀：就算走到这里，也不许抓普通键盘
                # ★ 电视遥控器先放行：它带 sysrq kbd 兼容性、还可能声明 KEY_ENTER，
                #   用「有 A/Z/Enter 就是键盘」判必然误杀 → 上一版就死在这里（event15 被拒）。
                if grab and not device_is_video_remote(device) and device_is_keyboard(os.path.basename(device)):
                    last['device'] = f'{device} (是普通键盘，拒绝独占)'
                    print(f'[remotekeyd] {last["device"]}，请用 --device 显式指定', flush=True)
                    device = None
                    time.sleep(5)
                    continue
            try:
                fd = os.open(device, os.O_RDONLY)
                if grab:
                    import fcntl
                    fcntl.ioctl(fd, EVIOCGRAB, 1)
                last['grabbed'] = bool(grab)
                last['device'] = device
                print(f'[remotekeyd] opened {device} grab={grab}', flush=True)
            except Exception as exc:
                last['device'] = f'{device} (open failed: {exc})'
                print(f'[remotekeyd] open {device} failed: {exc}', flush=True)
                # 设备号可能变了，重新挑一次
                device = None
                time.sleep(3)
                continue
        try:
            r, _, _ = select.select([fd], [], [], 1.0)
            if not r:
                continue
            raw = os.read(fd, EVENT_SIZE * 64)
        except OSError as exc:
            print(f'[remotekeyd] read error: {exc}', flush=True)
            try:
                os.close(fd)
            except Exception:
                pass
            fd = None
            time.sleep(2)
            continue
        for off in range(0, len(raw) - EVENT_SIZE + 1, EVENT_SIZE):
            sec, usec, etype, code, value = struct.unpack(EVENT_FMT, raw[off:off + EVENT_SIZE])
            if etype != EV_KEY or value not in (0, 1):
                continue
            # value==1 是按下，value==0 是松开。
            # 以前只转发「按下」，结果「按住说话」永远等不到松开事件 → 录音不会停。
            # Linux input 层本来就区分这两段，所以这里原样转发，客户端自己判断阶段。
            node = KEYMAP.get(code)
            if not node:
                payload = {'key': f'Key{code}', 'code': f'Key{code}', 'keyCode': code,
                           'label': f'未知({code})', 'raw': code, 'at': time.time()}
            else:
                key, cde, kc = node
                payload = {'key': key, 'code': cde, 'keyCode': kc,
                           'label': LABEL.get(code, key), 'raw': code, 'at': time.time()}
            payload['phase'] = 'down' if value == 1 else 'up'
            if payload['key'] in VOLUME_STEP and value == 1:
                threading.Thread(target=set_volume, args=(VOLUME_STEP[payload['key']],), daemon=True).start()
            last['at'] = payload['at']; last['name'] = payload['label']; last['code'] = payload['keyCode']
            print(f"[remotekeyd] {payload['label']} -> {payload['key']} ({payload['keyCode']}) {payload['phase']}", flush=True)
            publish(payload)


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def _cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_GET(self):
        if self.path.startswith('/healthz'):
            with subs_lock:
                cids = list(subs.keys())
            body = json.dumps({**last, 'subs': len(cids), 'cids': cids, 'seq': SEQ, 'boot': BOOT, 'keys': len(KEYMAP)}, ensure_ascii=False).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self._cors()
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path.startswith('/since'):
            from urllib.parse import urlparse, parse_qs
            qs = parse_qs(urlparse(self.path).query)
            try:
                since = int((qs.get('seq') or ['0'])[0])
            except ValueError:
                since = 0
            # 页面带着上一轮的 boot 来问：服务重启过 → 序号归零，从头给
            if (qs.get('boot') or [''])[0] != BOOT:
                since = 0
            with subs_lock:
                pending = [e for e in RING if e.get('seq', 0) > since]
            body = json.dumps({'seq': SEQ, 'boot': BOOT, 'events': pending}, ensure_ascii=False).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self._cors()
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path.startswith('/push'):
            # 调试用：GET /push?keyCode=166 —— 假装按了某个键（自测插件链路，无需真遥控器）
            from urllib.parse import urlparse, parse_qs
            qs = parse_qs(urlparse(self.path).query)
            try:
                kc = int((qs.get('keyCode') or ['0'])[0])
            except ValueError:
                kc = 0
            hit = None
            for code, (key, cde, kcode) in KEYMAP.items():
                if kcode == kc:
                    hit = {'key': key, 'code': cde, 'keyCode': kc, 'label': LABEL.get(code, key), 'raw': code, 'at': time.time()}
                    break
            if hit:
                last['at'] = hit['at']; last['name'] = hit['label']; last['code'] = kc
                publish(hit)
            body = json.dumps({'pushed': bool(hit), 'payload': hit}, ensure_ascii=False).encode()
            self.send_response(200 if hit else 400)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(body)))
            self._cors()
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path.startswith('/events'):
            from urllib.parse import urlparse, parse_qs
            cid = (parse_qs(urlparse(self.path).query).get('cid') or [''])[0] or str(id(self))
            q = queue.Queue(maxsize=100)
            with subs_lock:
                subs[cid] = q
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream; charset=utf-8')
            self.send_header('Cache-Control', 'no-cache')
            self.send_header('Connection', 'keep-alive')
            self._cors()
            self.end_headers()
            try:
                self.wfile.write(b': connected\n\n')
                self.wfile.flush()
                while True:
                    try:
                        data = q.get(timeout=15)
                        self.wfile.write(f'data: {data}\n\n'.encode())
                    except queue.Empty:
                        self.wfile.write(b': ping\n\n')
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError):
                pass
            finally:
                with subs_lock:
                    if subs.get(cid) is q:
                        subs.pop(cid, None)
            return
        self.send_response(404)
        self.send_header('Content-Length', '0')
        self.end_headers()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--device', default=None,
                    help='指定输入设备（如 /dev/input/event15）；默认只自动挑名字像 remote/chromecast 的设备')
    ap.add_argument('--port', type=int, default=8941)
    ap.add_argument('--grab', action='store_true')
    ap.add_argument('--list', action='store_true', help='列出可读的 event 设备后退出')
    args = ap.parse_args()
    if args.list:
        for path, label in list_input_devices():
            tags = []
            if device_is_video_remote(path):
                tags.append('[遥控器-占用对象]')
            elif device_is_keyboard(os.path.basename(path)):
                tags.append('[键盘-拒绝独占]')
            if any(h in label.lower() for h in MOUSE_HINTS):
                tags.append('[鼠标-不归本守护进程]')
            print(path, label + (' ' + ''.join(tags) if tags else ''))
        return
    chosen = pick_input_device(args.device)
    if chosen:
        if args.grab and not device_is_video_remote(chosen) and device_is_keyboard(os.path.basename(chosen)):
            print(f'[remotekeyd] ⚠ {chosen} 是普通键盘，--grab 会独占它导致正常打字失效', flush=True)
        print(f'[remotekeyd] 使用设备 {chosen}', flush=True)
    else:
        print('[remotekeyd] 遥控器未连接（没找到名字像 remote/chromecast 的设备），'
              '后台每 5 秒重试；如要强制指定请用 --device', flush=True)
    threading.Thread(target=reader, args=(chosen, args.grab), daemon=True).start()
    srv = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    srv.daemon_threads = True
    print(f'[remotekeyd] listening on 127.0.0.1:{args.port}', flush=True)
    srv.serve_forever()


if __name__ == '__main__':
    main()
