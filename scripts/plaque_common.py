"""Shared helpers for Ahrens Games rectangular logo plaques → Bambu 3MF."""
from __future__ import annotations

import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
import trimesh

from bambu_3mf_pack import inject_bambu_metadata

ROOT = Path(__file__).resolve().parents[1]
PROJECT_TEMPLATE = ROOT / "scripts" / "templates" / "bambu_project_settings_3filament.json"
OUT_DIR = ROOT / "prints"

PLAQUE_W = 120.0
PLAQUE_H = 80.0
THICK = 5.0
PIX = 0.45
TITLE_BAND_MM = 13.0
FRAME_BORDER_MM = 4.0
FRAME_INSET_MM = 2.6
FRAME_RELIEF = 0.55
MARGIN = 6.0
RELIEF_TEXT = 0.68
MIN_LETTER_RELIEF_MM = 0.04


def text_relief_height(scale: float = 1.0) -> float:
    return max(RELIEF_TEXT * scale, MIN_LETTER_RELIEF_MM)


def key_dark_background(rgba: Image.Image, thresh: float = 72.0) -> Image.Image:
    arr = np.array(rgba.convert("RGBA"))
    r, g, b, a = arr[..., 0], arr[..., 1], arr[..., 2], arr[..., 3]
    dark = (r.astype(np.float32) + g + b) < thresh
    arr[dark, 3] = 0
    return Image.fromarray(arr, "RGBA")


def load_rgba(paths: tuple[Path, ...]) -> Image.Image:
    for path in paths:
        if path.is_file():
            im = Image.open(path).convert("RGBA")
            if np.percentile(np.array(im)[..., 3], 95) > 200:
                im = key_dark_background(im)
            return im
    raise FileNotFoundError(f"No image in {paths}")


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


def fit_image(src: Image.Image, max_w_mm: float, max_h_mm: float, pix: float = PIX) -> Image.Image:
    max_px_w = max(1, int(max_w_mm / pix))
    max_px_h = max(1, int(max_h_mm / pix))
    w, h = src.size
    s = min(max_px_w / w, max_px_h / h)
    nw, nh = max(1, int(w * s)), max(1, int(h * s))
    return src.resize((nw, nh), Image.Resampling.LANCZOS)


def relief_boxes(
    gray: Image.Image,
    origin_x: float,
    origin_y: float,
    z_base: float,
    height: float,
    *,
    pix: float = PIX,
    flip_y: bool = True,
) -> trimesh.Trimesh:
    arr = np.array(gray, dtype=np.float32)
    h_px, w_px = arr.shape
    boxes = []
    h = max(height, pix * 0.4, MIN_LETTER_RELIEF_MM)
    for j in range(h_px):
        for i in range(w_px):
            if arr[j, i] < 20:
                continue
            x = origin_x + i * pix
            row = (h_px - 1 - j) if flip_y else j
            y = origin_y + row * pix
            z0, z1 = z_base, z_base + h
            ctr = [x + pix / 2, y + pix / 2, (z0 + z1) / 2]
            boxes.append(
                trimesh.creation.box(
                    extents=[pix, pix, z1 - z0],
                    transform=trimesh.transformations.translation_matrix(ctr),
                )
            )
    if not boxes:
        return trimesh.Trimesh()
    m = trimesh.util.concatenate(boxes)
    m.merge_vertices()
    return m


def mirror_mesh_x(mesh: trimesh.Trimesh) -> None:
    if not len(mesh.vertices):
        return
    c = mesh.centroid
    t1 = trimesh.transformations.translation_matrix(-c)
    sx = np.diag([-1.0, 1.0, 1.0, 1.0])
    t2 = trimesh.transformations.translation_matrix(c)
    mesh.apply_transform(trimesh.transformations.concatenate_matrices(t2, sx, t1))


def mask_to_layer(
    mask: np.ndarray,
    origin_x: float,
    origin_y: float,
    z_base: float,
    height: float,
    **kwargs,
) -> trimesh.Trimesh:
    return relief_boxes(Image.fromarray(mask, mode="L"), origin_x, origin_y, z_base, height, **kwargs)


def plaque_base(name: str, extruder: int) -> tuple[trimesh.Trimesh, dict[str, int]]:
    base = trimesh.creation.box(extents=[PLAQUE_W, PLAQUE_H, THICK])
    base.apply_translation([PLAQUE_W / 2, PLAQUE_H / 2, THICK / 2])
    return base, {name: extruder}


def content_inset_mm() -> float:
    """Clearance from plaque edge to logo/text (inside embossed frame)."""
    return FRAME_BORDER_MM + MARGIN


def logo_origin(max_h_mm: float, lh: int, lw: int) -> tuple[float, float]:
    lx = (PLAQUE_W - lw * PIX) / 2
    ly = FRAME_BORDER_MM + MARGIN + (max_h_mm - lh * PIX) / 2
    return lx, ly


def frame_reserved_vertical_mm() -> float:
    return TITLE_BAND_MM + FRAME_BORDER_MM


def _emboss_bar(w: float, d: float, h: float, cx: float, cy: float, z: float) -> trimesh.Trimesh:
    bar = trimesh.creation.box(extents=[w, d, h])
    bar.apply_translation([cx, cy, z])
    return bar


