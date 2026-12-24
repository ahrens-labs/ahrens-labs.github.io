#!/usr/bin/env python3
"""Add minimal Bambu Studio metadata to a trimesh-exported 3MF."""
from __future__ import annotations

import io
import re
import zipfile
from pathlib import Path
from typing import Sequence
import xml.etree.ElementTree as ET


CORE = "{http://schemas.microsoft.com/3dmanufacturing/core/2015/02}"


def _leaf_name_map(model_xml: str) -> dict[int, str]:
    names: dict[int, str] = {}
    root = ET.fromstring(model_xml)
    for obj in root.findall(f".//{CORE}object"):
        oid = obj.attrib.get("id")
        name = obj.attrib.get("name")
        if oid and name and obj.find(f"{CORE}components") is None:
            names[int(oid)] = name.replace("_", " ")
    return names


def _assembly_groups(model_xml: str) -> list[tuple[int, str, list[int]]]:
    groups: list[tuple[int, str, list[int]]] = []
    root = ET.fromstring(model_xml)
    for obj in root.findall(f".//{CORE}object"):
        comps = obj.find(f"{CORE}components")
        if comps is None:
            continue
        oid = int(obj.attrib["id"])
        name = obj.attrib.get("name", f"Object_{oid}")
        leaf_ids = [int(c.attrib["objectid"]) for c in comps.findall(f"{CORE}component")]
        groups.append((oid, name, leaf_ids))
    return groups


def build_model_settings_config(
    model_xml: str,
    object_extruders: dict[int, int],
    object_names: dict[int, str] | None,
) -> str:
    """Bambu model_settings — flat objects, or assemblies with per-part extruders."""
    assemblies = _assembly_groups(model_xml)
    lines = ['<?xml version="1.0" encoding="UTF-8"?>', "<config>"]
    if assemblies:
        leaf_names = _leaf_name_map(model_xml)
        for aid, aname, leaf_ids in assemblies:
            lines.append(f'  <object id="{aid}">')
            lines.append(f'    <metadata key="name" value="{aname}"/>')
            first_ext = object_extruders.get(leaf_ids[0], 1) if leaf_ids else 1
            lines.append(f'    <metadata key="extruder" value="{first_ext}"/>')
            for lid in leaf_ids:
                # Part id must match the component mesh object id in 3dmodel.model (Bambu pairing).
                part_name = (object_names or {}).get(lid) or leaf_names.get(lid, f"Part_{lid}")
                ext = object_extruders.get(lid, 1)
                lines.append(f'    <part id="{lid}" subtype="normal_part">')
                lines.append(f'      <metadata key="name" value="{part_name}"/>')
                lines.append(
                    '      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>'
                )
                lines.append(f'      <metadata key="extruder" value="{ext}"/>')
                lines.append("    </part>")
            lines.append("  </object>")
    else:
        for oid in sorted(object_extruders):
            name = (object_names or {}).get(oid, f"Object_{oid}")
            ext = object_extruders[oid]
            lines.append(f'  <object id="{oid}">')
            lines.append(f'    <metadata key="name" value="{name}"/>')
            lines.append(f'    <metadata key="extruder" value="{ext}"/>')
            lines.append("  </object>")
    lines.append("</config>")
    return "\n".join(lines) + "\n"


def inject_bambu_metadata(
    src_3mf: Path | bytes,
    out_3mf: Path,
    *,
    filament_colours: Sequence[str],
    object_extruders: dict[int, int],
    object_names: dict[int, str] | None = None,
    project_settings_template: Path,
    title: str = "Model",
) -> None:
    """Copy 3MF, set filament colours and per-object extruder assignments."""
    if isinstance(src_3mf, Path):
        raw = src_3mf.read_bytes()
    else:
        raw = src_3mf

    colours_json = ", ".join(f'"{c}"' for c in filament_colours)
    if project_settings_template.suffix == ".json":
        ps = project_settings_template.read_text(encoding="utf-8")
    else:
        with zipfile.ZipFile(project_settings_template, "r") as ztpl:
            ps = ztpl.read("Metadata/project_settings.config").decode("utf-8")
    ps = re.sub(
        r'"filament_colour"\s*:\s*\[[^\]]*\]',
        f'"filament_colour": [{colours_json}]',
        ps,
        count=1,
    )
    n = len(filament_colours)
    if len(re.findall(r'"[^"]+"', re.search(r'"filament_colour"\s*:\s*\[([^\]]*)\]', ps).group(1))) != n:
        raise RuntimeError("filament_colour replace failed")

    # Keep flush matrix square — template must match filament count.
    flush_need = n * n
    flush_m = re.search(r'"flush_volumes_matrix"\s*:\s*\[([^\]]*)\]', ps)
    if flush_m:
        existing = [x.strip().strip('"') for x in flush_m.group(1).split(",") if x.strip()]
        if len(existing) != flush_need:
            ps = re.sub(
                r'"flush_volumes_matrix"\s*:\s*\[[^\]]*\]',
                '"flush_volumes_matrix": [' + ", ".join(['"0"'] * flush_need) + "]",
                ps,
                count=1,
            )

    bio = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(raw), "r") as zin, zipfile.ZipFile(bio, "w", zipfile.ZIP_DEFLATED) as zout:
        model_xml = zin.read("3D/3dmodel.model").decode("utf-8")
        ms = build_model_settings_config(model_xml, object_extruders, object_names)
        for info in zin.infolist():
            data = zin.read(info.filename)
            if info.filename == "3D/3dmodel.model" and title:
                text = data.decode("utf-8")
                if "<metadata name=\"Title\"" not in text:
                    text = text.replace(
                        "<model ",
                        f'<model ',
                        1,
                    )
                    text = text.replace(
                        "<resources>",
                        f' <metadata name="Title">{title}</metadata>\n <resources>',
                        1,
                    )
                data = text.encode("utf-8")
            zout.writestr(info, data)
        zout.writestr("Metadata/project_settings.config", ps.encode("utf-8"))
        zout.writestr("Metadata/model_settings.config", ms.encode("utf-8"))

    out_3mf.write_bytes(bio.getvalue())