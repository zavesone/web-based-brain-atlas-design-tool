"""Official atlas adapters. SUIT and tractography retain their own geometry."""
from functools import lru_cache
from pathlib import Path
import colorsys
import csv
import json

import nibabel as nib
import numpy as np

DATA = Path(__file__).resolve().parents[1] / "data" / "design"
SUIT_LABELS = {"SUIT_Anatom": "Anatom", "SUIT_Buckner7": "Buckner7",
               "SUIT_Buckner17": "Buckner17", "SUIT_MDTB10": "MDTB10"}
CORTICAL_PROJECTIONS = ["mollweide", "flat_patch", "equirectangular", "robinson", "orthographic"]
TRACT_PROJECTIONS = ["tract_axial", "tract_coronal", "tract_sagittal"]


def catalog():
    records = []
    for count in range(100, 1001, 100):
        for networks in (7, 17):
            records.append(dict(id=f"Schaefer_{count}_{networks}",
                label=f"Schaefer 2018 · {count} regions · {networks} networks",
                parc=f"Schaefer2018_{count}Parcels_{networks}Networks_order",
                description=f"Schaefer 2018: {count} cortical parcels across both hemispheres, assigned to {networks} Yeo networks. Native fsaverage annotations.",
                kind="cortex", family="Schaefer 2018", projections=CORTICAL_PROJECTIONS,
                source="https://github.com/ThomasYeoLab/CBIG/tree/master/stable_projects/brain_parcellation/Schaefer2018_LocalGlobal"))
    for atlas, label in SUIT_LABELS.items():
        description = {"Anatom": "Anatomical lobules · Diedrichsen 2009", "Buckner7": "Buckner 2011 · 7 networks",
                       "Buckner17": "Buckner 2011 · 17 networks", "MDTB10": "King 2019 · MDTB 10 regions"}[label]
        records.append(dict(id=atlas, label=f"SUIT · {description}", parc=label,
            description=description + ". Native group cerebellum surface and cut flatmap.",
            kind="cerebellum", family="SUIT", projections=["suit_flat"],
            source="https://www.diedrichsenlab.org/imaging/suit_flatmap.htm"))
    records.append(dict(id="HCP1065", label="HCP1065 · White-matter tracts", parc="HCP1065",
        description="Yeh 2022 population-averaged atlas. Up to 24 real streamlines per bundle, resampled to 48 points. Tubes and projected ribbons are display geometry, not measured tract boundaries.",
        kind="tracts", family="HCP1065", projections=TRACT_PROJECTIONS,
        source="https://brain.labsolver.org/hcp_trk_atlas.html"))
    return records


def is_native(atlas):
    return atlas in SUIT_LABELS or atlas == "HCP1065"


def required(path):
    if not path.exists():
        raise ValueError("Atlas files missing. Run python backend/tools/fetch_design_atlases.py all")
    return path


def color(index):
    return [*colorsys.hsv_to_rgb((index * 0.61803398875) % 1, 0.6, 0.9), 1.0]


