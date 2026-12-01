import test from "node:test";
import assert from "node:assert/strict";
import { smoothBoundaryUv } from "../src/flatmap-smoothing.ts";

const uv = [[0, 0], [1, 0.3], [2, 0], [0, 1], [1, 1], [2, 1]];
const faces = [[0, 1, 3], [1, 4, 3], [1, 2, 4], [2, 5, 4]];
const edges = [[0, 1, 1], [1, 2, 1]];
const area = (a, b, c) => (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);

test("smoothing moves a jagged shared boundary and keeps endpoints fixed", () => {
  const result = smoothBoundaryUv(uv, faces, edges, 12);
  assert.ok(result.get(1)[1] < uv[1][1] * 0.01);
  assert.deepEqual(result.get(0), uv[0]);
  assert.deepEqual(result.get(2), uv[2]);
  assert.deepEqual(uv[1], [1, 0.3]);
});

test("zero smoothing returns original boundary coordinates", () => {
  const result = smoothBoundaryUv(uv, faces, edges, 0);
  for (const [v, p] of result) assert.deepEqual(p, uv[v]);
});

test("junctions shared by three regions stay fixed", () => {
  const result = smoothBoundaryUv(uv, faces, [...edges, [1, 4, 2]], 20);
  assert.deepEqual(result.get(1), uv[1]);
});

test("smoothing cannot flip or collapse adjacent triangles", () => {
  const points = [[0, 0], [1, 0.3], [2, 0], [1, 0.25]];
  const triangles = [[0, 3, 1], [1, 3, 2]];
  const result = smoothBoundaryUv(points, triangles, edges, 20);
  assert.ok(result.get(1)[1] < points[1][1]);
  for (const f of triangles) {
    const before = area(...f.map(v => points[v]));
    const after = area(...f.map(v => result.get(v) ?? points[v]));
    assert.ok(after / before >= 0.1 - 1e-10);
  }
});
