from __future__ import annotations

from dataclasses import asdict
from functools import lru_cache
from typing import Dict, List, Tuple

import numpy as np

from .cache import disk_cache
from .lowres import build_lowres_flatmap
from .parcellations import load_parcellation
from .projections import (
    FlatMap,
    HemisphereFlatMap,
    compute_flatmap_layout,
    project_hemisphere,
)
from .surfaces import load_surface


def _build_flatmap(parc_id: str, projection: str) -> FlatMap:
    uvs: Dict[str, np.ndarray] = {}
    faces_by_hemi: Dict[str, np.ndarray] = {}
    for hemi in ("lh", "rh"):
        sphere_verts, sphere_faces = load_surface("sphere", hemi)
        uv = project_hemisphere(projection, sphere_verts, hemi)
        uvs[hemi] = uv
        faces_by_hemi[hemi] = sphere_faces

    layout = compute_flatmap_layout(uvs)
    hemis: Dict[str, HemisphereFlatMap] = {}
    for hemi, uv in uvs.items():
        off = layout[hemi]
        mapped = uv * off[2] + np.array([off[0], off[1]])
        hemis[hemi] = HemisphereFlatMap(
            hemisphere=hemi,
            uv=mapped.astype(np.float32).tolist(),
            faces=faces_by_hemi[hemi].tolist(),
        )
    return FlatMap(projection=projection, hemispheres=hemis, layout=layout)


@lru_cache(maxsize=40)
def get_flatmap(parc_id: str, projection: str) -> FlatMap:
    load_parcellation(parc_id)
    return _build_flatmap(parc_id, projection)


def flatmap_to_dict(fm: FlatMap) -> dict:
    return {
        "projection": fm.projection,
        "hemispheres": {
            h: {
                "hemisphere": fm.hemispheres[h].hemisphere,
                "uv": fm.hemispheres[h].uv,
                "faces": fm.hemispheres[h].faces,
            }
            for h in fm.hemispheres
        },
        "layout": fm.layout,
    }


@disk_cache("flatmap_v4")
@lru_cache(maxsize=40)
def _get_cortical_flatmap(parc_id: str, projection: str, target: int, overlay: str = "regions") -> dict:
    """Compute and persistently disk-cache a browser-friendly low-resolution flat-map."""
    load_parcellation(parc_id)  # validate -> 404
    return build_lowres_flatmap(parc_id, projection, target_vertices_per_hemi=target, overlay=overlay)


@disk_cache("design_flatmap_v2")
def _get_design_flatmap(parc_id: str, projection: str, overlay: str) -> dict:
    return build_lowres_flatmap(parc_id, projection, overlay=overlay)


def get_lowres_flatmap(parc_id: str, projection: str, target: int, overlay: str = "regions") -> dict:
    from .design_atlases import is_native
    if is_native(parc_id):
        return _get_design_flatmap(parc_id, projection, overlay)
    return _get_cortical_flatmap(parc_id, projection, target, overlay)
