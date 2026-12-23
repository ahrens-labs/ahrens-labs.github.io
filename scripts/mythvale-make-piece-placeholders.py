#!/usr/bin/env python3
"""Simple colored token placeholders until illustrated piece art ships."""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "img" / "mythvale" / "pieces"
SIZE = 128

FACTIONS = [
    ("dragon", "#c0392b"),
    ("unicorn", "#9b59b6"),
    ("elf", "#27ae60"),
    ("goblin", "#6c8d3b"),
    ("phoenix", "#e67e22"),
    ("griffin", "#2980b9"),
    ("kraken", "#16a085"),
    ("fairy", "#e056fd"),
    ("troll", "#7f5539"),
    ("sphinx", "#d4ac0d"),
]


def draw_token(name: str, color: str, label: str) -> None:
    im = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    margin = 8
    dr.ellipse((margin, margin, SIZE - margin, SIZE - margin), fill=color, outline="#1a0f2e", width=4)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 48)
    except OSError:
        font = ImageFont.load_default()
    bbox = dr.textbbox((0, 0), label, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    dr.text(((SIZE - tw) / 2, (SIZE - th) / 2 - 4), label, fill="#fff8e8", font=font)
    out = OUT / f"{name}.webp"
    out.parent.mkdir(parents=True, exist_ok=True)
    im.convert("RGB").save(out, "WEBP", quality=90)
    print(out.relative_to(ROOT))


def main() -> None:
    for fid, color in FACTIONS:
        draw_token(f"{fid}-warrior", color, fid[0].upper())
        draw_token(f"{fid}-structure", color, "B")


if __name__ == "__main__":
    main()