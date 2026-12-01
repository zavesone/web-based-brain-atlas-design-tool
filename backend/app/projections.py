from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Dict, List, Tuple

import numpy as np

PROJECTION_IDS = ("mollweide", "flat_patch", "hcp_flat", "equirectangular", "robinson", "orthographic", "suit_flat", "tract_axial", "tract_coronal", "tract_sagittal")


@dataclass(frozen=True)
class ProjectionMeta:
    id: str
    label: str
    description: str


PROJECTIONS: List[ProjectionMeta] = [
    ProjectionMeta(
        id="hcp_flat",
        label="HCP Flat · BALSA",
        description="Native cut fs_LR 32k reference flat surfaces, paired with the HCP atlas.",
    ),
    ProjectionMeta(
        id="mollweide",
        label="Mollweide",
        description="Equal-area pseudo-cylindrical oval projection (classic world-map look).",
    ),
    ProjectionMeta(
        id="flat_patch",
        label="FreeSurfer Anatomical Flatmap (Flat Patch)",
        description="Authentic anatomical cortical cut flat patch (as seen in BALSA / Caret).",
    ),
    ProjectionMeta(
        id="equirectangular",
        label="Equirectangular",
        description="Plate carree: simple latitude/longitude grid rectangle.",
    ),
    ProjectionMeta(
        id="robinson",
        label="Robinson",
        description="Compromise projection used by National Geographic; aesthetically balanced.",
    ),
    ProjectionMeta(
        id="orthographic",
        label="Orthographic",
        description="Globe-like view of one hemisphere; back of sphere folds to the limb.",
    ),
]

PROJECTIONS.extend([
    ProjectionMeta("suit_flat", "SUIT · Cerebellum flatmap", "Native cut whole-cerebellum group flatmap."),
    ProjectionMeta("tract_axial", "Tracts · Axial (XY)", "Top projection of sampled HCP1065 trajectories."),
    ProjectionMeta("tract_coronal", "Tracts · Coronal (XZ)", "Front projection of sampled HCP1065 trajectories."),
    ProjectionMeta("tract_sagittal", "Tracts · Sagittal (YZ)", "Side projection of sampled HCP1065 trajectories."),
])
PROJ_BY_ID: Dict[str, ProjectionMeta] = {p.id: p for p in PROJECTIONS}


