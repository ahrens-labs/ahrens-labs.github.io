#!/usr/bin/env python3
"""Export Mythvale lobby cover.webp from illustrated cover-src (16:9, no title text)."""
from __future__ import annotations

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
IMG = ROOT / "img" / "mythvale"
SRC = IMG / "cover-src.jpg"
OUT = IMG / "cover.webp"
JPG = IMG / "cover.jpg"
W, H = 1600, 900


def export_cover(src: Path = SRC, out: Path = OUT) -> None:
    if not src.is_file():
        raise SystemExit(f"Missing {src} — add full illustrated cover art (16:9, no title text).")
    im = Image.open(src).convert("RGB")
    w, h = im.size
    target = W / H
    cur = w / h
    if cur > target:
        nw = int(h * target)
        left = (w - nw) // 2
        im = im.crop((left, 0, left + nw, h))
    else:
        nh = int(w / target)
        top = (h - nh) // 2
        im = im.crop((0, top, w, top + nh))
    im = im.resize((W, H), Image.Resampling.LANCZOS)
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out, "WEBP", quality=90, method=6)
    im.save(JPG, "JPEG", quality=92)
    print(f"wrote {out.relative_to(ROOT)} and {JPG.relative_to(ROOT)} ({W}x{H}) from {src.name}")


def main() -> None:
    export_cover()


if __name__ == "__main__":
    main()