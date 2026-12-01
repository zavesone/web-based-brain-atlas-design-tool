import type {
  FlatMapResponse,
  ParcellationMeta,
  ProjectionMeta,
  SurfaceLowResResponse,
} from "./types";

const API_BASE =
  (import.meta.env.VITE_API_BASE as string | undefined) ?? "";

async function getJSONWithProgress<T>(
  path: string,
  onProgress?: (percent: number, loadedBytes: number) => void,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { signal });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`GET ${path} -> ${res.status}: ${text}`);
  }

  const contentLength = res.headers.get("Content-Length");
  const total = contentLength ? parseInt(contentLength, 10) : 0;

  if (!res.body || (!total && !onProgress)) {
    return (await res.json()) as T;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      loaded += value.length;
      if (onProgress) {
        const pct = total ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
        onProgress(pct, loaded);
      }
    }
  }

  // Combine chunks and decode string for JSON.parse
  const combined = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.length;
  }
  const text = new TextDecoder("utf-8").decode(combined);
  if (onProgress) onProgress(100, loaded);
  return JSON.parse(text) as T;
}

export function listParcellations(): Promise<ParcellationMeta[]> {
  return getJSONWithProgress("/api/parcellations");
}

export function listProjections(): Promise<ProjectionMeta[]> {
  return getJSONWithProgress("/api/projections");
}

export function getSurfaceLowRes(
  surface: string,
  parcId: string,
  targetFaces = 0,
  onProgress?: (pct: number) => void,
  overlay: "regions" | "myelin" = "regions",
  signal?: AbortSignal,
): Promise<SurfaceLowResResponse> {
  const q = new URLSearchParams({
    parc_id: parcId,
    target_faces: String(targetFaces),
    overlay,
  });
  return getJSONWithProgress(`/api/surface_lowres/${surface}?${q.toString()}`, onProgress, signal);
}

export function getFlatMap(
  parcId: string,
  projection: string,
  target = 15000,
  onProgress?: (pct: number) => void,
  overlay: "regions" | "myelin" = "regions",
  signal?: AbortSignal,
): Promise<FlatMapResponse> {
  const q = new URLSearchParams({
    projection,
    target: String(target),
    overlay,
  });
  return getJSONWithProgress(`/api/flatmap_lowres/${parcId}?${q.toString()}`, onProgress, signal);
}
