#!/usr/bin/env python3
"""Resize generated piece art from Cursor assets into transparent img/mythvale/pieces/*.webp."""
from __future__ import annotations

import sys
from collections import deque
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "img" / "mythvale" / "pieces"
ASSETS = Path.home() / ".cursor" / "projects" / "home-matt-git-ahrens-labs-github-io" / "assets"
SIZE = 128
KEY = (0, 255, 0)
KEY_TOL = 42


def is_chroma_key(r: int, g: int, b: int) -> bool:
    if abs(r - KEY[0]) <= KEY_TOL and abs(g - KEY[1]) <= KEY_TOL and abs(b - KEY[2]) <= KEY_TOL:
        return True
    # JPEG / painted green screens (e.g. fairy warrior) — flood only from image edges.
    return g > 130 and g > r + 22 and g > b + 22 and r < 150 and b < 150


def strip_version_suffix(stem: str) -> str:
    rest = stem.replace("mythvale-piece-", "", 1)
    parts = rest.split("-")
    while len(parts) > 2 and parts[-1].isdigit():
        parts = parts[:-1]
    return "-".join(parts)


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


def trim_alpha(im: Image.Image, pad: int = 2) -> Image.Image:
    alpha = im.split()[-1]
    box = alpha.getbbox()
    if not box:
        return im
    im = im.crop(box)
    if pad <= 0:
        return im
    w, h = im.size
    canvas = Image.new("RGBA", (w + pad * 2, h + pad * 2), (0, 0, 0, 0))
    canvas.paste(im, (pad, pad), im)
    return canvas


def fit_symbol(im: Image.Image, size: int) -> Image.Image:
    im = trim_alpha(im)
    w, h = im.size
    if w < 1 or h < 1:
        return Image.new("RGBA", (size, size), (0, 0, 0, 0))
    scale = (size * 0.92) / max(w, h)
    nw = max(1, int(w * scale))
    nh = max(1, int(h * scale))
    im = im.resize((nw, nh), Image.Resampling.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(im, ((size - nw) // 2, (size - nh) // 2), im)
    return out


def to_webp(src: Path, out: Path) -> None:
    im = Image.open(src).convert("RGB")
    im = key_to_alpha(im)
    im = fit_symbol(im, SIZE)
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out, "WEBP", quality=92, method=6)
    print(f"wrote {out.relative_to(ROOT)}")


def main(argv: list[str]) -> None:
    assets = Path(argv[1]).resolve() if len(argv) > 1 else ASSETS
    if not assets.is_dir():
        raise SystemExit(f"Missing assets dir {assets}")
    by_name: dict[str, Path] = {}
    for ext in ("jpg", "jpeg", "png", "webp"):
        for src in sorted(assets.glob(f"mythvale-piece-*.{ext}")):
            name = strip_version_suffix(src.stem)
            prev = by_name.get(name)
            if not prev or src.stat().st_mtime > prev.stat().st_mtime:
                by_name[name] = src
    for name, src in sorted(by_name.items()):
        to_webp(src, OUT / f"{name}.webp")


if __name__ == "__main__":
    main(sys.argv)