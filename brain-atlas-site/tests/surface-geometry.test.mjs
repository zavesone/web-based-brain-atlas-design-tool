import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createRegionSurfaceGeometry } from '../src/surface-geometry.ts';

function surface(labels) {
  const palette = new Map([[11, [1, 0, 0, 1]], [22, [0, 1, 0, 1]], [33, [0, 0, 1, 1]]]);
  return { hemisphere: 'lh', vertices: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], faces: [[0, 1, 2]],
    vertex_region_ids: labels, colors: labels.map(id => palette.get(id)) };
}

test('continuous maps preserve native topology and distinct vertex colors across parcel boundaries', () => {
  const data = { ...surface([11, 22, 33]), continuous_colors: true };
  const { geometry, regionIds } = createRegionSurfaceGeometry(data);
  assert.equal(geometry.getAttribute('position').count, 3);
  assert.deepEqual(Array.from(geometry.index.array), [0, 1, 2]);
  assert.deepEqual(Array.from(regionIds), [11, 22, 33]);
  const colors = geometry.getAttribute('color');
  assert.equal(colors.getX(0), 1);
  assert.equal(colors.getY(1), 1);
  assert.equal(colors.getZ(2), 1);
  geometry.dispose();
});

for (const labels of [[11, 11, 11], [11, 11, 22], [11, 22, 11], [22, 11, 11], [11, 22, 33]]) {
  test(`labels ${labels}: conserve surface area, winding, and solid region colors`, () => {
    const { geometry, regionIds } = createRegionSurfaceGeometry(surface(labels));
    const index = geometry.index.array;
    const positions = geometry.getAttribute('position');
    const colors = geometry.getAttribute('color');
    let totalArea = 0;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = Array.from(index.slice(i, i + 3));
      const p = new THREE.Vector3().fromBufferAttribute(positions, a);
      const q = new THREE.Vector3().fromBufferAttribute(positions, b);
      const r = new THREE.Vector3().fromBufferAttribute(positions, c);
      const normal = q.sub(p).cross(r.sub(p));
      assert.ok(normal.z > 0, 'winding and nonzero area must be preserved');
      totalArea += normal.length() / 2;
      assert.equal(regionIds[a], regionIds[b]); assert.equal(regionIds[b], regionIds[c]);
      for (const corner of [b, c]) {
        assert.equal(colors.getX(a), colors.getX(corner));
        assert.equal(colors.getY(a), colors.getY(corner));
        assert.equal(colors.getZ(a), colors.getZ(corner));
      }
    }
    assert.ok(Math.abs(totalArea - 0.5) < 1e-7, 'subdivision must not introduce holes or overlap');
    assert.ok(Array.from(positions.array).every(Number.isFinite));
    geometry.dispose();
  });
}

test('picking near each original vertex returns its actual region', () => {
  const { geometry, regionIds } = createRegionSurfaceGeometry(surface([11, 22, 33]));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  const ray = new THREE.Raycaster();
  for (const [x, y, expected] of [[0.05, 0.05, 11], [0.8, 0.05, 22], [0.05, 0.8, 33]]) {
    ray.set(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1));
    const [hit] = ray.intersectObject(mesh);
    assert.ok(hit); assert.equal(regionIds[hit.face.a], expected);
  }
  geometry.dispose(); mesh.material.dispose();
});
