import * as THREE from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";

export type HeadLightPresetId = "studio" | "rim" | "window" | "warehouse" | "sky" | "sun";
export interface HeadLightingSettings {
  exposure:number; rotation:number; alignment:"world"|"camera"; showBackground:boolean;
}
export interface HeadLightPreset {
  id:HeadLightPresetId; name:string; description:string; asset:string; angle:number;
}
export const headLightPresets:readonly HeadLightPreset[] = [
  {id:"studio",name:"Soft Studio",asset:"studio_small_09",angle:0,
    description:"Large octaboxes · broad highlights and soft fill"},
  {id:"rim",name:"Contrast Studio",asset:"studio_small_03",angle:0,
    description:"Asymmetric studio sources · stronger directional contrast"},
  {id:"window",name:"Window Loft",asset:"photo_studio_loft_hall",angle:0,
    description:"Large side windows · directional daylight and interior bounce"},
  {id:"warehouse",name:"Warehouse",asset:"empty_warehouse_01",angle:0,
    description:"Ceiling fixtures and side windows · overhead highlights and lower fill"},
  {id:"sky",name:"Open Sky",asset:"kloppenheim_06_puresky",angle:0,
    description:"Wide sky illumination · gentle directional gradients"},
  {id:"sun",name:"Sunlit Room",asset:"lebombo",angle:0,
    description:"Curtained daylight · broad window highlights and warm room bounce"},
];
export const defaultHeadLightingSettings:HeadLightingSettings={exposure:0,rotation:0,alignment:"world",showBackground:false};
interface Environment {panorama:THREE.DataTexture;filtered:THREE.WebGLRenderTarget;gain:number;}
type EnvironmentCallback=(texture:THREE.Texture|null,intensity:number,rotation:THREE.Euler)=>void;
const storageKey="brain-atlas-head-environment-v2";

/** Equalize illumination without clipping bright sources. Latitude weighting
 * accounts for the equirectangular pole stretch. */
export function environmentGain(data:ArrayLike<number>,width:number,height:number):number {
  let sum=0,weightSum=0;
  for(let y=0;y<height;y+=4){
    const weight=Math.sin(Math.PI*(y+.5)/height);
    for(let x=0;x<width;x+=4){
      const i=(y*width+x)*4,luminance=.2126*data[i]+.7152*data[i+1]+.0722*data[i+2];
      if(Number.isFinite(luminance)&&luminance>=0){sum+=luminance*weight;weightSum+=weight;}
    }
  }
  return THREE.MathUtils.clamp(.65/Math.max(sum/Math.max(weightSum,1),.001),.001,100);
}

export class HeadLighting {
  private scene:THREE.Scene;
  private renderer:THREE.WebGLRenderer;
  private atlasLights:THREE.Group;
  private onEnvironment:EnvironmentCallback;
  private atlasBackground:THREE.Scene["background"];
  private atlasEnvironment:THREE.Scene["environment"];
  private atlasBackgroundRotation:THREE.Euler;
  private atlasBackgroundIntensity:number;
  private atlasBackgroundBlurriness:number;
  private atlasToneMapping:THREE.ToneMapping;
  private atlasExposure:number;
  private generator:THREE.PMREMGenerator|null=null;
  private cache=new Map<string,Promise<Environment>>();
  private loaded=new Set<Environment>();
  private current:Environment|null=null;
  private currentAsset="";
  private request=0;
  private active=false;
  private disposed=false;
  private listeners=new Set<()=>void>();
  private rotationEuler=new THREE.Euler();
  private yaw=new THREE.Quaternion();
  private orientation=new THREE.Quaternion();
  preset:HeadLightPresetId="studio";
  settings:HeadLightingSettings={...defaultHeadLightingSettings};
  status="";

