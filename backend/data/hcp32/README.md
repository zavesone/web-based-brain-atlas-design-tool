# HCP fs_LR 32k reference data

Downloaded from the public DiedrichsenLab reference repository:
https://github.com/DiedrichsenLab/fs_LR_32
Pinned revision and SHA-256 digests are in `manifest.json`.
Re-fetch with `python backend/tools/fetch_hcp.py` from the project root.

The two flat surfaces have native cortical cuts and 32,492 source vertices per
hemisphere. Their embedded Workbench provenance records cut resampling of the
Q1-2-3 Related196 reference surface from 164k to 32k. Native triangle connectivity
is retained; there is no new Delaunay triangulation or artificial boundary smoothing.

`Glasser_2016.32k.L/R.label.gii` contains HCP-MMP1.0's 180 areas per hemisphere.
The myelin CIFTI file identifies itself as `HCP_Q1-Q6_R440_MyelinMap_BC`: a
bias-corrected group mean of relative T1w/T2w myelin estimates with 4-sigma outlier
exclusion. This is not the specific 210P or 210V mean shown in BALSA Figure 1.
The embedded display metadata specifies the `videen_style` palette, interpolation,
and positive-value 4th/96th percentile scaling. Percentiles are computed together
over both cortical hemispheres, excluding the CIFTI medial wall. Palette color
stops match Connectome Workbench:
https://github.com/Washington-University/workbench/blob/master/src/Files/PaletteFile.cxx

This is a relative MRI proxy for myelin, not an absolute concentration or percent
myelination. Missing vertices are displayed in neutral gray, not as zero myelin.

Reference: Glasser et al. (2016), A multi-modal parcellation of human cerebral
cortex. Nature 536, 171–178. https://doi.org/10.1038/nature18933

HCP Open Access Data Use Terms apply to HCP data and derived data:
https://www.humanconnectome.org/study/hcp-young-adult/data-use-terms
Use of this local viewer does not accept terms on behalf of a user or sign into BALSA.
Users must follow applicable HCP terms, cite the relevant methods and acknowledge
HCP when publicly presenting work benefiting from these data. The public reference
repository has no separate license file; this project does not relicense its data.

Required HCP acknowledgment:
"Data were provided [in part] by the Human Connectome Project, WU-Minn Consortium
(Principal Investigators: David Van Essen and Kamil Ugurbil; 1U54MH091657) funded
by the 16 NIH Institutes and Centers that support the NIH Blueprint for Neuroscience
Research; and by the McDonnell Center for Systems Neuroscience at Washington University."
