#!/usr/bin/env python3
"""One unique 512×512 illustration per Varsity Cup card (name + role + type)."""
from __future__ import annotations

import colorsys
import hashlib
import math
import re
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
IMG = ROOT / "img" / "varsity"
OUT = IMG / "cards"
CARDS_JS = ROOT / "js" / "varsity-cards.js"
SIZE = 512

SPORT_FILE = {
    "football_b": "football", "basketball_b": "basketball", "basketball_g": "basketball",
    "soccer_b": "soccer", "soccer_g": "soccer", "volleyball_g": "volleyball", "flag_g": "flag",
    "wrestling_b": "wrestling", "baseball_b": "baseball", "softball_g": "softball",
    "track_b": "track", "track_g": "track", "xc_b": "xc", "xc_g": "xc",
    "gymnastics_g": "gymnastics", "cheer_g": "volleyball",
}

VENUES = [
    "football", "basketball", "soccer", "volleyball", "flag", "wrestling",
    "baseball", "softball", "track", "xc", "gymnastics",
]

SCHOOLS = ["northridge", "cedar", "riverbend", "summit"]


@dataclass
class CardSpec:
    cid: str
    name: str
    ctype: str
    strength: int | None
    sports: list[str] | None
    ability: str


def load_font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    paths = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]
    for p in paths:
        if Path(p).exists():
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def card_seed(cid: str) -> int:
    return int(hashlib.sha256(cid.encode()).hexdigest(), 16)


def parse_cards() -> list[CardSpec]:
    text = CARDS_JS.read_text(encoding="utf-8")
    out: list[CardSpec] = []
    for line in text.splitlines():
        m = re.match(r"\s*[pegc]\('([^']+)',\s*'([^']+)'", line)
        if not m:
            continue
        cid, name = m.group(1), m.group(2)
        if cid.startswith("pl_"):
            ctype = "player"
            sm = re.search(r",\s*(\d+)", line)
            strength = int(sm.group(1)) if sm else None
        elif cid.startswith("ev_"):
            ctype, strength = "event", None
        elif cid.startswith("ge_"):
            ctype, strength = "gear", None
        elif cid.startswith("co_"):
            ctype, strength = "coach", None
        else:
            continue
        sports = None
        sm = re.search(r"\[([^\]]+)\]", line)
        if sm:
            sports = re.findall(r"'([^']+)'", sm.group(1))
        abm = re.search(r"text:\s*'([^']*)'", line)
        ability = abm.group(1) if abm else ""
        out.append(CardSpec(cid, name, ctype, strength, sports, ability))
    # dedupe
    seen: set[str] = set()
    deduped = []
    for c in out:
        if c.cid in seen:
            continue
        seen.add(c.cid)
        deduped.append(c)
    return deduped


def hsl_accent(seed: int, ctype: str) -> tuple[int, int, int]:
    base_h = {"player": 0.58, "event": 0.02, "gear": 0.38, "coach": 0.78}[ctype]
    h = (base_h + (seed % 1000) / 2500) % 1.0
    s = 0.55 + (seed % 7) / 20
    l = 0.42 + (seed % 5) / 25
    r, g, b = colorsys.hls_to_rgb(h, l, s)
    return int(r * 255), int(g * 255), int(b * 255)


def is_girls(spec: CardSpec) -> bool:
    if spec.sports and any(s.endswith("_g") for s in spec.sports):
        return True
    return any(x in spec.cid for x in ("bbg", "vb_", "sb_", "chr_", "gym_", "flag_", "_g"))


def athlete_path(spec: CardSpec) -> Path:
    seed = card_seed(spec.cid)
    look = (seed % 24) + 1
    g = "girls" if is_girls(spec) else "boys"
    p = IMG / f"athlete-{g}-{look}.webp"
    return p if p.exists() else IMG / "athlete-boys-1.webp"


def venue_for(spec: CardSpec) -> Path:
    seed = card_seed(spec.cid)
    if spec.sports:
        key = SPORT_FILE.get(spec.sports[seed % len(spec.sports)], VENUES[seed % len(VENUES)])
    else:
        key = VENUES[seed % len(VENUES)]
    p = IMG / f"venue-{key}.webp"
    return p if p.exists() else IMG / "venue-football.webp"


