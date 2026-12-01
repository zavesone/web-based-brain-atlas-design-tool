from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from typing import Dict, List

import mne
import numpy as np

from .config import ensure_fsaverage, fsaverage_dir


@dataclass(frozen=True)
class ParcellationMeta:
    id: str
    label: str
    parc: str  # MNE annot parc name
    description: str
    kind: str = "cortex"
    family: str = "Cortical atlases"
    projections: list[str] | None = None
    source: str | None = None


PARCELLATIONS: List[ParcellationMeta] = [
    ParcellationMeta(
        id="HCP164", label="Glasser · HCP fs_LR 164k", parc="Glasser_2016_164k",
        description="Native 164k HCP S1200 myelin and surfaces, with Glasser labels resampled from 32k.",
    ),
    ParcellationMeta(
        id="HCP32",
        label="Glasser · HCP fs_LR 32k",
        parc="Glasser_2016",
        description="Native HCP atlas: 180 regions per hemisphere, BALSA-style flat surfaces and measured myelin map.",
    ),
    ParcellationMeta(
        id="aparc",
        label="Desikan-Killiany (aparc)",
        parc="aparc",
        description="Desikan-Killiany cortical atlas (~34 regions/hemisphere).",
    ),
    ParcellationMeta(
        id="aparc.a2009s",
        label="Destrieux (aparc.a2009s)",
        parc="aparc.a2009s",
        description="Destrieux sulcal atlas (~75 regions/hemisphere).",
    ),
    ParcellationMeta(
        id="HCPMMP1",
        label="Glasser HCP-MMP (HCPMMP1)",
        parc="HCPMMP1",
        description="Glasser HCP Multi-Modal Parcellation (~180 regions/hemisphere).",
    ),
    ParcellationMeta(
        id="Yeo7",
        label="Yeo 7 Networks",
        parc="Yeo2011_7Networks_N1000",
        description="Yeo 2011 7-network cortical parcellation (7 regions/hemisphere).",
    ),
    ParcellationMeta(
        id="Yeo17",
        label="Yeo 17 Networks",
        parc="Yeo2011_17Networks_N1000",
        description="Yeo 2011 17-network cortical parcellation (17 regions/hemisphere).",
    ),
    ParcellationMeta(
        id="aparc_sub",
        label="Desikan-Killiany-Tourville (aparc_sub)",
        parc="aparc_sub",
        description="Refined Desikan-Killiany with sub-parcellation (~220 regions/hemisphere).",
    ),
    ParcellationMeta(
        id="HCPMMP1_combined",
        label="Glasser HCP-MMP combined",
        parc="HCPMMP1_combined",
        description="Glasser HCP-MMP regions merged into larger zones (~23 regions/hemisphere).",
    ),
    ParcellationMeta(
        id="Brodmann",
        label="Brodmann areas (PALS-B12)",
        parc="PALS_B12_Brodmann",
        description="Classical Brodmann cytoarchitectonic areas on the PALS-B12 brain.",
    ),
    ParcellationMeta(
        id="Lobes",
        label="Cortical Lobes (PALS-B12)",
        parc="PALS_B12_Lobes",
        description="Major cortical lobes (frontal, parietal, temporal, occipital, limbic).",
    ),
    ParcellationMeta(
        id="OrbitoFrontal",
        label="Orbito-Frontal (PALS-B12)",
        parc="PALS_B12_OrbitoFrontal",
        description="Orbito-frontal cortex parcellation (PALS-B12).",
    ),
    ParcellationMeta(
        id="Visuotopic",
        label="Visuotopic areas (PALS-B12)",
        parc="PALS_B12_Visuotopic",
        description="Retinotopic visual areas (V1, V2, MT, etc.) on the PALS-B12 brain.",
    ),
    ParcellationMeta(
        id="oasis.chubs",
        label="OASIS CHUBS",
        parc="oasis.chubs",
        description="OASIS-derived cortical parcellation (~9 regions/hemisphere).",
    ),
]

from .design_atlases import catalog
PARCELLATIONS.extend(ParcellationMeta(**record) for record in catalog())
PARC_BY_ID: Dict[str, ParcellationMeta] = {p.id: p for p in PARCELLATIONS}


@dataclass
class Region:
    region_id: int
    name: str
    hemisphere: str  # "lh" or "rh"
    rgba: List[float]  # [r, g, b, a] in 0..1
    vertex_indices: List[int]