@lru_cache(maxsize=48)
def labels(atlas, hemi):
    """Return vertex labels and region records on the atlas's native vertex set."""
    from .parcellations import PARC_BY_ID, Region
    if atlas.startswith("Schaefer_"):
        if hemi not in ("lh", "rh"):
            raise ValueError("Schaefer requires lh or rh")
        meta = PARC_BY_ID[atlas]
        annotation, table, names = nib.freesurfer.read_annot(required(DATA / "schaefer" / f"{hemi}.{meta.parc}.annot"))
        values = np.zeros(len(annotation), dtype=np.int32)
        regions = []
        for index, name in enumerate(names):
            text = name.decode("utf-8")
            if "background" in text.lower() or "medial_wall" in text.lower() or text.lower() == "unknown":
                continue
            vertices = np.flatnonzero(annotation == index)
            if not len(vertices):
                continue
            rid = (100000 if hemi == "lh" else 200000) + index
            values[vertices] = rid
            regions.append(Region(rid, text, hemi, [*(table[index, :3] / 255).tolist(), 1.0], vertices.tolist()))
        return values, regions
    if hemi != "whole":
        raise ValueError("SUIT and HCP1065 use the whole geometry")
    if atlas in SUIT_LABELS:
        image = nib.load(required(DATA / "suit" / f"atl-{SUIT_LABELS[atlas]}_dseg.label.gii"))
        source = image.darrays[0].data
        values = np.zeros(len(source), dtype=np.int32)
        regions = []
        # The source GIFTI LUTs omit terminal labels in Anatom/Buckner17.
        # The authors' complete TSV tables define all names and colors.
        with required(DATA / "suit" / f"atl-{SUIT_LABELS[atlas]}.tsv").open(encoding="utf-8-sig") as stream:
            table = {int(row["index"]): row for row in csv.DictReader(stream, delimiter="\t")}
        for key in np.unique(source):
            if key == 0:
                continue
            label = table[int(key)]
            vertices = np.flatnonzero(source == key)
            rid = 300000 + int(key)
            values[vertices] = rid
            hex_color = label["color"].lstrip("#")
            rgba = [int(hex_color[start:start + 2], 16) / 255 for start in (0, 2, 4)] + [1.0]
            regions.append(Region(rid, label["name"], "whole", rgba, vertices.tolist()))
        return values, regions
    if atlas == "HCP1065":
        vertices, faces, values = tract_mesh()
        regions = [Region(300001 + index, bundle["name"], "whole", color(index),
                          np.flatnonzero(values == 300001 + index).tolist())
                   for index, bundle in enumerate(tract_manifest()["bundles"])]
        return values, regions
    raise KeyError(atlas)


@lru_cache(maxsize=1)
def tract_manifest():
    return json.loads(required(DATA / "tracts" / "manifest.json").read_text(encoding="utf-8"))


@lru_cache(maxsize=1)
def tract_samples():
    with np.load(required(DATA / "tracts" / "hcp1065-samples.npz")) as arrays:
        return [arrays[b["key"]].copy() for b in tract_manifest()["bundles"]]


def tube(line, radius=0.55, sides=6):
    """Parallel-transport tube; keep source centers, closed ends and stable frames."""
    tangents = np.gradient(line, axis=0)
    tangents /= np.maximum(np.linalg.norm(tangents, axis=1, keepdims=True), 1e-9)
    frames = []
    previous = np.cross(tangents[0], np.eye(3)[np.argmin(np.abs(tangents[0]))])
    for tangent in tangents:
        normal = previous - tangent * np.dot(previous, tangent)
        if np.linalg.norm(normal) < 1e-7:
            normal = np.cross(tangent, np.eye(3)[np.argmin(np.abs(tangent))])
        normal /= np.linalg.norm(normal)
        frames.append((normal, np.cross(tangent, normal)))
        previous = normal
    angle = np.arange(sides) * (2 * np.pi / sides)
    frames = np.asarray(frames)
    rings = line[:, None, :] + radius * (np.cos(angle)[None, :, None] * frames[:, 0, None, :]
                                        + np.sin(angle)[None, :, None] * frames[:, 1, None, :])
    vertices = np.concatenate([rings.reshape(-1, 3), line[[0, -1]]])
    faces = []
    for row in range(len(line) - 1):
        for side in range(sides):
            a, b = row * sides + side, row * sides + (side + 1) % sides
            faces.extend([[a, b, a + sides], [b, b + sides, a + sides]])
    for side in range(sides):
        faces.append([len(vertices) - 2, (side + 1) % sides, side])
        last = (len(line) - 1) * sides
        faces.append([len(vertices) - 1, last + side, last + (side + 1) % sides])
    return vertices, np.asarray(faces, dtype=np.int32)


@lru_cache(maxsize=1)
def tract_mesh():
    vertices, faces, ids = [], [], []
    offset = 0
    for index, bundle in enumerate(tract_samples()):
        for line in bundle:
            v, f = tube(line)
            vertices.append(v)
            faces.append(f + offset)
            ids.append(np.full(len(v), 300001 + index, dtype=np.int32))
            offset += len(v)
    return np.concatenate(vertices).astype(np.float32), np.concatenate(faces), np.concatenate(ids)


