#!/usr/bin/env python3
"""生成 README 首屏演示 GIF（无 ffmpeg）：遥控器图 + 逐帧高亮按键 + 中文说明。
用法：python3 tools/gen-demo-gif.py  → assets/demo.gif
"""
from PIL import Image, ImageDraw, ImageFont
import pathlib

W, H = 720, 420
remote = Image.open('assets/remote-diagram-numbered.jpg').convert('RGB')
# 只取遥控器上半部分（方向键 + 麦克风区），放大到画布高度
crop = remote.crop((0, 0, 640, 700)).resize((int(640 * 0.62), int(700 * 0.62)), Image.LANCZOS)
BOLD = '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
REG = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
f_title = ImageFont.truetype(BOLD, 30)
f_body = ImageFont.truetype(REG, 20)
f_small = ImageFont.truetype(REG, 13)

# 原始坐标 → 裁剪缩放后坐标
SC = 0.62
def pos(x, y):
    return int(x * SC), int(y * SC)

FRAMES = [
    ('遥控器 = 输入法', '不用键盘，躺着也能说话 / 发送 / 改字', None),
    ('←  左侧会话栏', '光标已在最左，再按一次左键就跳进侧栏', pos(72, 198)),
    ('↑ ↓  直接切会话', '蓝框跟着走，停一下就切过去了', pos(196, 72)),
    ('→  右侧文件面板', '光标在草稿末尾，按右键打开右侧栏', pos(320, 198)),
    ('OK  发送', '和原来一样，按一下发消息', pos(195, 185)),
    ('语音键  说话', '说完自动断句、编号、去掉「嗯/呃」', pos(280, 414)),
]

frames = []
for title, body, hi in FRAMES:
    im = Image.new('RGB', (W, H), '#ffffff')
    d = ImageDraw.Draw(im)
    im.paste(crop, (30, 30))
    if hi:
        cx, cy = hi[0] + 30, hi[1] + 30
        for r, col in ((46, '#ffe08a'), (34, '#ffc107')):
            d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=col, width=5)
    x = 470
    d.text((x, 120), title, font=f_title, fill='#1a1a1a')
    # 正文按 16 字折行
    words = body
    line = ''
    y = 175
    for ch in words:
        if d.textlength(line + ch, font=f_body) > W - x - 30:
            d.text((x, y), line, font=f_body, fill='#5f6368')
            y += 30
            line = ch
        else:
            line += ch
    if line:
        d.text((x, y), line, font=f_body, fill='#5f6368')
    d.text((470, H - 60), 'github.com/tonyli7762/dsh-remote-keymap', font=f_small, fill='#9aa0a6')
    frames.append(im.convert('P', palette=Image.ADAPTIVE, colors=128))

out = pathlib.Path('assets/demo.gif')
frames[0].save(out, save_all=True, append_images=frames[1:], duration=3000, loop=0, optimize=True)
print('saved', out, out.stat().st_size, 'bytes', len(frames), 'frames')
