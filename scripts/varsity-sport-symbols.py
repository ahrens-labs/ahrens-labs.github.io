#!/usr/bin/env python3
"""Build one distinct round sport symbol per Varsity sport id (16 total)."""
from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance

ROOT = Path(__file__).resolve().parents[1]
IMG = ROOT / "img" / "varsity"

SPORT_IDS = [
    "football_b", "basketball_b", "basketball_g", "soccer_b", "soccer_g",
    "volleyball_g", "flag_g", "wrestling_b", "baseball_b", "softball_g",
    "track_b", "track_g", "xc_b", "xc_g", "gymnastics_g", "cheer_g",
]

# Legacy shared asset used as the paint source for each sport.
BASE = {
    "football_b": "football",
    "basketball_b": "basketball",
    "basketball_g": "basketball",
    "soccer_b": "soccer",
    "soccer_g": "soccer",
    "volleyball_g": "volleyball",
    "flag_g": "flag",
    "wrestling_b": "wrestling",
    "baseball_b": "baseball",
    "softball_g": "softball",
    "track_b": "track",
    "track_g": "track",
    "xc_b": "xc",
    "xc_g": "xc",
    "gymnastics_g": "gymnastics",
    "cheer_g": "volleyball",
}

# Distinct outer ring color per sport (visible at chip size).
RING = {
    "football_b": "#c45a11",
    "basketball_b": "#e65100",
    "basketball_g": "#ad1457",
    "soccer_b": "#2e7d32",
    "soccer_g": "#6a1b9a",
    "volleyball_g": "#1565c0",
    "flag_g": "#f9a825",
    "wrestling_b": "#b71c1c",
    "baseball_b": "#4e342e",
    "softball_g": "#ff8f00",
    "track_b": "#d32f2f",
    "track_g": "#00838f",
    "xc_b": "#33691e",
    "xc_g": "#558b2f",
    "gymnastics_g": "#7b1fa2",
    "cheer_g": "#ec407a",
}

BADGE = {
    "football_b": ("B", "#fff8e1"),
    "basketball_b": ("B", "#fff3e0"),
    "basketball_g": ("G", "#fce4ec"),
    "soccer_b": ("B", "#e8f5e9"),
    "soccer_g": ("G", "#f3e5f5"),
    "track_b": ("B", "#ffebee"),
    "track_g": ("G", "#e0f7fa"),
    "xc_b": ("B", "#f1f8e9"),
    "xc_g": ("G", "#dcedc8"),
    "cheer_g": ("♪", "#fff0f6"),
}


def hex_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def load_base(key: str) -> Image.Image:
    p = IMG / f"sport-{key}.webp"
    if not p.exists():
        raise FileNotFoundError(p)
    return Image.open(p).convert("RGBA")


def draw_ring_and_badge(im: Image.Image, sport_id: str) -> Image.Image:
    w, h = im.size
    side = min(w, h)
    out = Image.new("RGBA", (side, side), (255, 255, 255, 0))
    src = im.resize((side, side), Image.Resampling.LANCZOS)
    out.alpha_composite(src)
    layer = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    dr = ImageDraw.Draw(layer)
    ring = hex_rgb(RING[sport_id])
    dr.ellipse([4, 4, side - 5, side - 5], outline=(*ring, 255), width=14)
    badge = BADGE.get(sport_id)
    if badge:
        label, fill = badge
        bx1, by1, bx2, by2 = side - 52, 6, side - 6, 52
        dr.ellipse([bx1, by1, bx2, by2], fill=(*ring, 255), outline=(255, 255, 255, 240), width=3)
        dr.text((bx1 + 14 if len(label) == 1 else bx1 + 10, by1 + 10), label, fill=(255, 255, 255, 255))
    if sport_id == "cheer_g":
        dr.rounded_rectangle([side // 2 - 28, side - 42, side // 2 + 28, side - 12], radius=8, fill=(*ring, 220))
    return Image.alpha_composite(out, layer)


def draw_cheer(im: Image.Image, sport_id: str) -> Image.Image:
    w, h = im.size
    side = min(w, h)
    canvas = Image.new("RGBA", (side, side), (245, 248, 255, 255))
    dr = ImageDraw.Draw(canvas)
    ring = hex_rgb(RING[sport_id])
    cx, cy = side // 2, side // 2
    dr.ellipse([8, 8, side - 9, side - 9], outline=(*ring, 255), width=14)
    # Megaphone
    dr.polygon([(cx - 55, cy - 20), (cx + 35, cy - 45), (cx + 35, cy + 45), (cx - 55, cy + 20)], fill=(*ring, 255))
    dr.rectangle([cx - 75, cy - 12, cx - 55, cy + 12], fill=(60, 60, 60, 255))
    for ox in (-50, 50):
        for i in range(8):
            ang = i / 8 * 6.28
            px = cx + ox + int(math.cos(ang) * 22)
            py = cy + 50 + int(math.sin(ang) * 14)
            dr.ellipse([px - 5, py - 5, px + 5, py + 5], fill=(255, 213, 79, 255))
    dr.ellipse([side - 52, 6, side - 6, 52], fill=(*ring, 255), outline=(255, 255, 255, 240), width=3)
    dr.text((side - 38, 16), "♪", fill=(255, 255, 255, 255))
    return canvas


def build_one(sport_id: str) -> Image.Image:
    if sport_id == "cheer_g":
        return draw_cheer(load_base("volleyball"), sport_id)
    base = load_base(BASE[sport_id])
    im = draw_ring_and_badge(base, sport_id)
    if sport_id in ("softball_g",):
        im = ImageEnhance.Color(im).enhance(1.15)
    return im


def main() -> None:
    for sid in SPORT_IDS:
        out = IMG / f"sport-{sid}.webp"
        build_one(sid).save(out, "WEBP", quality=92, method=6)
        print("wrote", out.relative_to(ROOT))


if __name__ == "__main__":
    main()