"""Fetch pinned official Schaefer/SUIT data and prepare HCP1065 display samples.

Run: python backend/tools/fetch_design_atlases.py [schaefer|suit|tracts|all]
HCP1065's original TRK archive is ~588 MB; only the compact samples are bundled.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import gzip
import io
import json
import sys
import urllib.request
import zipfile

import nibabel as nib
import numpy as np

ROOT = Path(__file__).resolve().parents[1] / "data" / "design"
ROOT.mkdir(parents=True, exist_ok=True)
CBIG = "634f676630929a71297852d01dd92a287103e861"
SUITPY = "3d20055022e5339687f412da92979520c7568da2"
CEREB = "6857dfa732de6dd60c94da2f84d0b15ccf316618"


def download(url, dest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not dest.exists():
        tmp = dest.with_suffix(dest.suffix + ".part")
        print("Fetching", dest.name, flush=True)
        urllib.request.urlretrieve(url, tmp)
        tmp.replace(dest)
    return {"file": dest.relative_to(ROOT).as_posix(), "url": url,
            "sha256": hashlib.sha256(dest.read_bytes()).hexdigest()}


def schaefer():
    base = f"https://raw.githubusercontent.com/ThomasYeoLab/CBIG/{CBIG}/stable_projects/brain_parcellation/Schaefer2018_LocalGlobal/Parcellations/FreeSurfer5.3/fsaverage/label/"
    jobs = [(base + name, ROOT / "schaefer" / name)
            for count in range(100, 1001, 100) for networks in (7, 17) for hemi in ("lh", "rh")
            for name in [f"{hemi}.Schaefer2018_{count}Parcels_{networks}Networks_order.annot"]]
    with ThreadPoolExecutor(max_workers=4) as pool:
        records = list(pool.map(lambda job: download(*job), jobs))
    records.append(download(f"https://raw.githubusercontent.com/ThomasYeoLab/CBIG/{CBIG}/LICENSE.md", ROOT / "schaefer" / "LICENSE.md"))
    write_manifest("schaefer", {"commit": CBIG, "files": records,
        "source": "https://github.com/ThomasYeoLab/CBIG/tree/master/stable_projects/brain_parcellation/Schaefer2018_LocalGlobal",
        "citation": "Schaefer et al. (2018), Cerebral Cortex. doi:10.1093/cercor/bhx179"})


def suit():
    records = []
    for name in ("FLAT.surf.gii", "PIAL_SUIT.surf.gii", "WHITE_SUIT.surf.gii"):
        records.append(download(f"https://raw.githubusercontent.com/DiedrichsenLab/SUITPy/{SUITPY}/SUITPy/surfaces/{name}", ROOT / "suit" / name))
    for folder, name in [("Diedrichsen_2009", "Anatom"), ("Buckner_2011", "Buckner7"),
                         ("Buckner_2011", "Buckner17"), ("King_2019", "MDTB10")]:
        filename = f"atl-{name}_dseg.label.gii"
        records.append(download(f"https://raw.githubusercontent.com/DiedrichsenLab/cerebellar_atlases/{CEREB}/{folder}/{filename}", ROOT / "suit" / filename))
        records.append(download(f"https://raw.githubusercontent.com/DiedrichsenLab/cerebellar_atlases/{CEREB}/{folder}/atl-{name}.tsv", ROOT / "suit" / f"atl-{name}.tsv"))
    records.append(download(f"https://raw.githubusercontent.com/DiedrichsenLab/SUITPy/{SUITPY}/LICENSE", ROOT / "suit" / "SUITPy-LICENSE"))
    write_manifest("suit", {"surface_commit": SUITPY, "atlas_commit": CEREB, "files": records,
        "source": "https://www.diedrichsenlab.org/imaging/suit_flatmap.htm",
        "citation": "Diedrichsen & Zotow (2015). doi:10.1371/journal.pone.0133402",
        "description": "Native SUIT whole-cerebellum group surfaces; not an individual folial reconstruction. Anatomical lobules (Diedrichsen 2009), Buckner 7/17 networks (2011), MDTB 10 regions (King 2019)."})


def resample(line, n=48):
    distances = np.r_[0, np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))]
    unique = np.r_[True, np.diff(distances) > 1e-6]
    if distances[-1] < 1e-3:
        return None
    return np.column_stack([np.interp(np.linspace(0, distances[-1], n), distances[unique], line[unique, axis]) for axis in range(3)]).astype(np.float32)


def tracts():
    url = "https://github.com/data-others/atlas/releases/download/hcp1065/hcp1065_avg_tracts_trk.zip"
    archive = ROOT / "raw" / "hcp1065_avg_tracts_trk.zip"
    source = download(url, archive)
    bundles, arrays = [], {}
    with zipfile.ZipFile(archive) as z:
        for member in sorted(z.namelist()):
            if not member.lower().endswith((".trk", ".trk.gz")):
                continue
            raw = z.read(member)
            if member.endswith(".gz"):
                raw = gzip.decompress(raw)
            with io.BytesIO(raw) as stream:
                trk = nib.streamlines.TrkFile.load(stream, lazy_load=True)
                count = int(trk.header["nb_streamlines"])
                if not count:
                    raise ValueError(f"No streamline count in {member}")
                # Uniform, deterministic source indices; real trajectories in RAS+ mm.
                indices = np.unique(np.linspace(0, count - 1, min(24, count)).astype(int))
                chosen = set(indices.tolist())
                samples = [resample(np.asarray(line)) for i, line in enumerate(trk.streamlines) if i in chosen]
                samples = [line for line in samples if line is not None]
                if not samples:
                    continue
                key = f"bundle_{len(bundles)}"
                arrays[key] = np.stack(samples)
                bundles.append({"key": key, "name": Path(member).name.replace(".gz", "").replace(".trk", ""), "source_streamlines": count,
                                "display_streamlines": len(samples), "source_indices": indices.tolist()})
                print("Tract", bundles[-1]["name"], count, "->", len(samples), flush=True)
    if not bundles:
        raise ValueError("Archive contains no tract bundles")
    dest = ROOT / "tracts" / "hcp1065-samples.npz"
    dest.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(dest, **arrays)
    write_manifest("tracts", {"source": "https://brain.labsolver.org/hcp_trk_atlas.html", "archive": source,
        "sample_sha256": hashlib.sha256(dest.read_bytes()).hexdigest(), "bundles": bundles,
        "citation": "Yeh (2022), Nature Communications 13, 4933. doi:10.1038/s41467-022-32595-4",
        "license": "CC BY-SA 4.0; acknowledge the Human Connectome Project.",
        "description": "Population-averaged HCP1065 atlas. Up to 24 uniformly selected real streamlines per bundle, resampled to 48 points in RAS+ mm. Display tubes and 2D ribbons are illustrative render geometry, not tract volume/probability estimates."})


def write_manifest(name, value):
    (ROOT / name / "manifest.json").write_text(json.dumps(value, indent=2), encoding="utf-8")


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "all"
    for name, fn in [("schaefer", schaefer), ("suit", suit), ("tracts", tracts)]:
        if mode in (name, "all"):
            fn()