  constructor(scene:THREE.Scene,renderer:THREE.WebGLRenderer,atlasLights:THREE.Group,onEnvironment:EnvironmentCallback){
    this.scene=scene;this.renderer=renderer;this.atlasLights=atlasLights;this.onEnvironment=onEnvironment;
    this.atlasBackground=scene.background;this.atlasEnvironment=scene.environment;
    this.atlasBackgroundRotation=scene.backgroundRotation.clone();
    this.atlasBackgroundIntensity=scene.backgroundIntensity;this.atlasBackgroundBlurriness=scene.backgroundBlurriness;
    this.atlasToneMapping=renderer.toneMapping;this.atlasExposure=renderer.toneMappingExposure;
    try{
      const saved=JSON.parse(localStorage.getItem(storageKey)??"null");
      if(saved){if(headLightPresets.some(p=>p.id===saved.preset))this.preset=saved.preset;this.patch(saved);}
    }catch{ /* Browser storage is optional. */ }
  }
  get selected():HeadLightPreset {return headLightPresets.find(p=>p.id===this.preset)!;}
  subscribe(listener:()=>void):()=>void {this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};}
  private notify():void {this.listeners.forEach(listener=>listener());}
  private patch(patch:Partial<HeadLightingSettings>):void {
    if(Number.isFinite(patch.exposure))this.settings.exposure=THREE.MathUtils.clamp(patch.exposure!,-3,3);
    if(Number.isFinite(patch.rotation))this.settings.rotation=THREE.MathUtils.clamp(patch.rotation!,0,360);
    if(patch.alignment==="world"||patch.alignment==="camera")this.settings.alignment=patch.alignment;
    if(typeof patch.showBackground==="boolean")this.settings.showBackground=patch.showBackground;
  }
  set(preset:HeadLightPresetId,patch:Partial<HeadLightingSettings>={}):void {
    if(!headLightPresets.some(p=>p.id===preset)||this.disposed)return;
    this.preset=preset;this.patch(patch);
    try{localStorage.setItem(storageKey,JSON.stringify({preset:this.preset,...this.settings}));}catch{ /* Optional. */ }
    if(this.active){if(this.currentAsset!==this.selected.asset)void this.ensureEnvironment();else {this.request++;this.status="";this.apply();}}
    this.notify();
  }
  setActive(active:boolean):void {
    this.active=active;this.atlasLights.visible=!active;
    this.renderer.toneMapping=active?THREE.ACESFilmicToneMapping:this.atlasToneMapping;
    this.renderer.toneMappingExposure=active?1:this.atlasExposure;
    if(active){this.apply();if(this.currentAsset!==this.selected.asset)void this.ensureEnvironment();}
    else{
      this.scene.background=this.atlasBackground;this.scene.environment=this.atlasEnvironment;
      this.scene.backgroundRotation.copy(this.atlasBackgroundRotation);
      this.scene.backgroundIntensity=this.atlasBackgroundIntensity;this.scene.backgroundBlurriness=this.atlasBackgroundBlurriness;
    }
  }
  update(camera:THREE.Camera):void {
    if(!this.active)return;
    this.yaw.setFromAxisAngle(THREE.Object3D.DEFAULT_UP,THREE.MathUtils.degToRad(this.selected.angle+this.settings.rotation));
    if(this.settings.alignment==="camera")this.orientation.copy(camera.quaternion).multiply(this.yaw);
    else this.orientation.copy(this.yaw);
    this.rotationEuler.setFromQuaternion(this.orientation);
    this.onEnvironment(this.current?.filtered.texture??null,(this.current?.gain??1)*2**this.settings.exposure,this.rotationEuler);
    this.scene.backgroundRotation.copy(this.rotationEuler);
  }
  private apply():void {
    if(!this.active)return;
    this.scene.environment=this.current?.filtered.texture??null;
    this.scene.background=this.settings.showBackground&&this.current?this.current.panorama:new THREE.Color(0x14181e);
    this.scene.backgroundIntensity=(this.current?.gain??1)*2**this.settings.exposure;
    this.scene.backgroundBlurriness=.12;
    this.onEnvironment(this.current?.filtered.texture??null,(this.current?.gain??1)*2**this.settings.exposure,this.rotationEuler);
  }
  private async loadEnvironment(asset:string):Promise<Environment> {
    const panorama=await new HDRLoader().setDataType(THREE.FloatType).loadAsync(`/environments/${asset}_1k.hdr`);
    if(this.disposed){panorama.dispose();throw new Error("Viewer closed.");}
    panorama.mapping=THREE.EquirectangularReflectionMapping;
    const {data,width,height}=panorama.image;
    if(!data){panorama.dispose();throw new Error("Environment contains no radiance data.");}
    const gain=environmentGain(data,width,height);
    let filtered:THREE.WebGLRenderTarget;
    try{this.generator??=new THREE.PMREMGenerator(this.renderer);filtered=this.generator.fromEquirectangular(panorama);}
    catch(error){panorama.dispose();throw error;}
    const environment={panorama,filtered,gain};this.loaded.add(environment);return environment;
  }
  private async ensureEnvironment():Promise<void> {
    const version=++this.request,asset=this.selected.asset;
    this.status=`Loading ${this.selected.name} environment…`;this.notify();
    let pending=this.cache.get(asset);
    if(!pending){pending=this.loadEnvironment(asset);this.cache.set(asset,pending);}
    try{
      const environment=await pending;
      if(this.disposed||version!==this.request)return;
      this.current=environment;this.currentAsset=asset;this.status="";this.apply();this.notify();
    }catch{
      this.cache.delete(asset);
      if(this.disposed||version!==this.request)return;
      this.status="Environment could not load. Select it again to retry.";this.notify();
    }
  }
  dispose():void {
    this.setActive(false);this.disposed=true;this.request++;this.listeners.clear();
    this.onEnvironment(null,1,new THREE.Euler());
    this.loaded.forEach(environment=>{environment.filtered.dispose();environment.panorama.dispose();});
    this.loaded.clear();this.cache.clear();this.generator?.dispose();
  }
}
