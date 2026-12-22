#!/usr/bin/env python3
"""Export Mythvale lobby cover.webp from img/mythvale/cover.svg (16:9, cartoon scene, no title)."""
from __future__ import annotations

import io
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IMG = ROOT / "img" / "mythvale"
SRC = IMG / "cover.svg"
OUT = IMG / "cover.webp"
W, H = 1600, 900


def export_cairosvg() -> bool:
    try:
        import cairosvg
        from PIL import Image
    except ImportError:
        return False
    png = cairosvg.svg2png(url=str(SRC), output_width=W, output_height=H)
    im = Image.open(io.BytesIO(png)).convert("RGB")
    im.save(OUT, "WEBP", quality=90, method=6)
    return True


def export_rsvg() -> bool:
    if not shutil.which("rsvg-convert"):
        return False
    png = OUT.with_suffix(".png")
    subprocess.run(
        ["rsvg-convert", "-w", str(W), "-h", str(H), "-o", str(png), str(SRC)],
        check=True,
    )
    subprocess.run(
        ["convert", str(png), "-quality", "90", str(OUT)],
        check=True,
    )
    png.unlink(missing_ok=True)
    return True


def main() -> None:
    if not SRC.is_file():
        raise SystemExit(f"Missing {SRC}")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    if export_cairosvg() or export_rsvg():
        print(f"wrote {OUT.relative_to(ROOT)} ({W}x{H})")
        return
    raise SystemExit("Install cairosvg (pip) or librsvg2-bin (rsvg-convert) to render the SVG cover.")


if __name__ == "__main__":
    main()