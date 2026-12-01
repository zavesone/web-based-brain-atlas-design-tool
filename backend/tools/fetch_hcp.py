"""Fetch the pinned public fs_LR 32k reference dataset used by the HCP viewer."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
from urllib.request import urlopen

REVISION = "8ad85c20b95dcab5c8935a85eeb634b35db833ae"
BASE = f"https://raw.githubusercontent.com/DiedrichsenLab/fs_LR_32/{REVISION}"
DEST = Path(__file__).resolve().parents[1] / "data" / "hcp32"
FILES = [f"fs_LR.32k.{h}.{s}.surf.gii" for h in "LR"
         for s in ("flat", "pial", "white", "inflated", "sphere")]
FILES += [f"Glasser_2016.32k.{h}.label.gii" for h in "LR"]
FILES += ["fs_LR.32k.LR.MyelinMap_BC.dscalar.nii"]

def fetch(name):
    with urlopen(f"{BASE}/{name}", timeout=90) as response:
        data = response.read()
    (DEST / name).write_bytes(data)
    return name, {"sha256": sha256(data).hexdigest(), "bytes": len(data)}

if __name__ == "__main__":
    DEST.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        files = dict(pool.map(fetch, FILES))
    manifest = {"repository": "https://github.com/DiedrichsenLab/fs_LR_32",
                "revision": REVISION, "files": files,
                "reference": "https://doi.org/10.1038/nature18933",
                "hcp_terms": "https://www.humanconnectome.org/study/hcp-young-adult/data-use-terms"}
    (DEST / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"Fetched {len(files)} files ({sum(f['bytes'] for f in files.values()):,} bytes)")
