#!/usr/bin/env python3
"""Build Mythvale symbol PNGs + favicons from generated painted source art (not vector shapes)."""
from __future__ import annotations

import sys
from collections import deque
from pathlib import Path

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from pwa_icons import FAVICON_FILL, fit_square  # noqa: E402

IMG = ROOT / "img"
ASSETS = Path.home() / ".cursor" / "projects" / "home-matt-git-ahrens-labs-github-io" / "assets"
SOURCE_CANDIDATES = [
    IMG / "mythvale-symbol-source.png",
    IMG / "mythvale-symbol-source.jpg",
    ASSETS / "mythvale-symbol-source.jpg",
    ASSETS / "mythvale-symbol-source.png",
]
OUT_SYMBOL = IMG / "mythvale-logo.png"
CANVAS = 512
FILL = 0.88
ICON_180_FILL = 0.86
KEY = (0, 255, 0)
KEY_TOL = 48


def is_chroma_key(r: int, g: int, b: int) -> bool:
    if abs(r - KEY[0]) <= KEY_TOL and abs(g - KEY[1]) <= KEY_TOL and abs(b - KEY[2]) <= KEY_TOL:
        return True
    return g > 130 and g > r + 22 and g > b + 22 and r < 150 and b < 150


SIZES = [
    (16, 0.9, "mythvale-favicon-16.png"),
    (32, 0.9, "mythvale-favicon-32.png"),
    (48, FAVICON_FILL, "mythvale-favicon-48.png"),
    (96, FAVICON_FILL, "mythvale-favicon-96.png"),
    (128, FAVICON_FILL, "mythvale-favicon-128.png"),
    (180, ICON_180_FILL, "mythvale-icon-180.png"),
    (256, FAVICON_FILL, "mythvale-favicon-256.png"),
]


def find_source() -> Path:
    for p in SOURCE_CANDIDATES:
        if p.is_file():
            return p
    raise FileNotFoundError("Missing mythvale-symbol-source.png/.jpg (generate, then save under img/)")


def key_to_alpha(im: Image.Image) -> Image.Image:
    im = im.convert("RGBA")
    px = im.load()
    w, h = im.size
    seen: set[tuple[int, int]] = set()
    q: deque[tuple[int, int]] = deque()
    for x in range(w):
        q.append((x, 0))
        q.append((x, h - 1))
    for y in range(1, h - 1):
        q.append((0, y))
        q.append((w - 1, y))
    while q:
        x, y = q.popleft()
        if (x, y) in seen or x < 0 or y < 0 or x >= w or y >= h:
            continue
        seen.add((x, y))
        r, g, b, a = px[x, y]
        if a < 8:
            continue
        if is_chroma_key(r, g, b):
            px[x, y] = (0, 0, 0, 0)
            q.extend(((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)))
    return im


def load_symbol() -> Image.Image:
    src = find_source()
    im = key_to_alpha(Image.open(src))
    im = im.filter(ImageFilter.SHARPEN)
    bbox = im.getbbox()
    if not bbox:
        raise RuntimeError("Chroma key produced empty symbol")
    return im.crop(bbox)


def main() -> None:
    sym = load_symbol()
    master = fit_square(sym, CANVAS, fill=FILL)
    master.save(OUT_SYMBOL, "PNG")
    print("wrote", OUT_SYMBOL.relative_to(ROOT))
    for px, fill, name in SIZES:
        out = fit_square(sym, px, fill=fill)
        path = IMG / name
        out.save(path, "PNG")
        print("wrote", path.relative_to(ROOT))
    myth_dir = IMG / "mythvale"
    myth_dir.mkdir(parents=True, exist_ok=True)
    for copy in ("mythvale-favicon-48.png", "mythvale-favicon-96.png", "mythvale-icon-180.png"):
        src = IMG / copy
        if src.is_file():
            (myth_dir / copy).write_bytes(src.read_bytes())


if __name__ == "__main__":
    main()