import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MYELIN_PALETTES, paletteStops, scalarColorBuffer } from '../src/myelin-palettes.ts';

const original = [[0, 0, 0], [1, 0, 0]];
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`);

test('palette changes preserve the measured values and P4–P96 range, including clipped tails', () => {
  const values = [0.5, 1, 1.5, 2, 3, null];
  const range = [1, 2];
  const colors = scalarColorBuffer(values, range, original);
  assert.deepEqual(Array.from(colors.slice(0, 6)), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(Array.from(colors.slice(6, 15)), [.5, 0, 0, 1, 0, 0, 1, 0, 0]);
  for (const palette of MYELIN_PALETTES) scalarColorBuffer(values, range, paletteStops(palette.id, original));
  assert.deepEqual(values, [0.5, 1, 1.5, 2, 3, null]);
  assert.deepEqual(range, [1, 2]);
  assert.deepEqual(original, [[0, 0, 0], [1, 0, 0]]);
});

test('missing and invalid measurements remain neutral gray in every palette', () => {
  for (const palette of MYELIN_PALETTES) {
    const colors = scalarColorBuffer([null, NaN, Infinity, 0, -1], [1, 2], paletteStops(palette.id, original));
    for (let i = 0; i < 5; i++) [0.23, 0.25, 0.27].forEach((c, axis) => near(colors[i * 3 + axis], c));
  }
});

test('3D linear colors agree with the sRGB colors used by the flat map and legend', () => {
  for (const palette of MYELIN_PALETTES) {
    const stops = paletteStops(palette.id, original), values = [1, 1.23, 1.75, 2, null];
    const rgb = scalarColorBuffer(values, [1, 2], stops);
    const linear = scalarColorBuffer(values, [1, 2], stops, true);
    for (let i = 0; i < values.length; i++) {
      const expected = new THREE.Color().setRGB(...rgb.slice(i * 3, i * 3 + 3), THREE.SRGBColorSpace);
      [expected.r, expected.g, expected.b].forEach((c, axis) => near(linear[i * 3 + axis], c));
    }
  }
});

test('Viridis retains its standard endpoints and the HCP option uses the source palette', () => {
  const stops = paletteStops('viridis', original);
  assert.equal(stops.length, 256);
  assert.deepEqual(stops[0], [68, 1, 84].map(c => c / 255));
  assert.deepEqual(stops.at(-1), [253, 231, 37].map(c => c / 255));
  assert.equal(paletteStops('hcp', original), original);
});
