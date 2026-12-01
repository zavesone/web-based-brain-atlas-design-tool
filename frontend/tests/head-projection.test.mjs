import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {alignBrainGeometry,outlineParcelPixels,brainProjectionGeometry,cranialBounds,directionUv,scalpProjectionGeometry} from '../src/head-projection.ts';

function triangle(points){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(points.flat(),3));g.computeVertexNormals();return g;}
const alignment={center:new THREE.Vector3(),size:new THREE.Vector3(100,100,100),yaw:0,cutoff:.75};

test('brain RAS axes map to anatomical head axes, retaining left/right and anterior',()=>{
  const g=triangle([[10,0,0],[0,20,0],[0,0,30]]),bounds=new THREE.Box3(new THREE.Vector3(-10,-20,-30),new THREE.Vector3(10,20,30));
  const p=alignBrainGeometry(g,bounds,alignment).getAttribute('position');
  assert.deepEqual(Array.from(p.array),[50,0,0,0,0,50,0,50,0]);
  assert.deepEqual(Array.from(g.getAttribute('position').array),[10,0,0,0,20,0,0,0,30]);
});

test('cranial fitting excludes the shoulders of a bust',()=>{
  const g=triangle([[-100,-100,0],[100,-100,0],[-30,100,-40]]);
  const top=triangle([[30,100,40],[35,70,0],[-35,70,0]]);
  const b=cranialBounds([g,top]);assert.ok(b.max.x-b.min.x<100);assert.equal(b.max.y,100);assert.ok(b.min.y>-100);
});

test('radial projection is invariant to the head native UV and responds to actual brain positions',()=>{
  const g=triangle([[10,0,0],[10,1,0],[10,0,1]]);
  g.setAttribute('color',new THREE.Float32BufferAttribute([1,0,0,1,0,0,1,0,0],3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute([.1,.2,.3,.4,.5,.6],2));
  const ids=new Int32Array([1,1,1]);
  const a=brainProjectionGeometry(g,alignment.center,ids,null);
  g.getAttribute('uv').array.fill(.99);
  const b=brainProjectionGeometry(g,alignment.center,ids,null);
  assert.deepEqual(Array.from(a.getAttribute('position').array),Array.from(b.getAttribute('position').array));
  g.translate(0,0,10);
  const c=brainProjectionGeometry(g,alignment.center,ids,null);
  assert.notDeepEqual(Array.from(a.getAttribute('position').array),Array.from(c.getAttribute('position').array));
});

test('outermost brain intersection wins depth and hidden labels retain a depth-writing transparent mask',()=>{
  function projected(radius,id,visible){const g=triangle([[radius,0,0],[radius,1,0],[radius,0,1]]);g.setAttribute('color',new THREE.Float32BufferAttribute([1,0,0,1,0,0,1,0,0],3));return brainProjectionGeometry(g,alignment.center,new Int32Array([id,id,id]),visible);}
  const inner=projected(10,1,null),outer=projected(20,2,new Set([1]));
  assert.ok(outer.getAttribute('position').getZ(0)<inner.getAttribute('position').getZ(0));
  assert.equal(outer.getAttribute('rgba').getW(0),0);assert.equal(inner.getAttribute('rgba').getW(0),1);
});

test('face and neck triangles have ONLY the plain material; scalp triangles have the atlas material',()=>{
  const face=triangle([[0,-20,60],[5,-10,60],[-5,-10,60]]);
  const neck=triangle([[0,-80,0],[5,-70,0],[-5,-70,0]]);
  const scalp=triangle([[0,45,0],[5,40,0],[-5,40,0]]);
  for(const source of [face,neck]){const g=scalpProjectionGeometry(source,alignment);assert.equal(g.groups[0].count,3);assert.equal(g.groups[1].count,0);}
  const g=scalpProjectionGeometry(scalp,alignment);assert.equal(g.groups[0].count,0);assert.equal(g.groups[1].count,3);
});

test('crossing cranial boundary is split exactly, with no atlas triangle below either mask plane',()=>{
  const g=scalpProjectionGeometry(triangle([[-20,-70,20],[20,70,20],[0,40,-20]]),alignment);
  assert.ok(g.groups[0].count>0&&g.groups[1].count>0);
  const p=g.getAttribute('position'),cut=-37.5;
  for(let i=g.groups[1].start;i<p.count;i++){assert.ok(p.getY(i)>=cut-1e-5);assert.ok(p.getY(i)>=cut+.65*p.getZ(i)-1e-5);}
});

test('cranial mask boundary moves with alignment and the angular seam stays split',()=>{
  const source=triangle([[-10,40,.1],[-10,45,-.1],[-9,42,.2]]);
  const g=scalpProjectionGeometry(source,alignment),uv=g.getAttribute('uv');
  const us=Array.from({length:3},(_,i)=>uv.getX(i));assert.ok(Math.max(...us)-Math.min(...us)<.05);
  const moved=scalpProjectionGeometry(source,{...alignment,center:new THREE.Vector3(0,100,0)});
  assert.equal(moved.groups[1].count,0);
  assert.deepEqual(directionUv(new THREE.Vector3(0,10,0),alignment.center),[.5,1]);
});

test('lateral ear-like protrusions are clipped below the scalp while superior cranium stays projected',()=>{
  const a={...alignment,center:new THREE.Vector3(0,40,0),cutoff:.45};
  const ear=triangle([[50,30,0],[48,28,0],[49,25,0]]);
  const crown=triangle([[0,50,0],[5,45,0],[-5,45,0]]);
  assert.equal(scalpProjectionGeometry(ear,a).groups[1].count,0);
  assert.equal(scalpProjectionGeometry(crown,a).groups[1].count,3);
});

test('contours distinguish same-colored neighboring labels and ignore transparent hidden labels',()=>{
  const colors=new Uint8Array([200,50,30,255,200,50,30,255,200,50,30,255]);
  const labels=new Uint8Array([1,0,0,255,1,0,0,255,2,0,0,255]);
  outlineParcelPixels(colors,labels,3,1);
  assert.deepEqual(Array.from(colors),[200,50,30,255,22,30,42,255,200,50,30,255]);
  const hidden=Uint8Array.from(colors);labels[11]=0;outlineParcelPixels(hidden,labels,3,1);
  assert.deepEqual(hidden,colors);
});
