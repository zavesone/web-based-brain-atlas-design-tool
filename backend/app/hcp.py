"""Native fs_LR reference meshes, Glasser labels, and measured HCP myelin."""
from functools import lru_cache
from pathlib import Path
from threading import Lock
import nibabel as nib
import numpy as np

DATA = Path(__file__).resolve().parents[1] / "data" / "hcp32"
ATLAS_ID = "HCP32"
ATLAS_IDS = ("HCP32", "HCP164")

def density_for(parc_id: str) -> int:
    return 164 if parc_id == "HCP164" else 32
# Positive half of Workbench's videen_style palette (sRGB).
PALETTE = np.array([
    [0, 0, 0], [102, 0, 51], [51, 51, 76], [76, 76, 127],
    [127, 127, 204], [0, 255, 0], [16, 176, 16], [255, 255, 0],
    [255, 153, 0], [255, 105, 0], [255, 0, 0],
], dtype=np.float64) / 255
_myelin_lock = Lock()

def data_path(name: str, density: int = 32) -> Path:
    path = (DATA if density == 32 else DATA.parent / "hcp164") / name
    if not path.is_file():
        script = "fetch_hcp.py" if density == 32 else "fetch_hcp164.py"
        raise ValueError(f"HCP reference data missing. Run: python backend/tools/{script}")
    return path

def hemisphere(hemi: str) -> str:
    if hemi not in ("lh", "rh"):
        raise ValueError("hemi must be 'lh' or 'rh'")
    return "L" if hemi == "lh" else "R"

@lru_cache(maxsize=20)
def load_surface(surf: str, hemi: str, density: int = 32):
    h = hemisphere(hemi)
    if density == 164:
        names = {"flat": f"colin.cerebral.{h}.flat.164k_fs_LR.surf.gii",
                 "sphere": f"fsaverage.{h}_LR.spherical_std.164k_fs_LR.surf.gii",
                 "inflated": f"S1200.{h}.inflated_MSMAll.164k_fs_LR.surf.gii",
                 "midthickness": f"S1200.{h}.midthickness_MSMAll.164k_fs_LR.surf.gii"}
        if surf not in names:
            raise ValueError("HCP164 has native inflated and midthickness surfaces; choose one of these")
        name = names[surf]
    else:
        if surf not in ("flat", "pial", "white", "inflated", "sphere"):
            raise ValueError(f"Unknown HCP surface: {surf}")
        name = f"fs_LR.32k.{h}.{surf}.surf.gii"
    image = nib.load(data_path(name, density))
    coords, faces = image.agg_data()
    return np.asarray(coords, dtype=np.float32), np.asarray(faces, dtype=np.int32)

@lru_cache(maxsize=4)
def load_labels(hemi: str, density: int = 32):
    if density == 164:
        from scipy.spatial import cKDTree
        source_ids, source_entries = load_labels(hemi)
        source_sphere = load_surface("sphere", hemi)[0].astype(np.float64)
        target_sphere = load_surface("sphere", hemi, 164)[0].astype(np.float64)
        source_sphere /= np.linalg.norm(source_sphere, axis=1, keepdims=True)
        target_sphere /= np.linalg.norm(target_sphere, axis=1, keepdims=True)
        _, nearest = cKDTree(source_sphere).query(target_sphere)
        ids = source_ids[nearest].copy()
        # Never assign parcels to the CIFTI-excluded medial wall.
        ids[~np.isfinite(load_myelin(164)[0][hemi])] = 0
        entries = [(rid, name, rgba, np.flatnonzero(ids == rid).tolist())
                   for rid, name, rgba, _ in source_entries]
        return ids, entries
    image = nib.load(data_path(f"Glasser_2016.32k.{hemisphere(hemi)}.label.gii"))
    labels = np.asarray(image.agg_data(), dtype=np.int32)
    prefix = 100000 if hemi == "lh" else 200000
    ids = np.where(labels > 0, labels + prefix, 0)
    entries = [(prefix + label.key, label.label, list(label.rgba),
                np.flatnonzero(labels == label.key).tolist())
               for label in image.labeltable.labels if label.key > 0]
    return ids, entries

