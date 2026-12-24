#!/usr/bin/env python3
"""Mythvale + Varsity Cup plaques on one build plate → single Bambu .3mf."""
from __future__ import annotations

import argparse
import importlib.util
import sys
from pathlib import Path

import numpy as np
import trimesh

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
sys.path.insert(0, str(SCRIPTS))

from plaque_common import (  # noqa: E402
    OUT_DIR,
    PLAQUE_W,
    add_plaque_assembly,
    export_plaque_3mf,
)

# Shared AMS slots: violet Mythvale field, gold accents (both), navy Varsity field.
FILAMENTS_COMBINED = ("#1a0f2e", "#e8b923", "#0c2240")
GAP_MM = 10.0

MYTHVALE_EXT = {1: 1, 2: 2}
VARSITY_EXT = {1: 3, 2: 2}


def _load_builder(name: str):
    path = SCRIPTS / f"{name}.py"
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), path)
    if spec is None or spec.loader is None:
        raise ImportError(path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.build_scene


def build_combined_scene() -> tuple[trimesh.Scene, dict[str, int]]:
    mythvale = _load_builder("mythvale-plaque")
    varsity = _load_builder("varsity-cup-plaque")

    mv_scene, mv_ext = mythvale()
    vc_scene, vc_ext = varsity()

    scene = trimesh.Scene()
    extruders: dict[str, int] = {}
    extruders.update(
        add_plaque_assembly(scene, mv_scene, "Mythvale", np.eye(4), mv_ext, MYTHVALE_EXT)
    )
    dx = PLAQUE_W + GAP_MM
    varsity_xform = trimesh.transformations.translation_matrix([dx, 0.0, 0.0])
    extruders.update(
        add_plaque_assembly(scene, vc_scene, "Varsity", varsity_xform, vc_ext, VARSITY_EXT)
    )
    return scene, extruders


def _default_out_dir() -> Path:
    downloads = Path.home() / "Downloads"
    return downloads if downloads.is_dir() else OUT_DIR


def main() -> int:
    ap = argparse.ArgumentParser(description="Export both game plaques in one 3MF.")
    ap.add_argument("--out-dir", type=Path, default=None, help=f"Default: {Path.home() / 'Downloads'}")
    ap.add_argument("--name", default="ahrens-plaques-combined")
    ap.add_argument("--stl", action="store_true", help="Also write one merged STL.")
    args = ap.parse_args()
    out_dir = args.out_dir if args.out_dir is not None else _default_out_dir()
    out_dir.mkdir(parents=True, exist_ok=True)

    scene, extruders = build_combined_scene()
    out_3mf = out_dir / f"{args.name}.3mf"
    export_plaque_3mf(
        scene,
        extruders,
        out_3mf,
        filament_colours=FILAMENTS_COMBINED,
        title="Mythvale + Varsity plaques",
    )

    mesh = scene.to_geometry()
    bounds = mesh.bounds[1] - mesh.bounds[0]
    print("wrote", out_3mf, "size_mm", np.round(bounds, 2), "filaments", FILAMENTS_COMBINED)

    if args.stl:
        stl_path = out_dir / f"{args.name}.stl"
        mesh.export(stl_path)
        print("wrote", stl_path)
    return 0


if __name__ == "__main__":
    sys.exit(main())