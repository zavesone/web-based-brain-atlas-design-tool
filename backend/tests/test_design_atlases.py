"""Check native spaces, source alignment and exportable tract topology."""
import hashlib
import json

import nibabel as nib
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import design_atlases as design
from app.main import app
from app.parcellations import load_parcellation, build_vertex_label_map
from app.lowres import build_lowres_flatmap


@pytest.mark.parametrize("count", range(100, 1001, 100))
@pytest.mark.parametrize("networks", (7, 17))
def test_schaefer_counts_and_native_annotation_alignment(count, networks):
    atlas = f"Schaefer_{count}_{networks}"
    pd = load_parcellation(atlas)
    assert pd.n_regions == count
    assert len({r.region_id for r in pd.regions}) == count
    for hemi in ("lh", "rh"):
        labels = build_vertex_label_map(atlas, hemi)
        source, _, names = nib.freesurfer.read_annot(design.DATA / "schaefer" / f"{hemi}.{pd.parc}.annot")
        assert len(labels) == 163842
        assert np.count_nonzero(labels == 0) > 0  # medial wall is not a parcel
        for region in pd.regions:
            if region.hemisphere == hemi:
                source_id = names.index(region.name.encode())
                np.testing.assert_array_equal(np.flatnonzero(source == source_id), region.vertex_indices)
                assert (labels[region.vertex_indices] == region.region_id).all()


def test_pinned_source_files_and_display_sample_checksums():
    for name in ("schaefer", "suit"):
        metadata = json.loads((design.DATA / name / "manifest.json").read_text())
        for file in metadata["files"]:
            assert hashlib.sha256((design.DATA / file["file"]).read_bytes()).hexdigest() == file["sha256"]
    assert hashlib.sha256((design.DATA / "tracts" / "hcp1065-samples.npz").read_bytes()).hexdigest() == design.tract_manifest()["sample_sha256"]


@pytest.mark.parametrize("atlas,count", [("SUIT_Anatom", 27), ("SUIT_Buckner7", 7),
                                         ("SUIT_Buckner17", 16), ("SUIT_MDTB10", 10)])
def test_suit_native_flatmap_retains_source_cuts_and_labels(atlas, count):
    assert load_parcellation(atlas).n_regions == count
    fm = build_lowres_flatmap(atlas, "suit_flat", 2000)
    surface, source_faces = design.suit_surface("flat")
    mesh = fm["hemispheres"]["whole"]
    assert len(mesh["uv"]) == 28935
    np.testing.assert_array_equal(mesh["faces"], source_faces)
    np.testing.assert_array_equal(mesh["vertex_region_ids"], build_vertex_label_map(atlas, "whole"))
    source_labels = nib.load(design.DATA / "suit" / f"atl-{design.SUIT_LABELS[atlas]}_dseg.label.gii").darrays[0].data
    np.testing.assert_array_equal(np.asarray(mesh["vertex_region_ids"]) != 0, source_labels != 0)
    uv = np.asarray(mesh["uv"])
    np.testing.assert_allclose(np.ptp(uv, axis=0), np.ptp(surface[:, :2], axis=0) * fm["layout"]["whole"][2], atol=1e-5)


def test_tracts_are_deterministic_real_source_samples_and_tubes_keep_bundle_ids():
    metadata = design.tract_manifest()
    samples = design.tract_samples()
    assert len(samples) == len(metadata["bundles"]) == 87
    for bundle, lines in zip(metadata["bundles"], samples):
        assert lines.shape == (bundle["display_streamlines"], 48, 3)
        assert np.isfinite(lines).all()
        expected = np.unique(np.linspace(0, bundle["source_streamlines"] - 1, min(24, bundle["source_streamlines"])).astype(int))
        np.testing.assert_array_equal(expected, bundle["source_indices"])
    vertices, faces, ids = design.tract_mesh()
    assert np.isfinite(vertices).all()
    assert faces.min() == 0 and faces.max() < len(vertices)
    assert (ids[faces] == ids[faces[:, 0], None]).all()  # no connections across tracts
    assert len(np.unique(ids)) == 87
    # Each local tube is closed, including its terminal caps.
    v, f = design.tube(samples[0][0])
    edges = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), axis=1)
    assert (np.unique(edges, axis=0, return_counts=True)[1] == 2).all()
    assert np.min(np.linalg.norm(np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]), axis=1)) > 0


@pytest.mark.parametrize("projection", design.TRACT_PROJECTIONS)
def test_tract_flatmaps_keep_bundle_boundaries_for_svg(projection):
    uv, faces, ids = design.tract_flat_geometry(projection)
    assert np.isfinite(uv).all()
    assert len(np.unique(ids)) == 87
    assert (ids[faces] == ids[faces[:, 0], None]).all()
    a, b = uv[faces[:, 1]] - uv[faces[:, 0]], uv[faces[:, 2]] - uv[faces[:, 0]]
    assert (a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0] > 0).all()
    edges = np.sort(np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]]), axis=1)
    counts = np.unique(edges, axis=0, return_counts=True)[1]
    assert counts.max() == 2 and np.count_nonzero(counts == 1) > 100  # real contours


@pytest.mark.parametrize("url", [
    "/api/flatmap_lowres/SUIT_Anatom?projection=mollweide",
    "/api/flatmap_lowres/HCP1065?projection=suit_flat",
    "/api/flatmap_lowres/aparc?projection=tract_axial",
    "/api/surface_lowres/inflated?parc_id=SUIT_Anatom",
    "/api/surface_lowres/pial?parc_id=HCP1065&overlay=myelin",
    "/api/vertexlabels/SUIT_Anatom/lh",
])
def test_incompatible_native_spaces_are_rejected(url):
    assert TestClient(app).get(url).status_code == 400


def test_api_serves_native_suit_and_exposes_all_variants():
    client = TestClient(app)
    catalog = client.get("/api/parcellations").json()
    assert len([p for p in catalog if p["family"] == "Schaefer 2018"]) == 20
    response = client.get("/api/flatmap_lowres/SUIT_Anatom?projection=suit_flat").json()
    assert len(response["regions"]) == 27
    assert set(response["hemispheres"]) == {"whole"}
