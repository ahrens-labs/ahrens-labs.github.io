#!/usr/bin/env python3
"""Fail if any two players share the same portrait source key."""
from __future__ import annotations

import json
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CARDS_JS = ROOT / "js" / "varsity-cards.js"
MAP = ROOT / "scripts" / "varsity-player-athlete-map.json"
CARD_SRC = ROOT / "img" / "varsity" / "card-src"


def player_ids() -> list[str]:
    text = CARDS_JS.read_text(encoding="utf-8")
    out = []
    for line in text.splitlines():
        m = re.match(r"\s*p\('(pl_[^']+)'", line)
        if m:
            out.append(m.group(1))
    return out


def portrait_key(pid: str, mapping: dict) -> str:
    entry = mapping.get(pid, {})
    if entry.get("source") == "illustration":
        for ext in (".jpg", ".jpeg", ".png", ".webp"):
            p = CARD_SRC / f"{pid}{ext}"
            if p.is_file():
                return f"illustration:{p.name}"
        return f"illustration:{pid}"
    if entry.get("source") == "athlete":
        return (
            f"athlete:{entry['pool']}:{entry['look']}:"
            f"m{1 if entry.get('mirror') else 0}:p{entry.get('pad')}"
        )
    return f"unknown:{pid}"


def main() -> None:
    mapping = json.loads(MAP.read_text(encoding="utf-8"))
    by_key: dict[str, list[str]] = defaultdict(list)
    for pid in player_ids():
        by_key[portrait_key(pid, mapping)].append(pid)
    dupes = {k: v for k, v in by_key.items() if len(v) > 1}
    if dupes:
        print("duplicate portrait keys:")
        for k, ids in sorted(dupes.items()):
            print(k, "->", ", ".join(ids))
        sys.exit(1)
    print(f"ok — {len(player_ids())} players, {len(by_key)} unique portrait keys")


if __name__ == "__main__":
    main()