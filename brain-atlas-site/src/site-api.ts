import type { FlatMapResponse, ParcellationMeta, ProjectionMeta, RegionInfo, ScalarMapInfo, SurfaceLowResResponse } from "./types";

type Source = "fsaverage" | "hcp32" | "suit" | "tracts";
type NumericArray = Float32Array | Float64Array | Uint32Array;
type BinaryAsset = Record<string, { values: NumericArray; shape: number[] }>;
interface AtlasData { source: Source; labels: string; regions: RegionInfo[] }
interface SiteData {
  version: number;
  parcellations: ParcellationMeta[];
  projections: ProjectionMeta[];
  atlases: Record<string, AtlasData>;
  surfaces: Record<Source, Record<string, string>>;
  maps: Record<Source, Record<string, Record<string, { asset: string; labels?: string; layout: Record<string, [number, number, number]> }>>>;
  resolutions: Record<Source, number[]>;
  myelin: { asset: string; scalar: ScalarMapInfo };
}

let manifestPromise: Promise<SiteData> | undefined;
const pendingAssets = new Map<string, Promise<BinaryAsset>>();
const assetCache = new Map<string, { asset: BinaryAsset; bytes: number }>();
let cachedBytes = 0;
const CACHE_LIMIT = 48 * 1024 * 1024;

async function manifest(): Promise<SiteData> {
  manifestPromise ??= fetch("/data/manifest.json").then(async response => {
    if (!response.ok) throw new Error(`Atlas data could not load (${response.status}).`);
    const data = await response.json() as SiteData;
    if (data.version !== 1) throw new Error("This atlas data version is unsupported. Reload the page.");
    return data;
  }).catch(error => { manifestPromise = undefined; throw error; });
  return manifestPromise;
}

function decode(buffer: ArrayBuffer): BinaryAsset {
  const headerLength = new DataView(buffer).getUint32(0, true);
  const descriptors = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength))) as
    Record<string, { offset: number; dtype: string; shape: number[] }>;
  const base = Math.ceil((4 + headerLength) / 8) * 8;
  const result: BinaryAsset = {};
  for (const [key, field] of Object.entries(descriptors)) {
    const count = field.shape.reduce((a, b) => a * b, 1);
    const start = base + field.offset;
    const values = field.dtype === "<f4" ? new Float32Array(buffer, start, count)
      : field.dtype === "<f8" ? new Float64Array(buffer, start, count)
      : field.dtype === "<u4" ? new Uint32Array(buffer, start, count)
      : undefined;
    if (!values) throw new Error(`Unsupported atlas field ${field.dtype}.`);
    result[key] = { values, shape: field.shape };
  }
  return result;
}

async function binary(path: string): Promise<BinaryAsset> {
  const cached = assetCache.get(path);
  if (cached) {
    assetCache.delete(path);
    assetCache.set(path, cached);
    return cached.asset;
  }
  let promise = pendingAssets.get(path);
  if (!promise) {
    promise = (async () => {
      const response = await fetch(path);
      if (!response.ok) throw new Error(`Atlas asset could not load (${response.status}): ${path}`);
      const compressed = await response.arrayBuffer();
      const magic = new Uint8Array(compressed, 0, Math.min(2, compressed.byteLength));
      const buffer = magic[0] === 31 && magic[1] === 139
        ? await new Response(new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()
        : compressed;
      const asset = decode(buffer);
      if (buffer.byteLength <= CACHE_LIMIT) {
        while (cachedBytes + buffer.byteLength > CACHE_LIMIT && assetCache.size) {
          const key = assetCache.keys().next().value!;
          cachedBytes -= assetCache.get(key)!.bytes;
          assetCache.delete(key);
        }
        cachedBytes += buffer.byteLength;
        assetCache.set(path, { asset, bytes: buffer.byteLength });
      }
      return asset;
    })().finally(() => pendingAssets.delete(path));
    pendingAssets.set(path, promise);
  }
  return promise;
}

async function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  signal.throwIfAborted();
  let abort: () => void = () => {};
  const interrupted = new Promise<never>((_, reject) => {
    abort = () => reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    signal.addEventListener("abort", abort, { once: true });
  });
  try { return await Promise.race([promise, interrupted]); }
  finally { signal.removeEventListener("abort", abort); }
}

function rows(asset: BinaryAsset, key: string): number[][] {
  const { values, shape } = asset[key];
  const width = shape[1];
  const result = new Array<number[]>(shape[0]);
  for (let i = 0; i < result.length; i++) {
    const row = new Array<number>(width);
    for (let j = 0; j < width; j++) row[j] = values[i * width + j];
    result[i] = row;
  }
  return result;
}

function validate(data: SiteData, parcId: string, projection?: string, overlay = "regions"): AtlasData {
  const atlas = data.atlases[parcId];
  if (!atlas) throw new Error(`Unknown parcellation '${parcId}'.`);
  if (overlay !== "regions" && overlay !== "myelin") throw new Error(`Unknown map layer '${overlay}'.`);
  if (overlay === "myelin" && atlas.source !== "hcp32") throw new Error("Myelin requires the native HCP fs_LR 32k atlas.");
  if (projection && !data.maps[atlas.source][projection]) throw new Error(`Projection '${projection}' is unavailable for this atlas.`);
  return atlas;
}

export async function listParcellations(): Promise<ParcellationMeta[]> { return (await manifest()).parcellations; }
export async function listProjections(): Promise<ProjectionMeta[]> { return (await manifest()).projections; }

