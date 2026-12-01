# Web Based Brain Atlas Design Tool

**Real scientific tools and data for design.**

Web Based Brain Atlas Design Tool is a browser-based design tool built on real neuroscience
atlases, anatomical surfaces, and scientific visualization methods. It brings
research data into a creative workflow: explore the brain in 3D, unfold its
regions into maps, compose colors and textures, and export artwork for further
design work.

The starting point is actual scientific material: **FreeSurfer fsaverage** and
**HCP fs_LR** surfaces, cortical parcellations, measured myelin maps, **Schaefer**
networks, **SUIT** cerebellar atlases, and **HCP1065** tract display samples.
MNE-Python, NumPy, SciPy, and nibabel handle the scientific data; Three.js makes
it available as an interactive visual workspace. Source references and dataset
provenance are documented alongside the data.

**По-русски:** инструмент для использования настоящих научных данных и методов
в дизайне. Он превращает атласы мозга, анатомические поверхности и научные
визуализации в материал для графики, паттернов, текстур и 3D-композиций.

## A design workflow grounded in science

1. **Explore a real atlas.** Choose anatomical regions, functional networks,
   measured myelin, cerebellar maps, or tract samples and inspect their geometry.
2. **Build a composition.** Select regions, choose a native flat surface or a
   cartographic projection, adjust contours, palettes, gradients, and bitmap fills.
3. **Work in 3D.** Inspect cortical sections or project a cortical atlas onto an
   imported head model. Compare materials under six HDRI lighting environments
   with exposure, rotation, and world/camera alignment controls.
4. **Take it into your design tools.** Export editable **SVG** maps, **PNG**
   images, and a projected head as **GLB** for further composition and rendering.

Native flat maps retain their source cuts and connectivity. Cartographic
projections and head placement are artistic transformations of the scientific
source material; the sections below explain their methods and limits.

## Interface gallery

**Atlas workspace.** Explore anatomical regions in synchronized 3D and 2D views.

![Anatomical brain atlas and its two-dimensional cartographic map](docs/images/atlas-workspace.jpg)

**Design palettes.** Turn atlas regions into compositions with solid colors and
metallic gradients; export the map as editable SVG.

![Black Acid Metal palette applied to the brain and flat map](docs/images/design-palettes.jpg)

**Head projection and HDRI lighting.** Preview the cortical atlas on a head model
and compare real lighting environments with matte or chrome materials.

![Atlas projected onto a chrome head with HDRI environment controls](docs/images/head-hdri-lighting.jpg)

The demo head is **Infinite / Lee Perry-Smith**, licensed CC BY 3.0;
see [model attribution](frontend/public/models/LeePerrySmith_License.txt).

**Measured HCP myelin.** Inspect the native S1200 164k T1w/T2w map on an inflated
surface and the original cut flat surfaces, with a shared color scale.

![HCP S1200 measured myelin in synchronized three-dimensional and native flat views](docs/images/hcp-myelin.jpg)

## Features

- **HCP Myelin** preset: native HCP **fs_LR 164k** cut flat surfaces paired with
  Glasser HCP-MMP1.0 labels and a continuous, measured myelin overlay in 2D and 3D.
  Click **HCP Myelin** in the header. **Map → Atlas regions** switches back to
  categorical parcels while retaining the native HCP geometry. **Surface** switches
  between native folded midthickness and inflated views. Myelin uses Workbench's `videen_style` palette
  and a shared P4–P96 scale, with a T1w/T2w legend and PNG export.
  Click the color scale to choose HCP original, Viridis, Plasma, Inferno, Turbo,
  or Grayscale. Palettes update 2D, 3D, and PNG export together without reloading
  measurements or changing their P4–P96 range; the choice survives page reloads.
  The default source is the native HCP **S1200 MSMAll 164k** map, with **163,842
  vertices per hemisphere**, rather than an interpolation of 32k myelin.
  Glasser categorical labels are resampled from 32k. See [164k provenance](backend/data/hcp164/README.md).
  The separate **HCP32 / R440** dataset remains available in Parcellation.
  It is a different cohort, not a density-only comparison. See [32k provenance](backend/data/hcp32/README.md).
  Reference files are included (~40.6 MB total); restore them with
  `python backend/tools/fetch_hcp164.py` and `python backend/tools/fetch_hcp.py`.
  Open directly at `/?preset=hcp-myelin`; add `&density=32` for the 32k preset.
  Existing FreeSurfer fsaverage modes are also available.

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
- **3D slices**: open **Slices** in the 3D header. Independently enable **Z / Axial**,
  **Y / Coronal**, and **X / Sagittal**, move each section with its slider, reverse
  the retained half with **≤ / ≥**, or use **View** to look straight at the section.
  **Cutaway** clips the brain and caps the cortical ribbon; **Slices only** shows
  complete sections together. **Region colors** toggles section coloring, and
  clicking a section selects its zone in the legend and flat map. Hemisphere
  visibility also applies to sections. Positions survive atlas/surface changes.
  Pial sections use the actual pial-to-white cortical ribbon. Inflated and
  simplified surfaces show intersection contours only. This is a cortical atlas,
  without MRI intensity data or labels for white matter and deep brain structures.

