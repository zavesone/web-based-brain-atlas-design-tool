import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createRegionSurfaceGeometry } from '../src/surface-geometry.ts';
import { createSliceGeometry, SLICE_AXIS_INDEX } from '../src/slice-geometry.ts';

const colors = new Map([[11, [1, 0, 0, 1]], [22, [0, 1, 0, 1]], [33, [0, 0, 1, 1]]]);
function prism(labels = [11, 11, 11]) {
  const base = { hemisphere: 'lh', faces: [[0, 1, 2]], vertex_region_ids: labels, colors: labels.map(id => colors.get(id)) };
  const outer = createRegionSurfaceGeometry({ ...base, vertices: [[0, 0, 1], [1, 0, 1], [0, 1, 1]] });
  const inner = createRegionSurfaceGeometry({ ...base, vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]] });
  return { outer, inner };
}
function area(geometry) {
  const pos = geometry.getAttribute('position');
  let sum = 0;
  for (let i = 0; i < pos.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(pos, i);
    const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1);
    const c = new THREE.Vector3().fromBufferAttribute(pos, i + 2);
    sum += b.sub(a).cross(c.sub(a)).length() / 2;
  }
  return sum;
}
function dispose(outer, inner, result) {
  outer.geometry.dispose(); inner.geometry.dispose(); result.fill.dispose(); result.contours.dispose();
}

for (const [axis, position, expectedArea] of [['z', 0.5, 0.5], ['y', 0.25, 0.75], ['x', 0.25, 0.75]]) {
  test(`${axis}: section of triangular cortical prism has correct area and plane`, () => {
    const { outer, inner } = prism();
    const result = createSliceGeometry(outer.geometry, outer.regionIds, axis, position, inner.geometry);
    assert.ok(Math.abs(area(result.fill) - expectedArea) < 1e-7);
    const pos = result.fill.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      assert.equal(pos.array[i * 3 + SLICE_AXIS_INDEX[axis]], position);
      assert.equal(result.regionIds[i], 11);
    }
    assert.ok(Array.from(pos.array).every(Number.isFinite));
    dispose(outer, inner, result);
  });
}

test('three atlas zones preserve area and sharp, pickable labels across a section', () => {
  const { outer, inner } = prism([11, 22, 33]);
  const result = createSliceGeometry(outer.geometry, outer.regionIds, 'z', 0.5, inner.geometry);
  assert.ok(Math.abs(area(result.fill) - 0.5) < 1e-7);
  assert.deepEqual(new Set(result.regionIds), new Set([11, 22, 33]));
  const mesh = new THREE.Mesh(result.fill, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  for (const [x, y, expected] of [[0.05, 0.05, 11], [0.8, 0.05, 22], [0.05, 0.8, 33]]) {
    ray.set(new THREE.Vector3(x, y, 2), new THREE.Vector3(0, 0, -1));
    const [hit] = ray.intersectObject(mesh);
    assert.ok(hit); assert.equal(result.regionIds[hit.face.a], expected);
  }
  for (let i = 0; i < result.regionIds.length; i += 3) {
    assert.equal(result.regionIds[i], result.regionIds[i + 1]);
    assert.equal(result.regionIds[i], result.regionIds[i + 2]);
  }
  mesh.material.dispose(); dispose(outer, inner, result);
});

test('surface without a white boundary produces only real intersection contours', () => {
  const { outer, inner } = prism();
  const result = createSliceGeometry(outer.geometry, outer.regionIds, 'x', 0.25);
  assert.equal(result.fill.getAttribute('position').count, 0);
  const positions = result.contours.getAttribute('position').array;
  const endpoints = [Array.from(positions.slice(0, 3)), Array.from(positions.slice(3, 6))];
  assert.deepEqual(endpoints.sort((a, b) => a[1] - b[1]), [[0.25, 0, 1], [0.25, 0.75, 1]]);
  assert.deepEqual(Array.from(result.contourRegionIds), [11, 11]);
  dispose(outer, inner, result);
});

test('plane outside cortex produces no fill, no contours, and finite empty bounds', () => {
  const { outer, inner } = prism();
  const result = createSliceGeometry(outer.geometry, outer.regionIds, 'z', 2, inner.geometry);
  assert.equal(result.fill.getAttribute('position').count, 0);
  assert.equal(result.contours.getAttribute('position').count, 0);
  assert.equal(result.fill.boundingSphere.radius, 0);
  dispose(outer, inner, result);
});

test('cortical shell section leaves the white matter interior empty', () => {
  const vertices = [[-2,-2,-2],[2,-2,-2],[2,2,-2],[-2,2,-2],[-2,-2,2],[2,-2,2],[2,2,2],[-2,2,2]];
  const faces = [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];
  const base = { hemisphere: 'lh', faces, vertex_region_ids: vertices.map(() => 11), colors: vertices.map(() => colors.get(11)) };
  const outer = createRegionSurfaceGeometry({ ...base, vertices });
  const inner = createRegionSurfaceGeometry({ ...base, vertices: vertices.map(p => p.map(v => v / 2)) });
  const result = createSliceGeometry(outer.geometry, outer.regionIds, 'z', 0, inner.geometry);
  assert.ok(Math.abs(area(result.fill) - 12) < 1e-6, '4×4 outer square minus 2×2 inner square');
  const mesh = new THREE.Mesh(result.fill, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
  assert.equal(ray.intersectObject(mesh).length, 0, 'white matter has no fabricated atlas labels');
  ray.set(new THREE.Vector3(1.5, 0, 5), new THREE.Vector3(0, 0, -1));
  assert.ok(ray.intersectObject(mesh).length > 0);
  mesh.material.dispose(); dispose(outer, inner, result);
});

test('non-planar pial/white sides produce the same section when face order changes', () => {
  const outerVertices = [[0, 0, 1], [2, 0, 1.3], [2, 2, 1.5], [0, 2, 1.1]];
  const innerVertices = [[0.1, 0.1, 0], [1.8, 0.2, -0.1], [1.7, 1.6, -0.3], [0.2, 1.8, 0.2]];
  const base = { hemisphere: 'lh', vertex_region_ids: [11,11,11,11], colors: outerVertices.map(() => colors.get(11)) };
  const sections = [];
  for (const faces of [[[0,1,2],[0,2,3]], [[2,0,1],[3,0,2]], [[2,1,0],[0,3,2]]]) {
    const outer = createRegionSurfaceGeometry({ ...base, vertices: outerVertices, faces });
    const inner = createRegionSurfaceGeometry({ ...base, vertices: innerVertices, faces });
    const result = createSliceGeometry(outer.geometry, outer.regionIds, 'z', 0.5, inner.geometry);
    sections.push(Array.from(result.fill.getAttribute('position').array));
    dispose(outer, inner, result);
  }
  assert.deepEqual(sections[0], sections[1]);
  assert.deepEqual(sections[0], sections[2]);
});