@lru_cache(maxsize=2)
def load_myelin(density: int = 32):
    """Expand CIFTI brain-model vertex IDs; excluded medial wall stays NaN."""
    filename = ("fs_LR.32k.LR.MyelinMap_BC.dscalar.nii" if density == 32
                else "S1200.MyelinMap_BC_MSMAll.164k_fs_LR.dscalar.nii")
    image = nib.load(data_path(filename, density))
    axis = image.header.get_axis(1)
    scalar = np.asarray(image.dataobj, dtype=np.float64)[0]
    result = {}
    for structure, selection, model in axis.iter_structures():
        if structure not in ("CIFTI_STRUCTURE_CORTEX_LEFT", "CIFTI_STRUCTURE_CORTEX_RIGHT"):
            continue
        hemi = "lh" if structure.endswith("LEFT") else "rh"
        n = model.nvertices[structure]
        values = np.full(n, np.nan)
        values[model.vertex] = scalar[selection]
        if n != len(load_surface("sphere", hemi, density)[0]):
            raise ValueError("HCP myelin brain model and mesh vertex counts differ")
        result[hemi] = values
    if set(result) != {"lh", "rh"}:
        raise ValueError("HCP myelin map must contain both cortical hemispheres")
    valid = np.concatenate([v[np.isfinite(v) & (v > 0)] for v in result.values()])
    lo, hi = np.percentile(valid, [4, 96])
    cohort = "HCP R440" if density == 32 else "HCP S1200"
    metadata = {
        "id": "myelin", "label": f"Relative myelin · {cohort}", "cohort": cohort,
        "density": density, "units": "T1w/T2w ratio",
        "range": [float(lo), float(hi)], "percentiles": [4, 96],
        "palette": "videen_style", "stops": PALETTE.tolist(),
        "source": "https://github.com/DiedrichsenLab/fs_LR_32" if density == 32 else "https://github.com/Washington-University/HCPpipelines/tree/master/global/templates/StructuralQC",
        "description": ("HCP Q1–Q6 R440 group mean, bias-corrected T1w/T2w." if density == 32 else "Native HCP S1200 MSMAll 164k myelin data. Glasser labels resampled from 32k; myelin and geometry are native 164k.") + " Relative myelin proxy, not a percentage or absolute concentration.",
    }
    return result, metadata

def myelin_colors(hemi: str, indices=None, density: int = 32):
    # First surface/map requests may arrive concurrently.
    with _myelin_lock:
        maps, metadata = load_myelin(density)
    values = maps[hemi] if indices is None else maps[hemi][indices]
    valid = np.isfinite(values) & (values > 0)
    lo, hi = metadata["range"]
    t = np.clip((np.where(valid, values, lo) - lo) / (hi - lo), 0, 1)
    stops = np.linspace(0, 1, len(PALETTE))
    rgb = np.column_stack([np.interp(t, stops, PALETTE[:, c]) for c in range(3)])
    rgb[~valid] = [0.23, 0.25, 0.27]
    rgba = np.column_stack([rgb, np.ones(len(rgb))]).astype(np.float32)
    json_values = [float(v) if ok else None for v, ok in zip(values, valid)]
    return rgba, json_values, metadata

def validate_mode(parc_id: str, projection: str | None = None, overlay: str = "regions"):
    from .design_atlases import is_native, SUIT_LABELS, TRACT_PROJECTIONS
    if is_native(parc_id):
        allowed = ["suit_flat"] if parc_id in SUIT_LABELS else TRACT_PROJECTIONS
        if overlay != "regions" or (projection is not None and projection not in allowed):
            raise ValueError(f"{parc_id} supports region colors and projections {allowed}")
        return
    if projection in ["suit_flat", *TRACT_PROJECTIONS]:
        raise ValueError("Choose SUIT or HCP1065 for this projection")
    if overlay not in ("regions", "myelin"):
        raise ValueError(f"Unknown map layer: {overlay}")
    if overlay == "myelin" and parc_id not in ATLAS_IDS:
        raise ValueError("Myelin requires a native HCP fs_LR atlas")
    if projection == "hcp_flat" and parc_id not in ATLAS_IDS:
        raise ValueError("HCP flat requires a native HCP fs_LR atlas")
    if projection == "flat_patch" and parc_id in ATLAS_IDS:
        raise ValueError("FreeSurfer flat patch uses fsaverage; choose HCP flat for HCP data")
