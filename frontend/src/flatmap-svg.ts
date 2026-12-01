import type { RegionInfo } from "./types";
import type {RegionPattern} from "./region-palettes";
import {printDotRadius} from "./region-palettes.ts";

// Directed edge from the first face, with the region on each side (-1 = outside).
export type RegionEdge = [number, number, number, number];

export function collectRegionEdges(faces: number[][], regionIds: number[]): RegionEdge[] {
  const pending = new Map<string, [number, number, number]>();
  const result: RegionEdge[] = [];
  for (let f = 0; f < faces.length; f++) {
    const [a, b, c] = faces[f];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const key = u < v ? `${u},${v}` : `${v},${u}`;
      const first = pending.get(key);
      if (!first) pending.set(key, [u, v, regionIds[f]]);
      else {
        if (first[2] !== regionIds[f]) result.push([...first, regionIds[f]]);
        pending.delete(key);
      }
    }
  }
  for (const edge of pending.values()) result.push([...edge, -1]);
  return result;
}

export function outlineRegion(edge: RegionEdge, visible: (id: number) => boolean): number | null {
  const [, , first, second] = edge;
  if (second > 0 && visible(second)) return second;
  if (first >= 0 && visible(first)) return first;
  return second === 0 && visible(second) ? second : null;
}

const escapeXml = (s: string) => s.replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&apos;"})[c]!);
const number = (n: number) => String(Math.round(n * 1000) / 1000);
const rgb = (r: RegionInfo | undefined, linear = false) => {
  const rgba = r?.rgba ?? [0.23, 0.25, 0.27, 1];
  const channel = (v: number) => {
    if (linear) v = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    return Math.round(Math.max(0, Math.min(1, v)) * 255);
  };
  return `rgb(${rgba.slice(0, 3).map(channel).join(",")})`;
};

/** Walk directed boundary loops, including holes and disconnected islands. */
export function regionPath(edges: Array<[number, number]>, point: (v: number) => string): string {
  const next = new Map<number, number[]>();
  for (const [a, b] of edges) {
    if (!next.has(a)) next.set(a, []);
    next.get(a)!.push(b);
  }
  const paths: string[] = [];
  for (const [start, outgoing] of next) {
    while (outgoing.length) {
      const path = [`M${point(start)}`];
      let current = start;
      while (next.get(current)?.length) {
        current = next.get(current)!.pop()!;
        if (current === start) { path.push("Z"); break; }
        path.push(`L${point(current)}`);
      }
      paths.push(path.join(""));
    }
  }
  return paths.join("");
}

export interface SvgMapOptions {
  width: number;
  height: number;
  title: string;
  regions: RegionInfo[];
  hemispheres: Array<{ name: string; uv: number[][]; edges: RegionEdge[] }>;
  toCanvas: (u: number, v: number) => [number, number];
  visible: (id: number) => boolean;
  showFills: boolean;
  outlineColor: string | null;
  outlineWidth: number;
  outlineSrgb?: boolean;
  grid: boolean;
  bitmap?: { dataUrl: string; bounds: { minX: number; maxX: number; minY: number; maxY: number } };
  regionGradients?: ReadonlyMap<number,{stops:number[][];start:[number,number];end:[number,number]}>;
  regionPatterns?: ReadonlyMap<number,RegionPattern>;
  patternGrid?: {origin:[number,number];cellSize:number};
  labels: Array<{ text: string; x: number; y: number; size: number; halo?: boolean }>;
}

