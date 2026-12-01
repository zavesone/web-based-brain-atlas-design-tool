import * as THREE from "three";

export interface BrainAlignment {
  center: THREE.Vector3; size: THREE.Vector3; yaw: number; cutoff: number;
}
export function cranialBounds(geometries: THREE.BufferGeometry[]): THREE.Box3 {
  const all=new THREE.Box3();
  for(const g of geometries){g.computeBoundingBox();all.union(g.boundingBox!);}
  const cap=new THREE.Box3(),height=all.max.y-all.min.y;
  for(const g of geometries){const p=g.getAttribute("position");for(let i=0;i<p.count;i++){
    const v=new THREE.Vector3().fromBufferAttribute(p,i);
    if(v.y>all.max.y-height*.25)cap.expandByPoint(v);
  }}
  // Estimate the cranium from the top of the model, excluding shoulders and neck.
  const size=cap.getSize(new THREE.Vector3());
  return new THREE.Box3(new THREE.Vector3(cap.min.x,all.max.y-height*.54,cap.min.z),
    new THREE.Vector3(cap.max.x,all.max.y,cap.min.z+size.z));
}

/** RAS brain coordinates -> Y-up head coordinates, preserving left/right and anterior. */
export function alignBrainGeometry(source:THREE.BufferGeometry,brainBounds:THREE.Box3,
  alignment:BrainAlignment):THREE.BufferGeometry {
  const center=brainBounds.getCenter(new THREE.Vector3()),size=brainBounds.getSize(new THREE.Vector3());
  const g=source.clone(),p=g.getAttribute("position"),yaw=THREE.MathUtils.degToRad(alignment.yaw);
  const c=Math.cos(yaw),s=Math.sin(yaw);
  for(let i=0;i<p.count;i++){
    const x=(p.getX(i)-center.x)*alignment.size.x/Math.max(size.x,1e-6);
    const y=(p.getZ(i)-center.z)*alignment.size.y/Math.max(size.z,1e-6);
    const z=(p.getY(i)-center.y)*alignment.size.z/Math.max(size.y,1e-6);
    p.setXYZ(i,c*x+s*z+alignment.center.x,y+alignment.center.y,-s*x+c*z+alignment.center.z);
  }
  g.computeVertexNormals();g.computeBoundingBox();return g;
}

export function directionUv(point:THREE.Vector3,center:THREE.Vector3):[number,number] {
  const x=point.x-center.x,y=point.y-center.y,z=point.z-center.z,r=Math.hypot(x,y,z);
  return [Math.atan2(z,x)/(2*Math.PI)+.5,Math.asin(THREE.MathUtils.clamp(y/Math.max(r,1e-6),-1,1))/Math.PI+.5];
}

/** Angular raster of the ACTUAL brain surface. Depth selects its outermost intersection.
 * This is a directional projection, never a re-use of the flattened atlas sheet. */
export function brainProjectionGeometry(source:THREE.BufferGeometry,center:THREE.Vector3,
  ids:Int32Array,visible:Set<number>|null):THREE.BufferGeometry {
  const p=source.getAttribute("position"),colors=source.getAttribute("color"),index=source.index;
  const positions:number[]=[],rgba:number[]=[],codes:number[]=[];
  const v=new THREE.Vector3();
  const count=index?index.count:p.count;
  for(let i=0;i<count;i+=3){
    const vertices=[0,1,2].map(j=>index?index.getX(i+j):i+j);
    const uv=vertices.map(k=>directionUv(v.fromBufferAttribute(p,k),center));
    if(Math.max(...uv.map(a=>a[0]))-Math.min(...uv.map(a=>a[0]))>.5)for(const a of uv)if(a[0]<.5)a[0]+=1;
    // A pole vertex has no longitude; use the two adjacent longitudes.
    for(let j=0;j<3;j++)if(uv[j][1]<1e-5||uv[j][1]>1-1e-5)uv[j][0]=(uv[(j+1)%3][0]+uv[(j+2)%3][0])/2;
    const seam=uv.some(a=>a[0]>1);
    for(const shift of seam?[0,-1]:[0])for(let j=0;j<3;j++){
      const k=vertices[j],r=v.fromBufferAttribute(p,k).distanceTo(center);
      positions.push((uv[j][0]+shift)*2-1,uv[j][1]*2-1,-Math.min(.999,r/300));
      const shown=visible===null||visible.has(ids[k])?1:0,id=Math.max(0,ids[k]);
      rgba.push(colors.getX(k),colors.getY(k),colors.getZ(k),shown);
      codes.push((id&255)/255,((id>>>8)&255)/255,((id>>>16)&255)/255,shown);
    }
  }
  const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute("rgba",new THREE.Float32BufferAttribute(rgba,4));g.setAttribute("regionCode",new THREE.Float32BufferAttribute(codes,4));return g;
}

