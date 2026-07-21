import type {
  FlatMapResponse,
  ParcellationMeta,
  ProjectionMeta,
  SurfaceLowResResponse,
} from "./types";

const API_BASE =
  (import.meta.env.VITE_API_BASE as string | undefined) ?? "";

async function getJSON<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`);
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`GET ${path} -> ${res.status}: ${text}`);
  }
  return (await res.json()) as T;
}

export function listParcellations(): Promise<ParcellationMeta[]> {
  return getJSON("/api/parcellations");
}

export function listProjections(): Promise<ProjectionMeta[]> {
  return getJSON("/api/projections");
}

export function getSurfaceLowRes(
  surface: string,
  parcId: string,
  targetFaces = 40000,
): Promise<SurfaceLowResResponse> {
  const q = new URLSearchParams({
    parc_id: parcId,
    target_faces: String(targetFaces),
  });
  return getJSON(`/api/surface_lowres/${surface}?${q.toString()}`);
}

export function getFlatMap(
  parcId: string,
  projection: string,
  target = 50000,
): Promise<FlatMapResponse> {
  const q = new URLSearchParams({
    projection,
    target: String(target),
  });
  return getJSON(`/api/flatmap_lowres/${parcId}?${q.toString()}`);
}