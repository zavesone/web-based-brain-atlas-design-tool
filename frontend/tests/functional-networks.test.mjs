import test from 'node:test';
import assert from 'node:assert/strict';
import {functionalNetworkInfo, functionalNetworks, networkDisplayName, toggleNetworkRegions} from '../src/functional-networks.ts';

const make = (n, hemi, index=n)=>({region_id:(hemi==='lh'?100000:200000)+index,local_id:index,
  name:`17Networks_${n}-${hemi}`,hemisphere:hemi,rgba:[.5,.2,.1,1],vertex_count:20});

test('original Yeo17 label numbers resolve even when backend records are lexically sorted',()=>{
  const raw=[make(1,'lh',0),make(10,'lh',1),make(11,'lh',2),make(16,'lh',7),make(17,'rh',8)];
  const networks=functionalNetworks('Yeo17',raw);
  assert.deepEqual(networks.map(n=>[n.id,n.abbreviation]),[[1,'VIS-A'],[10,'LIM-B'],[11,'FPN-C'],[16,'DMN-A'],[17,'DMN-B']]);
  assert.equal(functionalNetworkInfo('Yeo17','17Networks_14-lh').name,'Temporal Parietal');
  assert.equal(functionalNetworkInfo('Yeo17','17Networks_15-lh').abbreviation,'DMN-C');
});

test('network selection adds/removes both hemispheres while preserving other chosen networks',()=>{
  const groups=functionalNetworks('Yeo17',[make(16,'lh'),make(16,'rh'),make(11,'lh'),make(11,'rh')]);
  let selected=new Set();
  selected=toggleNetworkRegions(selected,groups[0],groups);
  assert.deepEqual([...selected].sort(),[100011,200011]);
  selected=toggleNetworkRegions(selected,groups[1],groups);
  assert.equal(selected.size,4);
  selected=toggleNetworkRegions(selected,groups[0],groups);
  assert.deepEqual([...selected].sort(),[100016,200016]);
  const partial=toggleNetworkRegions(new Set([100011]),groups[0],groups);
  assert.deepEqual([...partial].sort(),[100011,200011]);
  assert.deepEqual([...toggleNetworkRegions(null,groups[0],groups)].sort(),[100016,200016]);
});

test('unknown areas and other atlases never get assigned a functional network',()=>{
  assert.equal(functionalNetworkInfo('Yeo7','17Networks_1-lh'),null);
  assert.equal(functionalNetworkInfo('aparc','7Networks_1-lh'),null);
  assert.equal(functionalNetworkInfo('Yeo7','7Networks_8-lh'),null);
  assert.equal(functionalNetworkInfo('Yeo17','FreeSurfer_Defined_Medial_Wall-lh'),null);
  assert.equal(networkDisplayName('Yeo7','7Networks_7-rh'),'Default Mode · DMN (R)');
});
