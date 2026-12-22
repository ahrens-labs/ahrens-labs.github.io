#!/usr/bin/env python3
"""Build per-card illustration prompts for Varsity Cup."""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CARDS_JS = ROOT / "js" / "varsity-cards.js"
APPEARANCES = Path(__file__).resolve().parent / "varsity-player-appearances.json"
OUT = Path(__file__).resolve().parent / "varsity-card-art-prompts.json"

STYLE = (
    "High quality cartoon illustration, thick clean outlines, soft cel shading, bright natural colors, "
    "realistic human teenage proportions, natural skin tones and hair, friendly approachable faces, "
    "teenage high school varsity sports theme, single clear focal subject, plain soft blue-gray gradient "
    "background only, modern mobile game trading card art, no text, no logos, no words, no watermark, no border"
)

SPORT_HINT = {
    "football_b": "American tackle football",
    "flag_g": "girls touch football with flag belt",
    "basketball_b": "boys basketball",
    "basketball_g": "girls basketball",
    "soccer_b": "boys soccer",
    "soccer_g": "girls soccer",
    "volleyball_g": "girls volleyball",
    "wrestling_b": "boys wrestling",
    "baseball_b": "boys baseball",
    "softball_g": "girls softball",
    "track_b": "boys track and field",
    "track_g": "girls track",
    "xc_b": "boys cross country",
    "xc_g": "girls cross country",
    "gymnastics_g": "girls gymnastics",
    "cheer_g": "high school cheerleading",
}


def parse_cards() -> list[dict]:
    text = CARDS_JS.read_text(encoding="utf-8")
    out = []
    for line in text.splitlines():
        m = re.match(r"\s*([pegc])\('([^']+)',\s*'([^']+)'", line)
        if not m:
            continue
        kind, cid, name = m.group(1), m.group(2), m.group(3)
        sports = None
        sm = re.search(r"\[([^\]]+)\]", line)
        if sm:
            sports = re.findall(r"'([^']+)'", sm.group(1))
        abm = re.search(r"text:\s*'([^']*)'", line)
        ability = abm.group(1) if abm else ""
        ctype = {"p": "player", "e": "event", "g": "gear", "c": "coach"}[kind]
        strength = None
        title = None
        gender = None
        if ctype == "player":
            stm = re.search(r",\s*(\d+)", line)
            strength = int(stm.group(1)) if stm else None
            tm = re.search(r",\s*'([^']+)',\s*'([bg])'(?:,\s*'([^']+)')?\s*\)\s*,?\s*$", line)
            if tm:
                title = tm.group(1)
                gender = tm.group(2)
        elif ctype == "coach":
            tm = re.search(r",\s*'([^']+)',\s*", line)
            if tm:
                title = tm.group(1)
        out.append({
            "id": cid, "name": name, "type": ctype, "sports": sports,
            "ability": ability, "strength": strength, "title": title, "gender": gender,
        })
    seen: set[str] = set()
    deduped = []
    for c in out:
        if c["id"] in seen:
            continue
        seen.add(c["id"])
        deduped.append(c)
    return deduped


def load_appearance_lists() -> tuple[list[str], list[str]]:
    data = json.loads(APPEARANCES.read_text(encoding="utf-8"))
    return data.get("boys", []), data.get("girls", [])


def appearance_for(card: dict, boy_traits: list[str], girl_traits: list[str], boy_i: int, girl_i: int) -> tuple[str, int, int]:
    if card["type"] != "player":
        return "", boy_i, girl_i
    g = card.get("gender") or "b"
    if g == "g":
        trait = girl_traits[girl_i % len(girl_traits)] if girl_traits else "natural skin, distinctive hairstyle"
        return trait, boy_i, girl_i + 1
    trait = boy_traits[boy_i % len(boy_traits)] if boy_traits else "natural skin, distinctive hairstyle"
    return trait, boy_i + 1, girl_i


def sport_phrase(sports: list[str] | None) -> str:
    if not sports:
        return "any high school sport"
    primary = SPORT_HINT.get(sports[0], sports[0])
    if len(sports) > 1:
        secondary = SPORT_HINT.get(sports[1], sports[1])
        return f"{primary} (also {secondary})"
    return primary


def scene_for(card: dict, appearance: str) -> str:
    name = card["name"]
    sports = sport_phrase(card["sports"])
    t = card["type"]

    if t == "player":
        title = card.get("title") or "athlete"
        gender = card.get("gender") or "b"
        athlete = "boy varsity athlete" if gender == "b" else "girl varsity athlete"
        return (
            f"Portrait of a named teenage high school {athlete} ({name}), {appearance}, "
            f"wearing {sports} uniform as {title}, dynamic confident game-day pose, "
            f"chest-up to waist, expressive face, each character visually unique, sharp details"
        )

    if t == "gear":
        return (
            f"Hero product shot of {name}, high school varsity sports gear or accessory, "
            f"single object centered on plain soft blue-gray gradient background, slight 3/4 angle, "
            f"clean highlights, equipment only — no people, no athletes, no crowds, no game action scenes"
        )

    if t == "coach":
        role = card.get("title") or "coach"
        return (
            f"{name}, {role}, adult high school coach on sidelines, friendly authoritative look, "
            f"clipboard or headset optional, polo or jacket in team colors, {sports} context, chest-up portrait"
        )

    return (
        f"Dramatic moment illustrating school event {name} during {sports}, "
        f"crowd energy or weather or game action as appropriate, cinematic but readable at card size, no text signs"
    )


def main() -> None:
    cards = parse_cards()
    boy_traits, girl_traits = load_appearance_lists()
    boy_i = girl_i = 0
    rows = []
    for c in cards:
        appearance, boy_i, girl_i = appearance_for(c, boy_traits, girl_traits, boy_i, girl_i)
        row = {
            "id": c["id"],
            "name": c["name"],
            "type": c["type"],
            "prompt": f"{scene_for(c, appearance)}. {STYLE}",
        }
        if c["type"] == "player":
            row["gender"] = c.get("gender") or "b"
            row["appearance"] = appearance
        rows.append(row)
    payload = {"style": STYLE, "size": "1:1", "cards": rows}
    OUT.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"wrote {len(cards)} prompts -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()