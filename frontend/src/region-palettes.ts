import type { RegionInfo } from "./types";

export const REGION_PALETTES = [
  {id:"original", name:"Atlas original", description:"Исходные цвета атласа", colors:[], ramp:[]},
  {id:"print-collage", name:"Print Collage", description:"Чёрная краска, холодный синий, бумага и красный · точки и пиксельный растр",
    colors:["#171B1C","#7388B3","#D5DDD5","#2A3030","#A3B5C5","#FA4437","#BDC9C5"], ramp:[],
    regionalRamps:[[],["#D3DDD8","#A2B4C4","#7289B9","#3E4D8F","#A7B8C9"],[],[],[],[],["#DCE2D6","#C1CCC1","#899CAA","#A6B5BC","#CCD5CA"]],
    printPatterns:["none","none","dots","light-dots","pixels","none","dots"]},
  {id:"tempered", name:"Tempered", description:"01 · Красный жар, зелёный и бирюза на окисленном металле",
    colors:["#FF443B","#00B6A6","#7E172C","#35A50A","#D29E21","#77857C","#C9C3AC"],
    ramp:["#91938A","#444B3F","#009888","#00C4B3","#075A3E","#7CAF00","#FF451C","#FA173B","#701230","#028579","#939281"]},
  {id:"lavender-heat", name:"Lavender Heat", description:"02 · Холодный лиловый, горячий оранжевый и тёмный зелёный",
    colors:["#A69BCD","#FF6609","#233D22","#615873","#B4B3A8","#F39B17","#0C6344"],
    ramp:["#B2AFB8","#8C7AB3","#B4A1DE","#93859B","#63595F","#FF6900","#FF4C00","#694B1E","#0C492F","#242A24","#A6A79D"]},
  {id:"chrome-fuchsia", name:"Chrome Fuchsia", description:"03 · Серебряные блики, графит и густая фуксия",
    colors:["#D50979","#747C67","#D6D9CF","#2B302C","#81164E","#B3B9A5","#ECEBE4"],
    ramp:["#242A26","#747E6B","#D7DBCB","#F3F2E8","#6B7467","#3B2235","#D60880","#A60F5D","#3C463A","#C9CEBC","#59614E"]},
  {id:"cobalt-silver", name:"Cobalt Silver", description:"04 · Тёмный кобальт, серебро и оранжевое свечение",
    colors:["#00548F","#001834","#D7D8D0","#FF5B0A","#4C7B96","#8398A1","#F7B52F"],
    ramp:["#06101E","#002648","#004D84","#075F9D","#052A50","#7C919C","#D6D8D0","#DDD9CE","#989590","#F35B10","#FF8718"]},
  {id:"oxide", name:"Oxide", description:"05 · Тёмная бирюза, нефтяной фиолетовый и охра",
    colors:["#047A70","#252329","#776A19","#56345C","#466A89","#A43229","#69A57B"],
    ramp:["#1D2020","#39283D","#735D19","#85822C","#3E7050","#079987","#21796E","#44426B","#6C828D","#713833","#192526"]},
  {id:"black-acid-metal", name:"Black Acid Metal", description:"Чёрные и кислотно-жёлтые области · серебро и лилово-оранжевый металл",
    colors:["#080A09","#E9FF37","#B9BBC0","#A59BBB","#234133","#202021","#A9A89E"], ramp:[],
    regionalRamps:[
      [],
      [],
      ["#42454A","#94979B","#D3D4D0","#B6B5BC","#E3E3DC","#727579","#353B36"],
      ["#5F6067","#9081AC","#B3A1DC","#9484AC","#A89EA8","#FF6507","#FC790A","#625525","#16432B","#414840","#A7ABA1"],
      ["#26352C","#536A50","#93998A","#B7B7A8","#385D39","#153C28","#E4740C","#FF7B0A","#6A613C","#C5C4B8","#747A6C"],
      [],
      ["#464842","#929489","#CECEC2","#EEEDE3","#888D7D","#505A4E","#BB9A70","#FF700B","#B89C84","#BFC1B5","#62685C"],
    ]},
  {id:"blue-heat-chrome", name:"Blue Heat Chrome", description:"Синий и горячий оранжевый · серебро, чёрные области и лаймовые акценты",
    colors:["#11181B","#246BAF","#FB5424","#B9BFC5","#9AFB2F","#102B50","#EF3E64"], ramp:[],
    regionalRamps:[
      [],
      ["#11191E","#BAC3CA","#3778AF","#2366A8","#2475BC","#266FB4","#1E5388","#1B2D37","#A6B7C0"],
      ["#101A1B","#A7B4BB","#C9B2A2","#FA5720","#FF5A23","#F77728","#DBAF30","#80B648","#BDC4C7"],
      ["#151F25","#52758E","#A3B5C2","#CED3D5","#B7C0C7","#95A6B6","#4B687B","#C1B299","#D6D6CA"],
      [],
      ["#080F20","#0E2746","#154778","#1F64A5","#1A5790","#112F4D","#111C26","#68869B","#A3B2BD"],
      ["#241927","#90525B","#E34168","#F83B60","#FC5141","#FF7026","#E6A83C","#97BF4B","#ADB9C1"],
    ]},
  {id:"prism-alloy", name:"Prism Alloy", description:"Разноцветный металл · свой оттенок и блик у каждой области",
    colors:["#ED2359","#03BCAE","#FE751B","#8E59DB","#CFB229","#205DD0","#71B42E"], ramp:[],
    regionalRamps:[
      ["#351A26","#8F2246","#ED2359","#EEA3AF","#C4C3B4","#643A4D"],
      ["#0E2938","#047568","#03BCAE","#75D3BE","#BACBC1","#215361"],
      ["#392618","#A74513","#FE751B","#FFC272","#C9C2AA","#6D4229"],
      ["#282038","#573885","#8E59DB","#B496D5","#BCC1C7","#493F68"],
      ["#34331B","#847619","#CFB229","#E6CF79","#CBC9B1","#615C2C"],
      ["#131F39","#173F86","#205DD0","#81ABE0","#B8C5C9","#283F62"],
      ["#1C3024","#426C22","#71B42E","#BAD378","#C4CCB6","#3B5839"],
    ]},
  {id:"heat-mosaic", name:"Heat Mosaic", description:"Термоцвета · красные, бирюзовые, синие и пурпурные области",
    colors:["#FC3C20","#00BDA2","#B021CA","#EBB62B","#1D66E8","#5DAD16","#CD165B"], ramp:[],
    regionalRamps:[
      ["#401443","#A52335","#FC3C20","#FF8617","#DBBC39","#672519"],
      ["#102E4D","#006B73","#00BDA2","#6FD738","#A8B523","#155345"],
      ["#211743","#652075","#B021CA","#F03192","#FA7147","#541F50"],
      ["#412318","#B36116","#EBB62B","#E3CB62","#92A626","#59582A"],
      ["#1B153D","#252897","#1D66E8","#02AFD4","#17CEAF","#173454"],
      ["#203A24","#307E25","#5DAD16","#BBCC00","#D6AD20","#3E5830"],
      ["#39122E","#8F153F","#CD165B","#FC3474","#CA663B","#60254B"],
    ]},
  {id:"jewel-glass", name:"Jewel Glass", description:"Изумруд, янтарь, рубин, аметист и сапфир · отдельные переходы",
    colors:["#009C85","#C89012","#B81B49","#633BC5","#2A5FCE","#12874E","#C85110"], ramp:[],
    regionalRamps:[
      ["#072526","#006055","#009C85","#53D5B2","#0B4846"],
      ["#30200C","#805317","#C89012","#F0CA5E","#5E3611"],
      ["#2C0D22","#76133C","#B81B49","#F26887","#4C152A"],
      ["#1A143A","#35206F","#633BC5","#AC7DED","#291E58"],
      ["#0D203F","#164486","#2A5FCE","#61B0E6","#142F60"],
      ["#102D22","#175732","#12874E","#72C06D","#1B462E"],
      ["#351A12","#843414","#C85110","#FF9850","#572319"],
    ]},
  {id:"duotone-pop", name:"Duotone Pop", description:"Контрастные пары · фуксия, лайм, кобальт, бирюза и оранжевый",
    colors:["#F12C74","#E9D500","#006EEA","#00BC90","#FF611C","#743FD5","#BD2430"], ramp:[],
    regionalRamps:[
      ["#291748","#551A5B","#F12C74","#FD7620"],
      ["#15243A","#2B4960","#A9C30C","#E9D500"],
      ["#142642","#006EEA","#7A5FDB","#E93653"],
      ["#003E44","#00BC90","#BCBF3C","#FF6722"],
      ["#3D1839","#853A55","#F7611C","#FBA53C"],
      ["#1D153C","#743FD5","#B774D5","#EDC62B"],
      ["#230F1A","#BD2430","#EA4A31","#BDB9AD"],
    ]},
] as const;
export type RegionPaletteId = typeof REGION_PALETTES[number]["id"];
export interface RegionPaletteState { id: RegionPaletteId; gradient: boolean; raster?:boolean; printSize?:number; printDensity?:number; printDotScale?:number }
export type RGB = [number,number,number];
export interface RegionPattern {type:"dots"|"pixels";ink:RGB;size:number;density:number;dotScale?:number}
export interface RegionStyle { color: RGB; stops?: RGB[]; pattern?:RegionPattern }
const storageKey = "brain-atlas-region-palette-v1";
export const originalRegionPalette: RegionPaletteState = {id:"original",gradient:false};
export const isRegionalPalette = (palette:typeof REGION_PALETTES[number]): boolean => "regionalRamps" in palette;
export const rasterMixEnabled = (state:RegionPaletteState): boolean => typeof state.raster==="boolean" ? state.raster : state.id==="print-collage";
export function regionRasterSettings(state:RegionPaletteState): {size:number;density:number;dotScale:number} {
  const clamp=(value:number|undefined,min:number,max:number,fallback:number)=>typeof value==="number"&&Number.isFinite(value)?Math.max(min,Math.min(max,value)):fallback;
  return {size:clamp(state.printSize,3,14,6),density:clamp(state.printDensity,.15,.7,.5),dotScale:clamp(state.printDotScale,.2,1.2,1)};
}
export const printDotRadius=(density:number,dotScale=1):number=>Math.min(.48,Math.sqrt(density/Math.PI)*dotScale);
export function patternCss(type:"dots"|"pixels",ink:string,size:number,density:number,dotScale=1): string {
  const radius=type==="dots"?printDotRadius(density,dotScale):Math.sqrt(density)/2;
  const shape=type==="dots"?`<circle cx="${size/2}" cy="${size/2}" r="${radius*size}" fill="${ink}"/>`
    :`<rect x="${size*(.5-radius)}" y="${size*(.5-radius)}" width="${2*radius*size}" height="${2*radius*size}" fill="${ink}"/>`;
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${shape}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0 / ${size}px ${size}px`;
}

export function storedRegionPalette(): RegionPaletteState {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (value && REGION_PALETTES.some(p=>p.id===value.id) && typeof value.gradient === "boolean") return value;
    // Move the previous candy-colored presets to the replacement reference themes.
    const migrated:Record<string,RegionPaletteId> = {"acid-bloom":"tempered",ultraviolet:"lavender-heat","solar-melt":"tempered","cyber-sorbet":"chrome-fuchsia","signal-pop":"cobalt-silver",afterglow:"oxide"};
    if (value && Object.hasOwn(migrated,value.id)) return {id:migrated[value.id],gradient:value.gradient!==false};
  } catch { /* Use original colors if storage is unavailable. */ }
  return {...originalRegionPalette};
}
export function saveRegionPalette(state: RegionPaletteState): void {
  try { localStorage.setItem(storageKey,JSON.stringify(state)); } catch { /* Keep the session choice. */ }
}
const hexRgb = (hex: string): RGB => [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255) as RGB;
const mix = (a:RGB,b:RGB,t:number): RGB => a.map((c,i)=>c*(1-t)+b[i]*t) as RGB;
const assigned = (r:RegionInfo) => r.vertex_count>0 && r.rgba[3]>0
  && !/^(unknown|\?{3}|FreeSurfer_Defined_Medial_Wall|NONE)(-(lh|rh))?$/i.test(r.name);
const key = (r:RegionInfo) => r.name.replace(/-(lh|rh)$/i,"");

/** Stable colors for the complete atlas, with matching colors in L and R. */
export function regionPaletteStyles(regions:RegionInfo[], state:RegionPaletteState): Map<number,RegionStyle> {
  const palette=REGION_PALETTES.find(p=>p.id===state.id) ?? REGION_PALETTES[0];
  const keys=[...new Set(regions.filter(assigned).map(key))].sort((a,b)=>a.localeCompare(b,"en",{numeric:true}));
  const order=new Map(keys.map((name,i)=>[name,i]));
  const styles=new Map<number,RegionStyle>();
  for (const r of regions) {
    const index=order.get(key(r)) ?? 0;
    let color=r.rgba.slice(0,3) as RGB;
    if (palette.colors.length && assigned(r)) {
      color=hexRgb(palette.colors[index%palette.colors.length]);
      const cycle=Math.floor(index/palette.colors.length);
      const solid="regionalRamps" in palette && !palette.regionalRamps[index%palette.regionalRamps.length].length;
      // Vary repeated hues in larger anatomical atlases without changing identities.
      if (cycle && !solid) color=mix(color,hexRgb(palette.colors[(index+2)%palette.colors.length]),.07+(cycle%5)*.04);
    }
    let stops:RegionStyle["stops"];
    if (state.gradient && assigned(r)) {
      if ("regionalRamps" in palette) {
        // Separate hue families give each parcel a distinct gradient, including its shadows.
        const ramp=palette.regionalRamps[index%palette.regionalRamps.length];
        const cycle=Math.floor(index/palette.regionalRamps.length);
        if (ramp.length>1) stops=ramp.map(hex=>mix(hexRgb(hex),color,cycle ? .08+(cycle%5)*.04 : 0));
      } else {
        // Preserve the reference themes' shared metal and heat-band treatments.
        stops=palette.ramp.length ? palette.ramp.map((hex,i)=>
          mix(hexRgb(hex),color,i===5 ? .6 : i>=2 && i<=8 ? .22 : .08))
          : [mix(color,[.08,.09,.10],.65),color,mix(color,[.72,.75,.72],.3)];
      }
    }
    let pattern:RegionPattern|undefined;
    if (rasterMixEnabled(state)&&assigned(r)) {
      const kinds="printPatterns" in palette ? palette.printPatterns : ["none","none","dots","light-dots","pixels","none","dots"];
      const kind=kinds[index%kinds.length];
      if(kind!=="none") pattern={type:kind==="pixels"?"pixels":"dots",
        ink:kind==="light-dots"?[.89,.92,.88]:[.075,.085,.085],...regionRasterSettings(state)};
    }
    styles.set(r.region_id,pattern?{color,stops,pattern}:{color,stops});
  }
  return styles;
}
export function regionStyleColor(style:RegionStyle, t=.5): RGB {
  if (!style.stops?.length) return style.color;
  if (style.stops.length===1) return style.stops[0];
  const position=Math.max(0,Math.min(1,t))*(style.stops.length-1);
  const index=Math.min(style.stops.length-2,Math.floor(position));
  return mix(style.stops[index],style.stops[index+1],position-index);
}
const gradientDirection = {x:.65,y:-.35};
/** Project every region onto one shared diagonal; its shape changes only the span. */
export function regionGradientPosition(x:number,y:number,b:{minX:number;maxX:number;minY:number;maxY:number}): number {
  const span=gradientDirection.x*(b.maxX-b.minX)-gradientDirection.y*(b.maxY-b.minY);
  return span>0 ? (gradientDirection.x*(x-b.minX)+gradientDirection.y*(y-b.maxY))/span : .5;
}
export function regionGradientEndpoints(b:{minX:number;maxX:number;minY:number;maxY:number}): [[number,number],[number,number]] {
  const {x,y}=gradientDirection;
  const span=x*(b.maxX-b.minX)-y*(b.maxY-b.minY);
  const denominator=x*x+y*y;
  const dx=span*x/denominator/2, dy=span*y/denominator/2;
  const cx=(b.minX+b.maxX)/2, cy=(b.minY+b.maxY)/2;
  return [[cx-dx,cy-dy],[cx+dx,cy+dy]];
}
export function regionStyleCss(style:RegionStyle): string {
  const rgb=(c:RGB)=>`rgb(${c.map(v=>Math.round(v*255)).join(",")})`;
  const base=style.stops ? `linear-gradient(120deg,${style.stops.map(rgb).join(",")})` : rgb(style.color);
  return style.pattern ? `${patternCss(style.pattern.type,rgb(style.pattern.ink),style.pattern.size,style.pattern.density,style.pattern.dotScale)},${base}` : base;
}
export const srgbChannelToLinear = (c:number): number => c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4;
