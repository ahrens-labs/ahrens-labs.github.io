#!/usr/bin/env python3
"""Assign each player a unique athlete portrait slot (look + mirror + framing)."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CARDS_JS = ROOT / "js" / "varsity-cards.js"
LOOK_SPORTS = Path(__file__).resolve().parent / "varsity-athlete-look-sports.json"
OUT = Path(__file__).resolve().parent / "varsity-player-athlete-map.json"

IMG = ROOT / "img" / "varsity"
CARD_SRC = IMG / "card-src"

PAD_INDEXES = (0, 1, 2, 3, 4)
PAD_FRACS = (0.03, 0.04, 0.05, 0.055, 0.06)


def parse_players() -> list[dict]:
    text = CARDS_JS.read_text(encoding="utf-8")
    out = []
    for line in text.splitlines():
        m = re.match(r"\s*p\('(pl_[^']+)',\s*'([^']+)'", line)
        if not m:
            continue
        pid, name = m.group(1), m.group(2)
        tm = re.search(r",\s*'([^']+)',\s*'([bg])'(?:,\s*'([^']+)')?\s*\)\s*,?\s*$", line)
        if not tm:
            continue
        sports = None
        sm = re.search(r"\[([^\]]+)\]", line)
        if sm:
            sports = re.findall(r"'([^']+)'", sm.group(1))
        out.append({
            "id": pid,
            "name": name,
            "title": tm.group(1),
            "gender": tm.group(2),
            "sports": sports,
        })
    return out


def has_dedicated_src(player_id: str) -> bool:
    for ext in (".jpg", ".jpeg", ".png", ".webp"):
        if (CARD_SRC / f"{player_id}{ext}").is_file():
            return True
    return False


def available_looks(pool: str) -> list[int]:
    nums = []
    for p in IMG.glob(f"athlete-{pool}-*.webp"):
        try:
            nums.append(int(p.stem.split("-")[-1]))
        except ValueError:
            pass
    return sorted(nums)


def load_look_index() -> tuple[dict[int, list[str]], dict[int, list[str]]]:
    data = json.loads(LOOK_SPORTS.read_text(encoding="utf-8"))
    boys = {int(k): list(v) for k, v in data.get("boys", {}).items()}
    girls = {int(k): list(v) for k, v in data.get("girls", {}).items()}
    return boys, girls


def sport_key(player: dict) -> str:
    sports = player.get("sports")
    if sports and len(sports):
        return sports[0]
    return "util"


def looks_for_sport(
    sport: str,
    pool: str,
    boy_index: dict[int, list[str]],
    girl_index: dict[int, list[str]],
    available: list[int],
) -> list[int]:
    index = boy_index if pool == "boys" else girl_index
    matched = [L for L in available if sport in index.get(L, [])]
    if matched:
        return matched
    if sport == "util":
        util = [L for L in available if "util" in index.get(L, [])]
        if util:
            return util
    return available


def slot_sort_key(
    player: dict,
    slot: tuple[int, bool, int],
    index: dict[int, list[str]],
) -> tuple[int, int]:
    """Prefer sport-matched looks, then stable per-player variety."""
    look, mirror, pad_i = slot
    sport = sport_key(player)
    sport_match = 0 if sport in index.get(look, []) else 1
    seed = int(hashlib.sha256(player["id"].encode()).hexdigest(), 16)
    mix = (seed ^ (look * 17) ^ (pad_i * 31) ^ (mirror * 53)) % 10000
    return (sport_match, mix)


def build_slots(looks: list[int]) -> list[tuple[int, bool, int]]:
    slots: list[tuple[int, bool, int]] = []
    for look in looks:
        for mirror in (False, True):
            for pad_i in PAD_INDEXES:
                slots.append((look, mirror, pad_i))
    return slots


def main() -> None:
    players = parse_players()
    boy_index, girl_index = load_look_index()
    boy_looks = available_looks("boys")
    girl_looks = available_looks("girls")
    if not boy_looks or not girl_looks:
        raise SystemExit("missing athlete-*.webp under img/varsity")

    mapping: dict[str, dict] = {}
    used_boys: set[tuple[int, bool, int]] = set()
    used_girls: set[tuple[int, bool, int]] = set()

    for p in sorted(players, key=lambda x: x["id"]):
        pool = "girls" if p["gender"] == "g" else "boys"
        avail_looks = girl_looks if pool == "girls" else boy_looks
        used = used_girls if pool == "girls" else used_boys
        sport = sport_key(p)
        dedicated = has_dedicated_src(p["id"])

        if dedicated:
            mapping[p["id"]] = {
                "name": p["name"],
                "gender": p["gender"],
                "sport": sport,
                "source": "illustration",
            }
            continue

        sport_looks = looks_for_sport(sport, pool, boy_index, girl_index, avail_looks)
        free = [
            s for s in build_slots(avail_looks)
            if s not in used and s[0] in sport_looks
        ]
        if not free:
            free = [s for s in build_slots(avail_looks) if s not in used]
        if not free:
            raise SystemExit(f"no unique portrait slots left for {p['id']}")
        index = girl_index if pool == "girls" else boy_index
        free.sort(key=lambda s: slot_sort_key(p, s, index))
        look, mirror, pad_i = free[0]
        used.add((look, mirror, pad_i))
        mapping[p["id"]] = {
            "name": p["name"],
            "gender": p["gender"],
            "pool": pool,
            "look": look,
            "mirror": mirror,
            "pad": PAD_FRACS[pad_i],
            "sport": sport,
            "source": "athlete",
        }

    OUT.write_text(json.dumps(mapping, indent=2), encoding="utf-8")
    athlete_n = sum(1 for v in mapping.values() if v.get("source") == "athlete")
    ill_n = sum(1 for v in mapping.values() if v.get("source") == "illustration")
    print(
        f"wrote {len(mapping)} assignments ({ill_n} illustrations, {athlete_n} unique athlete slots)"
        f" -> {OUT.relative_to(ROOT)}"
    )


if __name__ == "__main__":
    main()