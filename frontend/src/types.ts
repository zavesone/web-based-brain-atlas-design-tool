export interface ParcellationMeta {
  id: string;
  label: string;
  description: string;
}

export interface ProjectionMeta {
  id: string;
  label: string;
  description: string;
}

export interface RegionInfo {
  region_id: number;
  local_id: number;
  name: string;
  hemisphere: "lh" | "rh";
  rgba: [number, number, number, number];
  vertex_count: number;
}

export interface HemisphereSurface {
  hemisphere: "lh" | "rh";
  vertices: number[][]; // (N,3)
  faces: number[][]; // (M,3)
  colors: number[][]; // (N,4)
  vertex_region_ids: number[];
}

export interface SurfaceLowResResponse {
  surface: string;
  parc_id: string;
  hemispheres: Record<string, HemisphereSurface>;
}

export interface HemisphereFlatMap {
  hemisphere: "lh" | "rh";
  uv: number[][]; // (N,2)
  faces: number[][]; // (M,3)
  vertex_region_ids: number[];
  face_region_ids: number[];
  vertex_local_ids: number[];
  face_local_ids: number[];
}

export interface FlatMapResponse {
  parc_id: string;
  projection: string;
  n_vertices_per_hemi: number;
  hemispheres: Record<string, HemisphereFlatMap>;
  layout: Record<string, [number, number, number]>;
  regions: RegionInfo[];
}

export type Hemisphere = "lh" | "rh";

export interface Selection {
  regionId: number;
  name: string;
  hemisphere: Hemisphere;
  rgba: [number, number, number, number];
  vertexCount: number;
}