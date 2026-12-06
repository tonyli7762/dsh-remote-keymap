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


def reader(device, grab):
    fd = None
    while True:
        if fd is None:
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
            if etype != EV_KEY or value != 1:   # 只发按下（按住不重复）
                continue
            node = KEYMAP.get(code)
            if not node:
                payload = {'key': f'Key{code}', 'code': f'Key{code}', 'keyCode': code,
                           'label': f'未知({code})', 'raw': code, 'at': time.time()}
            else:
                key, cde, kc = node
                payload = {'key': key, 'code': cde, 'keyCode': kc,
                           'label': LABEL.get(code, key), 'raw': code, 'at': time.time()}
            if payload['key'] in VOLUME_STEP:
                threading.Thread(target=set_volume, args=(VOLUME_STEP[payload['key']],), daemon=True).start()
            last['at'] = payload['at']; last['name'] = payload['label']; last['code'] = payload['keyCode']
            print(f"[remotekeyd] {payload['label']} -> {payload['key']} ({payload['keyCode']})", flush=True)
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
    ap.add_argument('--device', default='/dev/input/event15')
    ap.add_argument('--port', type=int, default=8941)
    ap.add_argument('--grab', action='store_true')
    ap.add_argument('--list', action='store_true', help='列出可读的 event 设备后退出')
    args = ap.parse_args()
    if args.list:
        for name in sorted(os.listdir('/dev/input')):
            if not name.startswith('event'):
                continue
            try:
                p = f'/sys/class/input/{name}/device/name'
                print(name, open(p).read().strip())
            except Exception:
                pass
        return
    threading.Thread(target=reader, args=(args.device, args.grab), daemon=True).start()
    srv = ThreadingHTTPServer(('127.0.0.1', args.port), Handler)
    srv.daemon_threads = True
    print(f'[remotekeyd] listening on 127.0.0.1:{args.port}', flush=True)
    srv.serve_forever()


if __name__ == '__main__':
    main()
