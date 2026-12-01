import {headLightPresets,defaultHeadLightingSettings} from "./head-lighting";
import type {HeadLightPresetId,HeadLightingSettings} from "./head-lighting";
import type {Brain3DView} from "./view3d";

export function createHeadLightControls(view:Brain3DView){
  const quick=document.createElement("label");quick.className="head-light-quick";quick.hidden=true;
  const caption=document.createElement("span");caption.textContent="Light";
  const select=document.createElement("select");select.setAttribute("aria-label","Head lighting preset");
  for(const preset of headLightPresets){const option=document.createElement("option");option.value=preset.id;option.textContent=preset.name;select.append(option);}
  quick.append(caption,select);
  const section=document.createElement("section");section.className="head-light-section";section.setAttribute("aria-label","Lighting environments");
  const title=document.createElement("h3");title.textContent="Lighting environments";
  const hint=document.createElement("p");hint.className="head-light-hint";hint.textContent="HDRI light and reflections. Rotate the environment to place the highlights.";
  const grid=document.createElement("div");grid.className="head-light-grid";
  const cards=new Map<HeadLightPresetId,HTMLButtonElement>();
  for(const preset of headLightPresets){
    const card=document.createElement("button");card.type="button";card.className="head-light-card";
    card.setAttribute("aria-label",`${preset.name} lighting`);card.title=preset.description;
    const preview=document.createElement("img");preview.className="head-light-preview";preview.alt="";
    preview.src=`/environments/${preset.asset}-preview.jpg`;preview.width=80;preview.height=42;
    const name=document.createElement("span");name.textContent=preset.name;
    card.append(preview,name);card.addEventListener("click",()=>view.setHeadLighting(preset.id));
    cards.set(preset.id,card);grid.append(card);
  }
  const description=document.createElement("p");description.className="head-light-description";
  const status=document.createElement("p");status.className="head-light-status";status.setAttribute("role","status");
  const sliders:Array<{key:"exposure"|"rotation";input:HTMLInputElement;output:HTMLOutputElement}>=[];
  function slider(key:"exposure"|"rotation",text:string,min:number,max:number,step:number):HTMLLabelElement {
    const row=document.createElement("label");row.className="head-row head-slider";
    const label=document.createElement("span");label.textContent=text;
    const input=document.createElement("input");input.type="range";input.min=String(min);input.max=String(max);input.step=String(step);input.setAttribute("aria-label",text);
    const output=document.createElement("output");row.append(label,input,output);sliders.push({key,input,output});
    input.addEventListener("input",()=>view.setHeadLighting(view.headLightPreset,{[key]:Number(input.value)}));return row;
  }
  const exposure=slider("exposure","Environment exposure",-3,3,.1);
  const rotation=slider("rotation","Environment rotation",0,360,1);
  const alignmentRow=document.createElement("label");alignmentRow.className="head-row";alignmentRow.append("Environment alignment");
  const alignment=document.createElement("select");alignment.setAttribute("aria-label","Environment alignment");
  for(const [value,text] of [["world","World / fixed light"],["camera","Camera / follows view"]]){
    const option=document.createElement("option");option.value=value;option.textContent=text;alignment.append(option);
  }
  alignment.addEventListener("change",()=>view.setHeadLighting(view.headLightPreset,{alignment:alignment.value as HeadLightingSettings["alignment"]}));alignmentRow.append(alignment);
  const backgroundRow=document.createElement("label");backgroundRow.className="head-toggle";
  const background=document.createElement("input");background.type="checkbox";background.setAttribute("aria-label","Show lighting environment");
  background.addEventListener("change",()=>view.setHeadLighting(view.headLightPreset,{showBackground:background.checked}));backgroundRow.append(background,"Show environment background");
  const reset=document.createElement("button");reset.type="button";reset.textContent="Reset lighting";
  reset.addEventListener("click",()=>view.setHeadLighting("studio",defaultHeadLightingSettings));
  const credit=document.createElement("a");credit.className="head-light-credit";credit.textContent="HDRIs: Poly Haven · CC0";credit.href="https://polyhaven.com";credit.target="_blank";credit.rel="noopener noreferrer";
  section.append(title,hint,grid,description,status,exposure,rotation,alignmentRow,backgroundRow,reset,credit);
  function sync():void {
    select.value=view.headLightPreset;
    const settings=view.headLightSettings;
    for(const slider of sliders){
      slider.input.value=String(settings[slider.key]);
      const text=slider.key==="exposure"?`${settings.exposure>0?"+":""}${settings.exposure.toFixed(1)} EV`:`${settings.rotation}°`;
      slider.output.textContent=text;slider.input.setAttribute("aria-valuetext",text);
    }
    alignment.value=settings.alignment;background.checked=settings.showBackground;
    cards.forEach((card,id)=>card.setAttribute("aria-pressed",String(id===view.headLightPreset)));
    description.textContent=headLightPresets.find(p=>p.id===view.headLightPreset)!.description;
    status.textContent=view.headLightingStatus;status.hidden=!view.headLightingStatus;quick.hidden=!view.isHeadActive;
  }
  select.addEventListener("change",()=>view.setHeadLighting(select.value as HeadLightPresetId));
  const unsubscribe=view.onHeadLightingChange(sync);sync();
  return {quick,section,sync,dispose:unsubscribe};
}