export async function getSurfaceLowRes(
  surface: string, parcId: string, targetFaces = 0, onProgress?: (pct: number) => void,
  overlay: "regions" | "myelin" = "regions", signal?: AbortSignal,
): Promise<SurfaceLowResResponse> {
  signal?.throwIfAborted();
  if (targetFaces !== 0) throw new Error("The hosted atlas preserves native surface detail; mesh simplification is unavailable.");
  onProgress?.(0);
  const data = await abortable(manifest(), signal);
  const atlas = validate(data, parcId, undefined, overlay);
  const path = data.surfaces[atlas.source][surface];
  if (!path) throw new Error(`Unknown surface '${surface}'.`);
  const [geometry, labels, myelin] = await abortable(Promise.all([
    binary(path), binary(atlas.labels), overlay === "myelin" ? binary(data.myelin.asset) : Promise.resolve(null),
  ]), signal);
  onProgress?.(75);
  const palette = new Map(atlas.regions.map(r => [r.region_id, r.rgba]));
  const response: SurfaceLowResResponse = { surface, parc_id: parcId, hemispheres: {} };
  for (const hemi of Object.keys(labels)) {
    const regionIds = Array.from(labels[hemi].values);
    response.hemispheres[hemi] = {
      hemisphere: hemi as RegionInfo["hemisphere"],
      vertices: rows(geometry, hemi + "_vertices"), faces: rows(geometry, hemi + "_faces"),
      vertex_region_ids: regionIds,
      colors: myelin ? rows(myelin, hemi + "_colors") : regionIds.map(id => (palette.get(id) ?? [0.6, 0.6, 0.6, 1]).map(Math.fround)),
      continuous_colors: overlay === "myelin",
      ...(myelin ? { scalar_values: Array.from(myelin[hemi + "_values"].values, value => Number.isFinite(value) ? value : null) } : {}),
      ...(surface === "pial" && geometry[hemi + "_white"] ? { white_vertices: rows(geometry, hemi + "_white") } : {}),
    };
  }
  signal?.throwIfAborted();
  onProgress?.(100);
  return response;
}

export async function getFlatMap(
  parcId: string, projection: string, target = 15000, onProgress?: (pct: number) => void,
  overlay: "regions" | "myelin" = "regions", signal?: AbortSignal,
): Promise<FlatMapResponse> {
  signal?.throwIfAborted();
  onProgress?.(0);
  const data = await abortable(manifest(), signal);
  const atlas = validate(data, parcId, projection, overlay);
  const native = projection === "flat_patch" || projection === "hcp_flat" || atlas.source === "suit" || atlas.source === "tracts";
  const definition = data.maps[atlas.source][projection][native ? "native" : String(Math.min(target, data.resolutions[atlas.source].at(-1)!))];
  if (!definition) throw new Error(`Unsupported map resolution ${target}.`);
  const [geometry, labels, myelin] = await abortable(Promise.all([
    binary(definition.asset), binary(definition.labels ?? atlas.labels), overlay === "myelin" ? binary(data.myelin.asset) : Promise.resolve(null),
  ]), signal);
  onProgress?.(75);
  const response: FlatMapResponse = {
    parc_id: parcId, projection, overlay, scalar: myelin ? data.myelin.scalar : null,
    n_vertices_per_hemi: Math.max(...Object.keys(labels).map(hemi => geometry[hemi + "_uv"].shape[0])),
    hemispheres: {}, layout: definition.layout, regions: atlas.regions,
  };
  for (const hemi of Object.keys(labels)) {
    const sourceIds = geometry[hemi + "_indices"].values;
    const vertexIds = Array.from(sourceIds, id => labels[hemi].values[id]);
    const faces = rows(geometry, hemi + "_faces");
    const faceIds = faces.map(([i, j, k]) => {
      // Same sorted majority/tie rule as the original NumPy implementation.
      let a = vertexIds[i], b = vertexIds[j], c = vertexIds[k];
      if (a > b) [a, b] = [b, a];
      if (b > c) [b, c] = [c, b];
      if (a > b) [a, b] = [b, a];
      if (a === 0 && b === 0 && c !== 0) return c;
      const countA = 1 + Number(b === a) + Number(c === a);
      const countB = 1 + Number(c === b);
      return countA >= countB && a !== 0 ? a : b !== 0 ? b : 0;
    });
    const local = new Map(atlas.regions.filter(r => r.hemisphere === hemi).map(r => [r.region_id, r.local_id + 1]));
    response.hemispheres[hemi] = {
      hemisphere: hemi as RegionInfo["hemisphere"], uv: rows(geometry, hemi + "_uv"), faces,
      vertex_region_ids: vertexIds, face_region_ids: faceIds,
      vertex_local_ids: vertexIds.map(id => local.get(id) ?? 0),
      face_local_ids: faceIds.map(id => local.get(id) ?? 0),
    };
    if (myelin) {
      const colors = myelin[hemi + "_colors"].values;
      const values = myelin[hemi + "_values"].values;
      response.hemispheres[hemi].colors = Array.from(sourceIds, id => [colors[id * 4], colors[id * 4 + 1], colors[id * 4 + 2], colors[id * 4 + 3]]);
      response.hemispheres[hemi].scalar_values = Array.from(sourceIds, id => Number.isFinite(values[id]) ? values[id] : null);
    }
  }
  signal?.throwIfAborted();
  onProgress?.(100);
  return response;
}
