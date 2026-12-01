import { REGION_PALETTES, storedRegionPalette, saveRegionPalette, isRegionalPalette, rasterMixEnabled,regionRasterSettings,patternCss } from "./region-palettes";
import type { RegionPaletteState } from "./region-palettes";

export function createRegionPaletteControls(onChange:(state:RegionPaletteState)=>void) {
  let state=storedRegionPalette();
  const element=document.createElement("div");
  element.className="region-palette-control";
  const button=document.createElement("button");
  button.type="button";
  button.className="zoom-btn reset-btn region-palette-trigger";
  button.setAttribute("aria-label","Choose brain region palette");
  button.setAttribute("aria-haspopup","dialog");
  button.setAttribute("aria-expanded","false");
  const preview=document.createElement("span");
  preview.className="region-palette-mini";
  preview.setAttribute("aria-hidden","true");
  button.append(preview,"Palette");
  const dialog=document.createElement("div");
  dialog.className="region-palette-popover";
  dialog.id="brain-region-palette-popover";
  dialog.popover="auto";
  dialog.setAttribute("role","dialog");
  dialog.setAttribute("aria-label","Brain region palettes");
  button.setAttribute("popovertarget",dialog.id);
  const heading=document.createElement("div");
  heading.className="region-palette-heading";
  heading.textContent="Brain region palettes";
  const subtitle=document.createElement("div");
  subtitle.className="region-palette-subtitle";
  subtitle.textContent="Цвета, градиенты и растр · 2D + 3D";
  const regionalGrid=document.createElement("div");
  regionalGrid.className="region-palette-grid";
  const referenceGrid=document.createElement("div");
  referenceGrid.className="region-palette-grid";
  const groupHeading=(text:string)=>{
    const label=document.createElement("div");
    label.className="region-palette-group-heading";
    label.textContent=text;
    return label;
  };
  const gradientLabel=document.createElement("label");
  gradientLabel.className="region-palette-gradient";
  const gradient=document.createElement("input");
  gradient.type="checkbox";
  gradient.setAttribute("aria-label","Region gradients");
  gradientLabel.append(gradient,"Gradients · переходы внутри областей");
  const rasterLabel=document.createElement("label");
  rasterLabel.className="region-palette-gradient";
  const raster=document.createElement("input");
  raster.type="checkbox";
  raster.setAttribute("aria-label","Raster mix");
  rasterLabel.append(raster,"Raster mix · точки и пиксели вместе с заливками");
  const printControls=document.createElement("div");
  printControls.className="region-print-controls";
  const printSize=document.createElement("input"),printDensity=document.createElement("input"),dotScale=document.createElement("input");
  const sizeValue=document.createElement("span"),densityValue=document.createElement("span"),dotValue=document.createElement("span");
  for(const [input,name,min,max,step] of [[printSize,"Raster spacing",3,14,.5],[printDensity,"Raster ink density",.15,.7,.05],[dotScale,"Raster dot size",.2,1.2,.05]] as const) {
    input.type="range";input.min=String(min);input.max=String(max);input.step=String(step);input.setAttribute("aria-label",name);
  }
  const sizeLabel=document.createElement("label"),densityLabel=document.createElement("label"),dotLabel=document.createElement("label");
  sizeLabel.append("Spacing",printSize,sizeValue);
  densityLabel.append("Density",printDensity,densityValue);
  dotLabel.append("Dot size",dotScale,dotValue);
  dotScale.title="Размер кружочков без изменения расстояния между ними и пиксельного растра";
  printControls.append(dotLabel,sizeLabel,densityLabel);
  const buttons:Array<HTMLButtonElement>=[];
  const update=()=>{
    gradient.checked=state.gradient;
    raster.checked=rasterMixEnabled(state);
    printControls.hidden=!raster.checked;
    const settings=regionRasterSettings(state);
    printSize.value=String(settings.size);printDensity.value=String(settings.density);
    dotScale.value=String(settings.dotScale);dotValue.textContent=`${Math.round(settings.dotScale*100)}%`;
    sizeValue.textContent=`${settings.size}px`;densityValue.textContent=`${Math.round(settings.density*100)}%`;
    const palette=REGION_PALETTES.find(p=>p.id===state.id)!;
    button.title=`Brain palette · ${palette.name}${state.gradient ? " · Gradients" : ""}${raster.checked ? " · Raster mix" : ""}`;
    const colors=state.gradient && palette.ramp.length ? palette.ramp : palette.colors.length ? palette.colors : ["#AC25B6","#55A3D7","#51B386","#E7BD43"];
    preview.style.background=`linear-gradient(120deg,${colors.join(",")})`;
    buttons.forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.palette===state.id)));
  };
  const apply=()=>{ saveRegionPalette(state); update(); onChange({...state}); };
  for (const palette of REGION_PALETTES) {
    const option=document.createElement("button");
    option.type="button";
    option.className="region-palette-card";
    option.dataset.palette=palette.id;
    option.setAttribute("aria-label",palette.name);
    option.title=palette.description;
    const samples=document.createElement("span");
    samples.className="region-palette-samples";
    for (const [i,color] of (palette.colors.length ? palette.colors : ["#AC25B6","#55A3D7","#51B386","#E7BD43"]).entries()) {
      const sample=document.createElement("span");
      sample.style.background="regionalRamps" in palette && palette.regionalRamps[i].length>1
        ? `linear-gradient(120deg,${palette.regionalRamps[i].join(",")})` : color;
      if("printPatterns" in palette && palette.printPatterns[i]!=="none") {
        const kind=palette.printPatterns[i],ink=kind==="light-dots"?"#E3EBE0":"#131616";
        sample.style.background=`${patternCss(kind==="pixels"?"pixels":"dots",ink,4,.5)},${sample.style.background}`;
      }
      samples.appendChild(sample);
    }
    const ribbon=document.createElement("span");
    ribbon.className="region-palette-ribbon";
    ribbon.style.background=`linear-gradient(110deg,${(palette.ramp.length ? palette.ramp : palette.colors.length ? palette.colors : ["#AC25B6","#55A3D7","#51B386"]).join(",")})`;
    const name=document.createElement("span");
    name.textContent=palette.name;
    const description=document.createElement("span");
    description.className="region-palette-description";
    description.textContent=palette.id==="original" ? "Цвета исходного атласа" : palette.description;
    option.append(samples,ribbon,name,description);
    option.addEventListener("click",()=>{
      state={...state,id:palette.id,gradient:palette.id==="original" ? false : state.id==="original" ? true : state.gradient,
        raster:palette.id==="original"?false:palette.id==="print-collage"?true:state.raster};
      apply(); dialog.hidePopover(); button.focus();
    });
    (palette.id==="original" || isRegionalPalette(palette) ? regionalGrid : referenceGrid).appendChild(option);
    buttons.push(option);
  }
  gradient.addEventListener("change",()=>{state={...state,gradient:gradient.checked};apply();});
  raster.addEventListener("change",()=>{state={...state,raster:raster.checked};apply();});
  printSize.addEventListener("input",()=>{state={...state,printSize:Number(printSize.value)};apply();});
  printDensity.addEventListener("input",()=>{state={...state,printDensity:Number(printDensity.value)};apply();});
  dotScale.addEventListener("input",()=>{state={...state,printDotScale:Number(dotScale.value)};apply();});
  dialog.append(heading,subtitle,gradientLabel,rasterLabel,printControls,groupHeading("Смешанные заливки и разные цвета"),regionalGrid,
    groupHeading("По референсам · металл и термоцвета"),referenceGrid);
  element.append(button,dialog);
  button.addEventListener("click",()=>{
    const r=button.getBoundingClientRect(), width=Math.min(420,window.innerWidth-16);
    dialog.style.left=`${Math.max(8,Math.min(r.right-width,window.innerWidth-width-8))}px`;
    dialog.style.top=`${r.bottom+6}px`;
    dialog.style.maxHeight=`${Math.max(120,window.innerHeight-r.bottom-14)}px`;
  });
  dialog.addEventListener("toggle",()=>button.setAttribute("aria-expanded",String(dialog.matches(":popover-open"))));
  update();
  return {element,setEnabled:(enabled:boolean)=>{button.disabled=!enabled;if(!enabled)dialog.hidePopover();}};
}
