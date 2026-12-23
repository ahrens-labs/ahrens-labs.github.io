#!/usr/bin/env python3
"""Fallback flat structure tokens (PNG + WebP). Prefer illustrated art via mythvale-ingest-structure-art.py."""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "img" / "mythvale" / "pieces"
SIZE = 256
INK = "#1a0f2e"
PAPER = "#fff8e8"
WARM = "#f5deb3"
SHADOW = "#2d1f3d"
MID = "#4a3728"

FACTIONS: list[tuple[str, str, str]] = [
    ("dragon", "#c0392b", "hoard"),
    ("unicorn", "#9b59b6", "sanctum"),
    ("elf", "#27ae60", "outpost"),
    ("goblin", "#6c8d3b", "warren"),
    ("phoenix", "#e67e22", "pyre"),
    ("griffin", "#2980b9", "aerie"),
    ("kraken", "#16a085", "pool"),
    ("fairy", "#e056fd", "shrine"),
    ("troll", "#7f5539", "bridge"),
    ("sphinx", "#d4ac0d", "obelisk"),
]


def hex_rgb(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def lighten(hex_color: str, amt: float = 0.28) -> str:
    r, g, b = hex_rgb(hex_color)
    r = min(255, int(r + (255 - r) * amt))
    g = min(255, int(g + (255 - g) * amt))
    b = min(255, int(b + (255 - b) * amt))
    return f"#{r:02x}{g:02x}{b:02x}"


def darken(hex_color: str, amt: float = 0.22) -> str:
    r, g, b = hex_rgb(hex_color)
    r = max(0, int(r * (1 - amt)))
    g = max(0, int(g * (1 - amt)))
    b = max(0, int(b * (1 - amt)))
    return f"#{r:02x}{g:02x}{b:02x}"


def ground_shadow(im: Image.Image, cx: int = 128, cy: int = 218) -> None:
    layer = Image.new("RGBA", im.size, (0, 0, 0, 0))
    dr = ImageDraw.Draw(layer)
    dr.ellipse((cx - 72, cy - 14, cx + 72, cy + 16), fill=(45, 31, 61, 70))
    layer = layer.filter(ImageFilter.GaussianBlur(4))
    im.alpha_composite(layer)


def draw_hoard(dr: ImageDraw.ImageDraw, color: str, light: str, dark: str) -> None:
    # Treasure chest, slightly open, coins spilling
    dr.rounded_rectangle((62, 128, 194, 198), radius=14, fill=dark, outline=INK, width=4)
    dr.rounded_rectangle((68, 108, 188, 142), radius=10, fill=light, outline=INK, width=4)
    dr.polygon([(68, 118), (128, 88), (188, 118)], fill=color, outline=INK, width=3)
    dr.arc((76, 98, 180, 156), 205, 335, fill=dark, width=6)
    for cx, cy, c in ((98, 168, WARM), (128, 174, PAPER), (158, 166, light), (112, 154, color)):
        dr.ellipse((cx - 10, cy - 8, cx + 10, cy + 8), fill=c, outline=INK, width=2)
    dr.polygon([(148, 132), (162, 118), (176, 134), (164, 148)], fill=PAPER, outline=INK, width=2)


def draw_sanctum(dr: ImageDraw.ImageDraw, color: str, light: str, dark: str) -> None:
    # Moon arch + horn + star (unicorn grove shrine)
    dr.pieslice((64, 52, 192, 168), 200, 340, fill=light, outline=INK, width=4)
    dr.pieslice((78, 66, 178, 154), 205, 335, fill=PAPER, outline=INK, width=2)
    dr.rounded_rectangle((98, 148, 158, 204), radius=8, fill=light, outline=INK, width=3)
    dr.polygon([(118, 148), (128, 82), (138, 148)], fill=color, outline=INK, width=3)
    dr.ellipse((118, 64, 138, 84), fill=PAPER, outline=INK, width=2)
    for dx, dy in ((0, 0), (-4, 4), (4, 4)):
        dr.polygon(
            [(124 + dx, 56 + dy), (128 + dx, 44 + dy), (132 + dx, 56 + dy), (128 + dx, 60 + dy)],
            fill=WARM,
            outline=INK,
            width=1,
        )


def draw_outpost(dr: ImageDraw.ImageDraw, color: str, light: str, dark: str) -> None:
    # Tree trunk + leafy platform lookout
    dr.rounded_rectangle((112, 148, 144, 210), radius=6, fill=dark, outline=INK, width=4)
    dr.ellipse((56, 72, 200, 162), fill=light, outline=INK, width=4)
    dr.ellipse((68, 84, 188, 148), fill=color, outline=INK, width=3)
    dr.rounded_rectangle((94, 108, 162, 156), radius=8, fill=WARM, outline=INK, width=3)
    dr.rectangle((118, 118, 138, 142), fill=SHADOW, outline=INK, width=2)
    dr.polygon([(88, 118), (128, 58), (168, 118)], fill=dark, outline=INK, width=2)
    dr.line([(78, 132), (42, 152)], fill=INK, width=4)
    dr.line([(178, 132), (214, 152)], fill=INK, width=4)


def draw_warren(dr: ImageDraw.ImageDraw, color: str, light: str, dark: str) -> None:
    # Goblin burrow mound with crooked sign
    dr.ellipse((48, 138, 208, 212), fill=light, outline=INK, width=4)
    dr.ellipse((72, 152, 184, 206), fill=dark, outline=INK, width=3)
    dr.ellipse((96, 162, 160, 196), fill=SHADOW, outline=INK, width=3)
    dr.polygon([(108, 98), (148, 98), (128, 68)], fill=color, outline=INK, width=3)
    dr.line([(128, 98), (128, 162)], fill=MID, outline=INK, width=3)
    dr.ellipse((118, 72, 138, 92), fill=PAPER, outline=INK, width=2)
    dr.arc((118, 74, 138, 90), 0, 180, fill=INK, width=2)
    for x in (78, 178):
        dr.line([(x, 148), (x, 118)], fill=MID, outline=INK, width=3)
        dr.polygon([(x - 8, 118), (x + 8, 118), (x, 104)], fill=color, outline=INK, width=2)


def draw_pyre(dr: ImageDraw.ImageDraw, color: str, light: str, dark: str) -> None:
    # Ash bowl with rising phoenix flames
    dr.ellipse((72, 168, 184, 210), fill=dark, outline=INK, width=4)
    dr.ellipse((82, 174, 174, 202), fill=SHADOW, outline=INK, width=2)
    dr.ellipse((88, 178, 168, 198), fill=MID, outline=INK, width=2)
    flames = [
        [(128, 42), (150, 120), (106, 120)],
        [(108, 78), (128, 46), (148, 78), (128, 110)],
        [(118, 96), (128, 58), (138, 96)],
    ]
    fills = [color, light, PAPER]
    for pts, fill in zip(flames, fills):
        dr.polygon(pts, fill=fill, outline=INK, width=3)


def draw_aerie(dr: ImageDraw.ImageDraw, color: str, light: str, dark: str) -> None:
    # Cliff spur + stick nest + egg
    dr.polygon([(54, 210), (202, 210), (168, 168), (88, 168)], fill=dark, outline=INK, width=4)
    dr.polygon([(68, 200), (188, 200), (148, 172), (108, 172)], fill=light, outline=INK, width=2)
    for i in range(-3, 4):
        dr.arc((88 + i * 6, 118, 168 + i * 6, 178), 10, 170, fill=MID, width=3)
    dr.ellipse((104, 136, 152, 168), fill=WARM, outline=INK, width=3)
    dr.ellipse((116, 142, 140, 166), fill=PAPER, outline=INK, width=3)
    dr.ellipse((118, 88, 138, 118), fill=light, outline=INK, width=3)
    dr.ellipse((122, 92, 134, 110), fill=color, outline=INK, width=2)


def draw_pool(dr: ImageDraw.ImageDraw, color: str, light: str, dark: str) -> None:
    # Stone ring + swirling pool + tentacle tip
    dr.ellipse((54, 118, 202, 208), fill=light, outline=INK, width=4)
    dr.ellipse((68, 130, 188, 196), fill=dark, outline=INK, width=3)
    dr.ellipse((82, 142, 174, 184), fill=color, outline=INK, width=2)
    dr.arc((90, 148, 166, 178), 25, 215, fill=PAPER, width=5)
    dr.arc((98, 152, 158, 174), 35, 205, fill=light, width=4)
    dr.pieslice((132, 58, 188, 128), 250, 30, fill=light, outline=INK, width=3)
    dr.ellipse((148, 68, 168, 88), fill=color, outline=INK, width=2)


def draw_shrine(dr: ImageDraw.ImageDraw, color: str, light: str, dark: str) -> None:
    # Fairy toadstool with sparkles
    dr.rounded_rectangle((108, 168, 148, 210), radius=10, fill=WARM, outline=INK, width=3)
    dr.ellipse((52, 88, 204, 178), fill=light, outline=INK, width=4)
    dr.ellipse((62, 96, 194, 168), fill=color, outline=INK, width=3)
    for cx, cy in ((88, 118), (168, 108), (148, 138)):
        dr.ellipse((cx - 6, cy - 6, cx + 6, cy + 6), fill=PAPER, outline=INK, width=1)
    for sx, sy in ((72, 72), (184, 64), (128, 48)):
        dr.polygon(
            [(sx, sy - 6), (sx + 4, sy), (sx, sy + 6), (sx - 4, sy)],
            fill=PAPER,
            outline=INK,
            width=1,
        )


def draw_bridge(dr: ImageDraw.ImageDraw, color: str, light: str, dark: str) -> None:
    # Stone arch bridge with planks
    dr.rounded_rectangle((48, 188, 208, 212), radius=8, fill=dark, outline=INK, width=3)
    dr.arc((44, 88, 212, 204), 180, 360, fill=light, width=14)
    dr.arc((56, 100, 200, 196), 182, 358, fill=color, width=10)
    for x in range(72, 186, 16):
        dr.line([(x, 188), (x, 132)], fill=INK, width=3)
        dr.rectangle((x - 4, 184, x + 4, 192), fill=WARM, outline=INK, width=1)
    dr.rounded_rectangle((38, 124, 58, 194), radius=6, fill=light, outline=INK, width=3)
    dr.rounded_rectangle((198, 124, 218, 194), radius=6, fill=light, outline=INK, width=3)


def draw_obelisk(dr: ImageDraw.ImageDraw, color: str, light: str, dark: str) -> None:
    # Sandy obelisk + jackal head silhouette
    dr.rounded_rectangle((72, 188, 184, 212), radius=6, fill=dark, outline=INK, width=3)
    dr.polygon([(128, 48), (164, 188), (92, 188)], fill=light, outline=INK, width=4)
    dr.polygon([(128, 64), (152, 176), (104, 176)], fill=color, outline=INK, width=2)
    dr.polygon([(128, 44), (152, 68), (104, 68)], fill=dark, outline=INK, width=3)
    dr.ellipse((118, 78, 138, 98), fill=SHADOW, outline=INK, width=2)
    dr.polygon([(118, 98), (128, 118), (138, 98)], fill=INK)
    dr.rectangle((124, 56, 132, 72), fill=PAPER, outline=INK, width=1)


DRAWERS = {
    "hoard": draw_hoard,
    "sanctum": draw_sanctum,
    "outpost": draw_outpost,
    "warren": draw_warren,
    "pyre": draw_pyre,
    "aerie": draw_aerie,
    "pool": draw_pool,
    "shrine": draw_shrine,
    "bridge": draw_bridge,
    "obelisk": draw_obelisk,
}


def render_structure(faction_id: str, color: str, kind: str) -> None:
    im = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    light = lighten(color)
    dark = darken(color)
    DRAWERS[kind](dr, color, light, dark)
    ground_shadow(im)
    out_base = OUT / f"{faction_id}-structure"
    OUT.mkdir(parents=True, exist_ok=True)
    im.save(out_base.with_suffix(".png"), "PNG")
    im.save(out_base.with_suffix(".webp"), "WEBP", quality=92, method=6)
    print(out_base.with_suffix(".png").relative_to(ROOT))


def main() -> None:
    for fid, color, kind in FACTIONS:
        render_structure(fid, color, kind)


if __name__ == "__main__":
    main()