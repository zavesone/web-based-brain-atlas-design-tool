export interface ParcellationMeta {
  id: string;
  label: string;
  description: string;
  kind?: "cortex" | "cerebellum" | "tracts";
  family?: string;
  projections?: string[] | null;
  source?: string | null;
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
  hemisphere: Hemisphere;
  rgba: [number, number, number, number];
  vertex_count: number;
}

export interface HemisphereSurface {
  continuous_colors?: boolean;
  scalar_values?: (number | null)[];
  hemisphere: Hemisphere;
  vertices: number[][]; // (N,3)
  faces: number[][]; // (M,3)
  colors: number[][]; // (N,4)
  vertex_region_ids: number[];
  white_vertices?: number[][]; // inner cortical boundary, pial vertex order
}

export interface SurfaceLowResResponse {
  scalar?: ScalarMapInfo;
  surface: string;
  parc_id: string;
  hemispheres: Record<string, HemisphereSurface>;
}

export interface HemisphereFlatMap {
  colors?: number[][];
  scalar_values?: (number | null)[];
  hemisphere: Hemisphere;
  uv: number[][]; // (N,2)
  faces: number[][]; // (M,3)
  vertex_region_ids: number[];
  face_region_ids: number[];
  vertex_local_ids: number[];
  face_local_ids: number[];
}

export interface FlatMapResponse {
  overlay?: "regions" | "myelin";
  scalar?: ScalarMapInfo | null;
  parc_id: string;
  projection: string;
  n_vertices_per_hemi: number;
  hemispheres: Record<string, HemisphereFlatMap>;
  layout: Record<string, [number, number, number]>;
  regions: RegionInfo[];
}

export interface ScalarMapInfo {
  cohort: string;
  density: number;
  label: string;
  units: string;
  range: [number, number];
  percentiles: [number, number];
  palette: string;
  stops: number[][];
  source: string;
  description: string;
}

export type Hemisphere = "lh" | "rh" | "whole";

export interface Selection {
  regionId: number;
  name: string;
  hemisphere: Hemisphere;
  rgba: [number, number, number, number];
  vertexCount: number;
}
