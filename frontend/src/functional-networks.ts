import type { RegionInfo } from "./types";

// Original Yeo numbering (including Control C = 11 and Default A = 16):
// https://github.com/ThomasYeoLab/CBIG/tree/master/stable_projects/brain_parcellation/Yeo2011_fcMRI_clustering/1000subjects_reference
const YEO7 = [
  ["Visual", "VIS", "Зрительная сеть"],
  ["Somatomotor", "SMN", "Сенсомоторная сеть"],
  ["Dorsal Attention", "DAN", "Дорсальная сеть внимания"],
  ["Salience / Ventral Attention", "SAL/VAN", "Сеть значимости и вентрального внимания"],
  ["Limbic", "LIM", "Лимбическая сеть"],
  ["Control", "FPN", "Фронтопариетальная сеть контроля"],
  ["Default Mode", "DMN", "Сеть пассивного режима"],
] as const;
const YEO17 = [
  ["Visual Central (A)", "VIS-A", "Центральная зрительная сеть"],
  ["Visual Peripheral (B)", "VIS-B", "Периферическая зрительная сеть"],
  ["Somatomotor A", "SMN-A", "Сенсомоторная сеть A"],
  ["Somatomotor B", "SMN-B", "Сенсомоторная сеть B"],
  ["Dorsal Attention A", "DAN-A", "Дорсальное внимание A"],
  ["Dorsal Attention B", "DAN-B", "Дорсальное внимание B"],
  ["Salience / Ventral Attention A", "SAL/VAN-A", "Значимость / вентральное внимание A"],
  ["Salience / Ventral Attention B", "SAL/VAN-B", "Значимость / вентральное внимание B"],
  ["Limbic A", "LIM-A", "Лимбическая сеть A"],
  ["Limbic B", "LIM-B", "Лимбическая сеть B"],
  ["Control C", "FPN-C", "Фронтопариетальный контроль C"],
  ["Control A", "FPN-A", "Фронтопариетальный контроль A"],
  ["Control B", "FPN-B", "Фронтопариетальный контроль B"],
  ["Temporal Parietal", "TP", "Височно-теменная сеть"],
  ["Default Mode C", "DMN-C", "Пассивный режим C"],
  ["Default Mode A", "DMN-A", "Пассивный режим A"],
  ["Default Mode B", "DMN-B", "Пассивный режим B"],
] as const;

export interface FunctionalNetwork {
  id: number;
  name: string;
  abbreviation: string;
  description: string;
  regions: RegionInfo[];
}

export const isFunctionalAtlas = (id: string): boolean => id === "Yeo7" || id === "Yeo17";

export function functionalNetworkInfo(atlas: string, regionName: string): Omit<FunctionalNetwork, "regions"> | null {
  const count = atlas === "Yeo7" ? 7 : atlas === "Yeo17" ? 17 : 0;
  const match = regionName.match(/^(7|17)Networks_(\d+)(?:-(lh|rh))?$/i);
  if (!match || Number(match[1]) !== count) return null;
  const id = Number(match[2]);
  const entry = (count === 7 ? YEO7 : YEO17)[id - 1];
  return entry ? { id, name: entry[0], abbreviation: entry[1], description: entry[2] } : null;
}

export function functionalNetworks(atlas: string, regions: RegionInfo[]): FunctionalNetwork[] {
  const groups = new Map<number, FunctionalNetwork>();
  for (const r of regions) {
    const info = functionalNetworkInfo(atlas, r.name);
    if (!info || r.vertex_count <= 0 || r.rgba[3] <= 0) continue;
    if (!groups.has(info.id)) groups.set(info.id, { ...info, regions: [] });
    groups.get(info.id)!.regions.push(r);
  }
  return [...groups.values()].sort((a,b) => a.id - b.id);
}

export function networkDisplayName(atlas: string, original: string): string {
  const info = functionalNetworkInfo(atlas, original);
  if (!info) return original;
  const hemi = original.match(/-(lh|rh)$/i)?.[1];
  return `${info.name} · ${info.abbreviation}${hemi ? ` (${hemi.toLowerCase() === "lh" ? "L" : "R"})` : ""}`;
}

export function toggleNetworkRegions(ids: ReadonlySet<number> | null, network: FunctionalNetwork, all: FunctionalNetwork[]): Set<number> {
  const next = new Set(ids ?? all.flatMap(n => n.regions.map(r => r.region_id)));
  const remove = network.regions.every(r => next.has(r.region_id));
  for (const r of network.regions) {
    if (remove) next.delete(r.region_id);
    else next.add(r.region_id);
  }
  return next;
}
