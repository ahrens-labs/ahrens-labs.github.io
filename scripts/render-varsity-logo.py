#!/usr/bin/env python3
"""Build Varsity Cup symbol logo + favicons from source artwork (transparent, no square tile)."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from pwa_icons import FAVICON_FILL, PWA_ANY_FILL, fit_square  # noqa: E402

IMG = ROOT / "img"
SOURCE_CANDIDATES = [
    IMG / "varsity-logo-source.png",
    Path("/home/matt/.cursor/projects/home-matt-git-ahrens-labs-github-io/assets/varsity-logo-source.png"),
    Path("/home/matt/.cursor/projects/home-matt-git-ahrens-labs-github-io/assets/varsity-logo-source.jpg"),
]
OUT_SYMBOL = IMG / "varsity-logo.png"
CANVAS = 512
FILL = 0.88
FAVICON_FILL = 0.9
ICON_180_FILL = 0.86

FAVICONS = [
    (48, FAVICON_FILL, "varsity-favicon-48.png"),
    (96, FAVICON_FILL, "varsity-favicon-96.png"),
    (128, FAVICON_FILL, "varsity-icon-128.png"),
    (180, ICON_180_FILL, "varsity-icon-180.png"),
]


def find_source() -> Path:
    for p in SOURCE_CANDIDATES:
        if p.is_file():
            return p
    raise FileNotFoundError("Missing varsity logo source (varsity-logo-source.png/.jpg)")


def key_background(r: np.ndarray, g: np.ndarray, b: np.ndarray) -> np.ndarray:
    rf, gf, bf = r.astype(np.float32), g.astype(np.float32), b.astype(np.float32)
    bright = (rf + gf + bf) / 3.0
    sat = np.maximum.reduce([np.abs(rf - gf), np.abs(gf - bf), np.abs(rf - bf)])
    mag = (rf > 160) & (bf > 160) & (gf < 120)
    white = (bright > 238) & (sat < 22)
    blue_tile = (bf > rf + 18) & (bf > gf + 10) & (bright > 40)
    black = (bright < 28) & (sat < 18)
    return mag | white | blue_tile | black


def load_symbol() -> Image.Image:
    src = find_source()
    arr = np.array(Image.open(src).convert("RGBA"))
    r, g, b, a = arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3]
    bg = key_background(r, g, b)
    arr[bg, 3] = 0
    im = Image.fromarray(arr, "RGBA")
    im = im.filter(ImageFilter.SHARPEN)
    bbox = im.getbbox()
    if not bbox:
        raise RuntimeError("Logo key produced empty image")
    return im.crop(bbox)


def fit_symbol(im: Image.Image, size: int, fill: float) -> Image.Image:
    return fit_square(im, size, fill=fill)


def main() -> None:
    sym = load_symbol()
    master = fit_symbol(sym, CANVAS, FILL)
    master.save(OUT_SYMBOL, "PNG")
    print("wrote", OUT_SYMBOL.relative_to(ROOT))
    for px, fill, name in FAVICONS:
        out = fit_symbol(sym, px, fill)
        path = IMG / name
        out.save(path, "PNG")
        print("wrote", path.relative_to(ROOT))


if __name__ == "__main__":
    main()