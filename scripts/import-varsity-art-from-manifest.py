#!/usr/bin/env python3
"""Re-build img/varsity athlete + venue WebP from scripts/varsity-generated-manifest.json."""
import json
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "img" / "varsity"
MANIFEST = ROOT / "scripts" / "varsity-generated-manifest.json"


def to_webp(src: Path, dest: Path, size: tuple[int, int] | None, quality: int = 88) -> None:
    im = Image.open(src).convert("RGB")
    if size:
        im = ImageOps.fit(im, size, method=Image.Resampling.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    im.save(dest, "WEBP", quality=quality, method=6)


def main() -> None:
    data = json.loads(MANIFEST.read_text())
    for entry in data.get("boys", []):
        src = Path(entry["path"])
        if not src.is_file():
            raise FileNotFoundError(src)
        to_webp(src, OUT / f"athlete-boys-{entry['look']}.webp", (512, 512))
    for entry in data.get("girls", []):
        src = Path(entry["path"])
        if not src.is_file():
            raise FileNotFoundError(src)
        to_webp(src, OUT / f"athlete-girls-{entry['look']}.webp", (512, 512))
    for entry in data.get("venues", []):
        src = Path(entry["path"])
        name = entry.get("file") or entry["filename"]
        if not name.endswith(".webp"):
            name = name.replace(".png", ".webp")
        to_webp(src, OUT / name, (1024, 576), quality=90)
    print(f"Wrote WebP assets under {OUT}")


if __name__ == "__main__":
    main()