> **Note on flattening method.** HCP Flat and FreeSurfer Flat Patch use native
> cut surfaces with their original connectivity. Cartographic modes project the
> inflated *spherical* cortex (MNE's pre-computed `fsaverage/sphere` surfaces)
> through standard cartographic map projections — the same family of projections
> used to turn the 3D Earth into a 2D world map. This gives the characteristic
> "shrinked/deformed" world-map aesthetic. Volumetric PDE solvers (BEM/FEM) are
> not used; they apply to source localization / forward modeling, not to cortical
> surface flattening.



## Atlas projected onto a head

Open **Head model** in the 3D panel and choose **Demo head** or **Add model…**.
Local GLB, embedded GLTF, OBJ and STL models are supported; source UV coordinates
are not required. Model files remain in the browser.

The atlas uses the anatomical **pial** surface (or HCP **midthickness**), even when
the normal 3D view uses an inflated surface. Its outermost cortical intersection
along each radial direction is projected onto the corresponding scalp position.
A 2048 × 1024 directional raster retains discrete parcel boundaries with nearest
sampling. **Sharp parcel boundaries** adds thin contours between anatomical labels,
including adjacent parcels of the same network color. The flattened 2D atlas, its map projection, pan and rotation do not
supply the scalp pattern. Face, ears and neck are excluded by adjustable cranial
mask planes; the default material is matte for legibility.

Use **Show brain inside translucent head** to check placement. Adjust brain width,
height, depth, position, orientation and scalp coverage to align the template with
your head model; **Model up axis** supports Y-up and Z-up meshes. This is a manual
alignment of a template brain for design, not subject-specific MRI registration.
Schaefer and other cortical atlases work here. SUIT is a cerebellar atlas and
HCP1065 describes white-matter tracts, so neither is substituted for cortical
scalp labels. Selecting them leaves the head plain and explains this in the panel.

**Export head PNG** saves the current camera view with a transparent background.
**Export projected GLB** includes the scalp texture, plain face/neck material,
geometry and alignment metadata; the temporary alignment preview is omitted.

The **Light** menu beside **Head model** selects six HDRI lighting environments:
**Soft Studio**, **Contrast Studio**, **Window Loft**, **Warehouse**, **Open Sky**,
and **Sunlit Room**. Each uses a different captured radiance map for both
illumination and material reflections, rather than tinting a shared light rig.
Open **Head model → Lighting environments** for panorama previews, environment
**exposure (−3 to +3 EV)**, **rotation (0–360°)**, and **World / Camera alignment**.
World alignment keeps light fixed as you orbit; Camera alignment follows the
view. **Show environment background** displays the HDRI panorama; hiding it
keeps the same neutral stage for comparing lighting. **Reset lighting** restores
Soft Studio at 0 EV and 0° in world alignment. Settings persist in this browser.
PNG export captures the lighting with a transparent background. GLB lighting
remains a viewer setting. Switching back to the brain restores its lighting.
The six 1K HDRIs are bundled from [Poly Haven](https://polyhaven.com) under CC0;
see `frontend/public/environments/LICENSE.md`. No external fetch is required
when switching environments. Environment maps are loaded on demand and cached.

The bundled **Infinite / Lee Perry-Smith head scan** is licensed under CC BY 3.0;
see `frontend/public/models/LeePerrySmith_License.txt` and credit its author when
using the demo in published artwork.

## Additional design atlases

The **Atlas** menu groups cortical atlases, **Schaefer 2018**, **SUIT**, and **HCP1065**.

- **Schaefer 2018**: 20 variants — 100 through 1000 parcels in steps of 100,
  each assigned to either 7 or 17 Yeo networks. The counts refer to both
  hemispheres together. Native fsaverage annotations reuse the existing 3D
  surfaces, cartographic projections, FreeSurfer cut flatmap and SVG export.
- **SUIT**: Diedrichsen anatomical lobules, Buckner 7 and 17 networks, and
  King MDTB 10-region parcellation. Uses the authors' 28,935-vertex group
  cerebellar surface and original 56,588-triangle cut flatmap. The whole
  cerebellum is kept together rather than split into cortical hemispheres.
  The native flatmap represents 27 anatomical lobules and 16 of the 17 Buckner
  networks; absent labels are not invented. Full author TSV tables are used
  because the Anatom/Buckner17 GIFTI lookup tables omit their final label.
- **HCP1065**: 87 population-averaged tract bundles from Yeh (2022).
  Up to 24 uniformly selected **real** streamlines per bundle are resampled
  to 48 points in RAS+ millimeters. The 3D view renders closed tubes around
  these trajectories. Axial, coronal and sagittal 2D views use unions of
  projected ribbons, with constrained triangulation retaining their holes.
  These are illustrative display shapes, not measured tract boundaries,
  tract probability maps or a cortical anatomical flattening. Ribbon radius
  is 0.65 mm, tube radius 0.55 mm; the 2D geometry uses 0.0001 mm precision
  before conversion to browser float32 coordinates.

All new datasets support selection, region filtering and transparent SVG
export. The local frontend also applies its existing palettes and bitmap
fills to the new shapes. Controls show only compatible projections/surfaces;
myelin, hemisphere toggles and cortical slices are disabled for SUIT/tracts.

Original files and compact samples are bundled in `backend/data/design/`.
SHA-256 checksums, pinned upstream commits, source URLs and citations are
recorded in each dataset's manifest. Restore missing files with:

```powershell
python backend/tools/fetch_design_atlases.py all
```

The first HCP1065 restore downloads the official ~588 MB TRK archive into
an ignored `raw/` folder. The bundled sample NPZ avoids this download during
normal use. No synthetic trajectories are generated.

Add or refresh these atlases in the standalone static site without rebuilding
its existing geometry assets:

```powershell
python brain-atlas-site/tools/export_design_atlases.py
```

The regular `export_site_data.py` also invokes this additive exporter after
exporting the existing fsaverage/HCP32 sources. Static site assets are built
locally; publishing the hosted site is a separate operation.

Sources and attribution:

- Schaefer et al. (2018), Cerebral Cortex, doi:10.1093/cercor/bhx179.
  [CBIG distribution](https://github.com/ThomasYeoLab/CBIG/tree/master/stable_projects/brain_parcellation/Schaefer2018_LocalGlobal).
- Diedrichsen & Zotow (2015), doi:10.1371/journal.pone.0133402.
  [SUIT flatmap](https://www.diedrichsenlab.org/imaging/suit_flatmap.htm),
  [cerebellar atlas collection](https://github.com/DiedrichsenLab/cerebellar_atlases).
  Atlas definitions additionally cite Diedrichsen et al. (2009), Buckner et al.
  (2011), or King et al. (2019) as applicable.
- Yeh (2022), Nature Communications 13, 4933, doi:10.1038/s41467-022-32595-4.
  [HCP1065 distribution](https://brain.labsolver.org/hcp_trk_atlas.html).
  CC BY-SA 4.0; acknowledge the Human Connectome Project.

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
python -m uvicorn app.main:app --port 8181
```

On first run MNE downloads fsaverage (~700 MB) into your MNE data directory
(`~/mne_data` by default, or `$BRAIN_DATA_DIR` if set). Subsequent runs use the
cache.

Run backend tests:

```bash
python -m pytest tests -q  # from backend/
```

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5190 . The Vite dev server proxies `/api/*` to the backend
on port 8181 (see `frontend/vite.config.ts`).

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
| `GET /api/surface_lowres/{surf}?parc_id=aparc&target_faces=0` | original 3D mesh + per-vertex colors + region ids; positive targets request optional VTK simplification |
| `GET /api/flatmap/{parc_id}?projection=mollweide` | full-res projected uv + faces (large) |
| `GET /api/flatmap_lowres/{parc_id}?projection=mollweide&target=8000` | adjustable-detail flat-map + per-face region ids (used by the UI) |

## How it works

1. **3D**: the default uses the original fsaverage surface: 163,842 vertices and
   up to 327,680 triangles per hemisphere. Zero-area and duplicate source triangles
   are removed during loading. The backend sends positions, triangles,
   colors and region ids, using a versioned disk cache. Optional simplification
   uses VTK; if unavailable, the original anatomy is preserved. The frontend
   computes smooth normals from the original mesh and splits only triangles
   crossing region boundaries at edge midpoints (and the centroid for three
   different labels). Each resulting triangle has one region color and id, so
   borders remain sharp and click selection agrees with the displayed region.
   The **L** and **R** buttons in the 3D header independently hide/show each
   hemisphere. Hidden hemispheres are excluded from picking and focusing, and
   visibility is retained when the atlas or surface changes.

2. **2D flat-map**: spherical projections support 5k–163,842 vertices per
   hemisphere, with native resolution selected by default and a **Full** button.
   The backend projects the sampled sphere vertices and Delaunay-triangulates
   them, assigning each triangle a region id. Anatomical Flat Patch always uses
   its native cut mesh (~148k vertices per hemisphere), compacted without changing
   connectivity or losing source labels. The frontend smooths shared boundaries
   for both colored fills and outlines, pins junctions, and prevents triangle
   flips. Click/hover picking uses the same smoothed geometry. Resolution changes
   retain zoom and pan; layout places the hemispheres side by side. Hold **↺** or
   **↻** to turn the map counterclockwise or clockwise; releasing stops immediately. Rotated fills,
   outlines, labels and picking share one coordinate transform. **Reset** also
   restores the original orientation.
   With **Fills** off, **Width** changes contour thickness from 0.2 to 6 CSS
   pixels. Screen-space line geometry keeps thickness consistent during zoom,
   rotation and panel resizing.
   **Select** toggles map selection: click a region to add it, click again to
   remove it. Unchecked regions stay dimly visible while choosing, including in
   outline mode; finish with **Select** to show only the chosen regions. The
   adjacent **▾** opens the searchable checkbox list with **All** / **None**.
   List and map choices stay synchronized. Dragging still pans the map.
   Filtering applies to fills, contours, labels and picking;
   it persists across projection/resolution changes and resets for a new atlas.
   **SVG** downloads the current map as editable vector paths on a transparent
   background, preserving visible regions, smoothed boundaries, holes, rotation,
   zoom, outlines and labels. Paths include region IDs/names and hemisphere groups.

3. **Sync**: a Zustand store holds the current selection; both views subscribe
   and re-highlight when it changes.

4. **Layout**: both rows fit within the viewport. Dragging a panel's vertical
   edge reallocates height between the rows, while paired panels stay aligned.
   Region lists and details scroll internally; loading progress overlays the
   layout without shifting the views. Saved row proportions adapt to window size.

## Caveats

- The medial wall (corpus-callosum area) has no cortex, so each hemisphere's
  flat-map has a tear/gap at the seam — expected and world-map-like.
- Mollweide/Robinson compress high-latitude cortex horizontally near the poles —
  the intended "deformed world-map" look.
- Full-resolution 3D payloads take longer to load than simplified meshes, but
  preserve the cortical folds and small atlas regions. `target_faces=0` bypasses
  simplification. The 2D resolution control affects only the flat map.

Geometry regression checks:

```bash
python -m pytest backend/tests -q
# From frontend/, with Node.js 22+:
node --experimental-strip-types --test tests/*.test.mjs
```
