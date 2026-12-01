import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {attachRegionVisibility,updateRegionVisibility} from '../src/region-visibility.ts';
import {createSliceGeometry} from '../src/slice-geometry.ts';

test('filtering networks preserves full anatomical geometry used by sections and toggles All/None correctly',()=>{
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute([0,0,-1, 2,0,1, 0,2,1, 4,0,-1, 6,0,1, 4,2,1],3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(Array(18).fill(.5),3));
  geo.setIndex([0,1,2,3,4,5]);
  const ids=Int32Array.from([7,7,7,9,9,9]);
  const before=createSliceGeometry(geo,ids,'z',0);
  const positions=geo.getAttribute('position').array.slice(), indices=geo.index.array.slice();
  attachRegionVisibility(geo,new THREE.MeshStandardMaterial(),ids);
  updateRegionVisibility(geo,ids,new Set([7]));
  assert.deepEqual([...geo.getAttribute('aRegionVisible').array],[1,1,1,0,0,0]);
  assert.deepEqual(geo.getAttribute('position').array,positions);
  assert.deepEqual(geo.index.array,indices);
  const after=createSliceGeometry(geo,ids,'z',0);
  assert.deepEqual(after.contourRegionIds,before.contourRegionIds);
  assert.deepEqual(after.contours.getAttribute('position').array,before.contours.getAttribute('position').array);
  updateRegionVisibility(geo,ids,new Set());
  assert.deepEqual([...geo.getAttribute('aRegionVisible').array],[0,0,0,0,0,0]);
  updateRegionVisibility(geo,ids,null);
  assert.deepEqual([...geo.getAttribute('aRegionVisible').array],[1,1,1,1,1,1]);
});
