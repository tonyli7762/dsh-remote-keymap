#!/usr/bin/env python3
"""生成 README 首屏演示 GIF（无 ffmpeg）：遥控器图 + 逐帧高亮按键 + 中文说明。
素材：assets/remote-diagram-numbered.jpg（640×1415，1–14 号，黑键不编号）
用法：python3 tools/gen-demo-gif.py  → assets/demo.gif（6 帧 × 6 秒）
"""
from PIL import Image, ImageDraw, ImageFont
import pathlib

W, H = 720, 420
FRAME_MS = 6000          # 每帧停留 6 秒（用户 2026-12-12 要求）

remote = Image.open('assets/remote-diagram-numbered.jpg').convert('RGB')
CROP = (0, 120, 640, 1040)
SC = 0.40
crop = remote.crop(CROP).resize((int((CROP[2]-CROP[0]) * SC), int((CROP[3]-CROP[1]) * SC)), Image.LANCZOS)
OX, OY = 36, 30

BOLD = '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
REG = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
f_title = ImageFont.truetype(BOLD, 29)
f_body = ImageFont.truetype(REG, 18)
f_small = ImageFont.truetype(REG, 13)

def pos(x, y):
    return int((x - CROP[0]) * SC) + OX, int((y - CROP[1]) * SC) + OY

FRAMES = [
    ('遥控器 = 输入法', ['不用键盘，躺着也能说话 / 发送 / 改字'], None),
    ('←  移光标  /  进左边栏', ['输入框内：逐字左移', '到最左再按一次 → 跳进左侧边栏'], pos(75, 355)),
    ('↑  翻历史  /  选会话', ['主会话里：↑ 向上翻历史', '进了侧栏：↑ 向上选会话'], pos(200, 205)),
    ('→  移光标  /  进右边栏', ['输入框内：逐字右移', '到最右再按 → 开右侧边栏，进去后 ↑↓ 翻动'], pos(325, 355)),
    ('OK  发送', ['按一下，把输入框里的消息发出去'], pos(200, 355)),
    ('语音  自动续行', ['同一会话第二次说话 → 自动换行并编号', '自动断句、去掉「嗯 / 呃」等口水词'], None),
]

frames = []
for title, body_lines, hi in FRAMES:
    im = Image.new('RGB', (W, H), '#ffffff')
    d = ImageDraw.Draw(im)
    im.paste(crop, (OX, OY))
    if hi:
        cx, cy = hi
        for r, col in ((30, '#ffe08a'), (22, '#ffc107')):
            d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=col, width=5)
    d.text((296, 84), title, font=f_title, fill='#202124')
    for i, ln in enumerate(body_lines):
        d.text((296, 134 + i * 27), ln, font=f_body, fill='#5f6368')
    d.text((296, 380), 'github.com/tonyli7762/dsh-remote-keymap', font=f_small, fill='#9aa0a6')
    frames.append(im)

frames[0].save('assets/demo.gif', save_all=True, append_images=frames[1:], duration=FRAME_MS, loop=0, optimize=True)
print('saved assets/demo.gif', FRAME_MS, 'ms/frame', pathlib.Path('assets/demo.gif').stat().st_size, 'B')
