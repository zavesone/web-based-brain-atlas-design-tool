import * as THREE from "three";

export type SliceAxis = "x" | "y" | "z";
export const SLICE_AXIS_INDEX = { x: 0, y: 1, z: 2 } as const;

/** Intersect the labelled cortex with a plane. Never fill the brain's interior:
 * filled areas are only the ribbon between matching pial and white triangles.
 * Without a white surface, return the actual surface intersection contours. */
export function createSliceGeometry(
  outer: THREE.BufferGeometry,
  regionIds: Int32Array,
  axis: SliceAxis,
  position: number,
  inner?: THREE.BufferGeometry,
): { fill: THREE.BufferGeometry; contours: THREE.BufferGeometry; regionIds: Int32Array; contourRegionIds: Int32Array } {
  const component = SLICE_AXIS_INDEX[axis];
  const u = (component + 1) % 3, v = (component + 2) % 3;
  const outerPos = outer.getAttribute("position") as THREE.BufferAttribute;
  const innerPos = inner?.getAttribute("position") as THREE.BufferAttribute | undefined;
  const palette = outer.getAttribute("color") as THREE.BufferAttribute;
  const index = outer.index!;
  const fillPositions: number[] = [], fillColors: number[] = [], fillIds: number[] = [];
  const linePositions: number[] = [], lineColors: number[] = [];
  const lineIds: number[] = [];
  type Point = [number, number, number];
  const read = (attr: THREE.BufferAttribute, i: number): Point => [attr.getX(i), attr.getY(i), attr.getZ(i)];
  const intersection = (points: Point[], edges: number[][]): Point[] => {
    const result: Point[] = [];
    const add = (point: Point) => {
      if (!result.some(p => p.every((value, i) => Math.abs(value - point[i]) < 1e-6))) result.push(point);
    };
    for (const [a, b] of edges) {
      const pa = points[a], pb = points[b];
      const da = pa[component] - position, db = pb[component] - position;
      if (Math.abs(da) < 1e-8) add([...pa]);
      if (Math.abs(db) < 1e-8) add([...pb]);
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
        const t = da / (da - db);
        const point = pa.map((value, i) => value + t * (pb[i] - value)) as Point;
        point[component] = position;
        add(point);
      }
    }
    return result;
  };
  const triangleEdges = [[0, 1], [1, 2], [2, 0]];
  const tetraEdges = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];
  const tetrahedra = [[0, 1, 2, 5], [0, 1, 4, 5], [0, 3, 4, 5]];
  const outerArray = outerPos.array, innerArray = innerPos?.array;
  for (let face = 0; face < index.count; face += 3) {
    let min = Infinity, max = -Infinity;
    for (let corner = 0; corner < 3; corner++) {
      const i = index.getX(face + corner) * 3 + component;
      min = Math.min(min, outerArray[i]); max = Math.max(max, outerArray[i]);
      if (innerArray) { min = Math.min(min, innerArray[i]); max = Math.max(max, innerArray[i]); }
    }
    if (position < min || position > max) continue;
    const ids = [index.getX(face), index.getX(face + 1), index.getX(face + 2)];
    // Canonical corner order makes adjacent prisms choose the same diagonal
    // on their shared pial/white side, including duplicated atlas border points.
    ids.sort((a, b) => {
      for (let c = 0; c < 3; c++) {
        const delta = outerArray[a * 3 + c] - outerArray[b * 3 + c];
        if (delta !== 0) return delta;
      }
      return 0;
    });
    const points = ids.map(i => read(outerPos, i));
    if (innerPos) points.push(...ids.map(i => read(innerPos, i)));
    const color = [palette.getX(ids[0]), palette.getY(ids[0]), palette.getZ(ids[0])];
    const contour = intersection(points.slice(0, 3), triangleEdges);
    if (contour.length === 2) {
      linePositions.push(...contour[0], ...contour[1]);
      lineColors.push(...color, ...color);
      lineIds.push(regionIds[ids[0]], regionIds[ids[0]]);
    }
    if (!innerPos) continue;
    for (const tetra of tetrahedra) {
      const corners = tetra.map(i => points[i]);
      // Half-open ownership avoids duplicate polygons on shared coplanar faces.
      if (!corners.some(p => p[component] < position) || !corners.some(p => p[component] >= position)) continue;
      const polygon = intersection(corners, tetraEdges);
      if (polygon.length < 3) continue;
      const centerU = polygon.reduce((sum, p) => sum + p[u], 0) / polygon.length;
      const centerV = polygon.reduce((sum, p) => sum + p[v], 0) / polygon.length;
      polygon.sort((a, b) => Math.atan2(a[v] - centerV, a[u] - centerU) - Math.atan2(b[v] - centerV, b[u] - centerU));
      for (let i = 1; i < polygon.length - 1; i++) {
        const a = polygon[0], b = polygon[i], c = polygon[i + 1];
        const area = (b[u] - a[u]) * (c[v] - a[v]) - (b[v] - a[v]) * (c[u] - a[u]);
        if (Math.abs(area) < 1e-10) continue;
        for (const point of [a, b, c]) {
          fillPositions.push(...point); fillColors.push(...color); fillIds.push(regionIds[ids[0]]);
        }
      }
    }
  }
  const geometry = (positions: number[], colors: number[]) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.computeBoundingSphere();
    return geo;
  };
  return { fill: geometry(fillPositions, fillColors), contours: geometry(linePositions, lineColors), regionIds: new Int32Array(fillIds), contourRegionIds: new Int32Array(lineIds) };
}
