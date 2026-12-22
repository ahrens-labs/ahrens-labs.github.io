#!/usr/bin/env python3
"""Varsity Cup card art: full-bleed illustrations (512×512), no on-card UI text."""
from __future__ import annotations

import hashlib
import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageEnhance

ROOT = Path(__file__).resolve().parents[1]
IMG = ROOT / "img" / "varsity"
OUT = IMG / "cards"
SRC_DIRS = [
    ROOT / "img" / "varsity" / "card-src",
    Path("/home/matt/.cursor/projects/home-matt-git-ahrens-labs-github-io/assets/card-illustrations"),
    Path("/home/matt/.cursor/projects/home-matt-git-ahrens-labs-github-io/assets"),
]
CARDS_JS = ROOT / "js" / "varsity-cards.js"
PLAYER_MAP = ROOT / "scripts" / "varsity-player-athlete-map.json"
SIZE = 512

_PLAYER_MAP_CACHE: dict | None = None


def load_player_map() -> dict:
    global _PLAYER_MAP_CACHE
    if _PLAYER_MAP_CACHE is not None:
        return _PLAYER_MAP_CACHE
    if PLAYER_MAP.is_file():
        _PLAYER_MAP_CACHE = json.loads(PLAYER_MAP.read_text(encoding="utf-8"))
    else:
        _PLAYER_MAP_CACHE = {}
    return _PLAYER_MAP_CACHE

@dataclass
class CardSpec:
    cid: str
    name: str
    ctype: str
    strength: int | None
    sports: list[str] | None
    gender: str | None = None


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
        gender = None
        if ctype == "player":
            gm = re.search(r",\s*'([^']+)',\s*'([bg])'(?:,\s*'([^']+)')?\s*\)\s*,?\s*$", line)
            if gm:
                gender = gm.group(2)
        out.append(CardSpec(cid, name, ctype, strength, sports, gender))
    seen: set[str] = set()
    return [c for c in out if not (c.cid in seen or seen.add(c.cid))]


def player_gender(spec: CardSpec) -> str:
    entry = load_player_map().get(spec.cid)
    if entry and entry.get("gender") in ("b", "g"):
        return entry["gender"]
    if spec.gender in ("b", "g"):
        return spec.gender
    if spec.sports and spec.sports[0].endswith("_g"):
        return "g"
    if spec.sports and spec.sports[0].endswith("_b"):
        return "b"
    if spec.cid.endswith("_g"):
        return "g"
    return "b"


def player_map_entry(spec: CardSpec) -> dict | None:
    return load_player_map().get(spec.cid)


def athlete_pool(spec: CardSpec) -> str:
    entry = player_map_entry(spec)
    if entry and entry.get("pool") in ("boys", "girls"):
        return entry["pool"]
    return "girls" if player_gender(spec) == "g" else "boys"


def athlete_path(spec: CardSpec) -> Path:
    entry = player_map_entry(spec)
    pool = athlete_pool(spec)
    if entry and entry.get("look") is not None:
        look = int(entry.get("look", 1))
        p = IMG / f"athlete-{pool}-{look}.webp"
        if p.is_file():
            return p
    seed = card_seed(spec.cid)
    look = (seed % 24) + 1
    p = IMG / f"athlete-{pool}-{look}.webp"
    if p.is_file():
        return p
    fallback = IMG / f"athlete-{'girls' if pool == 'girls' else 'boys'}-1.webp"
    return fallback if fallback.is_file() else IMG / "athlete-boys-1.webp"


def apply_mirror(im: Image.Image, mirror: bool) -> Image.Image:
    if not mirror:
        return im
    return im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)


def find_illustration(cid: str) -> Path | None:
    exts = {".webp", ".png", ".jpg", ".jpeg"}
    for d in SRC_DIRS:
        if not d.is_dir():
            continue
        for ext in exts:
            p = d / f"{cid}{ext}"
            if p.is_file():
                return p
        for p in sorted(d.glob(f"{cid}.*")):
            if p.suffix.lower() in exts:
                return p
        for p in sorted(d.glob(f"{cid}-*.*")):
            if p.suffix.lower() in exts:
                return p
    return None


def cover_square(im: Image.Image, size: int, focal_y: float = 0.42) -> Image.Image:
    """Center-cover crop to square; focal_y 0=top, 1=bottom."""
    im = im.convert("RGBA")
    w, h = im.size
    scale = max(size / w, size / h)
    nw, nh = int(w * scale), int(h * scale)
    im = im.resize((nw, nh), Image.Resampling.LANCZOS)
    x = (nw - size) // 2
    y = int((nh - size) * focal_y)
    y = max(0, min(y, nh - size))
    return im.crop((x, y, x + size, y + size))