def sport_icon_for(spec: CardSpec) -> Path:
    if spec.sports:
        key = SPORT_FILE.get(spec.sports[0], "football")
    else:
        key = VENUES[card_seed(spec.cid) % len(VENUES)]
    p = IMG / f"sport-{key}.webp"
    return p if p.exists() else IMG / "sport-football.webp"


def paste_bg(canvas: Image.Image, path: Path, seed: int, zoom: float, blur: int) -> None:
    bg = Image.open(path).convert("RGBA")
    w, h = bg.size
    scale = max(SIZE / w, SIZE / h) * zoom
    bg = bg.resize((int(w * scale), int(h * scale)), Image.Resampling.LANCZOS)
    ox = int((seed % 90 - 45) * 1.2)
    oy = int((seed // 90 % 90 - 45) * 1.2)
    x = (SIZE - bg.width) // 2 + ox
    y = (SIZE - bg.height) // 2 + oy
    if blur:
        bg = bg.filter(ImageFilter.GaussianBlur(blur))
    canvas.alpha_composite(bg, (x, y))


def gradient(canvas: Image.Image, rgb: tuple[int, int, int], top: int, bot: int) -> None:
    lay = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    dr = ImageDraw.Draw(lay)
    for y in range(SIZE):
        t = y / (SIZE - 1)
        a = int(top + (bot - top) * t)
        dr.line([(0, y), (SIZE, y)], fill=(*rgb, a))
    canvas.alpha_composite(lay)


def wrap_lines(text: str, font: ImageFont.FreeTypeFont, max_w: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    cur = ""
    for w in words:
        test = f"{cur} {w}".strip()
        if ImageDraw.Draw(Image.new("RGB", (1, 1))).textlength(test, font=font) <= max_w:
            cur = test
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines[:3]


def draw_title_block(draw: ImageDraw.ImageDraw, name: str, subtitle: str, accent: tuple[int, int, int]) -> None:
    draw.rounded_rectangle([0, SIZE - 148, SIZE, SIZE], radius=0, fill=(8, 18, 32, 230))
    draw.rounded_rectangle([0, SIZE - 152, SIZE, SIZE - 146], radius=0, fill=(*accent, 255))
    title_font = load_font(30, bold=True)
    sub_font = load_font(17)
    lines = wrap_lines(name, title_font, SIZE - 36)
    y = SIZE - 138
    for ln in lines:
        draw.text((18, y), ln, fill=(255, 255, 255, 255), font=title_font)
        y += 34
    if subtitle:
        sub = subtitle[:72] + ("…" if len(subtitle) > 72 else "")
        draw.text((18, SIZE - 42), sub, fill=(200, 220, 255, 255), font=sub_font)


def draw_pattern(canvas: Image.Image, seed: int, accent: tuple[int, int, int]) -> None:
    lay = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    dr = ImageDraw.Draw(lay)
    mode = seed % 5
    if mode == 0:
        for i in range(-SIZE, SIZE, 28):
            dr.line([(i, 0), (i + SIZE, SIZE)], fill=(*accent, 28), width=3)
    elif mode == 1:
        for i in range(0, SIZE, 24):
            for j in range(0, SIZE, 24):
                if (i + j + seed) % 48 == 0:
                    dr.ellipse([i, j, i + 8, j + 8], fill=(*accent, 40))
    elif mode == 2:
        dr.rectangle([40, 40, SIZE - 40, SIZE - 40], outline=(*accent, 50), width=4)
    elif mode == 3:
        for i in range(8):
            ang = (seed % 360) + i * 45
            x2 = SIZE // 2 + int(math.cos(math.radians(ang)) * 220)
            y2 = SIZE // 2 + int(math.sin(math.radians(ang)) * 220)
            dr.line([(SIZE // 2, SIZE // 2), (x2, y2)], fill=(*accent, 35), width=2)
    else:
        for y in range(0, SIZE, 18):
            dr.line([(0, y), (SIZE, y)], fill=(*accent, 18), width=1)
    canvas.alpha_composite(lay)


def flair_art(draw: ImageDraw.ImageDraw, spec: CardSpec, accent: tuple[int, int, int], cx: int, cy: int) -> None:
    """Role-specific vector art from card id + name."""
    blob = f"{spec.cid} {spec.name}".lower()
    seed = card_seed(spec.cid)

    def star(points, r1, r2, rot=0):
        pts = []
        for i in range(points * 2):
            r = r1 if i % 2 == 0 else r2
            a = math.radians(rot + i * 180 / points)
            pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
        draw.polygon(pts, outline=(*accent, 220), fill=(*accent, 60))

    if "quarterback" in blob or "_qb" in blob:
        draw.arc([cx - 70, cy - 40, cx + 70, cy + 80], 200, 340, fill=(255, 255, 255, 220), width=6)
        draw.ellipse([cx - 18, cy - 10, cx + 18, cy + 26], fill=(139, 90, 43, 255))
    elif "running back" in blob or "_rb" in blob:
        for i in range(5):
            draw.line([(cx - 60 + i * 28, cy + 40), (cx - 40 + i * 28, cy - 50)], fill=(*accent, 200), width=5)
    elif "receiver" in blob or "_wr" in blob:
        draw.polygon([(cx, cy - 70), (cx + 55, cy + 60), (cx - 55, cy + 60)], outline=(*accent, 230), fill=(*accent, 40))
    elif "lineman" in blob or "_ol" in blob or "_lb" in blob:
        draw.rounded_rectangle([cx - 75, cy - 30, cx + 75, cy + 50], radius=14, fill=(*accent, 90), outline=(255, 255, 255, 180), width=4)
    elif "basketball" in blob or "court" in blob or "rim" in blob or "hoop" in blob or "bbb" in blob or "bbg" in blob:
        draw.ellipse([cx - 55, cy - 55, cx + 55, cy + 55], outline=(255, 200, 60, 240), width=5)
        draw.rectangle([cx - 45, cy - 75, cx + 45, cy - 68], fill=(255, 255, 255, 200))
    elif "striker" in blob or "soccer" in blob or "wing" in blob or "midfield" in blob or "keeper" in blob:
        draw.rectangle([cx - 80, cy - 15, cx + 80, cy + 15], outline=(255, 255, 255, 180), width=3)
        draw.ellipse([cx - 30, cy - 30, cx + 30, cy + 30], outline=(*accent, 255), width=4)
    elif "volleyball" in blob or "_vb" in blob or "libero" in blob or "set machine" in blob:
        draw.line([(cx, cy - 70), (cx, cy + 70)], fill=(255, 255, 255, 220), width=4)
        draw.arc([cx - 50, cy - 20, cx + 50, cy + 60], 180, 0, fill=(*accent, 220), width=6)
    elif "wrestl" in blob or "pin" in blob or "singlet" in blob:
        draw.ellipse([cx - 65, cy - 65, cx + 65, cy + 65], outline=(200, 40, 40, 230), width=6)
        draw.ellipse([cx - 25, cy - 25, cx + 25, cy + 25], fill=(*accent, 120))
    elif "pitcher" in blob or "bat" in blob or "softball" in blob or "baseball" in blob or "_bb" in blob:
        draw.polygon([(cx, cy - 80), (cx + 12, cy + 60), (cx - 12, cy + 60)], fill=(160, 110, 70, 255))
        draw.ellipse([cx - 40, cy + 40, cx + 40, cy + 90], fill=(180, 140, 90, 255))
    elif "track" in blob or "sprinter" in blob or "hurdle" in blob:
        for i in range(4):
            draw.rectangle([cx - 70 + i * 35, cy + 10, cx - 50 + i * 35, cy + 35], fill=(*accent, 200))
    elif "cross" in blob or "_xc" in blob or "trail" in blob or "compass" in blob:
        draw.polygon([(cx, cy - 65), (cx + 20, cy), (cx, cy + 65), (cx - 20, cy)], fill=(*accent, 120))
    elif "gym" in blob or "vault" in blob or "beam" in blob:
        draw.rectangle([cx - 90, cy - 8, cx + 90, cy + 8], fill=(255, 255, 255, 210))
        star(5, 45, 22, seed % 30)
    elif "cheer" in blob or "spirit" in blob or "pom" in blob or "flyer" in blob or "chant" in blob:
        draw.line([(cx - 50, cy), (cx + 50, cy)], fill=(255, 215, 0, 255), width=5)
        draw.ellipse([cx - 70, cy - 20, cx - 30, cy + 20], fill=(*accent, 200))
        draw.ellipse([cx + 30, cy - 20, cx + 70, cy + 20], fill=(*accent, 200))
    elif "coach" in blob or spec.ctype == "coach":
        draw.rounded_rectangle([cx - 55, cy - 35, cx + 55, cy + 45], radius=8, fill=(255, 248, 220, 240), outline=(*accent, 255), width=3)
        draw.line([(cx - 40, cy - 10), (cx + 40, cy - 10)], fill=(80, 80, 80, 255), width=3)
        draw.ellipse([cx + 58, cy - 55, cx + 78, cy - 35], fill=(220, 180, 40, 255))
    elif "rain" in blob or "weather" in blob or "snow" in blob:
        for i in range(12):
            x = cx - 60 + (seed + i * 17) % 120
            y = cy - 50 + (i * 13) % 100
            draw.line([(x, y), (x - 6, y + 14)], fill=(120, 180, 255, 200), width=2)
    elif "band" in blob or "pep" in blob or "hype" in blob or "announcer" in blob:
        for i in range(6):
            draw.rectangle([cx - 60 + i * 22, cy + 10 - (i % 3) * 8, cx - 48 + i * 22, cy + 50], fill=(*accent, 170))
    elif "injury" in blob or "trainer" in blob:
        draw.rectangle([cx - 35, cy - 35, cx + 35, cy + 35], fill=(255, 255, 255, 230))
        draw.line([(cx - 25, cy), (cx + 25, cy)], fill=(200, 40, 40, 255), width=8)
        draw.line([(cx, cy - 25), (cx, cy + 25)], fill=(200, 40, 40, 255), width=8)
    elif "film" in blob or "scout" in blob or "study" in blob:
        draw.rectangle([cx - 70, cy - 45, cx + 70, cy + 45], fill=(20, 20, 20, 220))
        draw.polygon([(cx - 20, cy - 15), (cx - 20, cy + 15), (cx + 25, cy)], fill=(255, 255, 255, 200))
    elif "timeout" in blob or "bus" in blob or "delay" in blob:
        draw.rectangle([cx - 75, cy - 30, cx + 75, cy + 35], fill=(*accent, 150), outline=(255, 255, 255, 200), width=3)
        draw.ellipse([cx - 55, cy + 25, cx - 35, cy + 45], fill=(30, 30, 30, 255))
        draw.ellipse([cx + 35, cy + 25, cx + 55, cy + 45], fill=(30, 30, 30, 255))
    elif "cleat" in blob or "shoe" in blob or "spike" in blob:
        draw.polygon([(cx - 55, cy + 20), (cx + 40, cy + 20), (cx + 55, cy - 10), (cx - 40, cy - 10)], fill=(*accent, 200))
    elif "tape" in blob or "wrap" in blob or "brace" in blob:
        draw.rounded_rectangle([cx - 60, cy - 25, cx + 60, cy + 25], radius=20, fill=(240, 240, 240, 230), outline=(*accent, 255), width=4)
    elif "glove" in blob:
        draw.ellipse([cx - 40, cy - 30, cx + 40, cy + 50], fill=(*accent, 180))
        for f in range(4):
            draw.rounded_rectangle([cx - 36 + f * 18, cy - 55, cx - 22 + f * 18, cy - 25], radius=4, fill=(*accent, 220))
    elif "bat" in blob or "rosin" in blob:
        draw.rectangle([cx - 8, cy - 80, cx + 8, cy + 70], fill=(160, 100, 50, 255))
    elif "visor" in blob or "goggle" in blob:
        draw.arc([cx - 60, cy - 20, cx + 60, cy + 40], 180, 0, fill=(40, 40, 40, 230), width=12)
    elif "whistle" in blob:
        draw.ellipse([cx - 35, cy - 20, cx + 35, cy + 20], fill=(220, 180, 40, 255))
        draw.rectangle([cx + 30, cy - 6, cx + 70, cy + 6], fill=(200, 200, 200, 255))
    elif "hoodie" in blob or "scarf" in blob or "warmup" in blob:
        draw.arc([cx - 50, cy - 40, cx + 50, cy + 60], 180, 0, fill=(*accent, 190), width=20)
    elif "bottle" in blob:
        draw.rounded_rectangle([cx - 22, cy - 55, cx + 22, cy + 50], radius=10, fill=(80, 180, 255, 220))
    elif spec.ctype == "gear":
        draw.ellipse([cx - 50, cy - 50, cx + 50, cy + 50], fill=(*accent, 100), outline=(255, 255, 255, 200), width=4)
        draw.text((cx - 20, cy - 12), "GEAR", fill=(255, 255, 255, 255), font=load_font(22, bold=True))
    elif spec.ctype == "event":
        draw.polygon([(cx, cy - 60), (cx + 50, cy + 50), (cx - 50, cy + 50)], fill=(*accent, 80), outline=(255, 80, 80, 255), width=4)
        draw.text((cx - 40, cy - 10), "EVENT", fill=(255, 255, 255, 255), font=load_font(24, bold=True))
    else:
        star(6, 55, 25, seed % 60)


def render_card(spec: CardSpec) -> Image.Image:
    seed = card_seed(spec.cid)
    accent = hsl_accent(seed, spec.ctype)
    canvas = Image.new("RGBA", (SIZE, SIZE), (255, 252, 245, 255))

    venue = venue_for(spec)
    zoom = 1.08 + (seed % 13) / 40
    blur = 0 if spec.ctype == "player" else (1 + seed % 3)
    paste_bg(canvas, venue, seed, zoom, blur)

    if spec.ctype == "coach":
        paste_bg(canvas, IMG / "cover.webp", seed + 3, 1.0, 2)
    draw_pattern(canvas, seed, accent)
    gradient(canvas, accent, 35, 200 if spec.ctype == "event" else 165)

    draw = ImageDraw.Draw(canvas)

    # School crest watermark (unique per card)
    school = SCHOOLS[(seed // 7) % 4]
    crest_path = IMG / f"school-{school}.webp"
    if crest_path.exists():
        crest = Image.open(crest_path).convert("RGBA")
        crest = crest.resize((120, 120), Image.Resampling.LANCZOS)
        crest.putalpha(crest.getchannel("A").point(lambda a: int(a * 0.22)))
        canvas.alpha_composite(crest, (12, 60 + (seed % 40)))

    icon_path = sport_icon_for(spec)
    icon = Image.open(icon_path).convert("RGBA")
    isize = 88 + (seed % 28)
    icon = icon.resize((isize, isize), Image.Resampling.LANCZOS)
    canvas.alpha_composite(icon, (SIZE - isize - 14, 14 + (seed % 20)))

    cx, cy = SIZE // 2 + (seed % 30) - 15, SIZE // 2 - 30 + (seed % 25) - 12
    flair_art(draw, spec, accent, cx, cy)

    if spec.ctype == "player":
        ath = Image.open(athlete_path(spec)).convert("RGBA")
        scale = 0.78 + (seed % 15) / 100
        aw = int(SIZE * scale)
        ath = ath.resize((aw, aw), Image.Resampling.LANCZOS)
        ax = (SIZE - aw) // 2 + (seed % 24) - 12
        ay = SIZE - aw - 150 + (seed % 16)
        canvas.alpha_composite(ath, (ax, ay))
        if spec.strength is not None:
            badge = Image.new("RGBA", (72, 72), (0, 0, 0, 0))
            bd = ImageDraw.Draw(badge)
            bd.ellipse([2, 2, 70, 70], fill=(255, 213, 74, 255), outline=(120, 80, 0, 255), width=3)
            bd.text((22 if spec.strength < 10 else 16, 18), str(spec.strength), fill=(74, 44, 0, 255), font=load_font(34, bold=True))
            canvas.alpha_composite(badge, (SIZE - 82, SIZE - 200))

    # Type ribbon top-left
    label = {"player": "Player", "event": "Event", "gear": "Gear", "coach": "Coach"}[spec.ctype]
    draw.rounded_rectangle([12, 12, 150, 46], radius=10, fill=(*accent, 240))
    draw.text((22, 18), label.upper(), fill=(255, 255, 255, 255), font=load_font(20, bold=True))

    subtitle = spec.ability or (f"Strength {spec.strength}" if spec.strength else spec.cid.replace("_", " "))
    draw = ImageDraw.Draw(canvas)
    draw_title_block(draw, spec.name, subtitle, accent)

    frame = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    fd = ImageDraw.Draw(frame)
    fd.rounded_rectangle([4, 4, SIZE - 5, SIZE - 5], radius=18, outline=(*accent, 255), width=6)
    canvas.alpha_composite(frame)

    return canvas.convert("RGB")


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    cards = parse_cards()
    for spec in cards:
        out = OUT / f"{spec.cid}.webp"
        render_card(spec).save(out, "WEBP", quality=90, method=6)
        print("wrote", out.relative_to(ROOT))
    print(f"done — {len(cards)} unique card arts")


if __name__ == "__main__":
    main()