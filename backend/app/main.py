from __future__ import annotations

from typing import List

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from .config import ensure_fsaverage
from .flatmaps import flatmap_to_dict, get_flatmap, get_lowres_flatmap
from .parcellations import PARCELLATIONS, load_parcellation, build_vertex_label_map
from .projections import PROJECTIONS, PROJECTION_IDS
from .surfaces import SURFACE_NAMES, load_surface, decimate_surface

app = FastAPI(title="Brain Atlas Unwrap API", version="0.1.0")

app.add_middleware(GZipMiddleware, minimum_size=1024)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def _startup() -> None:
    # Pre-fetch fsaverage so the first request isn't slow. Safe to call repeatedly.
    ensure_fsaverage()


@app.get("/api/parcellations")
def list_parcellations() -> List[dict]:
    return [
        {"id": p.id, "label": p.label, "description": p.description}
        for p in PARCELLATIONS
    ]


@app.get("/api/parcellation/{parc_id}")
def get_parcellation(parc_id: str) -> dict:
    try:
        pd = load_parcellation(parc_id)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown parcellation '{parc_id}'")
    return {
        "id": pd.id,
        "label": pd.label,
        "parc": pd.parc,
        "n_regions": pd.n_regions,
        "hemispheres": pd.hemispheres,
        "regions": [
            {
                "region_id": r.region_id,
                "name": r.name,
                "hemisphere": r.hemisphere,
                "rgba": r.rgba,
                "vertex_indices": r.vertex_indices,
            }
            for r in pd.regions
        ],
    }


@app.get("/api/projections")
def list_projections() -> List[dict]:
    return [
        {"id": p.id, "label": p.label, "description": p.description}
        for p in PROJECTIONS
    ]


@app.get("/api/surface/{surf}")
def get_surface(surf: str, hemi: str = "both") -> dict:
    if surf not in SURFACE_NAMES:
        raise HTTPException(
            status_code=404, detail=f"Unknown surface '{surf}'. Choose from {SURFACE_NAMES}"
        )
    hemis = ["lh", "rh"] if hemi == "both" else [hemi]
    out: dict = {"surface": surf, "hemispheres": {}}
    for h in hemis:
        try:
            coords, faces = load_surface(surf, h)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
        out["hemispheres"][h] = {
            "hemisphere": h,
            "vertices": coords.tolist(),
            "faces": faces.tolist(),
        }
    return out


@app.get("/api/vertexlabels/{parc_id}/{hemi}")
def get_vertex_labels(parc_id: str, hemi: str) -> dict:
    """Return per-vertex region ids for building a color buffer on the frontend."""
    if hemi not in ("lh", "rh"):
        raise HTTPException(status_code=400, detail="hemi must be 'lh' or 'rh'")
    try:
        labels = build_vertex_label_map(parc_id, hemi)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown parcellation '{parc_id}'")
    return {"parc_id": parc_id, "hemisphere": hemi, "labels": labels.tolist()}


@app.get("/api/surface_lowres/{surf}")
def get_surface_lowres(
    surf: str, parc_id: str, hemi: str = "both", target_faces: int = 60000
) -> dict:
    """Low-resolution decimated surface with per-vertex region colors for 3D.

    Returns per hemisphere: vertices, faces, and rgba colors (one per vertex)
    derived from the parcellation. Unassigned vertices get a neutral gray.
    """
    if surf not in SURFACE_NAMES:
        raise HTTPException(status_code=404, detail=f"Unknown surface '{surf}'")
    try:
        _ = load_parcellation(parc_id)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown parcellation '{parc_id}'")
    target_faces = max(5000, min(200000, int(target_faces)))
    hemis = ["lh", "rh"] if hemi == "both" else [hemi]
    if hemi != "both" and hemi not in ("lh", "rh"):
        raise HTTPException(status_code=400, detail="hemi must be 'lh','rh', or 'both'")

    pd = load_parcellation(parc_id)
    region_colors = {r.region_id: r.rgba for r in pd.regions}

    out: dict = {"surface": surf, "parc_id": parc_id, "hemispheres": {}}
    for h in hemis:
        coords, faces, old_index = decimate_surface(surf, h, target_faces)
        label_map = build_vertex_label_map(parc_id, h)
        # Map old vertex region id -> color for the new (decimated) vertex set.
        n = coords.shape[0]
        colors = np.zeros((n, 4), dtype=np.float32)
        colors[:] = [0.6, 0.6, 0.6, 1.0]  # unassigned gray
        old_region = label_map[old_index]
        for rid, rgba in region_colors.items():
            mask = old_region == rid
            if mask.any():
                colors[mask] = rgba
        out["hemispheres"][h] = {
            "hemisphere": h,
            "vertices": coords.tolist(),
            "faces": faces.tolist(),
            "colors": colors.tolist(),
            # region id per (decimated) vertex, for raycast region lookup
            "vertex_region_ids": old_region.astype(np.int32).tolist(),
        }
    return out


@app.get("/api/flatmap/{parc_id}")
def get_flatmap_endpoint(parc_id: str, projection: str = "mollweide") -> dict:
    if projection not in PROJECTION_IDS:
        raise HTTPException(
            status_code=404,
            detail=f"Unknown projection '{projection}'. Choose from {list(PROJECTION_IDS)}",
        )
    try:
        fm = get_flatmap(parc_id, projection)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown parcellation '{parc_id}'")
    return flatmap_to_dict(fm)


@app.get("/api/flatmap_lowres/{parc_id}")
def get_lowres_flatmap_endpoint(
    parc_id: str, projection: str = "mollweide", target: int = 8000
) -> dict:
    """Browser-friendly low-resolution flat-map with per-vertex/per-face region ids.

    `target` is the approximate number of vertices per hemisphere after stride
    subsampling (clamped to [2000, 20000]).
    """
    if projection not in PROJECTION_IDS:
        raise HTTPException(
            status_code=404,
            detail=f"Unknown projection '{projection}'. Choose from {list(PROJECTION_IDS)}",
        )
    target = max(2000, min(163842, int(target)))
    try:
        return get_lowres_flatmap(parc_id, projection, target)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown parcellation '{parc_id}'")