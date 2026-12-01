import test from 'node:test';
import assert from 'node:assert/strict';
import {collectRegionEdges, createFlatMapSvg, outlineRegion, regionPath} from '../src/flatmap-svg.ts';
import {createMapTransform} from '../src/flatmap-transform.ts';

const uv = [[0,0],[2,0],[2,2],[0,2]];
const regions = [7,9].map(id => ({region_id:id,name:id === 7 ? 'A & <B> "test"' : 'Other',hemisphere:'lh',rgba:[.5,.2,.1,1],vertex_count:3}));
const edges = collectRegionEdges([[0,1,2],[0,2,3]],[7,9]);
const options = {
  width:200,height:100,title:'Atlas & <projection>',regions,
  hemispheres:[{name:'lh',uv,edges}],toCanvas:(u,v)=>[u*10+40,80-v*10],
  visible:id=>id===7,showFills:true,outlineColor:null,outlineWidth:2.6,grid:false,labels:[],
};

test('mixed printing exports editable dot and pixel patterns over fills, sharing map zoom, rotation and selection',()=>{
  const transform=createMapTransform({minX:0,maxX:2,minY:0,maxY:2},200,100,1.4,7,-4,.7);
  const regionPatterns=new Map([[7,{type:'dots',ink:[.08,.09,.1],size:6,density:.5}],
    [9,{type:'pixels',ink:[.9,.92,.9],size:6,density:.5}]]);
  const regionGradients=new Map([[7,{stops:[[.2,.3,.6],[.8,.9,.85]],start:[0,2],end:[2,0]}]]);
  const patternGrid={origin:[0,2],cellSize:.2};
  const svg=createFlatMapSvg({...options,toCanvas:transform.toCanvas,regionPatterns,regionGradients,patternGrid});
  assert.match(svg,/<pattern id="region-pattern-7"/);
  assert.match(svg,/<circle cx="0.5" cy="0.5" r="0.399"/);
  assert.match(svg,/data-pattern-region-id="7" fill="url\(#region-pattern-7\)"/);
  assert.match(svg,/fill="url\(#region-gradient-7\)"/);
  assert.doesNotMatch(svg,/region-pattern-9|<image|NaN/);
  const matrix=svg.match(/patternTransform="matrix\(([^)]+)\)"/)[1].split(' ').map(Number);
  const o=transform.toCanvas(0,2),x=transform.toCanvas(.2,2),y=transform.toCanvas(0,1.8);
  const expected=[x[0]-o[0],x[1]-o[1],y[0]-o[0],y[1]-o[1],...o];
  matrix.forEach((v,i)=>assert.ok(Math.abs(v-expected[i])<.001));
  assert.match(createFlatMapSvg({...options,regionPatterns,patternGrid,visible:()=>true}),/<rect x="0.146" y="0.146" width="0.707"/);
  const resized=new Map([...regionPatterns].map(([id,p])=>[id,{...p,dotScale:.5}]));
  const small=createFlatMapSvg({...options,toCanvas:transform.toCanvas,regionPatterns:resized,patternGrid,visible:()=>true});
  assert.match(small,/<circle cx="0.5" cy="0.5" r="0.199"/);
  assert.match(small,/<rect x="0.146" y="0.146" width="0.707"/);
  assert.equal(small.match(/patternTransform="([^"]+)"/)[1],svg.match(/patternTransform="([^"]+)"/)[1]);
  assert.doesNotMatch(createFlatMapSvg({...options,regionPatterns,showFills:false}),/<pattern|data-pattern-region/);
  assert.doesNotMatch(createFlatMapSvg({...options,regionPatterns,bitmap:{dataUrl:'data:image/png;base64,TEST',bounds:{minX:0,maxX:2,minY:0,maxY:2}}}),/<pattern|data-pattern-region/);
});

test('editable gradients follow rotation and export only visible regions; outlines and bitmaps take precedence',()=>{
  const transform=createMapTransform({minX:0,maxX:2,minY:0,maxY:2},200,100,1.4,7,-4,.7);
  const regionGradients=new Map([7,9].map(id=>[id,{stops:[[1,0,0],[0,1,0],[0,0,1]],start:[0,2],end:[2,0]}]));
  const svg=createFlatMapSvg({...options,toCanvas:transform.toCanvas,regionGradients});
  assert.match(svg,/fill="url\(#region-gradient-7\)"/);
  assert.doesNotMatch(svg,/region-gradient-9|<image/);
  assert.equal((svg.match(/<stop /g)||[]).length,3);
  const attrs=svg.match(/x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/).slice(1).map(Number);
  const expected=[...transform.toCanvas(0,2),...transform.toCanvas(2,0)];
  attrs.forEach((n,i)=>assert.ok(Math.abs(n-expected[i])<.001));
  const contours=createFlatMapSvg({...options,regionGradients,showFills:false,outlineSrgb:true});
  assert.doesNotMatch(contours,/<linearGradient/);
  assert.match(contours,/stroke="rgb\(128,51,26\)"/);
  const bitmap=createFlatMapSvg({...options,regionGradients,bitmap:{dataUrl:'data:image/png;base64,TEST',bounds:{minX:0,maxX:2,minY:0,maxY:2}}});
  assert.doesNotMatch(bitmap,/<linearGradient/);
  assert.match(bitmap,/<image/);
});

test('bitmap SVG embeds the image and clips it to only chosen vector regions after rotation and pan', () => {
  const bounds = {minX:0,maxX:2,minY:0,maxY:2};
  const transform = createMapTransform(bounds,200,100,1.6,12,-8,Math.PI/3);
  const svg = createFlatMapSvg({...options,toCanvas:transform.toCanvas,
    bitmap:{dataUrl:'data:image/png;base64,TEST',bounds}});
  assert.match(svg, /href="data:image\/png;base64,TEST"/);
  assert.match(svg, /clip-path="url\(#bitmap-regions\)"/);
  assert.match(svg, /data-region-id="7"[^>]*fill="none"/);
  assert.doesNotMatch(svg, /data-region-id="9"/);
  const matrix = svg.match(/transform="matrix\(([^)]+)\)"/)[1].split(' ').map(Number);
  const origin = transform.toCanvas(0,2), right = transform.toCanvas(2,2), bottom = transform.toCanvas(0,0);
  const expected = [right[0]-origin[0],right[1]-origin[1],bottom[0]-origin[0],bottom[1]-origin[1],...origin];
  matrix.forEach((value,i)=>assert.ok(Math.abs(value-expected[i])<.001));
  const none = createFlatMapSvg({...options,visible:()=>false,bitmap:{dataUrl:'data:image/png;base64,TEST',bounds}});
  assert.doesNotMatch(none, /<image/);
  const contours = createFlatMapSvg({...options,showFills:false,bitmap:{dataUrl:'data:image/png;base64,TEST',bounds}});
  assert.doesNotMatch(contours, /<image/);
  assert.match(contours, /stroke-width="2.6"/);
});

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
