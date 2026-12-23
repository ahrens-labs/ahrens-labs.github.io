#!/usr/bin/env python3
"""Export Mythvale Vale card art to img/mythvale/cards/*.webp (3:4 portrait)."""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "img" / "mythvale" / "cards"
W, H = 660, 920


def export_one(src: Path, out: Path) -> None:
    im = Image.open(src).convert("RGB")
    im = im.resize((W, H), Image.Resampling.LANCZOS)
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out, "WEBP", quality=88, method=6)
    print(f"wrote {out.relative_to(ROOT)}")


def main(argv: list[str]) -> None:
    if len(argv) < 2:
        assets = ROOT.parent / ".cursor" / "projects" / "home-matt-git-ahrens-labs-github-io" / "assets"
        default_assets = Path.home() / ".cursor" / "projects" / "home-matt-git-ahrens-labs-github-io" / "assets"
        card_ids = [
            "dragon_ember_rain", "dragon_scale_bastion", "dragon_wing_gust",
            "unicorn_star_charm", "unicorn_healing_hoof", "unicorn_moon_trail",
            "elf_volley", "elf_root_snare", "elf_canopy_veil",
            "goblin_scrap_bomb", "goblin_sneak_line", "goblin_war_cry",
            "phoenix_ash_bloom", "phoenix_rebirth_cinder", "phoenix_solar_wash",
            "griffin_tailwind", "griffin_peak_scout", "griffin_talon_jab",
            "kraken_ink_veil", "kraken_tidal_push", "kraken_shore_hook",
            "fairy_glitter_dust", "fairy_mischief_swap", "fairy_pollen_store",
            "troll_boulder_toss", "troll_timber_mend", "troll_pass_toll",
            "sphinx_riddle_snare", "sphinx_prophecy_scroll", "sphinx_sand_lash",
            "common_waystone", "common_forager", "common_war_drums", "common_scout_map",
            "common_muster_tent", "common_rations", "common_barricade", "common_net_snare",
            "common_trade_cache", "common_heroic_stand",
        ]
        base = default_assets if default_assets.is_dir() else assets
        if not base.is_dir():
            raise SystemExit("Usage: mythvale-export-card-art.py <src.jpg> [more sources…]")
        for cid in card_ids:
            src = base / f"{cid}.jpg"
            if src.is_file():
                export_one(src, OUT_DIR / f"{cid}.webp")
        return
    for arg in argv[1:]:
        src = Path(arg).resolve()
        if not src.is_file():
            raise SystemExit(f"Missing {src}")
        stem = src.stem.replace("-", "_")
        export_one(src, OUT_DIR / f"{stem}.webp")


if __name__ == "__main__":
    main(sys.argv)