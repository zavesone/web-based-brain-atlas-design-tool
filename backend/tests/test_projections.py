import math

import numpy as np

from app.projections import (
    project_mollweide,
    project_equirectangular,
    project_robinson,
    project_orthographic,
    sphere_to_lonlat,
)


def unit_sphere(lon_deg, lat_deg):
    lon = math.radians(lon_deg)
    lat = math.radians(lat_deg)
    return np.array(
        [
            [math.cos(lat) * math.cos(lon), math.cos(lat) * math.sin(lon), math.sin(lat)],
        ],
        dtype=np.float64,
    )


def test_sphere_to_lonlat_roundtrip():
    pts = unit_sphere(35.0, 12.0)
    lon, lat = sphere_to_lonlat(pts)
    assert math.isclose(math.degrees(lon[0]), 35.0, abs_tol=1e-6)
    assert math.isclose(math.degrees(lat[0]), 12.0, abs_tol=1e-6)


def test_mollweide_equator():
    # Equator: y = 0
    pt = unit_sphere(45.0, 0.0)
    uv = project_mollweide(pt, "lh")
    assert abs(uv[0, 1]) < 1e-9
    # x at lon 45deg = (2*sqrt2/pi)*pi/4 * cos(0) = sqrt2/2
    assert abs(uv[0, 0] - math.sqrt(2) / 2.0) < 1e-6


def test_mollweide_poles():
    pt = unit_sphere(0.0, 90.0)
    uv = project_mollweide(pt, "lh")
    assert abs(uv[0, 1] - math.sqrt(2)) < 1e-6
    pt_s = unit_sphere(0.0, -90.0)
    uv_s = project_mollweide(pt_s, "lh")
    assert abs(uv_s[0, 1] + math.sqrt(2)) < 1e-6
    # Poles collapse to a point in x
    assert abs(uv[0, 0]) < 1e-9


def test_equirectangular_identity():
    pt = unit_sphere(30.0, 20.0)
    uv = project_equirectangular(pt, "lh")
    assert abs(uv[0, 0] - math.radians(30.0)) < 1e-9
    assert abs(uv[0, 1] - math.radians(20.0)) < 1e-9


def test_robinson_pole_y():
    # At 90 degrees, Robinson Y coefficient = 1.0 -> y = 1.3523
    pt = unit_sphere(0.0, 90.0)
    uv = project_robinson(pt, "lh")
    assert abs(uv[0, 1] - 1.3523) < 1e-4
    # x at pole should be 0
    assert abs(uv[0, 0]) < 1e-6


def test_orthographic_center():
    # Front-center point (lon 0, lat 0) maps to (0,0)
    pt = unit_sphere(0.0, 0.0)
    uv = project_orthographic(pt, "lh")
    assert abs(uv[0, 0]) < 1e-9
    assert abs(uv[0, 1]) < 1e-9


def test_orthographic_limb():
    # Equator at lon 90 (limb) -> x = 1
    pt = unit_sphere(90.0, 0.0)
    uv = project_orthographic(pt, "lh")
    assert abs(uv[0, 0] - 1.0) < 1e-6
    assert abs(uv[0, 1]) < 1e-9


def test_orthographic_back_folds_to_limb():
    # A point on the back hemisphere (lon 135, lat 10) should fold to the limb (radius ~1)
    pt = unit_sphere(135.0, 10.0)
    uv = project_orthographic(pt, "lh")
    r = float(np.hypot(uv[0, 0], uv[0, 1]))
    assert abs(r - 1.0) < 1e-6


def test_hemisphere_mirror():
    # rh should mirror longitude relative to lh.
    pt = unit_sphere(30.0, 0.0)
    lh = project_equirectangular(pt, "lh")
    rh = project_equirectangular(pt, "rh")
    assert abs(lh[0, 0] + rh[0, 0]) < 1e-9