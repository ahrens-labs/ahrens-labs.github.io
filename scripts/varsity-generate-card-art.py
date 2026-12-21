#!/usr/bin/env python3
"""Composite Varsity Cup card art (Dino Dynasty–style square illustrations)."""
from __future__ import annotations

import hashlib
import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
IMG = ROOT / "img" / "varsity"
OUT = IMG / "cards"
CARDS_JS = ROOT / "js" / "varsity-cards.js"

SIZE = 512

SPORT_FILE = {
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

TYPE_TINT = {
    "player": (31, 77, 140),
    "event": (183, 28, 28),
    "gear": (46, 125, 50),
    "coach": (106, 27, 154),
}

def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    paths = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]
    for p in paths:
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def parse_card_ids() -> list[tuple[str, str, str | None, list[str] | None]]:
    text = CARDS_JS.read_text(encoding="utf-8")
    entries: list[tuple[str, str, str | None, list[str] | None]] = []
    for m in re.finditer(
        r"\b[pegc]\('([^']+)',\s*'([^']+)'(?:,\s*(\d+))?(?:,\s*((?:\[[^\]]*\])|null))?",
        text,
    ):
        cid, name, strength, sports_raw = m.groups()
        ctype = "player" if strength else ("event" if cid.startswith("ev_") else ("gear" if cid.startswith("ge_") else "coach"))
        if cid.startswith("pl_"):
            ctype = "player"
        sports = None
        if sports_raw and sports_raw != "null":
            sports = re.findall(r"'([^']+)'", sports_raw)
        entries.append((cid, ctype, strength, sports))
    # coaches/events/gear without strength in regex — fix by id prefix
    fixed = []
    for cid, ctype, strength, sports in entries:
        if cid.startswith("ev_"):
            ctype = "event"
        elif cid.startswith("ge_"):
            ctype = "gear"
        elif cid.startswith("co_"):
            ctype = "coach"
        elif cid.startswith("pl_"):
            ctype = "player"
        fixed.append((cid, ctype, strength, sports))
    return fixed


def is_girls_card(cid: str, sports: list[str] | None) -> bool:
    if sports and any(s.endswith("_g") for s in sports):
        return True
    return any(x in cid for x in ("_g_", "pl_bbg", "pl_vb", "pl_sb", "pl_chr", "pl_gym", "pl_flag"))


def athlete_file(cid: str, sports: list[str] | None) -> Path:
    girls = is_girls_card(cid, sports)
    h = int(hashlib.md5(cid.encode()).hexdigest()[:8], 16)
    look = (h % 24) + 1
    g = "girls" if girls else "boys"
    p = IMG / f"athlete-{g}-{look}.webp"
    if not p.exists():
        p = IMG / "athlete-boys-1.webp"
    return p


def sport_assets(sports: list[str] | None) -> tuple[Path, Path]:
    key = "football"
    if sports:
        key = SPORT_FILE.get(sports[0], "football")
    venue = IMG / f"venue-{key}.webp"
    sport = IMG / f"sport-{key}.webp"
    if not venue.exists():
        venue = IMG / "venue-football.webp"
    if not sport.exists():
        sport = IMG / "sport-football.webp"
    return venue, sport


def paste_cover(canvas: Image.Image, img: Path, zoom: float = 1.15, blur: int = 0) -> None:
    bg = Image.open(img).convert("RGBA")
    w, h = bg.size
    scale = max(SIZE / w, SIZE / h) * zoom
    bg = bg.resize((int(w * scale), int(h * scale)), Image.Resampling.LANCZOS)
    x = (SIZE - bg.width) // 2
    y = (SIZE - bg.height) // 2
    if blur:
        bg = bg.filter(ImageFilter.GaussianBlur(blur))
    canvas.alpha_composite(bg, (x, y))


def gradient_overlay(canvas: Image.Image, rgb: tuple[int, int, int], top_alpha: int = 0, bot_alpha: int = 200) -> None:
    overlay = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    for y in range(SIZE):
        t = y / max(SIZE - 1, 1)
        a = int(top_alpha + (bot_alpha - top_alpha) * t)
        draw.line([(0, y), (SIZE, y)], fill=(*rgb, a))
    canvas.alpha_composite(overlay)


def draw_ribbon(draw: ImageDraw.ImageDraw, label: str, rgb: tuple[int, int, int]) -> None:
    draw.rounded_rectangle([12, 12, 160, 52], radius=10, fill=(*rgb, 235))
    font = load_font(22, bold=True)
    draw.text((24, 20), label.upper(), fill=(255, 255, 255, 255), font=font)


def render_card(cid: str, ctype: str, sports: list[str] | None) -> Image.Image:
    venue, sport_icon = sport_assets(sports)
    tint = TYPE_TINT.get(ctype, TYPE_TINT["player"])
    canvas = Image.new("RGBA", (SIZE, SIZE), (255, 252, 245, 255))

    if ctype == "coach":
        cover = IMG / "cover.webp"
        paste_cover(canvas, cover if cover.exists() else venue, 1.05, blur=1)
        gradient_overlay(canvas, tint, 40, 220)
    elif ctype == "event":
        paste_cover(canvas, venue, 1.2, blur=2)
        gradient_overlay(canvas, tint, 60, 210)
    elif ctype == "gear":
        paste_cover(canvas, venue, 1.1, blur=3)
        gradient_overlay(canvas, tint, 30, 160)
    else:
        paste_cover(canvas, venue, 1.18, blur=1)
        gradient_overlay(canvas, (12, 34, 64), 20, 180)

    draw = ImageDraw.Draw(canvas)

    # Sport emblem
    icon = Image.open(sport_icon).convert("RGBA")
    isize = 130 if ctype == "gear" else 110
    icon = icon.resize((isize, isize), Image.Resampling.LANCZOS)
    if ctype == "gear":
        canvas.alpha_composite(icon, ((SIZE - isize) // 2, (SIZE - isize) // 2 - 20))
    else:
        canvas.alpha_composite(icon, (SIZE - isize - 16, 16))

    if ctype == "player":
        ath = Image.open(athlete_file(cid, sports)).convert("RGBA")
        aw = int(SIZE * 0.88)
        ath = ath.resize((aw, aw), Image.Resampling.LANCZOS)
        canvas.alpha_composite(ath, ((SIZE - aw) // 2, SIZE - aw - 8))

    labels = {"player": "Player", "event": "Event", "gear": "Gear", "coach": "Coach"}
    draw_ribbon(draw, labels.get(ctype, "Card"), tint)

  # subtle frame
    frame = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    fd = ImageDraw.Draw(frame)
    fd.rounded_rectangle([4, 4, SIZE - 5, SIZE - 5], radius=18, outline=(*tint, 255), width=6)
    canvas.alpha_composite(frame)

    return canvas.convert("RGB")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    cards = parse_card_ids()
    seen = set()
    for cid, ctype, _strength, sports in cards:
        if cid in seen:
            continue
        seen.add(cid)
        out = OUT / f"{cid}.webp"
        img = render_card(cid, ctype, sports)
        img.save(out, "WEBP", quality=88, method=6)
        print("wrote", out.relative_to(ROOT))
    print(f"done — {len(seen)} card images")


if __name__ == "__main__":
    main()