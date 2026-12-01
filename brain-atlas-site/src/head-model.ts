import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import {normalizeHeadModel} from "./head-geometry.ts";
import type {HeadUpAxis} from "./head-geometry.ts";

import {alignBrainGeometry,brainProjectionGeometry,cranialBounds,renderBrainProjection,scalpProjectionGeometry} from "./head-projection.ts";
import type {BrainAlignment} from "./head-projection.ts";

export interface HeadSettings {
  up:HeadUpAxis; sizeX:number; sizeY:number; sizeZ:number;
  offsetX:number; offsetY:number; offsetZ:number; yaw:number; cutoff:number;
  showBrain:boolean; boundaries:boolean; background:string; finish:"chrome"|"matte";
}
export const defaultHeadSettings:HeadSettings={up:"y",sizeX:1,sizeY:1,sizeZ:1,
  offsetX:0,offsetY:0,offsetZ:0,yaw:0,cutoff:.45,showBrain:false,boundaries:true,background:"#b8bdc7",finish:"matte"};

function disposeSource(root: THREE.Object3D): void {
  const textures=new Set<THREE.Texture>();
  root.traverse(object=>{
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
      material.dispose();
    }
  });
  textures.forEach(t=>t.dispose());
}

export async function parseHeadModel(buffer: ArrayBuffer, filename: string): Promise<THREE.Object3D> {
  if (buffer.byteLength > 100*1024*1024) throw new Error("Please use a model smaller than 100 MB.");
  const format=filename.split(".").pop()?.toLowerCase();
  if (format === "obj") return new OBJLoader().parse(new TextDecoder().decode(buffer));
  if (format === "stl") return new THREE.Mesh(new STLLoader().parse(buffer));
  if (format !== "glb" && format !== "gltf") throw new Error("Use GLB, embedded GLTF, OBJ or STL.");
  let json: Record<string, any>;
  if (format === "glb") {
    if (buffer.byteLength < 20 || new DataView(buffer).getUint32(0,true) !== 0x46546c67) throw new Error("Invalid GLB file.");
    const length=new DataView(buffer).getUint32(12,true);
    if (20+length>buffer.byteLength) throw new Error("Incomplete GLB file.");
    json=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,length)));
  } else json=JSON.parse(new TextDecoder().decode(buffer));
  for (const item of [...(json.buffers??[]),...(json.images??[])]) {
    if (item.uri && !item.uri.startsWith("data:")) throw new Error("External model files are not loaded. Export a packed GLB or an embedded GLTF.");
  }
  if (json.extensionsRequired?.some((name:string)=>["KHR_draco_mesh_compression","EXT_meshopt_compression"].includes(name))) {
    throw new Error("Export the model as GLB without Draco/Meshopt compression.");
  }
  const manager=new THREE.LoadingManager();
  manager.setURLModifier(url=>{
    if (url.startsWith("blob:") || url.startsWith("data:")) return url;
    throw new Error("Only embedded model resources are allowed.");
  });
  const gltf=await new GLTFLoader(manager).parseAsync(format==="glb" ? buffer : JSON.stringify(json),"");
  return gltf.scene;
}

