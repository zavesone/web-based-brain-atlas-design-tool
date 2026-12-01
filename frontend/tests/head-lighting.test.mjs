import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {HDRLoader} from 'three/examples/jsm/loaders/HDRLoader.js';
import {HeadLighting,headLightPresets,environmentGain} from '../src/head-lighting.ts';

const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(t,loader){
  const scene=new THREE.Scene(),atlas=new THREE.Group();scene.add(atlas);
  scene.background=new THREE.Color('#101418');
  const renderer={toneMapping:THREE.NoToneMapping,toneMappingExposure:1.2};
  t.mock.method(HDRLoader.prototype,'loadAsync',loader);
  t.mock.method(THREE.PMREMGenerator.prototype,'fromEquirectangular',()=>new THREE.WebGLRenderTarget(4,4));
  t.mock.method(THREE.PMREMGenerator.prototype,'dispose',()=>{});
  let latest;
  const rig=new HeadLighting(scene,renderer,atlas,(texture,intensity,rotation)=>{latest={texture,intensity,rotation:rotation.clone()};});
  t.after(()=>rig.dispose());
  return {scene,atlas,renderer,rig,get latest(){return latest;}};
}
function panorama(){return new THREE.DataTexture(new Float32Array(8*4*4).fill(1),8,4,THREE.RGBAFormat,THREE.FloatType);}

test('bundled presets are six distinct HDR radiance distributions, with finite calibration',()=>{
  const hashes=new Set();
  for(const preset of headLightPresets){
    const file=readFileSync(new URL(`../public/environments/${preset.asset}_1k.hdr`,import.meta.url));
    hashes.add(createHash('sha256').update(file).digest('hex'));
    const hdr=new HDRLoader().setDataType(THREE.FloatType).parse(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength));
    assert.equal(hdr.width,1024);assert.equal(hdr.height,512);
    assert.ok(hdr.data.some((v,i)=>i%4!==3&&v>1),'HDR must preserve sources above display white');
    assert.ok(Number.isFinite(environmentGain(hdr.data,hdr.width,hdr.height)));
  }
  assert.equal(hashes.size,6);
});

test('late loads cannot override a newer choice, including switching back to a cached environment',async t=>{
  const pending=new Map();
  const f=fixture(t,url=>new Promise(resolve=>pending.set(url,resolve)));
  f.rig.setActive(true);pending.get('/environments/studio_small_09_1k.hdr')(panorama());await flush();
  const studio=f.latest.texture;
  f.rig.set('window');f.rig.set('studio');
  pending.get('/environments/photo_studio_loft_hall_1k.hdr')(panorama());await flush();
  assert.equal(f.latest.texture,studio);assert.equal(f.rig.preset,'studio');assert.equal(f.rig.status,'');
  f.rig.set('window');await flush();assert.notEqual(f.latest.texture,studio);
});

test('world rotation is independent of orbit, camera alignment follows orbit, and exposure doubles radiance',async t=>{
  const f=fixture(t,async()=>panorama());f.rig.setActive(true);await flush();
  const camera=new THREE.PerspectiveCamera();camera.rotation.set(.2,.8,0);
  f.rig.set('studio',{rotation:90});f.rig.update(camera);
  assert.ok(Math.abs(f.latest.rotation.y-Math.PI/2)<1e-6);
  const worldRotation=f.latest.rotation.clone(),baseIntensity=f.latest.intensity;
  camera.rotation.set(-.3,-.5,0);f.rig.update(camera);
  assert.ok(f.latest.rotation.equals(worldRotation));
  f.rig.set('studio',{exposure:1,alignment:'camera'});f.rig.update(camera);
  assert.equal(f.latest.intensity,baseIntensity*2);
  const expected=camera.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.PI/2));
  assert.ok(new THREE.Quaternion().setFromEuler(f.latest.rotation).angleTo(expected)<1e-6);
});

test('disabling the head while an HDRI loads preserves atlas rendering, and re-enabling uses the cached map',async t=>{
  let resolve;const f=fixture(t,()=>new Promise(r=>resolve=r));
  const background=f.scene.background;
  f.rig.setActive(true);f.rig.setActive(false);resolve(panorama());await flush();
  assert.equal(f.scene.background,background);assert.equal(f.scene.environment,null);
  assert.equal(f.renderer.toneMapping,THREE.NoToneMapping);assert.equal(f.renderer.toneMappingExposure,1.2);
  assert.equal(f.atlas.visible,true);
  f.rig.setActive(true);assert.ok(f.scene.environment);assert.equal(f.atlas.visible,false);
});

test('a failed environment can be retried, and closing the viewer disposes an in-flight panorama',async t=>{
  let attempts=0,resolve;
  const f=fixture(t,()=>{
    attempts++;if(attempts===1)return Promise.reject(new Error('unavailable'));
    return new Promise(r=>resolve=r);
  });
  f.rig.setActive(true);await flush();assert.match(f.rig.status,/could not load/);
  f.rig.set('studio');const texture=panorama();let disposed=false;texture.addEventListener('dispose',()=>disposed=true);
  f.rig.dispose();resolve(texture);await flush();assert.equal(disposed,true);
});
