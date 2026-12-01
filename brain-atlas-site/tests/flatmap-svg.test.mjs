import test from 'node:test';
import assert from 'node:assert/strict';
import {collectRegionEdges, createFlatMapSvg, outlineRegion, regionPath} from '../src/flatmap-svg.ts';

const uv = [[0,0],[2,0],[2,2],[0,2]];
const regions = [7,9].map(id => ({region_id:id,name:id === 7 ? 'A & <B> "test"' : 'Other',hemisphere:'lh',rgba:[.5,.2,.1,1],vertex_count:3}));
const edges = collectRegionEdges([[0,1,2],[0,2,3]],[7,9]);
const options = {
  width:200,height:100,title:'Atlas & <projection>',regions,
  hemispheres:[{name:'lh',uv,edges}],toCanvas:(u,v)=>[u*10+40,80-v*10],
  visible:id=>id===7,showFills:true,outlineColor:null,outlineWidth:2.6,grid:false,labels:[],
};

test('shared edges retain both neighboring regions, interior triangulation edges disappear', () => {
  assert.equal(edges.length,5);
  assert.deepEqual(edges.find(e=>e[3]===9),[2,0,7,9]);
  assert.equal(collectRegionEdges([[0,1,2],[0,2,3]],[7,7]).length,4);
});

test('either selected neighbor keeps its full contour; hidden pairs produce none', () => {
  const shared=edges.find(e=>e[3]===9);
  assert.equal(outlineRegion(shared,id=>id===7),7);
  assert.equal(outlineRegion(shared,id=>id===9),9);
  assert.equal(outlineRegion(shared,()=>false),null);
  assert.equal(edges.filter(e=>outlineRegion(e,id=>id===7)!==null).length,3);
});

test('SVG exports only selected regions as closed vector shapes and safely escapes metadata', () => {
  const svg=createFlatMapSvg(options);
  assert.match(svg,/data-region-id="7"/);
  assert.doesNotMatch(svg,/data-region-id="9"|<image|data:image/);
  assert.match(svg,/data-region-name="A &amp; &lt;B&gt; &quot;test&quot;"/);
  assert.match(svg,/<title>Atlas &amp; &lt;projection&gt;<\/title>/);
  assert.match(svg,/d="M[^"Z]+Z"/);
  assert.match(svg,/fill-rule="evenodd"/);
  assert.match(svg,/viewBox="0 0 200 100"/);
});

test('outline-only export preserves width, custom color, transformed coordinates and selected-side boundaries', () => {
  const svg=createFlatMapSvg({...options,showFills:false,outlineColor:'#123abc'});
  assert.match(svg,/fill="none" stroke="#123abc" stroke-width="2.6"/);
  assert.equal((svg.match(/M/g)||[]).length,3);
  assert.match(svg,/40,80/);
  assert.doesNotMatch(svg,/data-region-id="9"/);
});

test('holes remain holes without exporting all the underlying triangles', () => {
  const ring=[[-2,-2],[2,-2],[2,2],[-2,2],[-1,-1],[1,-1],[1,1],[-1,1]];
  const faces=[];
  for(let i=0;i<4;i++) { const j=(i+1)%4; faces.push([i,j,j+4],[i,j+4,i+4]); }
  const boundary=collectRegionEdges(faces,faces.map(()=>7));
  assert.equal(boundary.length,8);
  const path=regionPath(boundary.map(([a,b])=>[a,b]),v=>ring[v].join(','));
  assert.equal((path.match(/M/g)||[]).length,2);
  assert.equal((path.match(/Z/g)||[]).length,2);
});

test('None exports no region paths, and All exports both regions', () => {
  assert.doesNotMatch(createFlatMapSvg({...options,visible:()=>false}),/<path|data-region-id/);
  const all=createFlatMapSvg({...options,visible:()=>true});
  assert.match(all,/data-region-id="7"/);
  assert.match(all,/data-region-id="9"/);
});
