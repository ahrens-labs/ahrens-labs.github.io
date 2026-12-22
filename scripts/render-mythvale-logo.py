#!/usr/bin/env python3
"""Build Mythvale symbol PNGs + favicons from img/mythvale-symbol.svg."""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IMG = ROOT / "img"
SRC = IMG / "mythvale-symbol.svg"
OUT_LOGO = IMG / "mythvale-logo.png"

SIZES = [
    (16, "mythvale-favicon-16.png"),
    (32, "mythvale-favicon-32.png"),
    (48, "mythvale-favicon-48.png"),
    (96, "mythvale-favicon-96.png"),
    (128, "mythvale-favicon-128.png"),
    (180, "mythvale-icon-180.png"),
    (256, "mythvale-favicon-256.png"),
]


def render_png(size: int, dest: Path) -> None:
    subprocess.run(
        [
            "convert",
            "-background",
            "none",
            str(SRC),
            "-resize",
            f"{size}x{size}",
            str(dest),
        ],
        check=True,
    )


def main() -> None:
    if not SRC.is_file():
        raise SystemExit(f"Missing {SRC}")
    render_png(128, OUT_LOGO)
    print("wrote", OUT_LOGO.relative_to(ROOT))
    for px, name in SIZES:
        out = IMG / name
        render_png(px, out)
        print("wrote", out.relative_to(ROOT))
    myth_dir = IMG / "mythvale"
    myth_dir.mkdir(parents=True, exist_ok=True)
    for copy in ("mythvale-favicon-48.png", "mythvale-favicon-96.png", "mythvale-icon-180.png"):
        src = IMG / copy
        if src.is_file():
            (myth_dir / copy).write_bytes(src.read_bytes())


if __name__ == "__main__":
    main()