/** Editable vector contours; optional bitmap fills retain the same clipped region shapes. */
export function createFlatMapSvg(o: SvgMapOptions): string {
  const regions = new Map(o.regions.map(r => [r.region_id, r]));
  const coordinate = (u: number, v: number) => o.toCanvas(u, v).map(number).join(",");
  const bitmapClip: string[] = [];
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${o.width}" height="${o.height}" viewBox="0 0 ${o.width} ${o.height}">`,
    `<title>${escapeXml(o.title)}</title>`,
    `<defs><clipPath id="viewport"><rect width="${o.width}" height="${o.height}"/></clipPath></defs>`,
    '<g clip-path="url(#viewport)">',
  ];
  if (o.showFills && !o.bitmap && o.regionGradients?.size) {
    parts.push("<defs>");
    for (const [id,g] of o.regionGradients) {
      if (!o.visible(id)) continue;
      const [x1,y1]=o.toCanvas(...g.start), [x2,y2]=o.toCanvas(...g.end);
      const stops=g.stops.map((rgb,i)=>`<stop offset="${i/(g.stops.length-1)}" stop-color="rgb(${rgb.map(v=>Math.round(v*255)).join(",")})"/>`).join("");
      parts.push(`<linearGradient id="region-gradient-${id}" gradientUnits="userSpaceOnUse" x1="${number(x1)}" y1="${number(y1)}" x2="${number(x2)}" y2="${number(y2)}">${stops}</linearGradient>`);
    }
    parts.push("</defs>");
  }
  if(o.showFills&&!o.bitmap&&o.regionPatterns?.size) {
    parts.push("<defs>");
    for(const [id,p] of o.regionPatterns) {
      if(!o.visible(id)) continue;
      const [u,v]=o.patternGrid?.origin??[0,0],cell=o.patternGrid?.cellSize??p.size;
      const origin=o.toCanvas(u,v),x=o.toCanvas(u+cell,v),y=o.toCanvas(u,v-cell);
      const matrix=[x[0]-origin[0],x[1]-origin[1],y[0]-origin[0],y[1]-origin[1],...origin];
      const ink=`rgb(${p.ink.map(v=>Math.round(v*255)).join(",")})`;
      const radius=p.type==="dots"?printDotRadius(p.density,p.dotScale):Math.sqrt(p.density)/2;
      const shape=p.type==="dots"?`<circle cx="0.5" cy="0.5" r="${number(radius)}" fill="${ink}"/>`
        :`<rect x="${number(.5-radius)}" y="${number(.5-radius)}" width="${number(radius*2)}" height="${number(radius*2)}" fill="${ink}"/>`;
      parts.push(`<pattern id="region-pattern-${id}" patternUnits="userSpaceOnUse" width="1" height="1" patternTransform="matrix(${matrix.map(number).join(" ")})">${shape}</pattern>`);
    }
    parts.push("</defs>");
  }
  for (const hemi of o.hemispheres) {
    const boundaries = new Map<number, Array<[number, number]>>();
    const outlines = new Map<number, string[]>();
    const point = (v: number) => coordinate(hemi.uv[v][0], hemi.uv[v][1]);
    const add = (id: number, a: number, b: number) => {
      if (id < 0 || !o.visible(id)) return;
      if (!boundaries.has(id)) boundaries.set(id, []);
      boundaries.get(id)!.push([a, b]);
    };
    for (const edge of hemi.edges) {
      const [a, b, first, second] = edge;
      add(first, a, b);
      add(second, b, a);
      const rid = outlineRegion(edge, o.visible);
      if (rid !== null) {
        if (!outlines.has(rid)) outlines.set(rid, []);
        outlines.get(rid)!.push(`M${point(a)}L${point(b)}`);
      }
    }
    parts.push(`<g data-hemisphere="${escapeXml(hemi.name)}">`);
    if (o.showFills) {
      for (const [id, edges] of boundaries) {
        const r = regions.get(id);
        const path = regionPath(edges, point);
        if (o.bitmap) bitmapClip.push(`<path clip-rule="evenodd" d="${path}"/>`);
        const fill=o.bitmap ? "none" : o.regionGradients?.has(id) ? `url(#region-gradient-${id})` : rgb(r);
        parts.push(`<path data-region-id="${id}" data-region-name="${escapeXml(r?.name ?? "Unassigned")}" fill="${fill}" fill-rule="evenodd" d="${path}"><title>${escapeXml(r?.name ?? "Unassigned")}</title></path>`);
        if(!o.bitmap&&o.regionPatterns?.has(id)) parts.push(`<path data-pattern-region-id="${id}" fill="url(#region-pattern-${id})" fill-rule="evenodd" d="${path}"/>`);
      }
    } else {
      for (const [id, segments] of outlines) {
        const r = regions.get(id);
        parts.push(`<path data-region-id="${id}" data-region-name="${escapeXml(r?.name ?? "Unassigned")}" fill="none" stroke="${o.outlineColor ?? rgb(r, !o.outlineSrgb)}" stroke-width="${o.outlineWidth}" stroke-linecap="round" stroke-linejoin="round" d="${segments.join("")}"><title>${escapeXml(r?.name ?? "Unassigned")}</title></path>`);
      }
    }
    parts.push('</g>');
  }
  if (o.bitmap && o.showFills && bitmapClip.length) {
    const b = o.bitmap.bounds;
    const origin = o.toCanvas(b.minX, b.maxY);
    const right = o.toCanvas(b.maxX, b.maxY), bottom = o.toCanvas(b.minX, b.minY);
    const matrix = [right[0] - origin[0], right[1] - origin[1], bottom[0] - origin[0], bottom[1] - origin[1], ...origin];
    parts.push(`<defs><clipPath id="bitmap-regions" clipPathUnits="userSpaceOnUse">${bitmapClip.join("")}</clipPath></defs>`,
      `<g clip-path="url(#bitmap-regions)"><image width="1" height="1" preserveAspectRatio="none" href="${escapeXml(o.bitmap.dataUrl)}" transform="matrix(${matrix.map(number).join(" ")})"/></g>`);
  }
  if (o.grid) {
    parts.push(`<path fill="none" stroke="rgb(120,140,160)" stroke-opacity="0.18" stroke-width="1" d="M${coordinate(-3, 0)}L${coordinate(3, 0)}M${coordinate(0, 1.5)}L${coordinate(0, -1.5)}"/>`);
  }
  for (const label of o.labels) {
    const halo = label.halo ? ' stroke="black" stroke-opacity="0.7" stroke-width="2.5" paint-order="stroke" dominant-baseline="central"' : '';
    parts.push(`<text x="${number(label.x)}" y="${number(label.y)}" font-family="sans-serif" font-size="${label.size}" text-anchor="middle" fill="${label.halo ? '#e6edf3' : '#8aa0b4'}"${halo}>${escapeXml(label.text)}</text>`);
  }
  parts.push('</g></svg>');
  return parts.join("\n");
}
