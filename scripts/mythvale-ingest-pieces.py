#!/usr/bin/env python3
"""Resize generated piece JPGs from Cursor assets into img/mythvale/pieces/*.webp."""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "img" / "mythvale" / "pieces"
ASSETS = Path.home() / ".cursor" / "projects" / "home-matt-git-ahrens-labs-github-io" / "assets"
SIZE = 128


def to_webp(src: Path, out: Path) -> None:
    im = Image.open(src).convert("RGBA")
    im = im.resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    bg = Image.new("RGBA", (SIZE, SIZE), (255, 248, 232, 0))
    bg.paste(im, (0, 0), im if im.mode == "RGBA" else None)
    rgb = Image.new("RGB", (SIZE, SIZE), (255, 248, 232))
    rgb.paste(bg, mask=bg.split()[-1])
    out.parent.mkdir(parents=True, exist_ok=True)
    rgb.save(out, "WEBP", quality=90, method=6)
    print(f"wrote {out.relative_to(ROOT)}")


def main(argv: list[str]) -> None:
    assets = Path(argv[1]).resolve() if len(argv) > 1 else ASSETS
    if not assets.is_dir():
        raise SystemExit(f"Missing assets dir {assets}")
    for ext in ("jpg", "jpeg", "png", "webp"):
        for src in sorted(assets.glob(f"mythvale-piece-*.{ext}")):
            stem = src.stem.replace("mythvale-piece-", "")
            to_webp(src, OUT / f"{stem}.webp")


if __name__ == "__main__":
    main(sys.argv)