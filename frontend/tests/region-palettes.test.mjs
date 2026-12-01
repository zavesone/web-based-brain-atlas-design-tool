import test from 'node:test';
import assert from 'node:assert/strict';
import {REGION_PALETTES, regionPaletteStyles, regionStyleColor, regionGradientPosition,
  regionGradientEndpoints, originalRegionPalette, srgbChannelToLinear, storedRegionPalette, isRegionalPalette, regionRasterSettings, rasterMixEnabled,regionStyleCss} from '../src/region-palettes.ts';

const regions = [1,2,3,4,5,6,7].flatMap(n=>['lh','rh'].map((hemisphere,i)=>({
  region_id:n+i*100,name:`7Networks_${n}-${hemisphere}`,hemisphere,rgba:[n/10,.2,.4,1],vertex_count:100,
})));
regions.push({region_id:0,name:'unknown-lh',hemisphere:'lh',rgba:[.1,.1,.1,0],vertex_count:300});

test('reference and regional palettes give distinct network colors, consistent across hemispheres and input order',()=>{
  const before=structuredClone(regions);
  assert.equal(REGION_PALETTES.length,13);
  for(const p of REGION_PALETTES.slice(1)) {
    const styles=regionPaletteStyles(regions,{id:p.id,gradient:true});
    const reverse=regionPaletteStyles([...regions].reverse(),{id:p.id,gradient:true});
    const unique=new Set();
    for(let n=1;n<=7;n++) {
      assert.deepEqual(styles.get(n),styles.get(n+100));
      assert.deepEqual(styles.get(n),reverse.get(n));
      unique.add(JSON.stringify(styles.get(n).color));
    }
    assert.equal(unique.size,7);
    assert.deepEqual(styles.get(0),{color:[.1,.1,.1],stops:undefined});
  }
  assert.deepEqual(regions,before);
});

test('original restores source colors exactly; turning gradients off preserves palette base colors',()=>{
  const original=regionPaletteStyles(regions,originalRegionPalette);
  const gradient=regionPaletteStyles(regions,{id:'tempered',gradient:true});
  const solid=regionPaletteStyles(regions,{id:'tempered',gradient:false});
  for(const r of regions) {
    assert.deepEqual(original.get(r.region_id).color,r.rgba.slice(0,3));
    assert.equal(original.get(r.region_id).stops,undefined);
    assert.deepEqual(solid.get(r.region_id).color,gradient.get(r.region_id).color);
    assert.equal(solid.get(r.region_id).stops,undefined);
  }
});

test('repeated hues vary in larger atlases while remaining in the color gamut',()=>{
  const larger=Array.from({length:100},(_,n)=>({...regions[0],region_id:n+1,name:`area_${n+1}-lh`}));
  const styles=regionPaletteStyles(larger,{id:'oxide',gradient:true});
  assert.notDeepEqual(styles.get(1).color,styles.get(8).color);
  for(const s of styles.values()) for(const c of [s.color,...s.stops])
    assert.ok(c.every(v=>v>=0&&v<=1));
});

test('thermal and chrome ramps retain their shadows and hotspots, with all stops sampled exactly',()=>{
  for(const p of REGION_PALETTES.filter(p=>p.ramp.length)) {
    const style=regionPaletteStyles(regions,{id:p.id,gradient:true}).get(1);
    assert.equal(style.stops.length,11);
    style.stops.forEach((c,i)=>regionStyleColor(style,i/10).forEach((v,j)=>assert.ok(Math.abs(v-c[j])<1e-12)));
    assert.ok(style.stops.some(c=>c.reduce((a,v)=>a+v,0)<.9));
    assert.ok(style.stops.some(c=>Math.max(...c)-Math.min(...c)>.25));
  }
});

test('new regional palettes use visibly different hue families throughout their gradients',()=>{
  const regional=REGION_PALETTES.filter(p=>isRegionalPalette(p)&&p.regionalRamps.every(ramp=>ramp.length>1));
  assert.equal(regional.length,4);
  for(const p of regional) {
    const styles=regionPaletteStyles(regions,{id:p.id,gradient:true});
    const signatures=new Set(Array.from({length:7},(_,i)=>JSON.stringify(styles.get(i+1).stops)));
    assert.equal(signatures.size,7);
    for(let a=1;a<=7;a++) for(let b=a+1;b<=7;b++) {
      const distance=[.25,.5,.75].reduce((sum,t)=>{
        const ac=regionStyleColor(styles.get(a),t),bc=regionStyleColor(styles.get(b),t);
        return sum+Math.sqrt(ac.reduce((d,c,i)=>d+(c-bc[i])**2,0));
      },0)/3;
      assert.ok(distance>.16,`${p.name}: gradient families ${a} and ${b} are too similar (${distance})`);
    }
    const larger=Array.from({length:21},(_,i)=>({...regions[0],region_id:i+1,name:`area_${i+1}-lh`}));
    const variations=regionPaletteStyles(larger,{id:p.id,gradient:true});
    assert.notDeepEqual(variations.get(1).stops,variations.get(8).stops);
    for(const s of variations.values()) for(const c of s.stops) assert.ok(c.every(v=>v>=0&&v<=1));
  }
});