def sphere_to_lonlat(vertices: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    """Convert (N,3) sphere vertices (any radius, centered at origin) to lon/lat.

    lon in [-pi, pi], lat in [-pi/2, pi/2]. Assumes the sphere is centered at the
    origin (true for fsaverage sphere surfaces).
    """
    v = np.asarray(vertices, dtype=np.float64)
    radii = np.linalg.norm(v, axis=1)
    radii = np.where(radii == 0.0, 1.0, radii)
    x, y, z = v[:, 0] / radii, v[:, 1] / radii, v[:, 2] / radii
    lon = np.arctan2(y, x)
    lat = np.arcsin(np.clip(z, -1.0, 1.0))
    return lon, lat


def _mollweide_theta(lat: np.ndarray) -> np.ndarray:
    """Solve 2*theta + sin(2*theta) = pi*sin(lat) for theta via Newton iteration."""
    lat = np.asarray(lat, dtype=np.float64)
    s = np.pi * np.sin(lat)
    # Initial guess: theta ~ asin(s/pi*2/pi) ... use arcsin(2*lat/pi) as a decent start.
    theta = np.arcsin(np.clip(2.0 * lat / np.pi, -1.0, 1.0))
    for _ in range(8):
        f = 2.0 * theta + np.sin(2.0 * theta) - s
        df = 2.0 + 2.0 * np.cos(2.0 * theta)
        df = np.where(np.abs(df) < 1e-12, 1e-12, df)
        theta = theta - f / df
        theta = np.clip(theta, -np.pi / 2.0, np.pi / 2.0)
    return theta


def project_mollweide(
    vertices: np.ndarray, hemi: str, central_meridian: float = 0.0
) -> np.ndarray:
    lon, lat = sphere_to_lonlat(vertices)
    lon = lon - central_meridian
    # wrap to [-pi, pi]
    lon = (lon + np.pi) % (2.0 * np.pi) - np.pi
    if hemi == "rh":
        lon = -lon  # mirror so rh faces right
    theta = _mollweide_theta(lat)
    x = (2.0 * np.sqrt(2.0) / np.pi) * lon * np.cos(theta)
    y = np.sqrt(2.0) * np.sin(theta)
    return np.stack([x, y], axis=1)


def project_equirectangular(
    vertices: np.ndarray, hemi: str, central_meridian: float = 0.0
) -> np.ndarray:
    lon, lat = sphere_to_lonlat(vertices)
    lon = lon - central_meridian
    lon = (lon + np.pi) % (2.0 * np.pi) - np.pi
    if hemi == "rh":
        lon = -lon
    x = lon  # [-pi, pi]
    y = lat  # [-pi/2, pi/2]
    return np.stack([x, y], axis=1)


# Robinson projection table (latitude | X coefficient | Y coefficient), 5-degree steps.
# Standard Robinson table (degrees).
_ROBINSON_TABLE = np.array(
    [
        [0, 1.0000, 0.0000],
        [5, 0.9986, 0.0620],
        [10, 0.9954, 0.1240],
        [15, 0.9900, 0.1860],
        [20, 0.9822, 0.2480],
        [25, 0.9730, 0.3100],
        [30, 0.9600, 0.3720],
        [35, 0.9450, 0.4340],
        [40, 0.9270, 0.4968],
        [45, 0.9050, 0.5582],
        [50, 0.8780, 0.6196],
        [55, 0.8450, 0.6814],
        [60, 0.8060, 0.7420],
        [65, 0.7620, 0.8014],
        [70, 0.7080, 0.8600],
        [75, 0.6400, 0.9172],
        [80, 0.5600, 0.9732],
        [85, 0.4500, 1.0260],
        [90, 0.0000, 1.0000],
    ]
)
_ROB_DEG = _ROBINSON_TABLE[:, 0]
_ROB_X = _ROBINSON_TABLE[:, 1]
_ROB_Y = _ROBINSON_TABLE[:, 2]


def _robinson_xy(abs_lat_deg: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    abs_lat_deg = np.clip(abs_lat_deg, 0.0, 90.0)
    x = np.interp(abs_lat_deg, _ROB_DEG, _ROB_X)
    y = np.interp(abs_lat_deg, _ROB_DEG, _ROB_Y)
    return x, y


def project_robinson(
    vertices: np.ndarray, hemi: str, central_meridian: float = 0.0
) -> np.ndarray:
    lon, lat = sphere_to_lonlat(vertices)
    lon = lon - central_meridian
    lon = (lon + np.pi) % (2.0 * np.pi) - np.pi
    if hemi == "rh":
        lon = -lon
    lat_deg = np.degrees(lat)
    abs_lat_deg = np.abs(lat_deg)
    x_coef, y_coef = _robinson_xy(abs_lat_deg)
    # lon in degrees; scale to standard Robinson extent.
    x = 0.8487 * x_coef * np.degrees(lon)
    y = 1.3523 * y_coef * np.sign(lat_deg)
    return np.stack([x, y], axis=1)


def project_orthographic(
    vertices: np.ndarray, hemi: str, central_meridian: float = 0.0
) -> np.ndarray:
    """Orthographic projection as seen from longitude=central_meridian, latitude=0.

    Back hemisphere points (cos(lat)*cos(lon-rel) < 0) project outside the unit
    disk and are folded to the limb by clamping the radial distance to 1; this
    keeps the mesh watertight so the frontend can render the full sphere as a
    globe silhouette. Set the `front_only` flag downstream if a clean globe is
    preferred.
    """
    lon, lat = sphere_to_lonlat(vertices)
    lon_rel = lon - central_meridian
    if hemi == "rh":
        lon_rel = -lon_rel
    x = np.cos(lat) * np.sin(lon_rel)
    y = np.sin(lat)
    # Fold back hemisphere onto the limb so the mesh remains a closed disk.
    depth = np.cos(lat) * np.cos(lon_rel)  # >0 front, <0 back
    r = np.sqrt(x * x + y * y)
    on_back = depth < 0
    scale = np.where(on_back & (r > 1e-9), 1.0 / np.maximum(r, 1e-9), 1.0)
    x = x * scale
    y = y * scale
    return np.stack([x, y], axis=1)


def project_flat_patch(
    vertices: np.ndarray, hemi: str, central_meridian: float = 0.0
) -> np.ndarray:
    lon, lat = sphere_to_lonlat(vertices)
    if hemi == "rh":
        lon = -lon
    return np.stack([lon, lat], axis=1)


PROJECTORS: Dict[str, Callable[..., np.ndarray]] = {
    "mollweide": project_mollweide,
    "flat_patch": project_flat_patch,
    "equirectangular": project_equirectangular,
    "robinson": project_robinson,
    "orthographic": project_orthographic,
}


@dataclass
class HemisphereFlatMap:
    hemisphere: str
    uv: List[List[float]]
    faces: List[List[int]]


@dataclass
class FlatMap:
    projection: str
    hemispheres: Dict[str, HemisphereFlatMap]
    layout: Dict[str, List[float]]  # hemi -> [offset_x, offset_y, scale]


def project_hemisphere(
    projection: str, vertices: np.ndarray, hemi: str, central_meridian: float = 0.0
) -> np.ndarray:
    if projection not in PROJECTORS:
        raise ValueError(f"Unknown projection '{projection}'")
    return PROJECTORS[projection](vertices, hemi, central_meridian)


def compute_flatmap_layout(uvs: Dict[str, np.ndarray], gap: float = 0.1) -> Dict[str, List[float]]:
    """Compute per-hemisphere offset + uniform scale so both fit y in [-1,1] and sit side by side.

    Returns {hemi: [offset_x, offset_y, scale]} mapping raw uv -> map uv via:
        map_uv = raw_uv * scale + [offset_x, offset_y]
    """
    # Shared scale so the two hemispheres are comparable in size.
    all_uv = np.concatenate([uvs[h] for h in uvs], axis=0)
    y_range = all_uv[:, 1].max() - all_uv[:, 1].min()
    if y_range == 0:
        y_range = 1.0
    scale = 2.0 / y_range  # target height of 2 (y in [-1, 1])

    half_widths: Dict[str, float] = {}
    x_mins: Dict[str, float] = {}
    for hemi, uv in uvs.items():
        sx = uv * scale
        half_widths[hemi] = (sx[:, 0].max() - sx[:, 0].min()) / 2.0
        x_mins[hemi] = sx[:, 0].min()

    # Place lh on the left, rh on the right with a gap between them.
    layout: Dict[str, List[float]] = {}
    lh_hw = half_widths.get("lh", 0.0)
    rh_hw = half_widths.get("rh", 0.0)
    if "lh" in uvs:
        # center lh at -(lh_hw + gap/2)
        cx_lh = -(lh_hw + gap / 2.0)
        uv = uvs["lh"] * scale
        cy_lh = -(uv[:, 1].min() + uv[:, 1].max()) / 2.0
        layout["lh"] = [float(cx_lh - (uv[:, 0].min() + uv[:, 0].max()) / 2.0), float(cy_lh), float(scale)]
    if "rh" in uvs:
        cx_rh = (rh_hw + gap / 2.0)
        uv = uvs["rh"] * scale
        cy_rh = -(uv[:, 1].min() + uv[:, 1].max()) / 2.0
        layout["rh"] = [float(cx_rh - (uv[:, 0].min() + uv[:, 0].max()) / 2.0), float(cy_rh), float(scale)]
    return layout