@dataclass
class ParcellationData:
    id: str
    label: str
    parc: str
    n_regions: int
    hemispheres: List[str]
    regions: List[Region]


@lru_cache(maxsize=20)
def load_parcellation(parc_id: str) -> ParcellationData:
    """Load a parcellation from fsaverage, returning per-region vertex indices + colors.

    Region ids are globally unique within the parcellation, encoded as
    hemisphere_prefix * 100000 + local_index, with hemisphere_prefix 1 for lh, 2 for rh.
    This keeps ids stable and JSON-safe.
    """
    if parc_id not in PARC_BY_ID:
        raise KeyError(f"Unknown parcellation: {parc_id}")
    meta = PARC_BY_ID[parc_id]
    from . import design_atlases as design
    if parc_id.startswith("Schaefer_") or design.is_native(parc_id):
        hemis = ["whole"] if design.is_native(parc_id) else ["lh", "rh"]
        regions = [r for hemi in hemis for r in design.labels(parc_id, hemi)[1]]
        return ParcellationData(meta.id, meta.label, meta.parc, len(regions), hemis, regions)
    if parc_id in ("HCP32", "HCP164"):
        from .hcp import load_labels, density_for
        regions = [Region(rid, name, hemi, rgba, vertices)
                   for hemi in ("lh", "rh")
                   for rid, name, rgba, vertices in load_labels(hemi, density_for(parc_id))[1]]
        return ParcellationData(meta.id, meta.label, meta.parc, len(regions), ["lh", "rh"], regions)
    ensure_fsaverage()
    subjects_dir = str(fsaverage_dir().parent)
    labels = mne.read_labels_from_annot(
        "fsaverage", parc=meta.parc, subjects_dir=subjects_dir
    )

    regions: List[Region] = []
    hemispheres_seen: List[str] = []
    # Preserve a stable ordering: lh first, then rh; within a hemisphere, MNE order.
    ordered = sorted(labels, key=lambda l: (0 if l.hemi == "lh" else 1, len(regions)))
    hemi_counters: Dict[str, int] = {}
    for lab in ordered:
        hemi = lab.hemi
        if hemi not in hemi_counters:
            hemi_counters[hemi] = 0
            hemispheres_seen.append(hemi)
        local_idx = hemi_counters[hemi]
        hemi_counters[hemi] += 1
        prefix = 1 if hemi == "lh" else 2
        region_id = prefix * 100000 + local_idx
        # lab.color is an RGBA tuple in 0..1; some labels (e.g. ??? medial wall) may
        # have alpha 0 and a placeholder name — keep them so the surface stays covered.
        color = list(lab.color) if lab.color is not None else [0.5, 0.5, 0.5, 1.0]
        if len(color) == 3:
            color.append(1.0)
        name = lab.name if lab.name else "Unknown"
        regions.append(
            Region(
                region_id=region_id,
                name=name,
                hemisphere=hemi,
                rgba=[float(c) for c in color],
                vertex_indices=[int(v) for v in lab.vertices],
            )
        )

    return ParcellationData(
        id=meta.id,
        label=meta.label,
        parc=meta.parc,
        n_regions=len(regions),
        hemispheres=hemispheres_seen,
        regions=regions,
    )


def build_vertex_label_map(parc_id: str, hemi: str) -> np.ndarray:
    """Return an int array of length n_vertices for one hemisphere.

    value = region_id for that vertex, or 0 for unassigned vertices.
    Used to build per-vertex color buffers on the frontend.
    """
    from . import design_atlases as design
    if parc_id.startswith("Schaefer_") or design.is_native(parc_id):
        return design.labels(parc_id, hemi)[0]
    if parc_id in ("HCP32", "HCP164"):
        from .hcp import load_labels, density_for
        return load_labels(hemi, density_for(parc_id))[0]
    pd = load_parcellation(parc_id)
    # Determine vertex count from the sphere surface (shared with pial/inflated).
    from .surfaces import load_surface

    coords, _ = load_surface("sphere", hemi)
    n = coords.shape[0]
    label_map = np.zeros(n, dtype=np.int64)
    for r in pd.regions:
        if r.hemisphere != hemi:
            continue
        label_map[r.vertex_indices] = r.region_id
    return label_map
