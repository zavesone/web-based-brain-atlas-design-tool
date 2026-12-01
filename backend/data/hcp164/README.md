# Native HCP 164k dataset

This dataset contains **163,842 source vertices per cortical hemisphere**.
Myelin is read directly from
`S1200.MyelinMap_BC_MSMAll.164k_fs_LR.dscalar.nii` in the official
Washington-University HCPpipelines repository. It is **not** upsampled from the
R440 32k dataset. The original CIFTI brain models contain 149,141 left and
149,120 right cortical measurements, with the medial wall excluded.

Native flat/sphere surfaces are provided by HCPpipelines. Native S1200 MSMAll
inflated/midthickness surfaces are mirrored in the RIKEN-BCIL reference dataset.
Midthickness is a folded surface between the white and pial boundaries; it is
labelled explicitly in the UI and is not presented as a pial/white cortical ribbon.
Flat surfaces retain original cuts and triangles, around 149k used vertices per
hemisphere. No 2D Delaunay triangulation is applied to native flat surfaces.

The 180 Glasser area labels per hemisphere are nearest-neighbour resampled from
the project's 32k Glasser labels on the corresponding normalized fs_LR spheres.
These categorical region boundaries are not an independently acquired 164k
parcellation. The measured myelin and surface geometry are native 164k.
The UI, export legend, and scalar metadata identify **HCP S1200 / 164k**.
Choosing 32k selects the separate **HCP R440** dataset, so this is a cohort change,
not a density-only comparison of one map.

Palette/scaling match the original CIFTI metadata: interpolated `videen_style`,
positive-data percentiles P4–P96, computed over both cortical hemispheres.
Missing measurements are neutral gray and remain null in JSON.

Pinned source URLs and SHA-256 digests: `manifest.json`.
Restore files: `python backend/tools/fetch_hcp164.py` from the project root.

Sources:
- https://github.com/Washington-University/HCPpipelines/tree/master/global/templates/StructuralQC
- https://github.com/Washington-University/HCPpipelines/tree/master/global/templates/standard_mesh_atlases
- https://github.com/RIKEN-BCIL/bcil/tree/master/data/HCP-S1200/MNINonLinear

HCP Open Access Data Use Terms and publication acknowledgments apply:
https://www.humanconnectome.org/study/hcp-young-adult/data-use-terms
See the full acknowledgment in `../hcp32/README.md`. This project does not
relicense HCP data or accept terms on behalf of the user.
