from __future__ import annotations

from dataclasses import asdict
from functools import lru_cache
from typing import Dict, List, Tuple

import numpy as np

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
        # Sphere vertices carry the spherical coordinates; pial/inflated share the
        # same faces and vertex indices, so the same face array is reused.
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
    """Compute (and cache) the flat-map geometry for a parcellation + projection.

    The flat-map geometry (uv + faces) is independent of the parcellation, but we
    key by (parc_id, projection) so future per-parcellation clipping/seam choices
    can plug in without changing the API.
    """
    # Validate parcellation id early for a clean 404.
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


@lru_cache(maxsize=40)
def get_lowres_flatmap(parc_id: str, projection: str, target: int) -> dict:
    """Compute and cache a browser-friendly low-resolution flat-map."""
    load_parcellation(parc_id)  # validate -> 404
    return build_lowres_flatmap(parc_id, projection, target_vertices_per_hemi=target)