import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {normalizeHeadModel,projectedHeadGeometry} from '../src/head-geometry.ts';
import {parseHeadModel} from '../src/head-model.ts';

test('normalization preserves native UV and bakes nested mesh transforms',()=>{
  const scene=new THREE.Group(),parent=new THREE.Group();
  scene.add(parent);parent.position.set(50,80,-12);parent.scale.set(2,3,4);
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(10,12,14));parent.add(mesh);
  const uv=Array.from(mesh.geometry.getAttribute('uv').array);
  const {geometries,hasUV,bounds}=normalizeHeadModel(scene);
  assert.equal(hasUV,true);assert.equal(geometries.length,1);
  assert.deepEqual(Array.from(geometries[0].getAttribute('uv').array),uv);
  const center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
  assert.ok(center.length()<1e-5);assert.ok(Math.abs(Math.max(size.x,size.y,size.z)-180)<1e-4);
  assert.ok(Math.abs(size.y/size.z-36/56)<1e-6);
});

for (const mapping of ['cylindrical','spherical']) {
  test(`${mapping} UV seam is split without distorting a crossing triangle`,()=>{
    const source=new THREE.BufferGeometry();
    source.setAttribute('position',new THREE.Float32BufferAttribute([-1,-.2,.05,-1,.2,-.05,-.9,.3,.01],3));
    source.setIndex([0,1,2]);source.computeBoundingBox();
    const before=Array.from(source.getAttribute('position').array);
    const geometry=projectedHeadGeometry(source,mapping,'y',source.boundingBox);
    assert.equal(geometry.index,null);
    const uv=geometry.getAttribute('uv');
    const us=[uv.getX(0),uv.getX(1),uv.getX(2)];
    assert.ok(Math.max(...us)-Math.min(...us)<.1);
    assert.ok(Array.from(uv.array).every(Number.isFinite));
    assert.deepEqual(Array.from(source.getAttribute('position').array),before);
    assert.deepEqual(Array.from(source.index.array),[0,1,2]);
  });
}

test('Z-up cylindrical mapping uses physical height and does not require source UV',()=>{
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute([1,0,-3,1,0,0,1,0,3],3));g.computeBoundingBox();
  const uv=projectedHeadGeometry(g,'cylindrical','z',g.boundingBox).getAttribute('uv');
  assert.deepEqual([uv.getY(0),uv.getY(1),uv.getY(2)],[0,.5,1]);
  assert.throws(()=>projectedHeadGeometry(g,'uv','y',g.boundingBox),/no UV/);
});

test('empty and invalid models are rejected before replacing an existing model',()=>{
  assert.throws(()=>normalizeHeadModel(new THREE.Group()),/No mesh/);
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute([0,0,0,NaN,1,0,0,1,1],3));
  assert.throws(()=>normalizeHeadModel(new THREE.Mesh(g)),/invalid coordinates/);
});

test('bundled licensed head loads with valid native UV and meaningful geometry',async()=>{
  const bytes=readFileSync(new URL('../public/models/LeePerrySmith.glb',import.meta.url));
  const root=await parseHeadModel(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'LeePerrySmith.glb');
  const model=normalizeHeadModel(root);
  assert.equal(model.hasUV,true);assert.ok(model.geometries[0].getAttribute('position').count>1000);
  assert.ok(model.bounds.getSize(new THREE.Vector3()).length()>180);
});

test('OBJ without UV imports and gets generated wrap coordinates',async()=>{
  const data=new TextEncoder().encode('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n');
  const model=normalizeHeadModel(await parseHeadModel(data.buffer,'head.obj'));
  assert.equal(model.hasUV,false);
  assert.equal(projectedHeadGeometry(model.geometries[0],'cylindrical','y',model.bounds).getAttribute('uv').count,3);
});

test('ASCII STL imports as a static mesh without UV',async()=>{
  const data=new TextEncoder().encode('solid head\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid head\n');
  const model=normalizeHeadModel(await parseHeadModel(data.buffer,'head.stl'));
  assert.equal(model.hasUV,false);assert.equal(model.geometries[0].getAttribute('position').count,3);
});

test('GLTF external resources and invalid GLB cannot trigger network resource loads',async()=>{
  const data=new TextEncoder().encode(JSON.stringify({asset:{version:'2.0'},buffers:[{uri:'https://example.invalid/private.bin',byteLength:12}]}));
  await assert.rejects(parseHeadModel(data.buffer,'head.gltf'),/External model files/);
  await assert.rejects(parseHeadModel(new ArrayBuffer(24),'head.glb'),/Invalid GLB/);
});
