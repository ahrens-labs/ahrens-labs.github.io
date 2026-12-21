#!/usr/bin/env python3
"""Copy generated illustrations into img/varsity/card-src/{id}.jpg for the WebP pipeline."""
from __future__ import annotations

import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "img" / "varsity" / "card-src"
ASSETS = [
    ROOT / "img" / "varsity" / "card-src",
    Path("/home/matt/.cursor/projects/home-matt-git-ahrens-labs-github-io/assets/card-illustrations"),
    Path("/home/matt/.cursor/projects/home-matt-git-ahrens-labs-github-io/assets"),
]
EXTS = {".webp", ".png", ".jpg", ".jpeg"}


def parse_ids() -> list[str]:
    import re

    text = (ROOT / "js" / "varsity-cards.js").read_text(encoding="utf-8")
    ids = []
    for line in text.splitlines():
        m = re.match(r"\s*[pegc]\('([^']+)'", line)
        if m:
            ids.append(m.group(1))
    seen: set[str] = set()
    return [i for i in ids if not (i in seen or seen.add(i))]


def find_src(cid: str) -> Path | None:
    for d in ASSETS:
        if not d.is_dir():
            continue
        for ext in EXTS:
            p = d / f"{cid}{ext}"
            if p.is_file():
                return p
        for p in sorted(d.glob(f"{cid}.*")):
            if p.suffix.lower() in EXTS:
                return p
        for p in sorted(d.glob(f"{cid}-*.*")):
            if p.suffix.lower() in EXTS:
                return p
    return None


def main() -> None:
    SRC.mkdir(parents=True, exist_ok=True)
    copied = 0
    for cid in parse_ids():
        p = find_src(cid)
        if not p:
            continue
        dest = SRC / f"{cid}.jpg"
        if p.resolve() == dest.resolve():
            copied += 1
            continue
        shutil.copy2(p, dest)
        copied += 1
        print("imported", cid, "from", p.name)
    print(f"done — {copied} illustrations in {SRC.relative_to(ROOT)}")


if __name__ == "__main__":
    main()