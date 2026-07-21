# Brain Atlas Unwrap

A web application to browse real cortical parcellations of the **fsaverage** brain,
view the cortex in 3D, select regions, and see a **world-map-like 2D flat-map** of
the cortex produced by cartographic projection of the inflated spherical surface.

## Features

- **3D brain viewer** (Three.js, in-browser): pial and inflated surfaces of
  fsaverage, colored per-region, with orbit/zoom and click-to-pick regions.
- **Real parcellations** via MNE-Python:
  - Desikan-Killiany (`aparc`)
  - Destrieux (`aparc.a2009s`)
  - Glasser HCP-MMP (`HCPMMP1`)
  - Yeo 7 Networks (`Yeo2011_7Networks_N1000`)
  - Yeo 17 Networks (`Yeo2011_17Networks_N1000`)
- **2D flat map** of the cortex laid out left/right hemisphere side-by-side,
  using the spherical cortex and a **user-selectable cartographic projection**:
  - **Mollweide** (equal-area oval, default — classic world-map look)
  - **Equirectangular** (plate carrée, simple lat/lon grid)
  - **Robinson** (National Geographic compromise projection)
  - **Orthographic** (globe view; back hemisphere folds to the limb)
- **Bidirectional sync**: clicking a region in 3D highlights it on the 2D map
  and vice versa; the legend and info panel reflect the selection.
- Hover tooltips, region legend, and a selected-region info panel.

> **Note on flattening method.** The flat-map is produced by projecting the
> inflated *spherical* cortex (MNE's pre-computed `fsaverage/sphere` surfaces)
> through standard cartographic map projections — the same family of projections
> used to turn the 3D Earth into a 2D world map. This gives the characteristic
> "shrinked/deformed" world-map aesthetic. Volumetric PDE solvers (BEM/FEM) are
> not used; they apply to source localization / forward modeling, not to cortical
> surface flattening.

## Project layout

```
backend/    FastAPI + MNE-Python server (parcellations, surfaces, projections)
  app/
    config.py         fsaverage data dir + fetch
    parcellations.py  parcellation registry + per-vertex label maps
    surfaces.py       surface loading + stride decimation
    projections.py    Mollweide / Equirectangular / Robinson / Orthographic
    lowres.py         browser-friendly flat-map (subsample + 2D Delaunay + region ids)
    flatmaps.py       caching + full-res flat-map
    main.py           FastAPI endpoints
  tests/              pytest: projection correctness, parcellation counts
frontend/  Vite + TypeScript + Three.js + Zustand client
  src/
    types.ts, api.ts, store.ts
    view3d.ts    3D brain viewer (raycast region picking)
    flatmap.ts   2D canvas flat-map (off-screen id buffer for picking)
    main.ts      UI orchestration
```

## Requirements

- Python 3.9+ with `mne`, `numpy`, `scipy`, `nibabel`, `fastapi`, `uvicorn`
- Node.js 18+ and npm

## Run

### 1. Backend

```bash
cd backend
python -m pip install -e .          # installs fastapi/uvicorn/mne/...
python -m uvicorn app.main:app --port 8000
```

On first run MNE downloads fsaverage (~700 MB) into your MNE data directory
(`~/mne_data` by default, or `$BRAIN_DATA_DIR` if set). Subsequent runs use the
cache.

Run backend tests:

```bash
python -m pytest backend/tests -q
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173 . The Vite dev server proxies `/api/*` to the backend
on port 8000 (see `frontend/vite.config.ts`).

Production build:

```bash
npm run build      # outputs frontend/dist
```

## API

| Endpoint | Description |
| --- | --- |
| `GET /api/parcellations` | list of available parcellations |
| `GET /api/projections` | list of available projections |
| `GET /api/parcellation/{parc_id}` | full parcellation: regions + vertex indices |
| `GET /api/surface/{surf}?hemi=lh\|rh\|both` | full-res surface mesh (pial/inflated/sphere) |
| `GET /api/surface_lowres/{surf}?parc_id=aparc&target_faces=8000` | decimated 3D mesh + per-vertex colors + region ids |
| `GET /api/flatmap/{parc_id}?projection=mollweide` | full-res projected uv + faces (large) |
| `GET /api/flatmap_lowres/{parc_id}?projection=mollweide&target=8000` | low-res flat-map + per-face region ids (used by the UI) |

## How it works

1. **3D**: the backend stride-decimates the fsaverage pial/inflated surface to
   ~8k faces, colors each vertex by its parcellation region, and streams
   vertices/faces/colors/region-ids as JSON. The frontend builds a
   `BufferGeometry` with `vertexColors` and raycasts clicks to a region via the
   per-face vertex region ids (majority vote).

2. **2D flat-map**: the backend takes the fsaverage **sphere** surface (the
   cortex inflated to a sphere, radius 100), subsamples ~8k vertices per
   hemisphere, projects them to 2D with the chosen projection, 2D
   Delaunay-triangulates the result, and assigns each triangle a region id
   (majority vote over its 3 vertices' region ids). The frontend paints each
   triangle in its region color and maintains an off-screen canvas encoding the
   local region id per pixel for click/hover picking. Layout places the left
   hemisphere on the left and the right on the right.

3. **Sync**: a Zustand store holds the current selection; both views subscribe
   and re-highlight when it changes.

## Caveats

- The medial wall (corpus-callosum area) has no cortex, so each hemisphere's
  flat-map has a tear/gap at the seam — expected and world-map-like.
- Mollweide/Robinson compress high-latitude cortex horizontally near the poles —
  the intended "deformed world-map" look.
- The 3D decimation is a stride decimation (not true mesh decimation), so the
  surface has small holes along stride seams; it is visually faithful and fast.
  For a watertight surface, lower `target_faces` or substitute a real decimator.