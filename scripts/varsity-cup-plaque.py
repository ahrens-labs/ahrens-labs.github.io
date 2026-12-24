#!/usr/bin/env python3
"""Rectangular Varsity Cup plaque — simplified gold cup + navy V, Bambu .3mf."""
from __future__ import annotations

import argparse
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
import trimesh

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from bambu_3mf_pack import inject_bambu_metadata  # noqa: E402
from plaque_common import (  # noqa: E402
    FRAME_BORDER_MM,
    MIN_LETTER_RELIEF_MM,
    add_top_border,
    content_inset_mm,
    mirror_mesh_x,
    text_relief_height,
    top_border_reserved_mm,
)

LOGO_SOURCES = (
    ROOT / "img" / "varsity-logo-plaque-source.png",
    ROOT / "img" / "varsity-logo.png",
    ROOT / "img" / "varsity-logo-source.jpg",
)
PROJECT_TEMPLATE = ROOT / "scripts" / "templates" / "bambu_project_settings_3filament.json"
OUT_DIR = ROOT / "prints"

BLUE = np.array([31, 77, 140], dtype=np.float32)
NAVY = np.array([12, 34, 64], dtype=np.float32)
FILAMENTS = ("#0c2240", "#e8b923", "#f4f7fb")  # navy plaque + V, gold cup/text

PLAQUE_W = 120.0
PLAQUE_H = 80.0
THICK = 5.0
PIX = 0.45
TITLE_BAND_MM = 13.0
RELIEF_GOLD = 0.72
RELIEF_NAVY = 0.95


def key_dark_background(rgba: Image.Image) -> Image.Image:
    arr = np.array(rgba.convert("RGBA"))
    r, g, b, a = arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3]
    dark = (r.astype(np.float32) + g + b) < 72
    arr[dark, 3] = 0
    return Image.fromarray(arr, "RGBA")


def load_logo_rgba() -> Image.Image:
    for path in LOGO_SOURCES:
        if path.is_file():
            im = Image.open(path).convert("RGBA")
            if np.percentile(np.array(im)[..., 3], 95) > 200:
                im = key_dark_background(im)
            return im
    raise FileNotFoundError(f"No logo in {LOGO_SOURCES}")


def font(size: int) -> ImageFont.FreeTypeFont:
    for p in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ):
        if Path(p).is_file():
            return ImageFont.truetype(p, size=size)
    return ImageFont.load_default()


def raster_text(text: str, size_px: int, pad: int = 10, mirror_x: bool = False) -> Image.Image:
    f = font(size_px)
    d = ImageDraw.Draw(Image.new("L", (1, 1)))
    bbox = d.textbbox((0, 0), text, font=f)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    im = Image.new("L", (tw + pad * 2, th + pad * 2), 0)
    d = ImageDraw.Draw(im)
    d.text((pad - bbox[0], pad - bbox[1]), text, fill=255, font=f)
    if mirror_x:
        im = im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
    return im


def fit_image(src: Image.Image, max_w_mm: float, max_h_mm: float) -> Image.Image:
    max_px_w = max(1, int(max_w_mm / PIX))
    max_px_h = max(1, int(max_h_mm / PIX))
    w, h = src.size
    s = min(max_px_w / w, max_px_h / h)  # allow upscale for bigger logo
    nw, nh = max(1, int(w * s)), max(1, int(h * s))
    return src.resize((nw, nh), Image.Resampling.LANCZOS)


def classify_simple_logo(rgba: Image.Image) -> tuple[np.ndarray, np.ndarray]:
    """Gold trophy + wreath silhouette; navy block V only (no cream layer)."""
    arr = np.array(rgba)
    rgb = arr[..., :3].astype(np.float32)
    a = arr[..., 3]
    visible = a > 45

    blue_dom = (rgb[..., 2] > rgb[..., 0] + 12) & (rgb[..., 2] > rgb[..., 1] + 8)
    dist_blue = np.minimum(np.linalg.norm(rgb - BLUE, axis=2), np.linalg.norm(rgb - NAVY, axis=2))
    dark = rgb.mean(axis=2) < 95

    navy_core = visible & blue_dom & (dist_blue < 120)
    navy_outline = visible & dark & (dist_blue < 85) & ~blue_dom
    # Thin outer strokes attached to cup are gold; keep navy for V and its inner fill.
    navy_m = (navy_core | (navy_outline & (dist_blue < 55))).astype(np.uint8) * 255
    gold_m = (visible & (navy_m == 0)).astype(np.uint8) * 255
    return gold_m, navy_m


def relief_boxes(
    gray: Image.Image,
    origin_x: float,
    origin_y: float,
    z_base: float,
    height: float,
    *,
    flip_y: bool = True,
) -> trimesh.Trimesh:
    """Raster row 0 is image top; flip_y=True maps image top → +Y on plaque front."""
    arr = np.array(gray, dtype=np.float32)
    h_px, w_px = arr.shape
    boxes = []
    h = max(height, PIX * 0.4, MIN_LETTER_RELIEF_MM)
    for j in range(h_px):
        for i in range(w_px):
            if arr[j, i] < 20:
                continue
            x = origin_x + i * PIX
            row = (h_px - 1 - j) if flip_y else j
            y = origin_y + row * PIX
            z0, z1 = z_base, z_base + h
            ctr = [x + PIX / 2, y + PIX / 2, (z0 + z1) / 2]
            boxes.append(
                trimesh.creation.box(
                    extents=[PIX, PIX, z1 - z0],
                    transform=trimesh.transformations.translation_matrix(ctr),
                )
            )
    if not boxes:
        return trimesh.Trimesh()
    m = trimesh.util.concatenate(boxes)
    m.merge_vertices()
    return m


