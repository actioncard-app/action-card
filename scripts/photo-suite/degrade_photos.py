"""Deterministic simulated handheld captures. Requires Pillow and NumPy."""
import json
import math
import shutil
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parents[2] / "test-docs/photo-suite"
SEED = 20261229


def capture(path, index):
    rng = np.random.default_rng([SEED, index])
    with Image.open(path) as original:
        page = original.convert("RGB")
    page.thumbnail((1350, 1800), Image.Resampling.LANCZOS)
    w, h = page.size
    y, x = np.ogrid[:h, :w]
    fold = y - (h * rng.uniform(.38, .66) + x * .015)
    grain = rng.normal(0, 1.7, (h, w)) - 13*np.exp(-(fold/4)**2) + 6*np.exp(-((fold-7)/6)**2)
    paper = Image.fromarray(np.clip(np.asarray(page) + grain[..., None], 0, 255).astype('uint8'))
    # Project the four corners of a tilted sheet through a pinhole camera.
    tilt = rng.uniform(4, 10)
    pitch = math.radians(tilt) * (-1 if index % 2 else 1)
    angle = [1.5, -2, 3, -1, 5, -6, 10, -10][index % 8]
    a = math.radians(angle)
    zoom = rng.uniform(.91, 1.025)
    # Leave room for the top corners when the phone is rolled sharply.
    zoom = min(zoom, 1.03 - abs(angle) * .016)
    matrix, rhs = [], []
    for u, v in [(0, 0), (w, 0), (w, h), (0, h)]:
        dx, dy = u-w/2, v-h/2
        scale = zoom / (1 + dy*math.sin(pitch)/(1.35*h))
        dy *= math.cos(pitch)
        X = w/2 + scale*(dx*math.cos(a)-dy*math.sin(a))
        Y = h/2 + scale*(dx*math.sin(a)+dy*math.cos(a))
        matrix += [[X,Y,1,0,0,0,-u*X,-u*Y], [0,0,0,X,Y,1,-v*X,-v*Y]]
        rhs += [u, v]
    warp = paper.convert("RGBA").transform((w,h), Image.Transform.PERSPECTIVE,
            np.linalg.solve(matrix, rhs), Image.Resampling.BICUBIC)
    desk = Image.new("RGB", (w,h), (149,119,94) if index % 2 else (115,108,101))
    desk.paste(warp, mask=warp)
    shadow = Image.new("L", (w,h))
    left = rng.uniform(-.4, .7)*w
    ImageDraw.Draw(shadow).rounded_rectangle((left, h*.54, left+w*.68, h*1.25), w*.12, 56)
    light = .99 - .12*x/w - .05*y/h - np.asarray(shadow.filter(ImageFilter.GaussianBlur(w*.09)))/255
    dim = index % 4 == 3
    blur = rng.uniform(.35, .93)
    pixels = np.asarray(desk.filter(ImageFilter.GaussianBlur(blur)))
    noise = rng.normal(0, 6 if dim else 3, (h,w))
    result = pixels * (light[...,None] * (.72 if dim else 1)) + noise[...,None]
    q = int(rng.integers(68, 86))
    jpg = OUT / "degraded" / (path.stem + ".jpg")
    Image.fromarray(np.clip(result, 0, 255).astype("uint8")).save(jpg, quality=q)
    return jpg, dict(tilt=tilt, rotation=angle, zoom=zoom, blur=blur, lowLight=dim, quality=q)


def main():
    for folder in ("degraded", "heic"):
        (OUT / folder).mkdir(exist_ok=True)
    encoder = shutil.which("sips") or shutil.which("heif-enc")
    # Some distributions ship heif-enc without its optional HEVC plugin.
    if encoder and encoder.endswith("heif-enc"):
        probe = subprocess.run([encoder, "--list-encoders"], capture_output=True, text=True)
        if "x265" not in probe.stdout + probe.stderr:
            try:
                import pillow_heif
                if pillow_heif.libheif_info().get("HEIF"):
                    pillow_heif.register_heif_opener()
                    encoder = "pillow_heif"
            except ImportError:
                pass
    pages = [p for letter in json.loads((OUT / "expected.json").read_text()) for p in letter["pages"]]
    records, errors = [], []
    for i, path in enumerate(pages):
        jpg, profile = capture(OUT / path, i)
        record = dict(clean=path, jpg=f"degraded/{jpg.name}", profile=profile)
        records.append(record)
        if encoder:
            dest = OUT / "heic" / (jpg.stem + ".heic")
            if encoder == "pillow_heif":
                with Image.open(jpg) as photo:
                    photo.save(dest, format="HEIF", quality=82)
                record["heic"] = f"heic/{dest.name}"
                continue
            cmd = ([encoder, "-q", "82", "-o", dest, jpg] if encoder.endswith("heif-enc")
                   else [encoder, "-s", "format", "heic", jpg, "--out", dest])
            proc = subprocess.run(cmd, capture_output=True, text=True)
            if proc.returncode or not dest.exists() or dest.stat().st_size < 100:
                errors.append([path, proc.stderr[-500:]])
            else:
                record["heic"] = f"heic/{dest.name}"
    status = "failed" if errors else "complete" if encoder else "unavailable"
    manifest = dict(seed=SEED, pages=records, jpegCount=len(records), encoder=encoder,
                    heicCount=sum("heic" in r for r in records), heicStatus=status, errors=errors)
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(len(records), "JPEG,", manifest["heicCount"], "HEIC", status)
    if errors:
        raise SystemExit(errors[0])


if __name__ == "__main__":
    main()
