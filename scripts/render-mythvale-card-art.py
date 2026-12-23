#!/usr/bin/env python3
"""Paint Mythvale card portraits when no Cursor asset exists (660×920 webp)."""
from __future__ import annotations

import argparse
import random
import re
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
CARDS_JS = ROOT / "js" / "mythvale-cards.js"
FACTIONS_JS = ROOT / "js" / "mythvale-factions.js"
OUT_DIR = ROOT / "img" / "mythvale" / "cards"
PIECES = ROOT / "img" / "mythvale" / "pieces"
W, H = 660, 920


def hex_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def blend(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return tuple(int(a[i] * (1 - t) + b[i] * t) for i in range(3))


def load_cards() -> list[dict[str, str]]:
    text = CARDS_JS.read_text(encoding="utf-8")
    pat = re.compile(
        r"\{\s*id:\s*'([^']+)',\s*factionId:\s*'([^']+)',\s*name:\s*'([^']+)'",
        re.M,
    )
    return [{"id": m.group(1), "factionId": m.group(2), "name": m.group(3)} for m in pat.finditer(text)]


def load_factions() -> dict[str, dict[str, str]]:
    text = FACTIONS_JS.read_text(encoding="utf-8")
    blocks = re.split(r"\{\s*\n\s*id:", text)[1:]
    out: dict[str, dict[str, str]] = {}
    for block in blocks:
        m_id = re.search(r"'([^']+)'", block)
        m_name = re.search(r"name:\s*'([^']+)'", block)
        m_color = re.search(r"color:\s*'([^']+)'", block)
        if m_id and m_color:
            out[m_id.group(1)] = {
                "name": m_name.group(1) if m_name else m_id.group(1),
                "color": m_color.group(1),
            }
    out["common"] = {"name": "Wayfarer", "color": "#7f8c8d"}
    return out


def fonts() -> tuple[ImageFont.FreeTypeFont, ImageFont.FreeTypeFont, ImageFont.FreeTypeFont]:
    for path in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ):
        p = Path(path)
        if p.is_file():
            return (
                ImageFont.truetype(str(p), 52),
                ImageFont.truetype(str(p), 34),
                ImageFont.truetype(str(p), 28),
            )
    d = ImageFont.load_default()
    return d, d, d


def gradient_canvas(seed: int, top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    rng = random.Random(seed)
    im = Image.new("RGB", (W, H))
    px = im.load()
    for y in range(H):
        t = y / max(1, H - 1)
        base = blend(top, bottom, t ** 0.85)
        for x in range(W):
            n = rng.randint(-18, 18)
            px[x, y] = tuple(max(0, min(255, base[i] + n)) for i in range(3))
    return im.filter(ImageFilter.GaussianBlur(0.6))


def wrap_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont, width: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    cur = ""
    for w in words:
        trial = f"{cur} {w}".strip()
        if draw.textlength(trial, font=font) <= width:
            cur = trial
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines[:3]


def piece_overlay(faction_id: str) -> Image.Image | None:
    if faction_id == "common":
        return None
    for name in (f"{faction_id}_warrior.png", f"{faction_id}_herald.png"):
        path = PIECES / name
        if path.is_file():
            im = Image.open(path).convert("RGBA")
            im.thumbnail((420, 420), Image.Resampling.LANCZOS)
            return im
    return None


def render_card(card: dict[str, str], factions: dict[str, dict[str, str]]) -> Image.Image:
    fid = card["factionId"]
    meta = factions.get(fid, factions["common"])
    base = hex_rgb(meta["color"])
    top = blend(base, (255, 255, 255), 0.35)
    bottom = blend(base, (0, 0, 0), 0.45)
    seed = hash(card["id"]) & 0x7FFFFFFF
    im = gradient_canvas(seed, top, bottom).convert("RGBA")
    draw = ImageDraw.Draw(im)
    rng = random.Random(seed + 7)

    # Sky glow
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    cx, cy = W // 2, int(H * 0.38)
    for r in range(220, 40, -12):
      alpha = int(28 * (r / 220))
      gd.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(*blend(top, (255, 230, 200), 0.3), alpha))
    im = Image.alpha_composite(im, glow)
    draw = ImageDraw.Draw(im)

    # Frame
    margin = 26
    draw.rounded_rectangle(
      (margin, margin, W - margin, H - margin),
      radius=28,
      outline=(255, 255, 255, 200),
      width=4,
    )
    draw.rounded_rectangle(
      (margin + 8, margin + 8, W - margin - 8, H - margin - 8),
      radius=22,
      outline=(0, 0, 0, 90),
      width=2,
    )

    ribbon = "Wayfarer" if fid == "common" else "Vale"
    title_f, name_f, _ = fonts()
    draw.rounded_rectangle((margin + 18, margin + 18, margin + 18 + 170, margin + 62), radius=12, fill=(0, 0, 0, 140))
    draw.text((margin + 32, margin + 26), ribbon, font=title_f, fill=(255, 255, 255, 255))

    overlay = piece_overlay(fid)
    if overlay:
      ox = (W - overlay.width) // 2
      oy = int(H * 0.22)
      im.alpha_composite(overlay, (ox, oy))
      draw = ImageDraw.Draw(im)
    else:
      draw.ellipse((W // 2 - 90, int(H * 0.28), W // 2 + 90, int(H * 0.28) + 180), fill=(255, 255, 255, 40))

    # Sparkle stars
    for _ in range(18):
      x, y = rng.randint(margin + 40, W - margin - 40), rng.randint(margin + 80, int(H * 0.55))
      draw.ellipse((x, y, x + 3, y + 3), fill=(255, 255, 255, rng.randint(80, 200)))

    # Title plate
    plate_y = int(H * 0.72)
    draw.rounded_rectangle((margin + 14, plate_y, W - margin - 14, H - margin - 18), radius=20, fill=(0, 0, 0, 175))
    name = card["name"]
    tw = draw.textlength(name, font=name_f)
    draw.text(((W - tw) / 2, plate_y + 22), name, font=name_f, fill=(255, 255, 255, 255))
    sub = meta["name"] if fid != "common" else "Any people"
    sw = draw.textlength(sub, font=title_f)
    draw.text(((W - sw) / 2, plate_y + 66), sub, font=title_f, fill=blend(base, (255, 255, 255), 0.55))

    return im


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--only-missing", action="store_true", help="Skip cards that already have webp")
    parser.add_argument("--ids", nargs="*", help="Render only these card ids")
    args = parser.parse_args(argv[1:])

    factions = load_factions()
    cards = load_cards()
    if args.ids:
        wanted = set(args.ids)
        cards = [c for c in cards if c["id"] in wanted]

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    wrote = 0
    for card in cards:
        out = OUT_DIR / f"{card['id']}.webp"
        if args.only_missing and out.is_file():
            continue
        im = render_card(card, factions)
        im.convert("RGB").save(out, "WEBP", quality=88, method=6)
        print(f"wrote {out.relative_to(ROOT)}")
        wrote += 1
    if not wrote:
        print("no cards rendered")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))