import * as THREE from "three";

/** Capture the complete map without labels, grid, pan, zoom, hover or selection ghosts. */
export function captureAtlasTexture(renderer:THREE.WebGLRenderer, mesh:THREE.Mesh | null,
  outline:THREE.Object3D | null, fills:boolean,
  bounds:{minX:number;maxX:number;minY:number;maxY:number}, size=2048):HTMLCanvasElement | null {
  if (!mesh) return null;
  const camera=new THREE.OrthographicCamera(bounds.minX,bounds.maxX,bounds.maxY,bounds.minY,0.1,10);
  camera.position.z=1;camera.lookAt(0,0,0);
  const scene=new THREE.Scene();
  const object=fills ? mesh.clone(false) : outline?.clone(false);
  if (!object) return null;
  object.visible=true;scene.add(object);
  const target=new THREE.WebGLRenderTarget(size,size,{depthBuffer:false});
  const previous=renderer.getRenderTarget(), clearColor=renderer.getClearColor(new THREE.Color()),alpha=renderer.getClearAlpha();
  const uniforms=(mesh.material as THREE.ShaderMaterial).uniforms;
  const temporarilyDisabled=["uHighlightedId","uSelectingRegions","uShowSelectionContext"].filter(k=>uniforms[k]);
  const saved=temporarilyDisabled.map(k=>uniforms[k].value);
  try {
    temporarilyDisabled.forEach(k=>uniforms[k].value=0);
    renderer.setRenderTarget(target);renderer.setClearColor(0x000000,0);renderer.clear();renderer.render(scene,camera);
    const pixels=new Uint8Array(size*size*4);renderer.readRenderTargetPixels(target,0,0,size,size,pixels);
    const canvas=document.createElement("canvas");canvas.width=canvas.height=size;
    const ctx=canvas.getContext("2d")!,data=ctx.createImageData(size,size);
    for(let y=0;y<size;y++) data.data.set(pixels.subarray((size-1-y)*size*4,(size-y)*size*4),y*size*4);
    ctx.putImageData(data,0,0);return canvas;
  } finally {
    temporarilyDisabled.forEach((k,i)=>uniforms[k].value=saved[i]);
    renderer.setRenderTarget(previous);renderer.setClearColor(clearColor,alpha);target.dispose();
  }
}
