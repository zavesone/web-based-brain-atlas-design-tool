from __future__ import annotations

from typing import Dict, List, Tuple

import mne
import numpy as np
from scipy.spatial import Delaunay

from .parcellations import build_vertex_label_map, load_parcellation
from .projections import project_hemisphere
from .surfaces import load_surface


def _decimate_indices(n: int, target: int) -> np.ndarray:
    """Evenly spaced indices into [0, n) of approximately `target` length."""
    if target >= n:
        return np.arange(n, dtype=np.int64)
    step = n / target
    idx = np.unique(np.floor(np.arange(target) * step).astype(np.int64))
    return idx


def _compact_patch(rrs: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Keep the native cut mesh and the source IDs used for parcellation labels.

    MNE returns coordinates for the entire sphere, with zeros outside the patch.
    Source vertex numbers cannot be divided by a sampling stride: their ordering
    is unrelated to distance in the flattened surface.
    """
    source_ids, inverse = np.unique(faces, return_inverse=True)
    uv = (rrs[source_ids, :2] / 100.0).astype(np.float64)
    return uv, inverse.reshape(-1, 3).astype(np.int64), source_ids


def build_lowres_flatmap(
    parc_id: str,
    projection: str,
    target_vertices_per_hemi: int = 8000,
    overlay: str = "regions",
) -> dict:
    """Build an adjustable-detail 2D flat-map suitable for browser rendering.

    For each hemisphere:
      1. project all sphere vertices to 2D with the chosen projection.
      2. subsample `target_vertices_per_hemi` vertices (even stride).
      3. 2D Delaunay-triangulate the subsampled projected points.
      4. assign each subsampled vertex the region id of its source vertex
         (from the full-res parcellation label map).
      5. fill region ids for triangles by majority vote (robust to seams).
    Anatomical flat patches instead retain their native triangles and source
    vertex labels at every setting, preserving cuts and the outer contour.
    Returns a JSON-serialisable dict.
    """
    from . import hcp
    hcp.validate_mode(parc_id, projection, overlay)
    from . import design_atlases as design
    if design.is_native(parc_id):
        return design.flatmap_response(parc_id, projection)
    density = hcp.density_for(parc_id)
    pd = load_parcellation(parc_id)
    # Map (hemi, region_id) -> contiguous local index for the off-screen id buffer.
    local_id_maps: Dict[str, Dict[int, int]] = {}
    for r in pd.regions:
        m = local_id_maps.setdefault(r.hemisphere, {})
        if r.region_id not in m:
            m[r.region_id] = len(m)

    layout_inputs: Dict[str, np.ndarray] = {}
    out_hemis: Dict[str, dict] = {}
    for hemi in ("lh", "rh"):
        if projection == "hcp_flat":
            coords, patch_faces = hcp.load_surface("flat", hemi, density)
            uv_sub, faces, sub_idx = _compact_patch(coords, patch_faces)
        elif projection == "flat_patch":
            from .config import fsaverage_dir
            patch_path = str(fsaverage_dir() / "surf" / f"{hemi}.cortex.patch.flat")
            rrs, patch_faces, _ = mne.surface._read_patch(patch_path)
            # Anatomical cuts must retain their original connectivity, including
            # holes and the outer contour. Always use native detail for this mode.
            uv_sub, faces, sub_idx = _compact_patch(rrs, patch_faces)
        else:
            sphere_verts, _ = (hcp.load_surface("sphere", hemi, density) if parc_id in hcp.ATLAS_IDS
                               else load_surface("sphere", hemi))
            uv_full = project_hemisphere(projection, sphere_verts, hemi)
            sub_idx = _decimate_indices(sphere_verts.shape[0], target_vertices_per_hemi)
            uv_sub = uv_full[sub_idx]
            tri = Delaunay(uv_sub)
            faces = tri.simplices  # (M,3) int

        # Region ids for subsampled vertices.
        label_map = build_vertex_label_map(parc_id, hemi)
        vert_region_ids = label_map[sub_idx]  # 0 = unassigned

        # Per-triangle region id: majority vote among the 3 vertex region ids,
        # ignoring zeros. Vectorized for speed (the Python loop was the bottleneck
        # at high vertex counts). Strategy: sort the 3 ids per triangle so equal
        # ids become adjacent, then pick the id with the highest count (ties ->
        # first sorted value, deterministic).
        tri_ids = vert_region_ids[faces]  # (M,3)
        tri_ids_sorted = np.sort(tri_ids, axis=1)
        a, b_, c_ = tri_ids_sorted[:, 0], tri_ids_sorted[:, 1], tri_ids_sorted[:, 2]
        # Count occurrences of each sorted value per triangle.
        cnt_a = 1 + (b_ == a).astype(np.int64) + (c_ == a).astype(np.int64)
        cnt_b = 1 + (c_ == b_).astype(np.int64)
        # a is smallest; if cnt_a >= cnt_b and a != 0, a wins (it has >= b's count).
        # Otherwise b wins if cnt_b > cnt_a or a == 0; if both 0, leave 0.
        tri_region = np.where(
            (cnt_a >= cnt_b) & (a != 0),
            a,
            np.where((cnt_b > 0) & (b_ != 0), b_, 0),
        )
        # Edge case: a == 0, b == 0, c != 0 -> use c (single non-zero id).
        single_nz = (a == 0) & (b_ == 0) & (c_ != 0)
        tri_region = np.where(single_nz, c_, tri_region)

        # Local ids (0-based within hemisphere) for the picking buffer.
        lm = local_id_maps.get(hemi, {})
        # local id 0 reserved for background/unassigned; offset real ids by 1.
        vert_local = np.zeros(sub_idx.shape[0], dtype=np.int32)
        tri_local = np.zeros(faces.shape[0], dtype=np.int32)
        for rid, lid in lm.items():
            vert_local[vert_region_ids == rid] = lid + 1
            tri_local[tri_region == rid] = lid + 1

        layout_inputs[hemi] = uv_sub
        out_hemis[hemi] = {
            "hemisphere": hemi,
            "uv": uv_sub.astype(np.float32).tolist(),
            "faces": faces.astype(np.int32).tolist(),
            "vertex_region_ids": vert_region_ids.astype(np.int32).tolist(),
            "face_region_ids": tri_region.astype(np.int32).tolist(),
            "vertex_local_ids": vert_local.tolist(),
            "face_local_ids": tri_local.tolist(),
        }
        if overlay == "myelin":
            colors, values, _ = hcp.myelin_colors(hemi, sub_idx, density)
            out_hemis[hemi]["colors"] = colors.tolist()
            out_hemis[hemi]["scalar_values"] = values

    # Compute layout (same logic as projections.compute_flatmap_layout) using
    # the subsampled uvs, then bake the offset into uv so the frontend can use
    # raw uv directly.
    from .projections import compute_flatmap_layout

    layout = compute_flatmap_layout(layout_inputs)
    for hemi in ("lh", "rh"):
        off = layout[hemi]
        uv = np.array(out_hemis[hemi]["uv"], dtype=np.float32) * off[2] + np.array(
            [off[0], off[1]], dtype=np.float32
        )
        out_hemis[hemi]["uv"] = uv.tolist()

    # Region id -> (local_id, hemisphere) lookup for the frontend.
    regions = []
    for r in pd.regions:
        lid = local_id_maps.get(r.hemisphere, {}).get(r.region_id, -1)
        regions.append(
            {
                "region_id": r.region_id,
                "local_id": lid,
                "name": r.name,
                "hemisphere": r.hemisphere,
                "rgba": r.rgba,
                "vertex_count": len(r.vertex_indices),
            }
        )

    return {
        "overlay": overlay,
        "scalar": hcp.load_myelin(density)[1] if overlay == "myelin" else None,
        "parc_id": parc_id,
        "projection": projection,
        "n_vertices_per_hemi": max(len(h["uv"]) for h in out_hemis.values()),
        "hemispheres": out_hemis,
        "layout": layout,
        "regions": regions,
    }
