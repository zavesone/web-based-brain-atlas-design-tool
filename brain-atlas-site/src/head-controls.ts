import "./head-controls.css";
import type {Brain3DView} from "./view3d";
import type {FlatMapView} from "./flatmap";
import {defaultHeadSettings} from "./head-model";
import type {HeadSettings} from "./head-model";
import {createHeadLightControls} from "./head-light-controls";

export function createHeadControls(view:Brain3DView,map:FlatMapView,onModeChange:()=>void,loadSurface:()=>Promise<void>) {
  const wrap=document.createElement("div");wrap.className="head-controls";
  const button=document.createElement("button");button.type="button";button.className="zoom-btn reset-btn head-trigger";
  button.textContent="Head model";button.setAttribute("aria-label","Head model settings");button.setAttribute("aria-expanded","false");
  const panel=document.createElement("div");panel.className="head-popover";panel.popover="auto";
  panel.id="atlas-head-controls";button.setAttribute("popovertarget",panel.id);button.setAttribute("aria-haspopup","dialog");
  panel.setAttribute("role","dialog");panel.setAttribute("aria-label","Atlas on head");
  const heading=document.createElement("strong");heading.textContent="Atlas → Head";
  const hint=document.createElement("p");hint.className="head-hint";
  hint.textContent="Project the outer 3D brain surface directly onto the cranial scalp. Face and neck stay plain. Align the template brain with your model below.";
  const actions=document.createElement("div");actions.className="head-actions";
  const demo=document.createElement("button");demo.type="button";demo.textContent="Demo head";
  const upload=document.createElement("button");upload.type="button";upload.textContent="Add model…";
  const input=document.createElement("input");input.type="file";input.accept=".glb,.gltf,.obj,.stl";input.hidden=true;
  const name=document.createElement("div");name.className="head-model-name";name.textContent="No model loaded";
  const status=document.createElement("div");status.className="head-status";status.setAttribute("role","status");
  const fields=document.createElement("fieldset");fields.disabled=true;fields.className="head-fields";
  const enableLabel=document.createElement("label");enableLabel.className="head-toggle";
  const enabled=document.createElement("input");enabled.type="checkbox";enabled.setAttribute("aria-label","Show head model");
  enableLabel.append(enabled,"Show head instead of atlas geometry");fields.append(enableLabel);
  let settings:HeadSettings={...defaultHeadSettings};
  let modelName="",hasTexture=false,timer:ReturnType<typeof setTimeout> | null=null;
  const controlRows: Array<{key:keyof HeadSettings;control:HTMLInputElement | HTMLSelectElement;value?:HTMLOutputElement}>=[];
  function select(key:"up" | "finish",labelText:string,options:[string,string][]):HTMLSelectElement {
    const row=document.createElement("label");row.className="head-row";row.append(labelText);
    const select=document.createElement("select");select.setAttribute("aria-label",labelText);
    for (const [value,label] of options) {const option=document.createElement("option");option.value=value;option.textContent=label;select.append(option);}
    select.value=settings[key];select.addEventListener("change",()=>{
      settings={...settings,[key]:select.value};view.setHeadSettings(settings);
    });
    row.append(select);fields.append(row);controlRows.push({key,control:select});return select;
  }
  select("up","Model up axis",[["y","Y (GLB default)"],["z","Z"]]);
  select("finish","Head material",[["matte","Matte / clear atlas"],["chrome","Chrome"]]);
  const lighting=createHeadLightControls(view);fields.append(lighting.section);
  const boundariesLabel=document.createElement("label");boundariesLabel.className="head-toggle";
  const boundaries=document.createElement("input");boundaries.type="checkbox";boundaries.checked=settings.boundaries;
  boundaries.setAttribute("aria-label","Show atlas boundaries");boundaries.addEventListener("change",()=>{settings.boundaries=boundaries.checked;view.setHeadSettings({boundaries:boundaries.checked});});
  boundariesLabel.append(boundaries,"Sharp parcel boundaries");fields.append(boundariesLabel);
  const alignment=document.createElement("label");alignment.className="head-toggle";
  const showBrain=document.createElement("input");showBrain.type="checkbox";showBrain.setAttribute("aria-label","Show brain for alignment");
  showBrain.addEventListener("change",()=>{settings.showBrain=showBrain.checked;view.setHeadSettings({showBrain:showBrain.checked});});
  alignment.append(showBrain,"Show brain inside translucent head");fields.append(alignment);
  function slider(key:"sizeX"|"sizeY"|"sizeZ"|"offsetX"|"offsetY"|"offsetZ"|"yaw"|"cutoff",labelText:string,min:number,max:number,step:number):void {
    const row=document.createElement("label");row.className="head-row head-slider";
    const label=document.createElement("span");label.textContent=labelText;
    const input=document.createElement("input");input.type="range";input.min=String(min);input.max=String(max);input.step=String(step);
    input.value=String(settings[key]);input.setAttribute("aria-label",labelText);
    const value=document.createElement("output");value.textContent=input.value;
    let frame:number|null=null;
    input.addEventListener("input",()=>{settings={...settings,[key]:Number(input.value)};value.textContent=input.value;
      if(frame!==null)cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{frame=null;view.setHeadSettings({[key]:settings[key]});});});
    row.append(label,input,value);fields.append(row);controlRows.push({key,control:input,value});
  }
  slider("sizeX","Brain width",.6,1.4,.01);slider("sizeY","Brain height",.6,1.4,.01);slider("sizeZ","Brain depth",.6,1.4,.01);
  slider("offsetX","Brain left / right",-40,40,.5);slider("offsetY","Brain up / down",-40,40,.5);slider("offsetZ","Brain front / back",-40,40,.5);
  slider("yaw","Brain orientation",-180,180,1);slider("cutoff","Scalp coverage",.2,1.4,.01);
  const colorLabel=document.createElement("label");colorLabel.className="head-row";colorLabel.append("Base color");
  const color=document.createElement("input");color.type="color";color.value=settings.background;color.setAttribute("aria-label","Head base color");
  color.addEventListener("input",()=>{settings.background=color.value;view.setHeadSettings({background:color.value});});colorLabel.append(color);fields.append(colorLabel);
  const reset=document.createElement("button");reset.type="button";reset.textContent="Reset alignment";
  reset.addEventListener("click",()=>{
    settings={...defaultHeadSettings,up:settings.up};
    for(const row of controlRows){row.control.value=String(settings[row.key]);if(row.value)row.value.textContent=row.control.value;}
    color.value=settings.background;showBrain.checked=false;boundaries.checked=settings.boundaries;view.setHeadSettings(settings);
  });fields.append(reset);
  const exports=document.createElement("div");exports.className="head-actions";
  const results=document.createElement("div");results.className="head-results";
  const downloadLinks=new Map<string,HTMLAnchorElement>();
  function clearDownloads():void {
    downloadLinks.forEach(link=>{if(link.href.startsWith("blob:"))URL.revokeObjectURL(link.href);link.remove();});
    downloadLinks.clear();
  }
  function download(data:Blob | string,filename:string,label:string):void {
    const old=downloadLinks.get(label);
    if(old){if(old.href.startsWith("blob:"))URL.revokeObjectURL(old.href);old.remove();}
    const link=document.createElement("a");link.href=typeof data==="string" ? data : URL.createObjectURL(data);
    link.download=filename;link.textContent=label;results.append(link);downloadLinks.set(label,link);link.click();
  }
  const png=document.createElement("button");png.type="button";png.textContent="Export head PNG";png.disabled=true;
  const glb=document.createElement("button");glb.type="button";glb.textContent="Export projected GLB";glb.disabled=true;
  png.addEventListener("click",()=>{const data=view.exportHeadPng();if(data) {download(data,"atlas-head.png","Download PNG");status.textContent="PNG ready · transparent background";}});
  glb.addEventListener("click",async()=>{
    glb.disabled=true;status.textContent="Preparing projected model…";
    try {const data=await view.exportHeadGlb();if(data) download(new Blob([data],{type:"model/gltf-binary"}),"atlas-head.glb","Download GLB");status.textContent="Projected model exported.";}
    catch(error) {status.textContent=(error as Error).message;}
    finally {glb.disabled=!view.isHeadActive || !hasTexture;}
  });exports.append(png,glb);
  const credit=document.createElement("a");credit.className="head-credit";credit.textContent="Demo: Lee Perry-Smith · CC BY 3.0";
  credit.href="https://threejs.org/examples/models/gltf/LeePerrySmith/LeePerrySmith_License.txt";
  credit.target="_blank";credit.rel="noopener noreferrer";credit.hidden=true;
  actions.append(demo,upload);panel.append(heading,hint,actions,input,name,fields,exports,results,status,credit);wrap.append(button,lighting.quick,panel);
  function updateButtons():void {glb.disabled=!view.isHeadActive || !hasTexture;png.disabled=glb.disabled||Boolean(view.headLightingStatus);button.classList.toggle("head-active",view.isHeadActive);lighting.sync();}
  const unsubscribeLighting=view.onHeadLightingChange(updateButtons);
  function syncTexture():void {
    timer=null;if (!modelName) return;
    try {view.refreshHeadProjection();hasTexture=view.hasHeadSurface;updateButtons();}
    catch(error) {status.textContent=`Projection could not update: ${(error as Error).message}`;}
  }
  function schedule():void {
    if (!modelName) return;if(timer)clearTimeout(timer);timer=setTimeout(syncTexture,160);
  }
  const unsubscribe=map.onTextureChange(schedule);
  async function load(data:ArrayBuffer,filename:string,builtin:boolean):Promise<void> {
    demo.disabled=upload.disabled=true;status.textContent="Opening model…";
    try {
      const attribution=builtin ? "Infinite, 3D Head Scan by Lee Perry-Smith · CC BY 3.0 · https://threejs.org/examples/models/gltf/LeePerrySmith/LeePerrySmith_License.txt" : "";
      const info=await view.loadHeadModel(data,filename,attribution);clearDownloads();modelName=filename;name.textContent=info.name;
      hasTexture=false;fields.disabled=false;enabled.checked=true;view.setHeadSettings(settings);credit.hidden=!builtin;
      onModeChange();updateButtons();status.textContent="Loading anatomical brain surface…";
      await loadSurface();
      syncTexture();onModeChange();updateButtons();
      status.textContent="Ready · direct 3D surface projection · manual alignment";
    } catch(error) {hasTexture=false;updateButtons();status.textContent=(error as Error).message;}
    finally {demo.disabled=upload.disabled=false;}
  }
  demo.addEventListener("click",async()=>{
    demo.disabled=upload.disabled=true;status.textContent="Loading demo head…";
    try {const response=await fetch("/models/LeePerrySmith.glb");if(!response.ok)throw new Error("Demo model could not load.");await load(await response.arrayBuffer(),"LeePerrySmith.glb",true);}
    catch(error) {status.textContent=(error as Error).message;demo.disabled=upload.disabled=false;}
  });
  upload.addEventListener("click",()=>input.click());
  input.addEventListener("change",async()=>{
    const file=input.files?.[0];input.value="";if(!file)return;
    if(file.size>100*1024*1024){status.textContent="Please use a model smaller than 100 MB.";return;}
    try {await load(await file.arrayBuffer(),file.name,false);} catch(error) {status.textContent=(error as Error).message;}
  });
  enabled.addEventListener("change",()=>{view.setHeadActive(enabled.checked);onModeChange();updateButtons();});
  const position=()=>{
    if(!panel.matches(":popover-open"))return;
    const rect=button.getBoundingClientRect(),width=panel.getBoundingClientRect().width;
    panel.style.left=`${Math.max(8,Math.min(rect.left,window.innerWidth-width-8))}px`;
    panel.style.top=`${rect.bottom+6}px`;panel.style.maxHeight=`${Math.max(180,window.innerHeight-rect.bottom-18)}px`;
  };
  panel.addEventListener("toggle",()=>{button.setAttribute("aria-expanded",String(panel.matches(":popover-open")));position();});
  window.addEventListener("resize",position);
  return {element:wrap,refresh:async()=>{if(!modelName)return;hasTexture=false;updateButtons();status.textContent="Updating anatomical projection…";try{await loadSurface();syncTexture();status.textContent="Ready · direct 3D surface projection";}catch(error){view.clearHeadSurface();hasTexture=false;updateButtons();status.textContent=(error as Error).message;}},dispose:()=>{unsubscribeLighting();lighting.dispose();unsubscribe();if(timer)clearTimeout(timer);window.removeEventListener("resize",position);clearDownloads();wrap.remove();}};
}
