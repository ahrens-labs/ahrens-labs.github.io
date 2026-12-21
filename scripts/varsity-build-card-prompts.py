#!/usr/bin/env python3
"""Build per-card illustration prompts for Varsity Cup (118 unique scenes)."""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CARDS_JS = ROOT / "js" / "varsity-cards.js"
OUT = Path(__file__).resolve().parent / "varsity-card-art-prompts.json"

STYLE = (
    "High quality cartoon illustration, thick clean outlines, soft cel shading, bright saturated colors, "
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
        if ctype == "player":
            stm = re.search(r",\s*(\d+)", line)
            strength = int(stm.group(1)) if stm else None
        out.append({"id": cid, "name": name, "type": ctype, "sports": sports, "ability": ability, "strength": strength})
    seen: set[str] = set()
    deduped = []
    for c in out:
        if c["id"] in seen:
            continue
        seen.add(c["id"])
        deduped.append(c)
    return deduped


def sport_phrase(sports: list[str] | None) -> str:
    if not sports:
        return "any high school sport"
    primary = SPORT_HINT.get(sports[0], sports[0])
    if len(sports) > 1:
        secondary = SPORT_HINT.get(sports[1], sports[1])
        return f"{primary} (also {secondary})"
    return primary


def scene_for(card: dict) -> str:
    name = card["name"]
    sports = sport_phrase(card["sports"])
    t = card["type"]

    if t == "player":
        role = name.replace("'", "")
        return (
            f"Portrait of a teenage {sports} player nicknamed {role}, uniform and gear clearly matching their position, "
            f"dynamic confident game-day pose, chest-up to waist, expressive face, sharp details"
        )

    if t == "gear":
        return (
            f"Hero product shot of {name} sports equipment for {sports}, centered on plain background, "
            f"slight 3/4 angle, clean highlights, no person wearing it unless natural for scale"
        )

    if t == "coach":
        return (
            f"{name} adult high school coach on sidelines, friendly authoritative look, "
            f"clipboard or headset optional, polo or jacket in team colors, {sports} context, chest-up portrait"
        )

    # event
    return (
        f"Dramatic moment illustrating school event {name} during {sports}, "
        f"crowd energy or weather or game action as appropriate, cinematic but readable at card size, no text signs"
    )


def main() -> None:
    cards = parse_cards()
    payload = {
        "style": STYLE,
        "size": "1:1",
        "cards": [
            {
                "id": c["id"],
                "name": c["name"],
                "type": c["type"],
                "prompt": f"{scene_for(c)}. {STYLE}",
            }
            for c in cards
        ],
    }
    OUT.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"wrote {len(cards)} prompts -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()