/** Split scalp triangles at the cranial boundary, so the face/neck NEVER receive the atlas.
 * Front plane rises above the eyes; posterior plane leaves the occipital scalp visible. */
export function scalpProjectionGeometry(source:THREE.BufferGeometry,a:BrainAlignment):THREE.BufferGeometry {
  const p=source.getAttribute("position"),n=source.getAttribute("normal"),index=source.index;
  type Vertex={p:THREE.Vector3;n:THREE.Vector3};
  const plain:number[]=[],plainNormals:number[]=[],paint:number[]=[],paintNormals:number[]=[],uv:number[]=[];
  const base=a.center.y-a.size.y*.5*a.cutoff,slope=a.size.y/Math.max(a.size.z,1)*.65;
  const planes=[(v:THREE.Vector3)=>v.y-base,
    (v:THREE.Vector3)=>v.y-base-slope*(v.z-a.center.z),
    // Lift the boundary at the lateral temples to exclude protruding ears.
    (v:THREE.Vector3)=>v.y-base-1.25*(v.x-a.center.x-a.size.x*.32),
    (v:THREE.Vector3)=>v.y-base+1.25*(v.x-a.center.x+a.size.x*.32)];
  function clip(poly:Vertex[],distance:(p:THREE.Vector3)=>number,inside:boolean):Vertex[]{
    const result:Vertex[]=[];
    for(let j=0;j<poly.length;j++){
      const u=poly[j],v=poly[(j+1)%poly.length],du=distance(u.p)*(inside?1:-1),dv=distance(v.p)*(inside?1:-1);
      if(du>=0)result.push(u);
      if((du>=0)!==(dv>=0)){const t=du/(du-dv);result.push({p:u.p.clone().lerp(v.p,t),n:u.n.clone().lerp(v.n,t).normalize()});}
    }return result;
  }
  function emit(poly:Vertex[],painted:boolean){
    for(let j=1;j+1<poly.length;j++){
      const tri=[poly[0],poly[j],poly[j+1]],coords=tri.map(v=>directionUv(v.p,a.center));
      if(Math.max(...coords.map(x=>x[0]))-Math.min(...coords.map(x=>x[0]))>.5)for(const x of coords)if(x[0]<.5)x[0]+=1;
      tri.forEach((v,k)=>{(painted?paint:plain).push(v.p.x,v.p.y,v.p.z);(painted?paintNormals:plainNormals).push(v.n.x,v.n.y,v.n.z);if(painted)uv.push(...coords[k]);});
    }
  }
  const count=index?index.count:p.count;
  for(let i=0;i<count;i+=3){
    let poly:Vertex[]=[0,1,2].map(j=>{const k=index?index.getX(i+j):i+j;return {p:new THREE.Vector3().fromBufferAttribute(p,k),n:new THREE.Vector3().fromBufferAttribute(n,k)};});
    for(const plane of planes){emit(clip(poly,plane,false),false);poly=clip(poly,plane,true);if(!poly.length)break;}
    emit(poly,true);
  }
  const g=new THREE.BufferGeometry(),plainCount=plain.length/3;
  g.setAttribute("position",new THREE.Float32BufferAttribute([...plain,...paint],3));
  g.setAttribute("normal",new THREE.Float32BufferAttribute([...plainNormals,...paintNormals],3));
  g.setAttribute("uv",new THREE.Float32BufferAttribute([...Array(plainCount*2).fill(0),...uv],2));
  g.addGroup(0,plainCount,0);g.addGroup(plainCount,paint.length/3,1);
  g.computeBoundingBox();return g;
}

