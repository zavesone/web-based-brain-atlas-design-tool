from __future__ import annotations

from typing import List
from dataclasses import asdict

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse

from .config import ensure_fsaverage
from .flatmaps import flatmap_to_dict, get_flatmap, get_lowres_flatmap
from .parcellations import PARCELLATIONS, load_parcellation, build_vertex_label_map
from .projections import PROJECTIONS, PROJECTION_IDS
from .surfaces import SURFACE_NAMES, load_surface, decimate_surface, load_white_vertices
from . import hcp
from . import design_atlases as design

app = FastAPI(title="Web Based Brain Atlas Design Tool API", version="0.1.0")

app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=1)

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


@app.get("/")
@app.head("/")
def root_health():
    return {"status": "ok"}


@app.api_route("/api/parcellations", methods=["GET", "HEAD"])
def list_parcellations() -> List[dict]:
    return [
        asdict(p)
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
    if hemi not in ("lh", "rh", "whole"):
        raise HTTPException(status_code=400, detail="hemi must be 'lh', 'rh' or 'whole'")
    try:
        labels = build_vertex_label_map(parc_id, hemi)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown parcellation '{parc_id}'")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {"parc_id": parc_id, "hemisphere": hemi, "labels": labels.tolist()}


from .cache import disk_cache


@disk_cache("surface_v6")
def _compute_cortical_surface(surf: str, parc_id: str, hemi: str, target_faces: int, overlay: str = "regions") -> dict:
    pd = load_parcellation(parc_id)
    region_colors = {r.region_id: r.rgba for r in pd.regions}
    hemis = ["lh", "rh"] if hemi == "both" else [hemi]
    out: dict = {"surface": surf, "parc_id": parc_id, "overlay": overlay, "hemispheres": {}}
    for h in hemis:
        if parc_id in hcp.ATLAS_IDS:
            coords, faces = hcp.load_surface(surf, h, hcp.density_for(parc_id))
            old_index = np.arange(len(coords))
        else:
            coords, faces, old_index = decimate_surface(surf, h, target_faces)
        label_map = build_vertex_label_map(parc_id, h)
        n = coords.shape[0]
        colors = np.zeros((n, 4), dtype=np.float32)
        colors[:] = [0.6, 0.6, 0.6, 1.0]
        old_region = label_map[old_index]
        for rid, rgba in region_colors.items():
            mask = old_region == rid
            if mask.any():
                colors[mask] = rgba
        scalar_values = None
        if overlay == "myelin":
            colors, scalar_values, metadata = hcp.myelin_colors(h, old_index, hcp.density_for(parc_id))
            out["scalar"] = metadata
        out["hemispheres"][h] = {
            "hemisphere": h,
            "vertices": coords.tolist(),
            "faces": faces.tolist(),
            "colors": colors.tolist(),
            "vertex_region_ids": old_region.astype(np.int32).tolist(),
            "continuous_colors": overlay == "myelin",
            "scalar_values": scalar_values,
        }
        # A cortical ribbon needs both anatomical boundaries. Simplified or
        # inflated meshes do not have a matching anatomical inner boundary.
        if surf == "pial" and target_faces == 0:
            white = hcp.load_surface("white", h)[0] if parc_id == hcp.ATLAS_ID else load_white_vertices(h)
            if len(white) != len(coords):
                raise ValueError("Pial and white surface vertex counts differ")
            out["hemispheres"][h]["white_vertices"] = white.tolist()
    return out


@disk_cache("design_surface_v2")
def _compute_design_surface(parc_id: str, surf: str) -> dict:
    return design.surface_response(parc_id, surf)


def _compute_surface_lowres(surf: str, parc_id: str, hemi: str, target_faces: int, overlay: str = "regions") -> dict:
    if design.is_native(parc_id):
        hcp.validate_mode(parc_id, overlay=overlay)
        if hemi not in ("both", "whole"):
            raise ValueError("This atlas uses whole geometry")
        return _compute_design_surface(parc_id, surf)
    return _compute_cortical_surface(surf, parc_id, hemi, target_faces, overlay)


@app.get("/api/surface_lowres/{surf}")
def get_surface_lowres(
    surf: str, parc_id: str, hemi: str = "both", target_faces: int = 0, overlay: str = "regions"
) -> dict:
    """Labelled surface for 3D; target_faces=0 preserves the original mesh."""
    if surf not in SURFACE_NAMES + ("midthickness",):
        raise HTTPException(status_code=404, detail=f"Unknown surface '{surf}'")
    if surf == "midthickness" and parc_id != "HCP164":
        raise HTTPException(status_code=400, detail="Midthickness is available for HCP164")
    try:
        _ = load_parcellation(parc_id)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown parcellation '{parc_id}'")
    target_faces = 0 if int(target_faces) <= 0 else max(5000, min(200000, int(target_faces)))
    if hemi != "both" and hemi not in ("lh", "rh", "whole"):
        raise HTTPException(status_code=400, detail="Invalid geometry group")

    try:
        hcp.validate_mode(parc_id, overlay=overlay)
        result = _compute_surface_lowres(surf, parc_id, hemi, target_faces, overlay)
        # Lists already contain JSON-safe primitives; bypass recursive model conversion
        # for the large native meshes.
        return JSONResponse(result) if parc_id in hcp.ATLAS_IDS or design.is_native(parc_id) else result
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/api/flatmap/{parc_id}")
def get_flatmap_endpoint(parc_id: str, projection: str = "mollweide", overlay: str = "regions") -> dict:
    if projection not in PROJECTION_IDS:
        raise HTTPException(
            status_code=404,
            detail=f"Unknown projection '{projection}'. Choose from {list(PROJECTION_IDS)}",
        )
    try:
        hcp.validate_mode(parc_id, projection, overlay)
        if design.is_native(parc_id):
            return JSONResponse(get_lowres_flatmap(parc_id, projection, 163842, overlay))
        if parc_id in hcp.ATLAS_IDS or overlay != "regions":
            target = 163842 if parc_id == "HCP164" else 32492
            return JSONResponse(get_lowres_flatmap(parc_id, projection, target, overlay))
        fm = get_flatmap(parc_id, projection)
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown parcellation '{parc_id}'")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return flatmap_to_dict(fm)


@app.get("/api/flatmap_lowres/{parc_id}")
def get_lowres_flatmap_endpoint(
    parc_id: str, projection: str = "mollweide", target: int = 8000, overlay: str = "regions"
) -> dict:
    """Browser-friendly low-resolution flat-map with per-vertex/per-face region ids.

    `target` is the approximate number of vertices per hemisphere after stride
    subsampling (clamped to [2000, 163842]). Anatomical flat patches retain their
    native mesh at every setting to preserve cuts and connectivity.
    """
    if projection not in PROJECTION_IDS:
        raise HTTPException(
            status_code=404,
            detail=f"Unknown projection '{projection}'. Choose from {list(PROJECTION_IDS)}",
        )
    target = max(2000, min(163842, int(target)))
    if parc_id == "HCP32":
        target = min(target, 32492)
    if projection == "flat_patch":
        target = 163842
    try:
        result = get_lowres_flatmap(parc_id, projection, target, overlay)
        return JSONResponse(result) if parc_id in hcp.ATLAS_IDS or design.is_native(parc_id) else result
    except KeyError:
        raise HTTPException(status_code=404, detail=f"Unknown parcellation '{parc_id}'")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
