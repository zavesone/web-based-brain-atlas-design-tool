from types import SimpleNamespace

import numpy as np

from app import lowres


def test_patch_compaction_keeps_connectivity_and_source_ids():
    rr = np.zeros((12, 3))
    rr[[2, 5, 8, 11], :2] = [[100, 100], [200, 100], [200, 200], [100, 200]]
    original = np.array([[2, 5, 8], [2, 8, 11]])
    uv, faces, source_ids = lowres._compact_patch(rr, original)
    np.testing.assert_array_equal(source_ids, [2, 5, 8, 11])
    np.testing.assert_array_equal(source_ids[faces], original)
    np.testing.assert_array_equal(uv, rr[source_ids, :2] / 100)
    assert len(uv) == 4  # No artificial zero vertices outside the cut.


def test_anatomical_unwrap_uses_native_faces_and_labels_at_every_setting(monkeypatch):
    rr = np.zeros((9, 3))
    rr[[1, 4, 7], :2] = [[100, 100], [200, 100], [100, 200]]
    original = np.array([[1, 4, 7]])
    monkeypatch.setattr(lowres.mne.surface, "_read_patch", lambda *_: (rr, original, original))
    monkeypatch.setattr(lowres, "load_parcellation", lambda *_: SimpleNamespace(regions=[]))
    monkeypatch.setattr(lowres, "build_vertex_label_map", lambda *_: np.arange(9) + 100)
    for target in [2, 60000, 163842]:
        fm = lowres.build_lowres_flatmap("test", "flat_patch", target)
        for hf in fm["hemispheres"].values():
            np.testing.assert_array_equal(hf["faces"], [[0, 1, 2]])
            np.testing.assert_array_equal(hf["vertex_region_ids"], [101, 104, 107])
            assert len(hf["uv"]) == 3


def test_projection_sampling_supports_detail_above_60k():
    for target in [100000, 140000, 163842]:
        ids = lowres._decimate_indices(163842, target)
        assert len(ids) == target
        assert len(np.unique(ids)) == target
        assert ids[0] == 0 and ids[-1] < 163842
