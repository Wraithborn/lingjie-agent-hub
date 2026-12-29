#!/usr/bin/env python3
"""Generate the LingJie app icon (.icns) with Pillow + iconutil."""
import math, os, shutil, subprocess, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
BUILD = os.path.join(ROOT, "build")
ICONSET = os.path.join(BUILD, "AppIcon.iconset")
os.makedirs(BUILD, exist_ok=True)
shutil.rmtree(ICONSET, ignore_errors=True)
os.makedirs(ICONSET)

S = 1024
# --- gradient backplate -------------------------------------------------
top, bottom = (0x16, 0x1B, 0x3A), (0x0A, 0x0D, 0x1D)
grad = Image.new("RGB", (S, S))
px = grad.load()
for y in range(S):
    for x in range(S):
        t = (y * 0.75 + x * 0.25) / S
        px[x, y] = (int(top[0] + (bottom[0] - top[0]) * t),
                    int(top[1] + (bottom[1] - top[1]) * t),
                    int(top[2] + (bottom[2] - top[2]) * t))
canvas = grad.convert("RGBA")

# radial glow (top-left blue, bottom-right violet)
glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
gp = glow.load()
for y in range(0, S, 2):
    for x in range(0, S, 2):
        d1 = math.hypot(x - 250, y - 230) / 560.0
        d2 = math.hypot(x - 800, y - 820) / 600.0
        a1 = max(0.0, 1 - d1) ** 2
        a2 = max(0.0, 1 - d2) ** 2
        r = int(60 * a1 + 100 * a2)
        g = int(150 * a1 + 70 * a2)
        b = int(255 * a1 + 230 * a2)
        a = int(min(255, 190 * a1 + 150 * a2))
        for dy in range(2):
            for dx in range(2):
                if x + dx < S and y + dy < S:
                    gp[x + dx, y + dy] = (r, g, b, a)
canvas = Image.alpha_composite(canvas, glow.filter(ImageFilter.GaussianBlur(8)))

# orbital rings
rings = Image.new("RGBA", (S, S), (0, 0, 0, 0))
rd = ImageDraw.Draw(rings)
rd.ellipse((120, 170, 904, 860), outline=(120, 170, 255, 70), width=10)
rd.ellipse((170, 235, 854, 800), outline=(160, 130, 255, 46), width=5)
# highlight arc
for i in range(0, 110):
    a = math.radians(200 + i * 1.25)
    cx, cy = 512, 515
    rx, ry = 392, 345
    x = cx + rx * math.cos(a)
    y = cy + ry * math.sin(a)
    rd.ellipse((x - 8, y - 8, x + 8, y + 8), fill=(150, 200, 255, 210))
canvas = Image.alpha_composite(canvas, rings.filter(ImageFilter.GaussianBlur(1.2)))

# glow behind glyph
halo = Image.new("RGBA", (S, S), (0, 0, 0, 0))
hd = ImageDraw.Draw(halo)
hd.ellipse((300, 300, 724, 724), fill=(110, 150, 255, 110))
canvas = Image.alpha_composite(canvas, halo.filter(ImageFilter.GaussianBlur(70)))

# glyph 零 with soft shadow
font = None
for fp in ["/System/Library/Fonts/Hiragino Sans GB.ttc", "/System/Library/Fonts/STHeiti Medium.ttc", "/System/Library/Fonts/Songti.ttc"]:
    try:
        font = ImageFont.truetype(fp, 500)
        break
    except Exception:
        continue
if font is None:
    sys.exit("no CJK font available")
shadow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
sd = ImageDraw.Draw(shadow)
sd.text((512, 522), "零", font=font, fill=(0, 0, 0, 170), anchor="mm")
canvas = Image.alpha_composite(canvas, shadow.filter(ImageFilter.GaussianBlur(14)))

# glyph fill: vertical gradient white -> pale blue
glyph_mask = Image.new("L", (S, S), 0)
gd = ImageDraw.Draw(glyph_mask)
gd.text((512, 512), "零", font=font, fill=255, anchor="mm")
glyph = Image.new("RGBA", (S, S))
gpx = glyph.load()
for y in range(S):
    t = min(1.0, max(0.0, (y - 260) / 500.0))
    for x in range(S):
        if glyph_mask.getpixel((x, y)) > 0:
            gpx[x, y] = (int(255 - 40 * t), int(255 - 20 * t), int(255 - 0 * t), 255)
glyph.putalpha(glyph_mask)
canvas = Image.alpha_composite(canvas, glyph)

# subtle inner highlight on the backplate edge
edge = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ed = ImageDraw.Draw(edge)
ed.rounded_rectangle((10, 10, S - 10, S - 10), radius=226, outline=(255, 255, 255, 46), width=6)
canvas = Image.alpha_composite(canvas, edge)

# rounded mask (macOS Big Sur style ~22.37% corner radius)
mask = Image.new("L", (S, S), 0)
md = ImageDraw.Draw(mask)
md.rounded_rectangle((0, 0, S, S), radius=228, fill=255)
final = Image.new("RGBA", (S, S), (0, 0, 0, 0))
final.paste(canvas, (0, 0), mask)

for size in [16, 32, 128, 256, 512]:
    final.resize((size, size), Image.LANCZOS).save(os.path.join(ICONSET, f"icon_{size}x{size}.png"))
for size in [16, 32, 128, 256, 512]:
    final.resize((size * 2, size * 2), Image.LANCZOS).save(os.path.join(ICONSET, f"icon_{size}x{size}@2x.png"))

out = os.path.join(BUILD, "AppIcon.icns")
subprocess.run(["iconutil", "-c", "icns", ICONSET, "-o", out], check=True)
final.resize((512, 512), Image.LANCZOS).save(os.path.join(BUILD, "AppIcon-preview.png"))
print("wrote", out)
