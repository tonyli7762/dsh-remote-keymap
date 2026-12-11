#!/usr/bin/env python3
"""把「按键对照图」上的内置键码重排成 1..N 的顺序编号（用户 2026-12-10 要求）。
用法：python3 tools/gen-remote-diagram.py
输入：.tmp-gh/remote-embedded.jpg（旧图，含蓝色圆形键码徽章）
输出：assets/remote-diagram-numbered.jpg + 打印 code→序号 映射（写进 lib/client.js 的 KEY_NUMBERS）
"""
from PIL import Image, ImageDraw, ImageFont
import json, pathlib

# 徽章中心坐标（旧图上，读取顺序 = 1..N）与旧键码
# 2026-12-11 用户：遥控器上没有黑色麦克风键（原 8 号，raw=107）→ 去掉并整体重新编号 1..14
BADGES = [
    (196, 72, 103), (72, 198, 105), (195, 185, 353), (320, 198, 106), (581, 246, 115),
    (196, 324, 108), (581, 329, 114), (108, 422, 158), (107, 563, 172),
    (279, 556, 113), (104, 705, 588), (280, 703, 589), (102, 842, 152), (278, 842, 426),
]

src = pathlib.Path('.tmp-gh/remote-embedded.jpg')
out = pathlib.Path('assets/remote-diagram-numbered.jpg')
im = Image.open(src).convert('RGB')
d = ImageDraw.Draw(im)
font_path = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
mapping = {}
for i, (x, y, code) in enumerate(BADGES, start=1):
    r = 19
    d.ellipse((x - r, y - r, x + r, y + r), fill=(255, 255, 255))          # 白圈
    d.ellipse((x - r + 2, y - r + 2, x + r - 2, y + r - 2), fill=(31, 111, 235))  # 蓝底
    text = str(i)
    size = 20 if len(text) == 1 else 17
    font = ImageFont.truetype(font_path, size)
    box = d.textbbox((0, 0), text, font=font)
    d.text((x - (box[2] - box[0]) / 2 - box[0], y - (box[3] - box[1]) / 2 - box[1]), text, fill='white', font=font)
    mapping[str(code)] = i
im.save(out, quality=88, optimize=True)
print('saved', out, im.size)
print('KEY_NUMBERS =', json.dumps(mapping))
