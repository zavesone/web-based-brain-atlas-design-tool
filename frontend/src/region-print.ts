import * as THREE from "three";
import type {RegionStyle} from "./region-palettes";
import {srgbChannelToLinear} from "./region-palettes.ts";

/** Shared dot/square mask in map coordinates, used by both WebGL views. */
export const PRINT_MASK_GLSL = `
float regionPrintMask(vec2 position, float kind, float cellSize, float density, float dotScale) {
  vec2 q = fract(position / max(cellSize,0.000001)) - 0.5;
  float distanceToCenter = kind < 1.5 ? length(q) : max(abs(q.x),abs(q.y));
  float radius = kind < 1.5 ? min(0.48,sqrt(density / 3.14159265359)*dotScale) : 0.5*sqrt(density);
  float edge = max(fwidth(distanceToCenter),0.001);
  return 1.0-smoothstep(radius-edge,radius+edge,distanceToCenter);
}`;

/** Extend the existing visibility shader; keep native geometry and picking intact. */
export function attachRegionPrint(geometry:THREE.BufferGeometry,material:THREE.Material): void {
  const count=geometry.getAttribute("position").count;
  geometry.setAttribute("aPrintPattern",new THREE.BufferAttribute(new Float32Array(count*4),4));
  const uniforms={uPrintCellSize:{value:2.7},uPrintDensity:{value:.5},uPrintDotScale:{value:1}};
  material.userData.regionPrint=uniforms;
  const previous=material.onBeforeCompile.bind(material),key=material.customProgramCacheKey.bind(material);
  material.onBeforeCompile=(shader,renderer)=>{
    previous(shader,renderer);
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader="attribute vec4 aPrintPattern;\nvarying vec4 vPrintPattern;\nvarying vec3 vPrintPoint;\nvarying vec3 vPrintNormal;\n"+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nvPrintPattern=aPrintPattern;\nvPrintPoint=position;\nvPrintNormal=normal;");
    const triplanar=`
float regionSurfacePrintMask() {
  vec3 weight=pow(abs(normalize(vPrintNormal)),vec3(8.0));
  weight/=max(dot(weight,vec3(1.0)),0.00001);
  return weight.x*regionPrintMask(vPrintPoint.yz,vPrintPattern.x,uPrintCellSize,uPrintDensity,uPrintDotScale)
    +weight.y*regionPrintMask(vPrintPoint.xz,vPrintPattern.x,uPrintCellSize,uPrintDensity,uPrintDotScale)
    +weight.z*regionPrintMask(vPrintPoint.xy,vPrintPattern.x,uPrintCellSize,uPrintDensity,uPrintDotScale);
}`;
    shader.fragmentShader="varying vec4 vPrintPattern;\nvarying vec3 vPrintPoint;\nvarying vec3 vPrintNormal;\nuniform float uPrintCellSize;\nuniform float uPrintDensity;\nuniform float uPrintDotScale;\n"+PRINT_MASK_GLSL+triplanar+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace("#include <color_fragment>",
      "#include <color_fragment>\nif(vPrintPattern.x>0.5) diffuseColor.rgb=mix(diffuseColor.rgb,vPrintPattern.yzw,regionSurfacePrintMask());");
  };
  material.customProgramCacheKey=()=>key()+"|atlas-region-print-v1";
}
export function updateRegionPrint(geometry:THREE.BufferGeometry,ids:Int32Array,styles:ReadonlyMap<number,RegionStyle>): void {
  const attr=geometry.getAttribute("aPrintPattern") as THREE.BufferAttribute;
  (attr.array as Float32Array).fill(0);
  for(let i=0;i<ids.length;i++) {
    const p=styles.get(ids[i])?.pattern;
    if(p) attr.setXYZW(i,p.type==="dots"?1:2,...p.ink.map(srgbChannelToLinear) as [number,number,number]);
  }
  attr.needsUpdate=true;
}