test('poster palette combines solid black and acid yellow with actual metallic gradients, even across repeated slots',()=>{
  const larger=Array.from({length:21},(_,i)=>({...regions[0],region_id:i+1,name:`area_${i+1}-lh`}));
  const styles=regionPaletteStyles(larger,{id:'black-acid-metal',gradient:true});
  const solid=regionPaletteStyles(larger,{id:'black-acid-metal',gradient:false});
  for(const id of [1,8,15]) {
    assert.equal(styles.get(id).stops,undefined);
    assert.deepEqual(styles.get(id).color,[8/255,10/255,9/255]);
    assert.deepEqual(regionStyleColor(styles.get(id),0),regionStyleColor(styles.get(id),1));
  }
  for(const id of [2,9,16]) {
    assert.equal(styles.get(id).stops,undefined);
    assert.deepEqual(styles.get(id).color,[233/255,1,55/255]);
  }
  for(const id of [3,4,5,7,10,11,12,14]) {
    assert.ok(styles.get(id).stops.length>=7);
    assert.notDeepEqual(regionStyleColor(styles.get(id),.2),regionStyleColor(styles.get(id),.6));
    assert.equal(solid.get(id).stops,undefined);
  }
});

test('blue-orange poster palette retains solid black and lime accents with separate broad metallic color families',()=>{
  const larger=Array.from({length:21},(_,i)=>({...regions[0],region_id:i+1,name:`area_${i+1}-lh`}));
  const styles=regionPaletteStyles(larger,{id:'blue-heat-chrome',gradient:true});
  for(const id of [1,8,15]) {
    assert.equal(styles.get(id).stops,undefined);
    assert.deepEqual(styles.get(id).color,[17/255,24/255,27/255]);
  }
  for(const id of [5,12,19]) {
    assert.equal(styles.get(id).stops,undefined);
    assert.deepEqual(styles.get(id).color,[154/255,251/255,47/255]);
  }
  for(const id of [2,3,4,6,7]) assert.equal(styles.get(id).stops.length,9);
  for(const t of [.4,.5,.6]) {
    const blue=regionStyleColor(styles.get(2),t),orange=regionStyleColor(styles.get(3),t);
    assert.ok(blue[2]-blue[0]>.35);
    assert.ok(orange[0]-orange[2]>.5);
  }
  const silver=regionStyleColor(styles.get(4),.5);
  assert.ok(Math.max(...silver)-Math.min(...silver)<.08);
});

test('print collage mixes solids, gradients, dots, reverse dots and pixels; raster can be combined with other palettes',()=>{
  const styles=regionPaletteStyles(regions,{id:'print-collage',gradient:true});
  assert.equal(styles.get(1).stops,undefined);
  assert.equal(styles.get(1).pattern,undefined);
  assert.ok(styles.get(2).stops.length>1);
  assert.equal(styles.get(3).pattern.type,'dots');
  assert.ok(styles.get(3).pattern.ink[0]<.1);
  assert.ok(styles.get(4).pattern.ink[0]>.8);
  assert.equal(styles.get(5).pattern.type,'pixels');
  assert.equal(styles.get(6).pattern,undefined);
  assert.ok(styles.get(7).stops.length>1);
  assert.equal(styles.get(7).pattern.type,'dots');
  assert.equal(styles.get(0).pattern,undefined);
  for(let n=1;n<=7;n++) assert.deepEqual(styles.get(n),styles.get(n+100));
  const off=regionPaletteStyles(regions,{id:'print-collage',gradient:true,raster:false});
  assert.ok([...off.values()].every(s=>!s.pattern));
  const mixed=regionPaletteStyles(regions,{id:'blue-heat-chrome',gradient:true,raster:true,printSize:9,printDensity:.65});
  assert.equal(mixed.get(3).pattern.size,9);
  assert.equal(mixed.get(3).pattern.density,.65);
  assert.match(regionStyleCss(mixed.get(3)),/data:image\/svg\+xml/);
  assert.deepEqual(regionRasterSettings({id:'print-collage',gradient:true,printSize:100,printDensity:-1,printDotScale:100}),{size:14,density:.15,dotScale:1.2});
  assert.deepEqual(regionRasterSettings({id:'print-collage',gradient:true,printSize:NaN,printDotScale:NaN}),{size:6,density:.5,dotScale:1});
  assert.equal(rasterMixEnabled({id:'original',gradient:false}),false);
});

