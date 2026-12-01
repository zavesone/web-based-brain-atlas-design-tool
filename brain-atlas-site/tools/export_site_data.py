"""Export the existing backend's exact meshes into portable, compressed assets.

Run from this repository with Python's scientific dependencies installed.
The hosted application needs no Python runtime or external API.
"""
from pathlib import Path
import gzip
import json
import struct
import sys

import numpy as np
from scipy.spatial import Delaunay

SITE = Path(__file__).resolve().parents[1]
REPO = SITE.parent
sys.path.insert(0, str(REPO / "backend"))
from app import hcp
from app.config import fsaverage_dir
from app.lowres import _compact_patch, _decimate_indices
from app.parcellations import PARCELLATIONS, load_parcellation, build_vertex_label_map
from app.projections import PROJECTIONS, project_hemisphere, compute_flatmap_layout
from app.surfaces import load_surface, load_white_vertices

OUT = SITE / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)
HEMIS = ("lh", "rh")
RESOLUTIONS = {"fsaverage": [5000, 15000, 30000, 60000, 100000, 140000, 163842],
               "hcp32": [5000, 15000, 30000, 32492]}
manifest = {"version": 1, "parcellations": [],
            "projections": [dict(id=p.id, label=p.label, description=p.description) for p in PROJECTIONS],
            "atlases": {}, "surfaces": {}, "maps": {}, "resolutions": RESOLUTIONS}


def binary(name, arrays):
    descriptors = {}
    payloads = []
    offset = 0
    for key, values in arrays.items():
        a = np.ascontiguousarray(values)
        a = a.astype(a.dtype.newbyteorder("<"), copy=False)
        padding = (-offset) % 8
        if padding:
            payloads.append(b"\0" * padding)
            offset += padding
        descriptors[key] = {"offset": offset, "shape": list(a.shape), "dtype": a.dtype.str}
        raw = a.tobytes()
        payloads.append(raw)
        offset += len(raw)
    header = json.dumps(descriptors, separators=(",", ":")).encode()
    padded = (4 + len(header) + 7) // 8 * 8
    data = struct.pack("<I", len(header)) + header + b"\0" * (padded - 4 - len(header))
    path = OUT / (name + ".bin")
    with gzip.open(path, "wb", compresslevel=6) as f:
        f.write(data)
        for payload in payloads:
            f.write(payload)
    return "/data/" + path.name


for meta in PARCELLATIONS:
    # These datasets have a separate exporter; HCP164 needs its own native source.
    if meta.id == "HCP164" or meta.id.startswith("Schaefer_") or meta.kind != "cortex":
        continue
    pd = load_parcellation(meta.id)
    local_counts = {h: 0 for h in HEMIS}
    regions = []
    for r in pd.regions:
        local_id = local_counts[r.hemisphere]
        local_counts[r.hemisphere] += 1
        regions.append(dict(region_id=r.region_id, local_id=local_id, name=r.name,
                            hemisphere=r.hemisphere, rgba=r.rgba, vertex_count=len(r.vertex_indices)))
    labels = {h: build_vertex_label_map(meta.id, h).astype("<u4") for h in HEMIS}
    manifest["atlases"][meta.id] = {"source": "hcp32" if meta.id == hcp.ATLAS_ID else "fsaverage",
                                  "regions": regions, "labels": binary("labels-" + meta.id, labels)}
    manifest["parcellations"].append(dict(id=meta.id, label=meta.label, description=meta.description))
    print("Atlas:", meta.id, len(regions), flush=True)

colors = {}
for hemi in HEMIS:
    rgba, scalar, metadata = hcp.myelin_colors(hemi)
    colors[hemi + "_colors"] = rgba
    colors[hemi + "_values"] = np.array([np.nan if v is None else v for v in scalar], dtype="<f8")
manifest["myelin"] = {"asset": binary("myelin-hcp32", colors), "scalar": metadata}

for source in RESOLUTIONS:
    manifest["surfaces"][source] = {}
    for surf in ("pial", "inflated", "sphere"):
        arrays = {}
        for hemi in HEMIS:
            coords, faces = hcp.load_surface(surf, hemi) if source == "hcp32" else load_surface(surf, hemi)
            arrays[hemi + "_vertices"] = coords.astype("<f4")
            arrays[hemi + "_faces"] = faces.astype("<u4")
            if surf == "pial":
                white = hcp.load_surface("white", hemi)[0] if source == "hcp32" else load_white_vertices(hemi)
                arrays[hemi + "_white"] = white.astype("<f4")
        manifest["surfaces"][source][surf] = binary(source + "-" + surf, arrays)
        print("Surface:", source, surf, flush=True)

    manifest["maps"][source] = {}
    projections = ["mollweide", "equirectangular", "robinson", "orthographic",
                   "hcp_flat" if source == "hcp32" else "flat_patch"]
    for projection in projections:
        manifest["maps"][source][projection] = {}
        native = projection in ("flat_patch", "hcp_flat")
        projected = {}
        native_meshes = {}
        for hemi in HEMIS:
            if projection == "hcp_flat":
                coords, faces = hcp.load_surface("flat", hemi)
                native_meshes[hemi] = _compact_patch(coords, faces)
            elif projection == "flat_patch":
                import mne
                coords, faces, _ = mne.surface._read_patch(str(fsaverage_dir() / "surf" / (hemi + ".cortex.patch.flat")))
                native_meshes[hemi] = _compact_patch(coords, faces)
            else:
                coords, _ = hcp.load_surface("sphere", hemi) if source == "hcp32" else load_surface("sphere", hemi)
                projected[hemi] = project_hemisphere(projection, coords, hemi)
        for target in (["native"] if native else RESOLUTIONS[source]):
            uv, triangles, indices = {}, {}, {}
            for hemi in HEMIS:
                if native:
                    uv[hemi], triangles[hemi], indices[hemi] = native_meshes[hemi]
                else:
                    indices[hemi] = _decimate_indices(len(projected[hemi]), target)
                    uv[hemi] = projected[hemi][indices[hemi]]
                    triangles[hemi] = Delaunay(uv[hemi]).simplices
            layout = compute_flatmap_layout(uv)
            arrays = {}
            for hemi in HEMIS:
                off = layout[hemi]
                # Match both float32 rounding stages in build_lowres_flatmap.
                mapped = uv[hemi].astype(np.float32) * off[2] + np.array(off[:2], dtype=np.float32)
                arrays[hemi + "_uv"] = mapped.astype("<f4")
                arrays[hemi + "_faces"] = triangles[hemi].astype("<u4")
                arrays[hemi + "_indices"] = indices[hemi].astype("<u4")
            name = f"{source}-{projection}-{target}"
            manifest["maps"][source][projection][str(target)] = {"asset": binary(name, arrays), "layout": layout}
            print("Map:", name, flush=True)

(OUT / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
print("Export finished:", len(manifest["atlases"]), "atlases;", sum(p.stat().st_size for p in OUT.iterdir()), "bytes", flush=True)

from export_design_atlases import export
export()
