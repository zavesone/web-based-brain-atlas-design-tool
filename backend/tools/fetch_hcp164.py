"""Fetch native 164k HCP myelin, cut surfaces and S1200 reference geometry."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
from urllib.request import urlopen

HCP_REV = "6d695803a342f51660a381f703d0e22b2ffe4779"
RIKEN_REV = "36b1705ce0d3eaabcdb6fe36275b8b806fabc53d"
HCP = f"https://raw.githubusercontent.com/Washington-University/HCPpipelines/{HCP_REV}/global/templates"
RIKEN = f"https://raw.githubusercontent.com/RIKEN-BCIL/bcil/{RIKEN_REV}/data/HCP-S1200/MNINonLinear"
DEST = Path(__file__).resolve().parents[1] / "data" / "hcp164"
URLS = {}
for hemi in "LR":
    for name in (f"colin.cerebral.{hemi}.flat.164k_fs_LR.surf.gii",
                 f"fsaverage.{hemi}_LR.spherical_std.164k_fs_LR.surf.gii"):
        URLS[name] = f"{HCP}/standard_mesh_atlases/{name}"
    for surf in ("inflated", "midthickness"):
        name = f"S1200.{hemi}.{surf}_MSMAll.164k_fs_LR.surf.gii"
        URLS[name] = f"{RIKEN}/{name}"
name = "S1200.MyelinMap_BC_MSMAll.164k_fs_LR.dscalar.nii"
URLS[name] = f"{HCP}/StructuralQC/{name}"

def fetch(item):
    name, url = item
    with urlopen(url, timeout=90) as response:
        data = response.read()
    (DEST / name).write_bytes(data)
    return name, {"url": url, "sha256": sha256(data).hexdigest(), "bytes": len(data)}

if __name__ == "__main__":
    DEST.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        files = dict(pool.map(fetch, URLS.items()))
    manifest = {"hcp_revision": HCP_REV, "riken_revision": RIKEN_REV, "files": files,
                "scalar": "Native HCP S1200 MSMAll 164k myelin; not interpolated from 32k",
                "labels": "Glasser 32k labels resampled by nearest neighbour on fs_LR spheres",
                "hcp_terms": "https://www.humanconnectome.org/study/hcp-young-adult/data-use-terms"}
    (DEST / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"Fetched {len(files)} files ({sum(f['bytes'] for f in files.values()):,} bytes)")