@lru_cache(maxsize=6)
def suit_surface(surface):
    file = {"pial": "PIAL_SUIT.surf.gii", "white": "WHITE_SUIT.surf.gii", "flat": "FLAT.surf.gii"}.get(surface)
    if file is None:
        raise ValueError("SUIT supports its native pial surface and flatmap")
    image = nib.load(required(DATA / "suit" / file))
    return image.darrays[0].data.astype(np.float32), image.darrays[1].data.astype(np.int32)


def surface_response(atlas, surface):
    from .parcellations import load_parcellation
    if atlas == "HCP1065":
        if surface != "pial":
            raise ValueError("HCP1065 supports native tract geometry")
        vertices, faces, values = tract_mesh()
    else:
        vertices, faces = suit_surface(surface)
        values = labels(atlas, "whole")[0]
    colors = np.zeros((len(vertices), 4), dtype=np.float32)
    colors[:] = [0.23, 0.25, 0.27, 1]
    for region in load_parcellation(atlas).regions:
        colors[values == region.region_id] = region.rgba
    return dict(parc_id=atlas, surface=surface, overlay="regions", hemispheres={"whole": dict(
        hemisphere="whole", vertices=vertices.tolist(), faces=faces.tolist(),
        colors=colors.tolist(), vertex_region_ids=values.tolist())})


@lru_cache(maxsize=3)
def tract_flat_geometry(projection):
    import shapely
    from shapely.geometry import LineString
    axes = {"tract_axial": (0, 1), "tract_coronal": (0, 2), "tract_sagittal": (1, 2)}
    if projection not in axes:
        raise ValueError("Choose an axial, coronal or sagittal tract projection")
    vertices, faces, values = [], [], []
    for index, bundle in enumerate(tract_samples()):
        polygon = shapely.union_all([LineString(line[:, axes[projection]]).buffer(0.65, quad_segs=2) for line in bundle])
        # Precision is far below display scale, but above float32 roundoff.
        # Avoid vanishing triangles when the browser reads the binary assets.
        polygon = shapely.set_precision(polygon, grid_size=0.0001)
        triangles = shapely.constrained_delaunay_triangles(polygon)
        points, indices = [], {}
        for triangle in triangles.geoms:
            face = []
            coords = list(triangle.exterior.coords)[:3]
            # All triangles CCW: stable contour walks and filled SVG holes.
            if not triangle.exterior.is_ccw:
                coords.reverse()
            for point in coords:
                if point not in indices:
                    indices[point] = len(points)
                    points.append(point)
                face.append(indices[point] + len(vertices))
            faces.append(face)
        vertices.extend(points)
        values.extend([300001 + index] * len(points))
    return np.asarray(vertices, dtype=np.float32), np.asarray(faces, dtype=np.int32), np.asarray(values, dtype=np.int32)


def flatmap_response(atlas, projection):
    from .parcellations import load_parcellation
    if atlas in SUIT_LABELS:
        if projection != "suit_flat":
            raise ValueError("SUIT requires the native cerebellar flatmap")
        coords, faces = suit_surface("flat")
        uv = coords[:, :2].copy()
        values = labels(atlas, "whole")[0]
    else:
        uv, faces, values = tract_flat_geometry(projection)
    scale = 2.0 / np.ptp(uv[:, 1])
    center = (uv.max(axis=0) + uv.min(axis=0)) / 2
    uv = (uv - center) * scale
    pd = load_parcellation(atlas)
    local = {r.region_id: index + 1 for index, r in enumerate(pd.regions)}
    tri_values = np.sort(values[faces], axis=1)
    a, b, c = tri_values.T
    region_ids = np.where(a == b, a, np.where(b == c, b, a))
    regions = [dict(region_id=r.region_id, local_id=i, name=r.name, hemisphere=r.hemisphere,
                    rgba=r.rgba, vertex_count=len(r.vertex_indices)) for i, r in enumerate(pd.regions)]
    return dict(parc_id=atlas, projection=projection, overlay="regions", scalar=None,
        n_vertices_per_hemi=len(uv), layout={"whole": [0, 0, float(scale)]}, regions=regions,
        hemispheres={"whole": dict(hemisphere="whole", uv=uv.tolist(), faces=faces.tolist(),
            vertex_region_ids=values.tolist(), face_region_ids=region_ids.tolist(),
            vertex_local_ids=[local.get(int(r), 0) for r in values],
            face_local_ids=[local.get(int(r), 0) for r in region_ids])})
