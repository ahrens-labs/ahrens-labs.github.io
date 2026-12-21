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


def player_gender(cid: str, sports: list[str] | None) -> str:
    """Every player card gets an explicit boy or girl athlete; ~balanced across the roster."""
    fixed = {
        "pl_util_a": "boy",
        "pl_util_b": "girl",
        "pl_util_c": "girl",
        "pl_util_d": "boy",
        "pl_util_e": "girl",
        "pl_bbb_pg": "boy",
        "pl_bbb_sg": "girl",
        "pl_bbb_c": "boy",
        "pl_bbg_f": "girl",
        "pl_soc_fw": "boy",
        "pl_soc_mid": "girl",
        "pl_soc_gk": "boy",
        "pl_soc_wing": "girl",
        "pl_trk_spr": "boy",
        "pl_trk_hur": "girl",
        "pl_xc_cap": "girl",
        "pl_bb_1b": "girl",
        "pl_fb_qb": "boy",
        "pl_fb_rb": "boy",
        "pl_fb_wr": "boy",
        "pl_fb_lb": "boy",
        "pl_fb_ol": "boy",
        "pl_flag_qb": "girl",
        "pl_wres_hw": "boy",
        "pl_wres_tech": "boy",
        "pl_bb_pitch": "boy",
        "pl_bb_bat": "boy",
        "pl_vb_set": "girl",
        "pl_vb_ace": "girl",
        "pl_vb_lib": "girl",
        "pl_sb_slap": "girl",
        "pl_sb_catch": "girl",
        "pl_gym_vault": "girl",
        "pl_gym_beam": "girl",
        "pl_chr_cap": "girl",
        "pl_chr_fly": "girl",
        "pl_chr_base": "girl",
        "pl_chr_dance": "girl",
    }
    if cid in fixed:
        return fixed[cid]
    if not sports:
        return "boy"
    if all(s.endswith("_g") for s in sports):
        return "girl"
    if all(s.endswith("_b") for s in sports):
        return "boy"
    return "girl" if sports[0].endswith("_g") else "boy"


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
        gender = player_gender(card["id"], card.get("sports"))
        athlete = "boy varsity athlete" if gender == "boy" else "girl varsity athlete"
        return (
            f"Portrait of a teenage high school {athlete}, {sports}, role {role}, "
            f"uniform and gear clearly matching their position, dynamic confident game-day pose, "
            f"chest-up to waist, expressive face, unique character design, sharp details"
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
                **({"gender": player_gender(c["id"], c.get("sports"))} if c["type"] == "player" else {}),
                "prompt": f"{scene_for(c)}. {STYLE}",
            }
            for c in cards
        ],
    }
    OUT.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(f"wrote {len(cards)} prompts -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()