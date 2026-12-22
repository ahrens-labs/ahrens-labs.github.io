#!/usr/bin/env python3
"""Varsity Cup lobby cover — bright cartoon athletes on a school-night gradient."""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
IMG = ROOT / "img" / "varsity"
CARDS = IMG / "cards"
OUT = IMG / "cover.webp"
W, H = 1600, 900


def _lerp(a: int, b: int, t: float) -> int:
    return int(a + (b - a) * t)


def gradient() -> Image.Image:
    im = Image.new("RGB", (W, H))
    pix = im.load()
    for y in range(H):
        for x in range(W):
            t = y / max(1, H - 1)
            r, g, b = _lerp(12, 42, t), _lerp(34, 88, t), _lerp(64, 138, t)
            vx = (x - W / 2) / (W / 2)
            vy = (y - H / 2) / (H / 2)
            v = min(1.0, (vx * vx + vy * vy) * 0.28)
            r, g, b = int(r * (1 - v * 0.35)), int(g * (1 - v * 0.35)), int(b * (1 - v * 0.35))
            pix[x, y] = (r, g, b)
    return im


def paste_athlete(base: Image.Image, path: Path, box: tuple[int, int, int, int]) -> Image.Image:
    if not path.is_file():
        return base
    im = Image.open(path).convert("RGBA")
    x0, y0, x1, y1 = box
    tw, th = x1 - x0, y1 - y0
    scale = min(tw / im.width, th / im.height)
    nw, nh = max(1, int(im.width * scale)), max(1, int(im.height * scale))
    im = im.resize((nw, nh), Image.Resampling.LANCZOS)
    tile = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    tile.alpha_composite(im, ((tw - nw) // 2, th - nh - int(th * 0.04)))
    shadow = Image.new("RGBA", base.size, (0, 0, 0, 0))
    sh = Image.new("RGBA", (tw, max(24, th // 8)), (0, 0, 0, 70))
    shadow.alpha_composite(sh, (x0 + 14, y0 + th - sh.height))
    shadow = shadow.filter(ImageFilter.GaussianBlur(14))
    base = Image.alpha_composite(base.convert("RGBA"), shadow)
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    layer.alpha_composite(tile, (x0, y0))
    return Image.alpha_composite(base, layer)


def main() -> None:
    base = gradient().convert("RGBA")
    dr = ImageDraw.Draw(base)
    for cx in (W * 0.22, W * 0.78):
        dr.ellipse((cx - 220, 30, cx + 220, 300), fill=(255, 230, 160, 28))
    athletes = [
        (CARDS / "pl_fb_qb.webp", (60, 240, 400, 860)),
        (CARDS / "pl_bbg_pg.webp", (350, 300, 700, 880)),
        (CARDS / "pl_soc_fw_g.webp", (900, 270, 1240, 850)),
        (CARDS / "pl_vb_set.webp", (1170, 230, 1560, 840)),
    ]
    for path, box in athletes:
        base = paste_athlete(base, path, box)
    dr = ImageDraw.Draw(base)
    dr.rectangle((0, H - 110, W, H), fill=(232, 185, 35, 235))
    dr.rectangle((0, 0, W, 10), fill=(31, 77, 140, 255))
    cx, cy = W // 2, 130
    dr.ellipse((cx - 56, cy - 36, cx + 56, cy + 44), fill=(245, 214, 92, 255), outline=(255, 255, 255, 220), width=4)
    dr.polygon([(cx - 38, cy + 46), (cx + 38, cy + 46), (cx + 22, cy + 108), (cx - 22, cy + 108)], fill=(214, 170, 58, 255))
    dr.rectangle((cx - 52, cy + 108, cx + 52, cy + 128), fill=(180, 140, 48, 255))
    out = base.convert("RGB")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    out.save(OUT, "WEBP", quality=88, method=6)
    print(f"wrote {OUT} ({out.size[0]}x{out.size[1]})")


if __name__ == "__main__":
    main()