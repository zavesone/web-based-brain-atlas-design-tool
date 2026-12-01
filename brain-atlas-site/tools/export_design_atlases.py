"""Add Schaefer, SUIT and HCP1065 to the static site's existing assets.

Run after fetch_design_atlases.py. Existing cortical/HCP assets are preserved.
"""
from pathlib import Path
from dataclasses import asdict
import gzip
import json
import struct
import sys

import numpy as np

SITE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SITE.parent / "backend"))
from app import design_atlases as design
from app.parcellations import PARC_BY_ID, load_parcellation, build_vertex_label_map
from app.projections import PROJECTIONS

OUT = SITE / "public" / "data"


def binary(name, arrays):
    descriptors, chunks, offset = {}, [], 0
    for key, values in arrays.items():
        values = np.ascontiguousarray(values)
        padding = (-offset) % 8
        chunks.append(b"\0" * padding)
        offset += padding
        descriptors[key] = {"offset": offset, "shape": list(values.shape), "dtype": values.dtype.str}
        raw = values.tobytes()
        chunks.append(raw)
        offset += len(raw)
    header = json.dumps(descriptors, separators=(",", ":")).encode()
    padding = (-(4 + len(header))) % 8
    with gzip.open(OUT / (name + ".bin"), "wb", compresslevel=6) as stream:
        stream.write(struct.pack("<I", len(header)) + header + b"\0" * padding)
        for chunk in chunks:
            stream.write(chunk)
    return "/data/" + name + ".bin"


def export():
    manifest_path = OUT / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    for source in ("suit", "tracts"):
        manifest["surfaces"][source] = {}
        manifest["maps"][source] = {}
    for record in design.catalog():
        atlas = record["id"]
        pd = load_parcellation(atlas)
        counts, regions = {}, []
        for r in pd.regions:
            local = counts.get(r.hemisphere, 0)
            counts[r.hemisphere] = local + 1
            regions.append(dict(region_id=r.region_id, local_id=local, name=r.name,
                hemisphere=r.hemisphere, rgba=r.rgba, vertex_count=len(r.vertex_indices)))
        source = "tracts" if atlas == "HCP1065" else "suit" if atlas.startswith("SUIT_") else "fsaverage"
        labels = {h: build_vertex_label_map(atlas, h).astype("<u4") for h in pd.hemispheres}
        manifest["atlases"][atlas] = dict(source=source, regions=regions, labels=binary("labels-" + atlas, labels))
        if source != "fsaverage" and not manifest["surfaces"][source]:
            v, f = design.tract_mesh()[:2] if source == "tracts" else design.suit_surface("pial")
            manifest["surfaces"][source]["pial"] = binary(source + "-pial", {"whole_vertices": v.astype("<f4"), "whole_faces": f.astype("<u4")})
            manifest["resolutions"][source] = [len(v)]
            for projection in record["projections"]:
                response = design.flatmap_response(atlas, projection)
                mesh = response["hemispheres"]["whole"]
                definition = dict(asset=binary(source + "-" + projection, {
                    "whole_uv": np.asarray(mesh["uv"], dtype="<f4"),
                    "whole_faces": np.asarray(mesh["faces"], dtype="<u4"),
                    "whole_indices": np.arange(len(mesh["uv"]), dtype="<u4")}), layout=response["layout"])
                if source == "tracts":
                    definition["labels"] = binary(source + "-" + projection + "-labels", {"whole": np.asarray(mesh["vertex_region_ids"], dtype="<u4")})
                manifest["maps"][source][projection] = {"native": definition}
        manifest["parcellations"] = [p for p in manifest["parcellations"] if p["id"] != atlas]
        manifest["parcellations"].append(asdict(PARC_BY_ID[atlas]))
        print("Exported", atlas, len(regions), flush=True)
    projection_ids = {p["id"] for p in manifest["projections"]}
    manifest["projections"].extend(asdict(p) for p in PROJECTIONS if p.id not in projection_ids)
    temporary = manifest_path.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    temporary.replace(manifest_path)


if __name__ == "__main__":
    export()