def fit_square(im: Image.Image, size: int, pad_frac: float = 0.05) -> Image.Image:
    """Scale image to fit inside a square without cropping."""
    im = im.convert("RGBA")
    w, h = im.size
    inner = max(1, int(size * (1 - 2 * pad_frac)))
    scale = min(inner / w, inner / h)
    nw, nh = max(1, int(w * scale)), max(1, int(h * scale))
    im = im.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.alpha_composite(im, ((size - nw) // 2, (size - nh) // 2))
    return canvas


def soft_bg(size: int, rgb: tuple[int, int, int]) -> Image.Image:
    """Plain studio gradient like athlete portraits."""
    from PIL import ImageDraw

    base = Image.new("RGBA", (size, size), rgb)
    lay = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    dr = ImageDraw.Draw(lay)
    for y in range(size):
        t = y / (size - 1)
        a = int(35 + 55 * t)
        dr.line([(0, y), (size, y)], fill=(255, 255, 255, a))
    base = Image.alpha_composite(base.convert("RGBA"), lay)
    return base


SPORT_PLAYER_TINT: dict[str, tuple[int, int, int]] = {
    "football_b": (88, 108, 138),
    "flag_g": (108, 128, 108),
    "basketball_b": (124, 98, 88),
    "basketball_g": (128, 96, 118),
    "soccer_b": (88, 128, 102),
    "soccer_g": (96, 138, 108),
    "volleyball_g": (112, 118, 146),
    "wrestling_b": (118, 92, 92),
    "baseball_b": (102, 116, 132),
    "softball_g": (128, 108, 118),
    "track_b": (108, 112, 128),
    "track_g": (118, 106, 128),
    "xc_b": (96, 122, 112),
    "xc_g": (104, 128, 118),
    "gymnastics_g": (128, 112, 132),
    "cheer_g": (132, 104, 118),
    "util": (108, 136, 168),
}


def sport_tint(spec: CardSpec) -> tuple[int, int, int]:
    entry = player_map_entry(spec) if spec.ctype == "player" else None
    sport = None
    if entry:
        sport = entry.get("sport")
    if not sport and spec.sports:
        sport = spec.sports[0]
    seed = card_seed(spec.cid)
    if spec.ctype == "player" and sport and sport in SPORT_PLAYER_TINT:
        base = SPORT_PLAYER_TINT[sport]
    else:
        hues = {
            "player": (108, 136, 168),
            "event": (158, 118, 118),
            "gear": (108, 142, 118),
            "coach": (128, 108, 148),
        }
        base = hues.get(spec.ctype, (108, 136, 168))
    jitter = ((seed % 11) - 5, (seed // 11 % 9) - 4, (seed // 99 % 7) - 3)
    return tuple(max(70, min(200, base[i] + jitter[i])) for i in range(3))


def render_from_athlete(spec: CardSpec) -> Image.Image:
    entry = player_map_entry(spec) or {}
    tint = sport_tint(spec)
    canvas = soft_bg(SIZE, tint)
    pad = float(entry.get("pad", 0.04))
    mirror = bool(entry.get("mirror", False))
    ath = apply_mirror(Image.open(athlete_path(spec)), mirror)
    ath = fit_square(ath, SIZE, pad_frac=pad)
    canvas.alpha_composite(ath, (0, 0))
    return canvas


def polish(im: Image.Image) -> Image.Image:
    im = im.convert("RGB")
    im = ImageEnhance.Contrast(im).enhance(1.06)
    im = ImageEnhance.Color(im).enhance(1.08)
    im = ImageEnhance.Sharpness(im).enhance(1.12)
    return im


def render_card(spec: CardSpec, *, fresh_player: bool = False) -> Image.Image:
    use_src = spec.ctype != "player" and not fresh_player
    src = find_illustration(spec.cid) if use_src else None
    if src:
        im = Image.open(src)
        if spec.ctype == "player":
            tint = sport_tint(spec)
            canvas = soft_bg(SIZE, tint)
            canvas.alpha_composite(fit_square(im, SIZE, pad_frac=0.04), (0, 0))
            return polish(canvas.convert("RGB"))
        focal = 0.38 if spec.ctype == "gear" else 0.42
        out = cover_square(im, SIZE, focal_y=focal)
        return polish(out)

    # Fallback: unique cropped hero portrait (no venue overlays or vector shapes).
    return polish(render_from_athlete(spec).convert("RGB"))


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    (ROOT / "img" / "varsity" / "card-src").mkdir(parents=True, exist_ok=True)
    players_only = "--players-only" in sys.argv
    coaches_only = "--coaches-only" in sys.argv
    new_gear_only = "--new-gear-batch" in sys.argv
    fresh_players = "--fresh-players" in sys.argv
    NEW_GEAR_BATCH = (
        "ge_tape_roll", "ge_booster_pin", "ge_weather_shell", "ge_film_tablet", "ge_rally_sign",
        "ge_halftime_bell", "ge_rival_clipboard", "ge_equipment_bag", "ge_substitute_bib", "ge_roster_sheet",
        "ge_cage_ball", "ge_net_tension", "ge_mat_grip", "ge_spirit_ribbon", "ge_trail_watch",
        "ge_beam_powder", "ge_facility_key", "ge_sled_harness", "ge_timeout_board", "ge_compliance_tag",
        "ge_double_laces", "ge_media_pass", "ge_reset_bands", "ge_alumni_patch", "ge_turf_brush",
        "ge_pep_banner", "ge_indoor_spikes", "ge_scout_glasses", "ge_announcer_headset", "ge_team_snack",
    )
    only_id = None
    if "--only" in sys.argv:
        only_id = sys.argv[sys.argv.index("--only") + 1]
    cards = parse_cards()
    if players_only:
        cards = [c for c in cards if c.ctype == "player"]
    if coaches_only:
        cards = [c for c in cards if c.ctype == "coach"]
    if new_gear_only:
        cards = [c for c in cards if c.cid in NEW_GEAR_BATCH]
    if only_id:
        cards = [c for c in cards if c.cid == only_id]
    ill_count = 0
    for spec in cards:
        if spec.ctype != "player" and find_illustration(spec.cid) and not fresh_players:
            ill_count += 1
        out = OUT / f"{spec.cid}.webp"
        render_card(spec, fresh_player=fresh_players).save(out, "WEBP", quality=92, method=6)
        print("wrote", out.relative_to(ROOT))
    print(f"done — {len(cards)} cards ({ill_count} dedicated illustrations)")


if __name__ == "__main__":
    main()