from __future__ import annotations

from functools import lru_cache
from typing import Tuple

import mne
import numpy as np

from .config import ensure_fsaverage, fsaverage_dir

SURFACE_NAMES = ("pial", "inflated", "sphere")


@lru_cache(maxsize=2)
def load_white_vertices(hemi: str) -> np.ndarray:
    """Inner cortical boundary, in the same vertex order as the pial surface."""
    if hemi not in ("lh", "rh"):
        raise ValueError("hemi must be 'lh' or 'rh'")
    ensure_fsaverage()
    coords, _ = mne.read_surface(_surface_path("white", hemi))
    return coords.astype(np.float32)


def _surface_path(surf: str, hemi: str) -> str:
    return str(fsaverage_dir() / "surf" / f"{hemi}.{surf}")


@lru_cache(maxsize=12)
def load_surface(surf: str, hemi: str) -> Tuple[np.ndarray, np.ndarray]:
    """Load a FreeSurfer surface mesh for fsaverage.

    Returns (vertices (N,3) float32, faces (M,3) int32).
    pial/inflated/sphere share the same vertex set for fsaverage, so parcellation
    vertex indices are valid against any of them.
    """
    if surf not in SURFACE_NAMES:
        raise ValueError(f"Unknown surface '{surf}'. Choose from {SURFACE_NAMES}")
    if hemi not in ("lh", "rh"):
        raise ValueError(f"Unknown hemisphere '{hemi}'. Choose from lh, rh")
    ensure_fsaverage()
    coords, faces = mne.read_surface(_surface_path(surf, hemi))
    coords = coords.astype(np.float32)
    faces = _valid_cluster_faces(coords, faces.astype(np.int32))
    return coords, faces


