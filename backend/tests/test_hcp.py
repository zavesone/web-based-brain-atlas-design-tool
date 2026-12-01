"""Cross-file alignment and native cut topology are essential for measured maps."""
import hashlib
import json
import numpy as np
import nibabel as nib
import pytest
from fastapi.testclient import TestClient
from app import hcp
from app.lowres import build_lowres_flatmap
from app.main import app, _compute_surface_lowres
from app.parcellations import load_parcellation


@pytest.mark.parametrize("density", [32, 164])
def test_reference_files_match_pinned_manifest(density):
    directory = hcp.DATA if density == 32 else hcp.DATA.parent / "hcp164"
    manifest = json.loads((directory / "manifest.json").read_text())
    for name, metadata in manifest["files"].items():
        assert hashlib.sha256((directory / name).read_bytes()).hexdigest() == metadata["sha256"]


@pytest.mark.parametrize("density, count, cohort", [(32, 32492, "R440"), (164, 163842, "S1200")])
def test_cifti_values_are_expanded_using_brain_model_vertex_indices(density, count, cohort):
    filename = ("fs_LR.32k.LR.MyelinMap_BC.dscalar.nii" if density == 32
                else "S1200.MyelinMap_BC_MSMAll.164k_fs_LR.dscalar.nii")
    image = nib.load(hcp.data_path(filename, density))
    maps, metadata = hcp.load_myelin(density)
    assert cohort in metadata["label"]
    assert metadata["density"] == density
    for structure, selection, model in image.header.get_axis(1).iter_structures():
        hemi = "lh" if structure.endswith("LEFT") else "rh"
        values = maps[hemi]
        np.testing.assert_array_equal(values[model.vertex], np.asarray(image.dataobj)[0, selection])
        assert len(values) == count
        omitted = np.setdiff1d(np.arange(count), model.vertex)
        assert len(omitted) > 2000
        assert np.isnan(values[omitted]).all()
        colors, json_values, _ = hcp.myelin_colors(hemi, omitted, density)
        assert all(v is None for v in json_values)
        np.testing.assert_allclose(colors[:, :3], np.tile([.23, .25, .27], (len(omitted), 1)))


@pytest.mark.parametrize("density", [32, 164])
def test_hcp_flat_retains_cuts_labels_and_spatial_myelin_variation(density):
    parc_id = f"HCP{density}"
    fm = build_lowres_flatmap(parc_id, "hcp_flat", 2000, "myelin")
    assert len(fm["regions"]) == 360
    assert fm["scalar"]["percentiles"] == [4, 96]
    for hemi, mesh in fm["hemispheres"].items():
        coords, source_faces = hcp.load_surface("flat", hemi, density)
        ids = np.unique(source_faces)
        np.testing.assert_array_equal(ids[np.asarray(mesh["faces"])], source_faces)
        np.testing.assert_array_equal(mesh["vertex_region_ids"], hcp.load_labels(hemi, density)[0][ids])
        expected_uv = coords[ids, :2] / 100 * fm["layout"][hemi][2] + fm["layout"][hemi][:2]
        np.testing.assert_allclose(mesh["uv"], expected_uv, atol=1e-6)
        maps, _ = hcp.load_myelin(density)
        for r in load_parcellation(parc_id).regions:
            if r.hemisphere == hemi and r.name.endswith("V1_ROI"):
                # A myelin map varies inside a parcel rather than painting it one color.
                assert np.nanstd(maps[hemi][r.vertex_indices]) > .01
        assert len(mesh["colors"]) == len(ids)


@pytest.mark.parametrize("density", [32, 164])
def test_surface_and_flat_use_the_same_scalar_scale_and_source_values(density):
    parc_id = f"HCP{density}"
    surface = _compute_surface_lowres("inflated", parc_id, "both", 0, "myelin")
    fm = build_lowres_flatmap(parc_id, "hcp_flat", 2000, "myelin")
    assert surface["scalar"] == fm["scalar"]
    for hemi in ("lh", "rh"):
        ids = np.unique(hcp.load_surface("flat", hemi, density)[1])
        assert surface["hemispheres"][hemi]["continuous_colors"]
        np.testing.assert_array_equal(np.asarray(surface["hemispheres"][hemi]["colors"])[ids], fm["hemispheres"][hemi]["colors"])


def test_164_folded_surface_retains_native_topology_without_claiming_a_pial_ribbon():
    response = TestClient(app).get("/api/surface_lowres/midthickness?parc_id=HCP164&hemi=lh&overlay=myelin")
    assert response.status_code == 200
    surface = response.json()["hemispheres"]["lh"]
    assert len(surface["vertices"]) == 163842
    assert len(surface["faces"]) == 327680
    assert "white_vertices" not in surface
    np.testing.assert_array_equal(surface["faces"], hcp.load_surface("sphere", "lh", 164)[1])
    maps, _ = hcp.load_myelin(164)
    ids, entries = hcp.load_labels("lh", 164)
    assert (ids[~np.isfinite(maps["lh"])] == 0).all()
    assert len(entries) == 180 and all(len(entry[3]) > 0 for entry in entries)


@pytest.mark.parametrize("url", [
    "/api/flatmap_lowres/aparc?projection=hcp_flat",
    "/api/flatmap_lowres/HCP32?projection=flat_patch",
    "/api/flatmap_lowres/aparc?overlay=myelin",
    "/api/surface_lowres/inflated?parc_id=HCP32&overlay=invalid",
    "/api/surface_lowres/pial?parc_id=HCP164",
    "/api/surface_lowres/midthickness?parc_id=HCP32",
])
def test_incompatible_spaces_and_unknown_layers_are_rejected(url):
    assert TestClient(app).get(url).status_code == 400
