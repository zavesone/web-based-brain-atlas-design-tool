import numpy as np
from scipy.spatial import ConvexHull

from app import surfaces


def sphere_mesh():
    coords = np.random.default_rng(8).normal(size=(1600, 3))
    coords /= np.linalg.norm(coords, axis=1, keepdims=True)
    return coords.astype(np.float32), ConvexHull(coords).simplices.astype(np.int32)


def test_original_surface_does_not_depend_on_vtk(monkeypatch):
    coords, faces = sphere_mesh()
    monkeypatch.setattr(surfaces, "load_surface", lambda *_: (coords, faces))
    calls = []
    def unexpected_decimation(*args, **kwargs):
        calls.append(True)
        raise AssertionError("VTK must not be used")
    monkeypatch.setattr(surfaces.mne, "decimate_surface", unexpected_decimation)
    surfaces.decimate_surface.cache_clear()
    actual_coords, actual_faces, original_indices = surfaces.decimate_surface("pial", "lh")
    np.testing.assert_array_equal(actual_coords, coords)
    np.testing.assert_array_equal(actual_faces, faces)
    np.testing.assert_array_equal(original_indices, np.arange(len(coords)))
    assert not calls
    surfaces.decimate_surface.cache_clear()


def test_missing_vtk_preserves_anatomy(monkeypatch):
    coords, faces = sphere_mesh()
    monkeypatch.setattr(surfaces, "load_surface", lambda *_: (coords, faces))
    def unavailable(*args, **kwargs):
        raise ValueError("VTK is unavailable")
    monkeypatch.setattr(surfaces.mne, "decimate_surface", unavailable)
    surfaces.decimate_surface.cache_clear()
    actual_coords, actual_faces, original_indices = surfaces.decimate_surface("pial", "lh", 2000)
    np.testing.assert_array_equal(actual_coords, coords)
    np.testing.assert_array_equal(actual_faces, faces)
    np.testing.assert_array_equal(original_indices, np.arange(len(coords)))
    surfaces.decimate_surface.cache_clear()


def test_repeated_indices_duplicates_and_zero_area_faces_are_removed():
    coords = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [2, 0, 0]], dtype=float)
    faces = np.array([[0, 1, 2], [2, 1, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0], [0, 1, 3]])
    np.testing.assert_array_equal(surfaces._valid_cluster_faces(coords, faces), [[0, 1, 2]])


def test_source_loader_removes_zero_area_and_duplicate_faces(monkeypatch):
    coords = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 0]], dtype=float)
    faces = np.array([[0, 1, 2], [0, 1, 3], [2, 0, 1]])
    monkeypatch.setattr(surfaces, "ensure_fsaverage", lambda: None)
    monkeypatch.setattr(surfaces.mne, "read_surface", lambda *_: (coords, faces))
    surfaces.load_surface.cache_clear()
    loaded_coords, loaded_faces = surfaces.load_surface("pial", "lh")
    np.testing.assert_array_equal(loaded_coords, coords)
    np.testing.assert_array_equal(loaded_faces, [[0, 1, 2]])
    surfaces.load_surface.cache_clear()


def test_grid_simplification_counts_real_triangles():
    coords, faces = sphere_mesh()
    reduced, triangles, original_indices = surfaces._grid_cluster_decimate(coords, faces, 2000)
    assert len(reduced) > 500
    assert len(triangles) >= 1900
    assert np.all(triangles[:, 0] != triangles[:, 1])
    assert np.all(triangles[:, 1] != triangles[:, 2])
    assert np.all(triangles[:, 0] != triangles[:, 2])
    assert len(np.unique(np.sort(triangles, axis=1), axis=0)) == len(triangles)
    area = np.cross(reduced[triangles[:, 1]] - reduced[triangles[:, 0]], reduced[triangles[:, 2]] - reduced[triangles[:, 0]])
    assert np.all(np.linalg.norm(area, axis=1) > 0)
    np.testing.assert_array_equal(reduced, coords[original_indices])


def test_white_boundary_keeps_vertex_order_and_coordinates(monkeypatch):
    coords = np.array([[3, 1, -2], [1, 4, 7], [0, 2, 1]], dtype=float)
    paths = []
    def read(path):
        paths.append(path)
        return coords, np.array([[0, 1, 2]])
    monkeypatch.setattr(surfaces, "ensure_fsaverage", lambda: None)
    monkeypatch.setattr(surfaces.mne, "read_surface", read)
    surfaces.load_white_vertices.cache_clear()
    result = surfaces.load_white_vertices("lh")
    np.testing.assert_array_equal(result, coords)
    assert result.dtype == np.float32
    assert paths[0].endswith("lh.white")
    surfaces.load_white_vertices.cache_clear()