@lru_cache(maxsize=24)
def decimate_surface(
    surf: str, hemi: str, target_faces: int = 0
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Return the original surface (target_faces=0), or simplify it with VTK.

    If VTK is unavailable, preserve the original anatomy. Spatial grid clustering
    can merge opposite banks of a sulcus and must not be an automatic fallback.

    Returns (new_coords (N',3) float32, new_faces (M',3) int32, old_index (N',) int32)
    where old_index[i] is an original vertex index whose region id colors new vertex i.
    """
    coords, faces = load_surface(surf, hemi)
    if int(target_faces) <= 0:
        return coords, faces, np.arange(coords.shape[0], dtype=np.int32)
    target_faces = max(2000, int(target_faces))
    if faces.shape[0] <= target_faces:
        old_index = np.arange(coords.shape[0], dtype=np.int32)
        return coords, faces, old_index

    # --- Try VTK quadric decimation via MNE (best quality) ---
    try:
        import mne as _mne
        new_coords_q, new_faces_q = _mne.decimate_surface(
            coords.astype(np.float64), faces.astype(np.int64),
            n_triangles=target_faces, method="quadric", verbose=False,
        )
        # Build new->old vertex map via nearest-neighbor on positions (quadric moves vertices).
        from scipy.spatial import cKDTree
        tree = cKDTree(coords.astype(np.float64))
        _, old_index = tree.query(new_coords_q)
        return (new_coords_q.astype(np.float32),
                new_faces_q.astype(np.int32),
                old_index.astype(np.int32))
    except Exception:
        return coords, faces, np.arange(coords.shape[0], dtype=np.int32)


def _grid_cluster_decimate(
    coords: np.ndarray, faces: np.ndarray, target_faces: int
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Dependency-free decimation via uniform-grid vertex clustering.

    Collapses all vertices in each grid cell to one representative original
    vertex, then remaps faces and drops degenerate and duplicate ones.
    This does not preserve cortical topology and is not used as the fallback.
    old_index[i] = the original vertex chosen for cell i.

    The cell size is chosen by binary search so that the number of SURVIVING
    (non-degenerate) faces hits `target_faces` — not just the cell count, since
    on a folded cortex most faces collapse to degenerate at coarse grids.
    """
    coords = coords.astype(np.float64)
    mins = coords.min(axis=0)
    maxs = coords.max(axis=0)
    extent = (maxs - mins).max()
    if extent <= 0:
        extent = 1.0

    def surviving_faces(cell: float) -> Tuple[int, np.ndarray]:
        """Return (n_surviving, inv) for a given cell size."""
        keys = np.floor((coords - mins) / cell).astype(np.int64)
        dims = np.maximum(1, np.ceil((maxs - mins) / cell).astype(np.int64))
        d0 = int(dims[0]) + 1
        d1 = int(dims[1]) + 1
        flat = keys[:, 0] + keys[:, 1] * d0 + keys[:, 2] * d0 * d1
        _, inv = np.unique(flat, return_inverse=True)
        f_cells = inv[faces]
        valid_faces = _valid_cluster_faces(None, f_cells)
        return len(valid_faces), inv

    # Binary search cell size to hit target surviving faces.
    # Smaller cell -> more cells -> fewer degenerate -> more surviving faces.
    target = max(2000, int(target_faces))
    lo, hi = 0.02, extent  # lo = very fine grid, hi = one big cell
    best_inv = None
    for _ in range(28):
        mid = (lo + hi) * 0.5
        n_surv, inv = surviving_faces(mid)
        if n_surv >= target:
            lo = mid  # could go coarser; remember this inv as a candidate
            best_inv = inv
        else:
            hi = mid  # too coarse, go finer
    # If we never hit the target (even the finest grid in range is too coarse),
    # use the finest grid tried.
    if best_inv is None:
        n_surv, best_inv = surviving_faces(lo)

    inv = best_inv
    uniq = np.unique(inv)
    # Re-index inv to a compact 0..K-1 range.
    compact = np.empty(inv.max() + 1, dtype=np.int64)
    compact[uniq] = np.arange(uniq.size, dtype=np.int64)
    inv = compact[inv]

    # Representative original vertex per cell: closest to the cell's vertex centroid.
    sums = np.zeros((uniq.size, 3), dtype=np.float64)
    counts = np.zeros(uniq.size, dtype=np.int64)
    np.add.at(sums, inv, coords)
    np.add.at(counts, inv, 1)
    centroids = sums / np.maximum(counts[:, None], 1)
    dist = np.sum((coords - centroids[inv]) ** 2, axis=1)

    # Vectorized per-group argmin of dist over groups defined by inv.
    order = np.argsort(inv, kind="stable")
    sorted_inv = inv[order]
    sorted_dist = dist[order]
    starts = np.concatenate([[0], np.flatnonzero(np.diff(sorted_inv)) + 1])
    rep = np.empty(uniq.size, dtype=np.int64)
    for gi in range(starts.size):
        s = starts[gi]
        e = starts[gi + 1] if gi + 1 < starts.size else sorted_dist.size
        rep[gi] = int(order[s + int(np.argmin(sorted_dist[s:e]))])

    # Remap faces to compact cell indices; drop degenerate faces.
    f_cells = inv[faces]
    old_index = rep.astype(np.int32)
    new_coords = coords[old_index].astype(np.float32)
    new_faces = _valid_cluster_faces(new_coords, f_cells)
    return new_coords, new_faces.astype(np.int32), old_index


def _valid_cluster_faces(coords: np.ndarray | None, faces: np.ndarray) -> np.ndarray:
    """Remove repeated indices, duplicate triangles and zero-area triangles."""
    distinct = ((faces[:, 0] != faces[:, 1]) &
                (faces[:, 1] != faces[:, 2]) &
                (faces[:, 0] != faces[:, 2]))
    faces = faces[distinct]
    _, unique = np.unique(np.sort(faces, axis=1), axis=0, return_index=True)
    faces = faces[np.sort(unique)]
    if coords is None:
        return faces
    triangles = coords[faces]
    area = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
    return faces[np.einsum("ij,ij->i", area, area) > 0]