export class HeadModelLayer {
  readonly group=new THREE.Group();
  active=false;hasUV=false;name="";
  settings:HeadSettings={...defaultHeadSettings};
  private attribution="";
  private source:THREE.BufferGeometry[]=[];
  private brain:Array<{geometry:THREE.BufferGeometry;ids:Int32Array}>=[];
  private visible:Set<number>|null=null;
  private materials:THREE.MeshPhysicalMaterial[]=[];
  private texture:THREE.CanvasTexture|null=null;
  private environment:THREE.Texture|null=null;
  private environmentRotation=new THREE.Euler();
  private environmentIntensity=.6;
  private loadVersion=0;private disposed=false;
  private renderer:THREE.WebGLRenderer;
  constructor(scene:THREE.Scene,renderer:THREE.WebGLRenderer){this.renderer=renderer;this.group.visible=false;scene.add(this.group);}
  get hasBrain():boolean{return this.brain.length>0;}
  async load(buffer:ArrayBuffer,filename:string,attribution=""):Promise<{hasUV:boolean;name:string}>{
    const version=++this.loadVersion,root=await parseHeadModel(buffer,filename);
    root.traverse(o=>{const value=o.userData.attribution;if(!attribution&&typeof value==="string"&&value.length<=4096)attribution=value;});
    let prepared:ReturnType<typeof normalizeHeadModel>;
    try{prepared=normalizeHeadModel(root);}finally{disposeSource(root);}
    if(version!==this.loadVersion||this.disposed){prepared.geometries.forEach(g=>g.dispose());throw new Error("Model loading was superseded.");}
    this.clearModel();this.source=prepared.geometries;this.hasUV=prepared.hasUV;this.name=filename;this.attribution=attribution;
    this.materials=[0,1].map(()=>new THREE.MeshPhysicalMaterial({roughness:.7,metalness:0,side:THREE.DoubleSide,envMap:this.environment,envMapIntensity:this.environmentIntensity,envMapRotation:this.environmentRotation.clone()}));
    this.rebuild();this.setActive(true);return {hasUV:this.hasUV,name:filename};
  }
  setEnvironment(texture:THREE.Texture|null,intensity:number,rotation:THREE.Euler):void {
    this.environment=texture;this.environmentIntensity=intensity;this.environmentRotation.copy(rotation);
    for(const material of this.materials){
      if(material.envMap!==texture){material.envMap=texture;material.needsUpdate=true;}
      material.envMapIntensity=intensity;material.envMapRotation.copy(rotation);
    }
  }
  setActive(active:boolean):void{this.active=active&&this.source.length>0;this.group.visible=this.active;}
  setBrain(parts:Array<{geometry:THREE.BufferGeometry;ids:Int32Array}>):void{
    this.brain.forEach(p=>p.geometry.dispose());this.brain=parts;this.rebuild();
  }
  recolorBrain(color:(id:number,x:number,z:number,original:[number,number,number])=>[number,number,number]):void{
    for(const part of this.brain){
      const g=part.geometry,p=g.getAttribute("position"),c=g.getAttribute("color");
      const original=(g.userData.originalColors??=Float32Array.from(c.array)) as Float32Array;
      for(let i=0;i<p.count;i++){const rgb=color(part.ids[i],p.getX(i),p.getZ(i),[original[i*3],original[i*3+1],original[i*3+2]]);c.setXYZ(i,...rgb);}
      c.needsUpdate=true;
    }this.rebuild();
  }
  setVisibleRegions(ids:Set<number>|null):void{this.visible=ids;this.rebuild();}
  setSettings(patch:Partial<HeadSettings>):void{this.settings={...this.settings,...patch};this.rebuild();}
  private alignment(head:THREE.BufferGeometry[]):BrainAlignment{
    const cap=cranialBounds(head),center=cap.getCenter(new THREE.Vector3()),size=cap.getSize(new THREE.Vector3());
    center.add(new THREE.Vector3(this.settings.offsetX,this.settings.offsetY,this.settings.offsetZ));
    size.multiply(new THREE.Vector3(.87*this.settings.sizeX,.90*this.settings.sizeY,.88*this.settings.sizeZ));
    return {center,size,yaw:this.settings.yaw,cutoff:this.settings.cutoff};
  }
  private clearDisplay():void{
    for(const mesh of this.group.children as THREE.Mesh[]){mesh.geometry.dispose();if(mesh.userData.alignmentPreview)(mesh.material as THREE.Material).dispose();}
    this.group.clear();
  }
  private rebuild():void{
    if(!this.source.length||!this.materials.length)return;
    this.clearDisplay();
    // Work in one Y-up coordinate system for the head, atlas and cranial mask.
    const head=this.source.map(g=>{const clone=g.clone();if(this.settings.up==="z")clone.rotateX(-Math.PI/2);return clone;});
    const a=this.alignment(head),bounds=new THREE.Box3();
    for(const part of this.brain){part.geometry.computeBoundingBox();bounds.union(part.geometry.boundingBox!);}
    const aligned=this.brain.map(part=>alignBrainGeometry(part.geometry,bounds,a));
    if(aligned.length){
      const projected=aligned.map((g,i)=>brainProjectionGeometry(g,a.center,this.brain[i].ids,this.visible));
      let canvas:HTMLCanvasElement;
      try{canvas=renderBrainProjection(this.renderer,projected,this.settings.background,2048,1024,
        this.settings.boundaries&&!this.brain.some(p=>p.geometry.userData.continuousColors));}finally{projected.forEach(g=>g.dispose());}
      if(!this.texture){this.texture=new THREE.CanvasTexture(canvas);this.texture.colorSpace=THREE.SRGBColorSpace;
        this.texture.wrapS=THREE.RepeatWrapping;this.texture.wrapT=THREE.ClampToEdgeWrapping;
        // Discrete labels remain crisp; never blur/interpolate between parcels.
        this.texture.magFilter=THREE.NearestFilter;this.texture.minFilter=THREE.NearestFilter;this.texture.generateMipmaps=false;
      }else{this.texture.image=canvas;this.texture.needsUpdate=true;}
    }
    const chrome=this.settings.finish==="chrome";
    for(const [i,m] of this.materials.entries()){
      m.color.set(i===1&&aligned.length?0xffffff:this.settings.background);
      m.metalness=chrome?.6:0;m.roughness=chrome?.25:.75;m.clearcoat=chrome?.8:0;m.iridescence=0;
      const map=i===1&&aligned.length?this.texture:null;if(map!==m.map){m.map=map;m.needsUpdate=true;}
      m.transparent=this.settings.showBrain;m.opacity=this.settings.showBrain?.18:1;m.depthWrite=!this.settings.showBrain;
    }
    for(const g of head){this.group.add(new THREE.Mesh(scalpProjectionGeometry(g,a),this.materials));g.dispose();}
    for(const g of aligned){
      if(this.settings.showBrain){
        const material=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
        const mesh=new THREE.Mesh(g,material);mesh.userData.alignmentPreview=true;this.group.add(mesh);
      }else g.dispose();
    }
  }
  async exportGlb():Promise<ArrayBuffer|null>{
    if(!this.active||!this.hasBrain)return null;
    const preview=this.settings.showBrain;
    if(preview){this.settings.showBrain=false;this.rebuild();}
    try{
      this.group.userData={model:this.name,attribution:this.attribution||undefined,
        atlasProjection:"outer cortical surface projected radially onto cranial scalp",alignment:"manual template alignment",settings:{...this.settings}};
      return await new GLTFExporter().parseAsync(this.group,{binary:true}) as ArrayBuffer;
    }finally{if(preview){this.settings.showBrain=true;this.rebuild();}}
  }
  private clearModel():void{this.clearDisplay();this.source.forEach(g=>g.dispose());this.source=[];this.materials.forEach(m=>m.dispose());this.materials=[];}
  dispose():void{this.disposed=true;this.loadVersion++;this.clearModel();this.brain.forEach(p=>p.geometry.dispose());this.group.removeFromParent();this.texture?.dispose();}
}
