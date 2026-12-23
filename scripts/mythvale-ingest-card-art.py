#!/usr/bin/env python3
"""Resize generated card JPG/PNG from Cursor assets into img/mythvale/cards/*.webp."""
from __future__ import annotations

import re
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
CARDS_OUT = ROOT / "img" / "mythvale" / "cards"
RES_OUT = ROOT / "img" / "mythvale" / "resources"
ASSETS = Path.home() / ".cursor" / "projects" / "home-matt-git-ahrens-labs-github-io" / "assets"
CARD_W, CARD_H = 660, 920
ICON_SIZE = 256


def to_webp(src: Path, out: Path, size: tuple[int, int] | None = None) -> None:
    im = Image.open(src).convert("RGB")
    if size:
        im = im.resize(size, Image.Resampling.LANCZOS)
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out, "WEBP", quality=88, method=6)
    print(f"wrote {out.relative_to(ROOT)}")


def main(argv: list[str]) -> None:
    assets = Path(argv[1]).resolve() if len(argv) > 1 else ASSETS
    if not assets.is_dir():
        raise SystemExit(f"Missing assets dir {assets}")
    card_sources = sorted(assets.glob("mythvale-card-*.jpg")) + sorted(assets.glob("mythvale-card-*.png"))
    by_id: dict[str, Path] = {}
    for src in card_sources:
        rest = src.stem.replace("mythvale-card-", "", 1)
        # Card ids use underscores only; hyphens are Cursor duplicate suffixes (-2, -2-2, …).
        cid = rest.split("-", 1)[0]
        prev = by_id.get(cid)
        if not prev or src.stat().st_mtime > prev.stat().st_mtime:
            by_id[cid] = src
    for cid, src in sorted(by_id.items()):
        to_webp(src, CARDS_OUT / f"{cid}.webp", (CARD_W, CARD_H))
    for name in ("wood", "stone", "gold"):
        for ext in ("jpg", "png", "webp"):
            src = assets / f"mythvale-res-{name}.{ext}"
            if src.is_file():
                to_webp(src, RES_OUT / f"{name}.webp", (ICON_SIZE, ICON_SIZE))
                break


if __name__ == "__main__":
    main(sys.argv)