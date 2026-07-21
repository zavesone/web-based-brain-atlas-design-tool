from __future__ import annotations

import os
from pathlib import Path

import mne


def get_data_dir() -> Path:
    """Resolve the MNE data directory.

    Honors the BRAIN_DATA_DIR env var; otherwise falls back to MNE's default.
    """
    env = os.environ.get("BRAIN_DATA_DIR")
    if env:
        p = Path(env)
        p.mkdir(parents=True, exist_ok=True)
        return p
    return Path(mne.get_config("MNE_DATA", str(Path.home() / "mne_data")))


def get_subjects_dir() -> Path:
    """Return the subjects_dir containing fsaverage."""
    return get_data_dir() / "MNE-fsaverage-data"


def ensure_fsaverage() -> str:
    """Ensure fsaverage is downloaded and return the subject directory path."""
    subjects_dir = str(get_subjects_dir())
    return mne.datasets.fetch_fsaverage(subjects_dir=subjects_dir, verbose=False)


def fsaverage_dir() -> Path:
    """Return the fsaverage subject directory as a Path (without re-fetching)."""
    return get_subjects_dir() / "fsaverage"