def add_top_border(
    scene: trimesh.Scene,
    extruders: dict[str, int],
    *,
    accent_extruder: int,
    geom_prefix: str = "Frame",
) -> None:
    """Embossed gold frame on the front face — all four sides, with inset accent lines."""
    f = FRAME_BORDER_MM
    h = FRAME_RELIEF
    z = THICK + h / 2
    accent_h = h * 0.92
    line = 1.1
    ins = FRAME_INSET_MM
    mid_h = PLAQUE_H - 2 * f
    mid_w = PLAQUE_W - 2 * f
    parts = [
        _emboss_bar(PLAQUE_W, f, h, PLAQUE_W / 2, PLAQUE_H - f / 2, z),
        _emboss_bar(PLAQUE_W, f, h, PLAQUE_W / 2, f / 2, z),
        _emboss_bar(f, mid_h, h, f / 2, PLAQUE_H / 2, z),
        _emboss_bar(f, mid_h, h, PLAQUE_W - f / 2, PLAQUE_H / 2, z),
        _emboss_bar(PLAQUE_W - 2 * ins, line, accent_h, PLAQUE_W / 2, PLAQUE_H - ins - line / 2, z),
        _emboss_bar(PLAQUE_W - 2 * ins, line, accent_h, PLAQUE_W / 2, ins + line / 2, z),
        _emboss_bar(line, PLAQUE_H - 2 * ins, accent_h, ins + line / 2, PLAQUE_H / 2, z),
        _emboss_bar(line, PLAQUE_H - 2 * ins, accent_h, PLAQUE_W - ins - line / 2, PLAQUE_H / 2, z),
    ]
    mesh = trimesh.util.concatenate(parts)
    mesh.merge_vertices()
    name = f"{geom_prefix}_gold"
    scene.add_geometry(mesh, geom_name=name)
    extruders[name] = accent_extruder


top_border_reserved_mm = frame_reserved_vertical_mm


def add_oriented_text(
    scene: trimesh.Scene,
    extruders: dict[str, int],
    *,
    title: str,
    url: str,
    text_extruder: int,
    title_size: int = 70,
    url_size: int = 40,
) -> None:
    inner_w = PLAQUE_W - 2 * content_inset_mm()
    title_im = fit_image(raster_text(title, title_size), inner_w, TITLE_BAND_MM)
    tw, th = title_im.size
    tx = (PLAQUE_W - tw * PIX) / 2
    title_m = relief_boxes(
        title_im,
        tx,
        PLAQUE_H - FRAME_BORDER_MM - MARGIN - th * PIX,
        THICK,
        text_relief_height(),
        flip_y=True,
    )
    if len(title_m.vertices):
        scene.add_geometry(title_m, geom_name="Title")
        extruders["Title"] = text_extruder

    url_im = fit_image(raster_text(url, url_size), inner_w, 10.0)
    uw, uh = url_im.size
    ux = (PLAQUE_W - uw * PIX) / 2
    url_m = relief_boxes(url_im, ux, MARGIN, 0.0, text_relief_height(0.9), flip_y=True)
    mirror_mesh_x(url_m)
    if len(url_m.vertices):
        scene.add_geometry(url_m, geom_name="URL")
        extruders["URL"] = text_extruder


def scene_object_extruders(scene: trimesh.Scene, name_to_extruder: dict[str, int]) -> tuple[dict[int, int], dict[int, str]]:
    names = [scene.graph[node][1] for node in scene.graph.nodes_geometry]
    oid_map: dict[int, int] = {}
    oname: dict[int, str] = {}
    for i, name in enumerate(names, start=1):
        oid_map[i] = name_to_extruder.get(name, 1)
        oname[i] = name.replace("_", " ")
    return oid_map, oname


def append_scene(
    dest: trimesh.Scene,
    src: trimesh.Scene,
    offset: tuple[float, float, float],
    prefix: str,
    src_extruders: dict[str, int],
    extruder_remap: dict[int, int] | None = None,
) -> dict[str, int]:
    """Copy all meshes from src into dest with translation and prefixed names."""
    remap = extruder_remap or {}
    merged: dict[str, int] = {}
    ox, oy, oz = offset
    for node in src.graph.nodes_geometry:
        _transform, geom_name = src.graph[node]
        mesh = src.geometry[geom_name].copy()
        if ox or oy or oz:
            mesh.apply_translation([ox, oy, oz])
        new_name = f"{prefix}_{geom_name}"
        dest.add_geometry(mesh, geom_name=new_name)
        ext = src_extruders.get(geom_name, 1)
        merged[new_name] = remap.get(ext, ext)
    return merged


def add_plaque_assembly(
    dest: trimesh.Scene,
    src: trimesh.Scene,
    assembly_name: str,
    transform: np.ndarray,
    src_extruders: dict[str, int],
    extruder_remap: dict[int, int] | None = None,
) -> dict[str, int]:
    """Add one plaque as a named assembly (single movable object in Bambu Studio)."""
    remap = extruder_remap or {}
    dest.graph.update(frame_to=assembly_name, matrix=transform)
    merged: dict[str, int] = {}
    for node in src.graph.nodes_geometry:
        _transform, geom_name = src.graph[node]
        mesh = src.geometry[geom_name].copy()
        leaf_name = f"{assembly_name}_{geom_name}"
        dest.add_geometry(mesh, geom_name=leaf_name, parent_node_name=assembly_name)
        ext = src_extruders.get(geom_name, 1)
        merged[leaf_name] = remap.get(ext, ext)
    return merged


def export_plaque_3mf(
    scene: trimesh.Scene,
    extruders: dict[str, int],
    path: Path,
    *,
    filament_colours: tuple[str, ...],
    title: str,
) -> None:
    if not PROJECT_TEMPLATE.is_file():
        raise FileNotFoundError(f"Missing template: {PROJECT_TEMPLATE}")
    with tempfile.TemporaryDirectory() as td:
        raw = Path(td) / "raw.3mf"
        scene.export(raw)
        oid_ext, oid_name = scene_object_extruders(scene, extruders)
        inject_bambu_metadata(
            raw,
            path,
            filament_colours=filament_colours,
            object_extruders=oid_ext,
            object_names=oid_name,
            project_settings_template=PROJECT_TEMPLATE,
            title=title,
        )