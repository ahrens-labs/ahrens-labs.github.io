#!/usr/bin/env python3
"""Flat matching structure tokens for the Mythvale map (PNG + WebP)."""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "img" / "mythvale" / "pieces"
SIZE = 256
INK = "#1a0f2e"
PAPER = "#fff8e8"
SHADOW = "#2d1f3d"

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


def lighten(hex_color: str, amt: float = 0.22) -> str:
    h = hex_color.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) for i in (0, 2, 4))
    r = min(255, int(r + (255 - r) * amt))
    g = min(255, int(g + (255 - g) * amt))
    b = min(255, int(b + (255 - b) * amt))
    return f"#{r:02x}{g:02x}{b:02x}"


def draw_pedestal(dr: ImageDraw.ImageDraw, color: str, y0: int = 188) -> None:
    dr.rounded_rectangle((52, y0, SIZE - 52, y0 + 28), radius=10, fill=SHADOW, outline=INK, width=3)
    dr.rounded_rectangle((62, y0 - 6, SIZE - 62, y0 + 20), radius=8, fill=color, outline=INK, width=3)


def draw_hoard(dr: ImageDraw.ImageDraw, color: str, light: str) -> None:
    draw_pedestal(dr, color)
    dr.pieslice((58, 72, 198, 196), 200, 340, fill=SHADOW, outline=INK, width=4)
    dr.pieslice((68, 82, 188, 188), 205, 335, fill=light, outline=INK, width=3)
    dr.ellipse((96, 140, 160, 178), fill=color, outline=INK, width=3)
    for cx, cy in ((108, 152), (132, 148), (148, 158), (120, 166)):
        dr.ellipse((cx - 6, cy - 6, cx + 6, cy + 6), fill=PAPER, outline=INK, width=2)


def draw_sanctum(dr: ImageDraw.ImageDraw, color: str, light: str) -> None:
    draw_pedestal(dr, color)
    # Twin pillars + arch
    for x0 in (88, 138):
        dr.rounded_rectangle((x0, 96, x0 + 22, 178), radius=4, fill=light, outline=INK, width=3)
    dr.pieslice((78, 64, 178, 150), 180, 360, fill=light, outline=INK, width=4)
    dr.polygon([(74, 118), (128, 58), (182, 118)], fill=color, outline=INK, width=3)
    dr.ellipse((118, 118, 138, 138), fill=PAPER, outline=INK, width=2)


def draw_outpost(dr: ImageDraw.ImageDraw, color: str, light: str) -> None:
    draw_pedestal(dr, color)
    dr.rounded_rectangle((108, 78, 148, 182), radius=6, fill=light, outline=INK, width=4)
    dr.polygon([(98, 98), (158, 98), (128, 62)], fill=color, outline=INK, width=3)
    dr.rectangle((100, 118, 156, 128), fill=color, outline=INK, width=2)
    dr.rectangle((100, 148, 156, 158), fill=color, outline=INK, width=2)
    dr.rectangle((118, 98, 138, 118), fill=SHADOW, outline=INK, width=2)


def draw_warren(dr: ImageDraw.ImageDraw, color: str, light: str) -> None:
    draw_pedestal(dr, color)
    dr.ellipse((72, 118, 184, 186), fill=light, outline=INK, width=4)
    dr.pieslice((92, 132, 164, 178), 0, 180, fill=SHADOW, outline=INK, width=3)
    for x in (88, 128, 168):
        dr.line([(x, 118), (x, 92)], fill=INK, width=4)
        dr.polygon([(x - 10, 92), (x + 10, 92), (x, 76)], fill=color, outline=INK, width=2)


def draw_pyre(dr: ImageDraw.ImageDraw, color: str, light: str) -> None:
    draw_pedestal(dr, color)
    dr.ellipse((88, 156, 168, 184), fill=SHADOW, outline=INK, width=3)
    dr.polygon(
        [(128, 52), (148, 118), (108, 118)],
        fill=color,
        outline=INK,
        width=3,
    )
    dr.polygon(
        [(128, 68), (142, 112), (114, 112)],
        fill=PAPER,
        outline=INK,
        width=2,
    )
    dr.polygon(
        [(118, 108), (128, 78), (138, 108)],
        fill=light,
        outline=INK,
        width=2,
    )


def draw_aerie(dr: ImageDraw.ImageDraw, color: str, light: str) -> None:
    draw_pedestal(dr, color)
    dr.polygon([(68, 178), (188, 178), (128, 132)], fill=SHADOW, outline=INK, width=3)
    dr.ellipse((78, 118, 178, 168), fill=light, outline=INK, width=4)
    for ox in (-28, 0, 28):
        dr.ellipse((118 + ox - 14, 108, 118 + ox + 14, 122), fill=color, outline=INK, width=2)


def draw_pool(dr: ImageDraw.ImageDraw, color: str, light: str) -> None:
    draw_pedestal(dr, color)
    dr.ellipse((76, 108, 180, 182), fill=light, outline=INK, width=4)
    dr.arc((88, 118, 168, 172), 20, 220, fill=INK, width=5)
    dr.arc((98, 128, 158, 162), 40, 200, fill=color, width=6)
    dr.ellipse((118, 138, 138, 158), fill=PAPER, outline=INK, width=2)


def draw_shrine(dr: ImageDraw.ImageDraw, color: str, light: str) -> None:
    draw_pedestal(dr, color)
    dr.ellipse((108, 148, 148, 172), fill=SHADOW, outline=INK, width=2)
    dr.ellipse((98, 118, 118, 148), fill=light, outline=INK, width=3)
    dr.ellipse((138, 118, 158, 148), fill=light, outline=INK, width=3)
    dr.ellipse((118, 98, 138, 128), fill=light, outline=INK, width=3)
    dr.ellipse((108, 108, 128, 128), fill=color, outline=INK, width=2)
    dr.ellipse((128, 108, 148, 128), fill=color, outline=INK, width=2)


def draw_bridge(dr: ImageDraw.ImageDraw, color: str, light: str) -> None:
    draw_pedestal(dr, color)
    dr.arc((62, 108, 194, 196), 180, 360, fill=light, width=8)
    dr.line([(68, 168), (68, 138)], fill=INK, width=5)
    dr.line([(188, 168), (188, 138)], fill=INK, width=5)
    for x in range(88, 170, 18):
        dr.line([(x, 168), (x, 132)], fill=INK, width=3)


def draw_obelisk(dr: ImageDraw.ImageDraw, color: str, light: str) -> None:
    draw_pedestal(dr, color)
    dr.rectangle((88, 156, 168, 178), fill=SHADOW, outline=INK, width=3)
    dr.polygon([(128, 56), (156, 156), (100, 156)], fill=light, outline=INK, width=4)
    dr.line([(128, 72), (128, 148)], fill=color, width=6)
    dr.polygon([(128, 48), (140, 68), (116, 68)], fill=color, outline=INK, width=2)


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
    DRAWERS[kind](dr, color, light)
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