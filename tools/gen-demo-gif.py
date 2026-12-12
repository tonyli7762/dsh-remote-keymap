#!/usr/bin/env python3
"""生成 README 首屏演示 GIF（无 ffmpeg）：遥控器图 + 逐帧高亮按键 + 中文说明。
素材：assets/remote-diagram-numbered.jpg（640×1415，1–14 号，黑键不编号）
用法：python3 tools/gen-demo-gif.py  → assets/demo.gif
"""
from PIL import Image, ImageDraw, ImageFont
import pathlib

W, H = 720, 420
FRAME_MS = 6000          # 每帧停留 6 秒（用户 2026-12-12 要求再放慢）

remote = Image.open('assets/remote-diagram-numbered.jpg').convert('RGB')
CROP = (0, 120, 640, 1040)                 # 只取遥控器本体
SC = 0.40                                   # 缩放比
crop = remote.crop(CROP).resize((int((CROP[2]-CROP[0]) * SC), int((CROP[3]-CROP[1]) * SC)), Image.LANCZOS)
OX, OY = 36, 30                             # 贴图偏移

BOLD = '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
REG = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
f_title = ImageFont.truetype(BOLD, 30)
f_body = ImageFont.truetype(REG, 20)
f_small = ImageFont.truetype(REG, 13)

def pos(x, y):
    """原图坐标 → 画布坐标"""
    return int((x - CROP[0]) * SC) + OX, int((y - CROP[1]) * SC) + OY

# 高亮位置对应新的 1–14 编号（见 assets/remote-diagram-numbered.jpg）
FRAMES = [
    ('遥控器 = 输入法', '不用键盘，躺着也能说话 / 发送 / 改字', None),
    ('←  左侧会话栏', '光标已在最左，再按一次左键就跳进侧栏', pos(75, 355)),   # 2
    ('↑ ↓  直接切会话', '蓝框跟着走，停一下就切过去了', pos(200, 205)),     # 1
    ('→  右侧文件面板', '光标在草稿末尾，按右键打开右侧栏', pos(325, 355)), # 4
    ('OK  发送', '和原来一样，按一下发消息', pos(200, 355)),                # 3
    ('主页键  说话', '说完自动断句、编号、去掉「嗯/呃」', pos(105, 715)),   # 9
]

frames = []
for title, body, hi in FRAMES:
    im = Image.new('RGB', (W, H), '#ffffff')
    d = ImageDraw.Draw(im)
    im.paste(crop, (OX, OY))
    if hi:
        cx, cy = hi[0] + 0, hi[1] + 0
        for r, col in ((46, '#ffe08a'), (34, '#ffc107')):
            d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=col, width=5)
    d.text((300, 90), title, font=f_title, fill='#202124')
    d.text((300, 140), body, font=f_body, fill='#5f6368')
    d.text((300, 380), 'github.com/tonyli7762/dsh-remote-keymap', font=f_small, fill='#9aa0a6')
    frames.append(im)

frames[0].save('assets/demo.gif', save_all=True, append_images=frames[1:], duration=FRAME_MS, loop=0, optimize=True)
print('saved assets/demo.gif', FRAME_MS, 'ms/frame', pathlib.Path('assets/demo.gif').stat().st_size, 'B')