test('dot size changes only circle diameters and preserves grid spacing, pixel squares and colors',()=>{
  const state={id:'print-collage',gradient:true,printSize:8,printDensity:.5};
  const full=regionPaletteStyles(regions,state),small=regionPaletteStyles(regions,{...state,printDotScale:.5});
  const css=regionStyleCss(small.get(3));
  const svg=decodeURIComponent(css.match(/data:image\/svg\+xml,([^\"]+)/)[1]);
  const radius=Number(svg.match(/ r="([^"]+)"/)[1]);
  assert.ok(Math.abs(radius-8*Math.sqrt(.5/Math.PI)*.5)<1e-12);
  assert.equal(small.get(3).pattern.size,8);
  assert.deepEqual(small.get(3).color,full.get(3).color);
  assert.deepEqual(small.get(3).stops,full.get(3).stops);
  assert.equal(regionStyleCss(small.get(5)),regionStyleCss(full.get(5)));
});

test('gradient endpoints encode the same color plane as map vertices and SVG, including nonsquare bounds',()=>{
  const b={minX:-8,maxX:6,minY:-2,maxY:3};
  const [start,end]=regionGradientEndpoints(b);
  assert.ok(Math.abs(regionGradientPosition(...start,b))<1e-12);
  assert.ok(Math.abs(regionGradientPosition(...end,b)-1)<1e-12);
  const s={color:[1,0,0],stops:[[1,0,0],[0,1,0],[0,0,1]]};
  assert.deepEqual(regionStyleColor(s,-1),[1,0,0]);
  assert.deepEqual(regionStyleColor(s,.5),[0,1,0]);
  assert.deepEqual(regionStyleColor(s,2),[0,0,1]);
  const dx=end[0]-start[0],dy=end[1]-start[1];
  const x=2,y=-1;
  const projection=((x-start[0])*dx+(y-start[1])*dy)/(dx*dx+dy*dy);
  assert.ok(Math.abs(projection-regionGradientPosition(x,y,b))<1e-12);
});

test('all regions use the same gradient direction regardless of their aspect ratio and size',()=>{
  const bounds=[
    {minX:-8,maxX:6,minY:-2,maxY:3},
    {minX:0,maxX:20,minY:0,maxY:1},
    {minX:3,maxX:4,minY:-10,maxY:10},
    {minX:-.2,maxX:.2,minY:-.2,maxY:.2},
  ];
  let direction;
  for(const b of bounds) {
    const [start,end]=regionGradientEndpoints(b);
    const dx=end[0]-start[0],dy=end[1]-start[1];
    const length=Math.hypot(dx,dy), unit=[dx/length,dy/length];
    if(!direction) direction=unit;
    unit.forEach((v,i)=>assert.ok(Math.abs(v-direction[i])<1e-12));
    assert.ok(Math.abs(regionGradientPosition(b.minX,b.maxY,b))<1e-12);
    assert.ok(Math.abs(regionGradientPosition(b.maxX,b.minY,b)-1)<1e-12);
    assert.ok(Math.abs(regionGradientPosition((b.minX+b.maxX)/2,(b.minY+b.maxY)/2,b)-.5)<1e-12);
    const x=(b.minX+b.maxX)/2,y=(b.minY+b.maxY)/2;
    const gx=regionGradientPosition(x+.001,y,b)-regionGradientPosition(x,y,b);
    const gy=regionGradientPosition(x,y+.001,b)-regionGradientPosition(x,y,b);
    assert.ok(Math.abs(gy/gx-dy/dx)<1e-9);
  }
  const point={minX:2,maxX:2,minY:3,maxY:3};
  assert.equal(regionGradientPosition(2,3,point),.5);
  assert.deepEqual(regionGradientEndpoints(point),[[2,3],[2,3]]);
});

test('palette storage fallback and sRGB conversion are safe without browser storage',()=>{
  assert.deepEqual(storedRegionPalette(),originalRegionPalette);
  assert.equal(srgbChannelToLinear(0),0);
  assert.equal(srgbChannelToLinear(1),1);
  assert.ok(Math.abs(srgbChannelToLinear(.5)-.21404114048223255)<1e-12);
});

test('saved old palettes migrate to reference themes and invalid saved IDs safely restore the atlas',()=>{
  const previous=globalThis.localStorage;
  try {
    let saved={id:'acid-bloom',gradient:true};
    globalThis.localStorage={getItem:()=>JSON.stringify(saved)};
    assert.deepEqual(storedRegionPalette(),{id:'tempered',gradient:true});
    saved={id:'cyber-sorbet',gradient:false};
    assert.deepEqual(storedRegionPalette(),{id:'chrome-fuchsia',gradient:false});
    saved={id:'oxide',gradient:true};
    assert.deepEqual(storedRegionPalette(),saved);
    saved={id:'constructor',gradient:true};
    assert.deepEqual(storedRegionPalette(),originalRegionPalette);
  } finally {
    if (previous===undefined) delete globalThis.localStorage;
    else globalThis.localStorage=previous;
  }
});