def mask_to_layer(
    mask: np.ndarray,
    origin_x: float,
    origin_y: float,
    z_base: float,
    height: float,
    *,
    flip_y: bool = True,
) -> trimesh.Trimesh:
    return relief_boxes(
        Image.fromarray(mask, mode="L"),
        origin_x,
        origin_y,
        z_base,
        height,
        flip_y=flip_y,
    )


def build_scene() -> tuple[trimesh.Scene, dict[str, int]]:
    scene = trimesh.Scene()
    extruders: dict[str, int] = {}

    base = trimesh.creation.box(extents=[PLAQUE_W, PLAQUE_H, THICK])
    base.apply_translation([PLAQUE_W / 2, PLAQUE_H / 2, THICK / 2])
    scene.add_geometry(base, geom_name="Plaque_navy")
    extruders["Plaque_navy"] = 1

    margin = 6.0
    logo_max_w = PLAQUE_W - 2 * content_inset_mm()
    logo_max_h = PLAQUE_H - 2 * FRAME_BORDER_MM - top_border_reserved_mm() - margin
    logo_rgb = fit_image(load_logo_rgba(), logo_max_w, logo_max_h)
    gmask, nmask = classify_simple_logo(logo_rgb)
    lh, lw = gmask.shape
    lx = (PLAQUE_W - lw * PIX) / 2
    ly = FRAME_BORDER_MM + margin + (logo_max_h - lh * PIX) / 2

    for name, mask, z_off, extr in (
        ("Logo_gold", gmask, RELIEF_GOLD, 2),
        ("Logo_V_navy", nmask, RELIEF_NAVY, 1),
    ):
        layer = mask_to_layer(mask, lx, ly, THICK, z_off, flip_y=True)
        if len(layer.vertices):
            scene.add_geometry(layer, geom_name=name)
            extruders[name] = extr

    add_top_border(scene, extruders, accent_extruder=2, geom_prefix="Top_border")

    title = fit_image(raster_text("Varsity Cup", 70), PLAQUE_W - 2 * margin, 13.0)
    tw, th = title.size
    tx = (PLAQUE_W - tw * PIX) / 2
    title_m = relief_boxes(
        title,
        tx,
        PLAQUE_H - FRAME_BORDER_MM - margin - th * PIX,
        THICK,
        text_relief_height(),
        flip_y=True,
    )
    if len(title_m.vertices):
        scene.add_geometry(title_m, geom_name="Title_gold")
        extruders["Title_gold"] = 2

    url = fit_image(raster_text("ahrensgames.com/varsity", 40), PLAQUE_W - 2 * margin, 10.0)
    uw, uh = url.size
    ux = (PLAQUE_W - uw * PIX) / 2
    url_m = relief_boxes(url, ux, margin, 0.0, text_relief_height(0.9), flip_y=True)
    mirror_mesh_x(url_m)
    if len(url_m.vertices):
        scene.add_geometry(url_m, geom_name="URL_gold")
        extruders["URL_gold"] = 2

    return scene, extruders


def scene_object_extruders(scene: trimesh.Scene, name_to_extruder: dict[str, int]) -> tuple[dict[int, int], dict[int, str]]:
    names = [scene.graph[node][1] for node in scene.graph.nodes_geometry]
    oid_map: dict[int, int] = {}
    oname: dict[int, str] = {}
    for i, name in enumerate(names, start=1):
        oid_map[i] = name_to_extruder.get(name, 1)
        oname[i] = name.replace("_", " ")
    return oid_map, oname


def export_3mf(scene: trimesh.Scene, extruders: dict[str, int], path: Path) -> None:
    if not PROJECT_TEMPLATE.is_file():
        raise FileNotFoundError(f"Missing template: {PROJECT_TEMPLATE}")
    with tempfile.TemporaryDirectory() as td:
        raw = Path(td) / "raw.3mf"
        scene.export(raw)
        oid_ext, oid_name = scene_object_extruders(scene, extruders)
        inject_bambu_metadata(
            raw,
            path,
            filament_colours=FILAMENTS,
            object_extruders=oid_ext,
            object_names=oid_name,
            project_settings_template=PROJECT_TEMPLATE,
            title="Varsity Cup plaque",
        )


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out-dir", type=Path, default=OUT_DIR)
    ap.add_argument("--name", default="varsity-cup-plaque")
    ap.add_argument("--stl", action="store_true")
    args = ap.parse_args()
    args.out_dir.mkdir(parents=True, exist_ok=True)

    scene, extruders = build_scene()
    out_3mf = args.out_dir / f"{args.name}.3mf"
    export_3mf(scene, extruders, out_3mf)

    mesh = scene.to_geometry()
    print(
        "wrote",
        out_3mf,
        "size_mm",
        np.round(mesh.bounds[1] - mesh.bounds[0], 2),
        "filaments",
        FILAMENTS[:2],
    )
    if args.stl:
        mesh.export(args.out_dir / f"{args.name}.stl")


if __name__ == "__main__":
    sys.exit(main())