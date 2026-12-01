import test from 'node:test';
import assert from 'node:assert/strict';
import { mapFocusRegion, mapRegionVisible } from '../src/flatmap-selection.ts';

test('many chosen regions survive finishing selection with inspector Focus enabled', () => {
  const chosen = new Set([7, 9, 12]);
  for (const selecting of [true, false]) {
    const focusedId = mapFocusRegion(true, selecting, chosen, 7);
    assert.equal(focusedId, 0);
    assert.deepEqual([7, 9, 12, 15].filter(id => mapRegionVisible(id, chosen, focusedId)), [7, 9, 12]);
  }
});

test('removing one region preserves the others even when the removed region is inspected', () => {
  const chosen = new Set([7, 9, 12]);
  chosen.delete(7);
  const focusedId = mapFocusRegion(true, false, chosen, 7);
  assert.deepEqual([7, 9, 12].filter(id => mapRegionVisible(id, chosen, focusedId)), [9, 12]);
});

test('None hides every region; All restores ordinary single-region Focus', () => {
  assert.equal(mapRegionVisible(7, new Set(), mapFocusRegion(true, false, new Set(), 7)), false);
  assert.equal(mapFocusRegion(true, true, null, 7), 0);
  const focusedId = mapFocusRegion(true, false, null, 7);
  assert.equal(mapRegionVisible(7, null, focusedId), true);
  assert.equal(mapRegionVisible(9, null, focusedId), false);
  assert.equal(mapRegionVisible(9, null, mapFocusRegion(false, false, null, 7)), true);
});
