type Point = number[];
type Edge = [number, number, number];

function area(a: Point, b: Point, c: Point): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/** Smooth shared region boundaries, pinning junctions and preventing folded faces. */
export function smoothBoundaryUv(
  uv: Point[], faces: number[][], edges: Edge[], iterations: number,
): Map<number, [number, number]> {
  const adj = new Map<number, Set<number>>();
  for (const [a, b] of edges) {
    if (!adj.has(a)) adj.set(a, new Set());
    if (!adj.has(b)) adj.set(b, new Set());
    adj.get(a)!.add(b);
    adj.get(b)!.add(a);
  }
  const positions = new Map<number, [number, number]>();
  for (const v of adj.keys()) positions.set(v, [uv[v][0], uv[v][1]]);
  if (iterations === 0) return positions;
  const incident = new Map<number, number[]>();
  const originalAreas = new Float64Array(faces.length);
  for (let f = 0; f < faces.length; f++) {
    const [a, b, c] = faces[f];
    originalAreas[f] = area(uv[a], uv[b], uv[c]);
    for (const v of faces[f]) {
      if (!adj.has(v)) continue;
      if (!incident.has(v)) incident.set(v, []);
      incident.get(v)!.push(f);
    }
  }
  const point = (v: number): Point => positions.get(v) ?? uv[v];
  for (let it = 0; it < iterations; it++) {
    for (const [v, neighbors] of adj) {
      if (neighbors.size !== 2) continue;
      const old = point(v);
      let x = 0, y = 0;
      for (const n of neighbors) { const p = point(n); x += p[0]; y += p[1]; }
      let dx = 0.6 * (x / 2 - old[0]), dy = 0.6 * (y / 2 - old[1]);
      // Backtrack locally instead of letting a smoothed border cross a triangle.
      for (let attempt = 0; attempt < 8; attempt++) {
        const candidate: [number, number] = [old[0] + dx, old[1] + dy];
        const valid = incident.get(v)!.every((f) => {
          const original = originalAreas[f];
          if (Math.abs(original) < 1e-15) return true;
          const [a, b, c] = faces[f];
          const moved = area(a === v ? candidate : point(a), b === v ? candidate : point(b), c === v ? candidate : point(c));
          return moved / original >= 0.1;
        });
        if (valid) { positions.set(v, candidate); break; }
        dx *= 0.5; dy *= 0.5;
      }
    }
  }
  return positions;
}
