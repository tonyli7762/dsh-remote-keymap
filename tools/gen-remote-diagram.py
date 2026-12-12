#!/usr/bin/env python3
"""生成「遥控器按键对照图」：原始高清照片（docs/remote-photo.png）先缩到 640 宽，
再在缩好的图上按 640 坐标画 1..14 号徽章；黑色助理键不编号（实测不发键盘事件）。
用法：python3 tools/gen-remote-diagram.py
"""
from PIL import Image, ImageDraw, ImageFont
import json, pathlib

SRC = pathlib.Path('docs/remote-photo.png')
OUT = pathlib.Path('assets/remote-diagram-numbered.jpg')
W_OUT = 640

# (x, y, linux keycode) —— 坐标直接在 640 宽的输出图上
BADGES = [
    (200, 205, 103),   # 1  方向 上
    (75,  355, 105),   # 2  方向 左
    (200, 355, 353),   # 3  OK（中间）
    (325, 355, 106),   # 4  方向 右
    (585, 305, 115),   # 5  音量 +
    (200, 505, 108),   # 6  方向 下
    (585, 410, 114),   # 7  音量 −
    (105, 590, 158),   # 8  返回
    (105, 715, 172),   # 9  主页
    (262, 700, 113),   # 10 静音
    (105, 872, 588),   # 11 YouTube
    (275, 872, 589),   # 12 NETFLIX
    (105, 965, 152),   # 13 电源
    (275, 965, 426),   # 14 输入源
]
# 黑色助理键（约 275, 590）刻意不编号。

im = Image.open(SRC).convert('RGB')
im = im.resize((W_OUT, int(im.height * W_OUT / im.width)), Image.LANCZOS)
d = ImageDraw.Draw(im)
font_path = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
r = 20
mapping = {}
for i, (x, y, code) in enumerate(BADGES, start=1):
    d.ellipse((x - r, y - r, x + r, y + r), fill=(255, 255, 255))
    d.ellipse((x - r + 3, y - r + 3, x + r - 3, y + r - 3), fill=(31, 111, 235))
    text = str(i)
    font = ImageFont.truetype(font_path, 21 if len(text) == 1 else 18)
    box = d.textbbox((0, 0), text, font=font)
    d.text((x - (box[2] - box[0]) / 2 - box[0], y - (box[3] - box[1]) / 2 - box[1]), text, fill='white', font=font)
    mapping[str(code)] = i

im.save(OUT, quality=88, optimize=True)
print('saved', OUT, im.size)
print('KEY_NUMBERS =', json.dumps(mapping))