/** Outlines are extracted from the visible label raster, so folds cannot break the lines. */
export function outlineParcelPixels(colors:Uint8Array,labels:Uint8Array,width:number,height:number):void {
  const id=(i:number)=>labels[i]|labels[i+1]<<8|labels[i+2]<<16;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=(y*width+x)*4,current=id(i);if(!current||!labels[i+3])continue;
    const neighbor=[x+1<width?i+4:-1,y+1<height?i+width*4:-1];
    if(neighbor.some(j=>j>=0&&labels[j+3]>0&&id(j)>0&&id(j)!==current)){
      colors[i]=22;colors[i+1]=30;colors[i+2]=42;
    }
  }
}

export function renderBrainProjection(renderer:THREE.WebGLRenderer,geometries:THREE.BufferGeometry[],
  background:string,width=2048,height=1024,boundaries=false):HTMLCanvasElement {
  const scene=new THREE.Scene(),camera=new THREE.Camera();
  const mat=new THREE.ShaderMaterial({side:THREE.DoubleSide,vertexShader:`attribute vec4 rgba;attribute vec4 regionCode;varying vec4 vRgba;varying vec4 vCode;
    void main(){vRgba=rgba;vCode=regionCode;gl_Position=vec4(position,1.0);}`,
    fragmentShader:`varying vec4 vRgba;void main(){
      vec3 c=mix(12.92*vRgba.rgb,1.055*pow(max(vRgba.rgb,vec3(0.0)),vec3(1.0/2.4))-.055,step(vec3(.0031308),vRgba.rgb));
      gl_FragColor=vec4(c,vRgba.a);}`});
  for(const g of geometries){const mesh=new THREE.Mesh(g,mat);mesh.frustumCulled=false;scene.add(mesh);}
  const labelMaterial=mat.clone();labelMaterial.fragmentShader="varying vec4 vCode;void main(){gl_FragColor=vCode;}";
  const target=new THREE.WebGLRenderTarget(width,height,{depthBuffer:true});
  const old=renderer.getRenderTarget(),color=renderer.getClearColor(new THREE.Color()),alpha=renderer.getClearAlpha();
  try{
    renderer.setRenderTarget(target);renderer.setClearColor(0,0);renderer.clear();renderer.render(scene,camera);
    const pixels=new Uint8Array(width*height*4);renderer.readRenderTargetPixels(target,0,0,width,height,pixels);
    if(boundaries){
      for(const mesh of scene.children as THREE.Mesh[])mesh.material=labelMaterial;
      renderer.clear();renderer.render(scene,camera);
      const labels=new Uint8Array(pixels.length);renderer.readRenderTargetPixels(target,0,0,width,height,labels);
      outlineParcelPixels(pixels,labels,width,height);
    }
    const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext("2d")!,img=ctx.createImageData(width,height);
    for(let y=0;y<height;y++)img.data.set(pixels.subarray((height-1-y)*width*4,(height-y)*width*4),y*width*4);
    const overlay=document.createElement("canvas");overlay.width=width;overlay.height=height;overlay.getContext("2d")!.putImageData(img,0,0);
    ctx.fillStyle=background;ctx.fillRect(0,0,width,height);ctx.drawImage(overlay,0,0);return canvas;
  }finally{renderer.setRenderTarget(old);renderer.setClearColor(color,alpha);target.dispose();mat.dispose();labelMaterial.dispose();}
}
