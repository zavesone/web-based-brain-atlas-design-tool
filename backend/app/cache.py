from __future__ import annotations

import os
import pickle
import gzip
import tempfile
from pathlib import Path
from typing import Any, Callable

# Directory for storing pre-calculated flatmaps and surface decimation data on disk
CACHE_DIR = Path(__file__).parent.parent / "disk_cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)


def disk_cache(prefix: str):
    """Decorator to transparently cache function results to disk."""
    def decorator(func: Callable):
        def wrapper(*args, **kwargs):
            # Create a unique cache key based on function arguments
            arg_str = "_".join(str(a) for a in args)
            kw_str = "_".join(f"{k}={v}" for k, v in sorted(kwargs.items()))
            key = f"{prefix}_{arg_str}_{kw_str}".strip("_").replace("/", "_").replace("\\", "_")
            cache_file = CACHE_DIR / f"{key}.pkl.gz"

            if cache_file.exists():
                try:
                    with gzip.open(cache_file, "rb") as f:
                        return pickle.load(f)
                except Exception as e:
                    print(f"[disk_cache] Error reading {cache_file}: {e}")

            result = func(*args, **kwargs)

            temporary_path = None
            try:
                # Native 164k payloads are large. Fast compression avoids making
                # first load wait for a maximum-compression cache write. Publish
                # atomically so concurrent requests never read a partial file.
                with tempfile.NamedTemporaryFile(dir=CACHE_DIR, suffix=".tmp", delete=False) as temporary:
                    temporary_path = Path(temporary.name)
                with gzip.open(temporary_path, "wb", compresslevel=1) as f:
                    pickle.dump(result, f, protocol=pickle.HIGHEST_PROTOCOL)
                os.replace(temporary_path, cache_file)
            except Exception as e:
                print(f"[disk_cache] Error writing {cache_file}: {e}")
            finally:
                if temporary_path is not None:
                    temporary_path.unlink(missing_ok=True)

            return result
        return wrapper
    return decorator
