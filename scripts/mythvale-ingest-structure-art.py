#!/usr/bin/env python3
"""Crop generated structure art into transparent map tokens (PNG + WebP 256×256)."""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "img" / "mythvale" / "pieces"
DEFAULT_ASSETS = Path.home() / ".cursor" / "projects" / "home-matt-git-ahrens-labs-github-io" / "assets"
SIZE = 256
PAD = 0.08  # fraction of canvas margin

MAP = [
    ("dragon", "mythvale-structure-dragon-hoard"),
    ("unicorn", "mythvale-structure-unicorn-sanctum"),
    ("elf", "mythvale-structure-elf-outpost"),
    ("goblin", "mythvale-structure-goblin-warren"),
    ("phoenix", "mythvale-structure-phoenix-pyre"),
    ("griffin", "mythvale-structure-griffin-aerie"),
    ("kraken", "mythvale-structure-kraken-pool"),
    ("fairy", "mythvale-structure-fairy-shrine"),
    ("troll", "mythvale-structure-troll-bridge"),
    ("sphinx", "mythvale-structure-sphinx-obelisk"),
]


def find_source(assets: Path, stem: str) -> Path:
    for ext in (".png", ".jpg", ".jpeg", ".webp"):
        p = assets / f"{stem}{ext}"
        if p.is_file():
            return p
    raise FileNotFoundError(stem)


def key_background(im: Image.Image) -> Image.Image:
    im = im.convert("RGBA")
    px = im.load()
    w, h = im.size
    # Sample corners for background color.
    corners = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1]]
    bg = [0, 0, 0]
    for c in corners:
        bg[0] += c[0]
        bg[1] += c[1]
        bg[2] += c[2]
    n = max(1, len(corners))
    bg = tuple(v // n for v in bg)
    out = Image.new("RGBA", im.size)
    op = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            dr = abs(r - bg[0])
            dg = abs(g - bg[1])
            db = abs(b - bg[2])
            # Dark or near-corner keyed background → transparent.
            if (r + g + b) < 70 or (dr + dg + db) < 88:
                op[x, y] = (r, g, b, 0)
            else:
                op[x, y] = (r, g, b, 255)
    return out


def trim_alpha(im: Image.Image) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    return im.crop(bbox)


def fit_canvas(im: Image.Image) -> Image.Image:
    im = trim_alpha(im)
    max_side = max(im.size)
    inner = int(SIZE * (1 - PAD * 2))
    scale = inner / max_side
    nw = max(1, int(im.width * scale))
    nh = max(1, int(im.height * scale))
    im = im.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ox = (SIZE - nw) // 2
    oy = (SIZE - nh) // 2
    canvas.alpha_composite(im, (ox, oy))
    return canvas


def ingest_one(assets: Path, faction_id: str, stem: str) -> None:
    src = find_source(assets, stem)
    im = key_background(Image.open(src))
    im = fit_canvas(im)
    out_base = OUT / f"{faction_id}-structure"
    OUT.mkdir(parents=True, exist_ok=True)
    im.save(out_base.with_suffix(".png"), "PNG")
    im.save(out_base.with_suffix(".webp"), "WEBP", quality=92, method=6)
    print(f"wrote {out_base.with_suffix('.png').relative_to(ROOT)} ← {src.name}")


def main(argv: list[str]) -> None:
    assets = Path(argv[1]).resolve() if len(argv) > 1 else DEFAULT_ASSETS
    if not assets.is_dir():
        raise SystemExit(f"Missing assets dir {assets}")
    for fid, stem in MAP:
        ingest_one(assets, fid, stem)


if __name__ == "__main__":
    main(sys.argv)