# -*- coding: utf-8 -*-
"""NewYears 应用图标/启动屏制作：
1) 本地去除源图右下角 "Z.AI生成" 水印（上方干净红色带羽化覆盖，保留圆角白角）
2) 全出血正方形 icon.png（供 capacitor-assets 生成自适应图标）
3) 2732 瓷灰底 + 圆角红灯笼卡片的 splash.png
"""
from PIL import Image, ImageChops, ImageDraw

SRC = 'apps/frontend/resources/icon-clean.jpg'
OUT = 'apps/frontend/resources'

im = Image.open(SRC).convert('RGB')
W, H = im.size
print('source size:', W, H)


def frac(v, total):
    return int(round(v * total))


# ---- 1) 去水印 ----
px0, py0, px1, py1 = frac(0.775, W), frac(0.875, H), W, H
patch_h = py1 - py0
src_y0 = py0 - patch_h - frac(0.02, H)
src = im.crop((px0, src_y0, px1, src_y0 + patch_h))

# 边缘羽化 mask（40px 渐变）
feather = 40
fm = Image.new('L', src.size, 255)
df = ImageDraw.Draw(fm)
for i in range(feather):
    a = int(255 * i / feather)
    df.rectangle([i, i, src.size[0] - 1 - i, src.size[1] - 1 - i], outline=a)

# 圆角白角保留 mask：patch 坐标系内画同心圆，角弧外保持原图
r = frac(0.088, W)
cx, cy = W - r, H - r
km = Image.new('L', src.size, 0)
dk = ImageDraw.Draw(km)
ccx, ccy = cx - px0, cy - py0  # 角弧圆心在 patch 内的坐标
dk.ellipse([ccx - int(r * 1.02), ccy - int(r * 1.02), ccx + int(r * 1.02), ccy + int(r * 1.02)], fill=0)
dk.ellipse([ccx - int(r * 0.96), ccy - int(r * 0.96), ccx + int(r * 0.96), ccy + int(r * 0.96)], fill=255)

mask = ImageChops.multiply(fm, km)
im.paste(src, (px0, py0), mask)
print('watermark patched at', (px0, py0, px1, py1))

# ---- 2) 全出血 icon.png ----
inset = frac(0.11, W)
icon = im.crop((inset, inset, W - inset, H - inset)).resize((1024, 1024), Image.LANCZOS)
icon.save(f'{OUT}/icon.png')
print('icon.png saved', icon.size)

# ---- 3) splash.png 2732 ----
CANVAS = 2732
canvas = Image.new('RGB', (CANVAS, CANVAS), (246, 245, 242))
card_size = 640
card = Image.open(f'{OUT}/icon.png').convert('RGB').resize((card_size, card_size), Image.LANCZOS)
rad = int(card_size * 0.22)
cm = Image.new('L', (card_size, card_size), 0)
dc = ImageDraw.Draw(cm)
dc.rounded_rectangle([0, 0, card_size - 1, card_size - 1], radius=rad, fill=255)
canvas.paste(card, ((CANVAS - card_size) // 2, int(CANVAS * 0.44) - card_size // 2), cm)
canvas.save(f'{OUT}/splash.png')
print('splash.png saved', canvas.size)
