#!/usr/bin/env python3
"""Assign each player a unique athlete portrait look (boys/girls pools)."""
from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CARDS_JS = ROOT / "js" / "varsity-cards.js"
OUT = Path(__file__).resolve().parent / "varsity-player-athlete-map.json"

IMG = ROOT / "img" / "varsity"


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
        out.append({"id": pid, "name": name, "title": tm.group(1), "gender": tm.group(2)})
    return out


def available_looks(pool: str) -> list[int]:
    nums = []
    for p in IMG.glob(f"athlete-{pool}-*.webp"):
        try:
            nums.append(int(p.stem.split("-")[-1]))
        except ValueError:
            pass
    return sorted(nums)


def main() -> None:
    players = parse_players()
    boys = sorted([p for p in players if p["gender"] == "b"], key=lambda x: x["id"])
    girls = sorted([p for p in players if p["gender"] == "g"], key=lambda x: x["id"])
    boy_looks = available_looks("boys")
    girl_looks = available_looks("girls")
    if not boy_looks or not girl_looks:
        raise SystemExit("missing athlete-*.webp under img/varsity")

    mapping: dict[str, dict] = {}

    def assign(group: list[dict], looks: list[int], pool: str) -> None:
        used: dict[int, int] = {}
        for i, p in enumerate(group):
            look = looks[i % len(looks)]
            # Prefer unused looks first; when pool exhausted, least-reused look.
            if i < len(looks):
                look = looks[i]
            else:
                look = min(looks, key=lambda L: used.get(L, 0))
            used[look] = used.get(look, 0) + 1
            mapping[p["id"]] = {
                "name": p["name"],
                "gender": p["gender"],
                "pool": pool,
                "look": look,
            }

    assign(boys, boy_looks, "boys")
    assign(girls, girl_looks, "girls")

    OUT.write_text(json.dumps(mapping, indent=2), encoding="utf-8")
    print(f"wrote {len(mapping)} player assignments -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()