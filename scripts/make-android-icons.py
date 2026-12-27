#!/usr/bin/env python3
"""Generate the Android launcher icons and splash screens from the real LetterScan iOS app icon.
Source: ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png (1024x1024).
Run from the repo root: python3 scripts/make-android-icons.py
"""
from PIL import Image, ImageDraw
import os

SRC = 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'
RES = 'android/app/src/main/res'
src = Image.open(SRC).convert('RGB')
bg = src.getpixel((8, 8))  # the icon's teal background

DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}

def save(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, 'PNG', optimize=True)

for d, k in DENS.items():
    # legacy square + round icons (48dp)
    n = int(48 * k)
    icon = src.resize((n, n), Image.LANCZOS)
    save(icon, f'{RES}/mipmap-{d}/ic_launcher.png')
    big = src.resize((n * 4, n * 4), Image.LANCZOS)
    mask = Image.new('L', big.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, big.size[0] - 1, big.size[1] - 1), fill=255)
    rnd = Image.new('RGBA', big.size, (0, 0, 0, 0))
    rnd.paste(big, (0, 0), mask)
    save(rnd.resize((n, n), Image.LANCZOS), f'{RES}/mipmap-{d}/ic_launcher_round.png')
    # adaptive foreground (108dp canvas; the launcher mask shows the centre 72dp, safe zone 66dp).
    # Scale the full icon to 72dp so the whole document + check stays visible inside any mask shape.
    c = int(108 * k)
    fg = Image.new('RGBA', (c, c), bg + (255,))
    inner = int(72 * k)
    fg.paste(src.resize((inner, inner), Image.LANCZOS), ((c - inner) // 2, (c - inner) // 2))
    save(fg, f'{RES}/mipmap-{d}/ic_launcher_foreground.png')

# splash screens: LetterScan icon centred on the icon's teal background
SPLASH = {
    'drawable': (480, 320),
    'drawable-port-mdpi': (320, 480), 'drawable-port-hdpi': (480, 800), 'drawable-port-xhdpi': (720, 1280),
    'drawable-port-xxhdpi': (960, 1600), 'drawable-port-xxxhdpi': (1280, 1920),
    'drawable-land-mdpi': (480, 320), 'drawable-land-hdpi': (800, 480), 'drawable-land-xhdpi': (1280, 720),
    'drawable-land-xxhdpi': (1600, 960), 'drawable-land-xxxhdpi': (1920, 1280),
}
for folder, (w, h) in SPLASH.items():
    img = Image.new('RGB', (w, h), bg)
    n = int(min(w, h) * 0.38)
    img.paste(src.resize((n, n), Image.LANCZOS), ((w - n) // 2, (h - n) // 2))
    save(img, f'{RES}/{folder}/splash.png')

print('background', '#%02x%02x%02x' % bg)
