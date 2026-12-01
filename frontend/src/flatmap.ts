import * as THREE from "three";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { smoothBoundaryUv } from "./flatmap-smoothing";
import { createMapTransform } from "./flatmap-transform";
import { mapFocusRegion, mapRegionVisible } from "./flatmap-selection";
import { collectRegionEdges, createFlatMapSvg, outlineRegion } from "./flatmap-svg";
import type { RegionEdge, SvgMapOptions } from "./flatmap-svg";
import type { FlatMapResponse, RegionInfo, Selection } from "./types";
import { MYELIN_PALETTES, paletteStops, paletteGradient, scalarColorBuffer, storedMyelinPalette, saveMyelinPalette } from "./myelin-palettes";
import type { MyelinPaletteId } from "./myelin-palettes";
import type { BitmapImage } from "./bitmap-image";
import { functionalNetworkInfo, isFunctionalAtlas } from "./functional-networks";
import { storedRegionPalette, originalRegionPalette, regionPaletteStyles, regionStyleColor, regionGradientPosition, regionGradientEndpoints, srgbChannelToLinear, rasterMixEnabled, regionRasterSettings } from "./region-palettes";
import { PRINT_MASK_GLSL } from "./region-print";
import type { RegionPaletteState, RegionStyle } from "./region-palettes";
import { captureAtlasTexture } from "./atlas-texture";

/**
 * GPU-accelerated 2D flat-map renderer using Three.js WebGL.
 *
 * All region triangles are uploaded to the GPU once (BufferGeometry with
 * per-vertex region-id + color attributes). Highlighting is done in the
 * shader via a uniform (zero CPU work per hover). Zoom/pan is an orthographic
 * camera change (no triangle recompute). Picking uses the same smoothed triangles as the visible map.
 *
 * A thin 2D canvas overlay draws the graticule + hemisphere labels on top.
 */

interface FaceData {
  hemi: string;
  regionId: number;
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
  u0: number; v0: number;
  u1: number; v1: number;
  u2: number; v2: number;
}

function pointInTriangle2D(
  px: number, py: number,
  ax: number, ay: number,
  bx: number, by: number,
  cx: number, cy: number,
): boolean {
  const v0x = cx - ax, v0y = cy - ay;
  const v1x = bx - ax, v1y = by - ay;
  const v2x = px - ax, v2y = py - ay;
  const dot00 = v0x * v0x + v0y * v0y;
  const dot01 = v0x * v1x + v0y * v1y;
  const dot02 = v0x * v2x + v0y * v2y;
  const dot11 = v1x * v1x + v1y * v1y;
  const dot12 = v1x * v2x + v1y * v2y;
  const denom = dot00 * dot11 - dot01 * dot01;
  if (Math.abs(denom) < 1e-12) return false;
  const inv = 1 / denom;
  const u = (dot11 * dot02 - dot01 * dot12) * inv;
  const v = (dot00 * dot12 - dot01 * dot02) * inv;
  return u >= 0 && v >= 0 && u + v <= 1;
}

export class FlatMapView {
  private textureListeners=new Set<()=>void>();
  private textureKey="";
  onTextureChange(listener:()=>void):()=>void {
    this.textureListeners.add(listener);return ()=>this.textureListeners.delete(listener);
  }
  captureTexture():HTMLCanvasElement | null {
    return captureAtlasTexture(this.renderer,this.mesh,this.outlineMaterial,this.showFills,this.bounds);
  }
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private overlayCanvas: HTMLCanvasElement;
  private overlayCtx: CanvasRenderingContext2D;
  private onPick: (sel: Selection | null) => void;
  private onHover: (name: string | null) => void;
  private onToggleRegion: (regionId: number) => void;
  private onPaletteChange: (id: MyelinPaletteId) => void;
  private paletteId = storedMyelinPalette();
  private paletteButton: HTMLButtonElement;
  private palettePopover: HTMLDivElement;
  private bitmapImage: BitmapImage | null = null;
  private bitmapTexture: THREE.CanvasTexture | null = null;
  private regionPalette = storedRegionPalette();
  private regionStyles = new Map<number,RegionStyle>();
  private originalFillColors = new Float32Array();
  private regionPaletteTexture: THREE.DataTexture | null = null;
  private disposers: Array<() => void> = [];

  private data: FlatMapResponse | null = null;
  private regionById: Map<number, RegionInfo> = new Map();
  private boundaryEdges: Map<string, Array<[number, number, number]>> = new Map();
  private regionEdges = new Map<string, RegionEdge[]>();
  private visibleRegions: Set<number> | null = null;
  private selectingRegions = false;
  private hideOtherRegions = false;
  private smoothedUv: Map<string, Map<number, [number, number]>> = new Map();
  private regionCentroids: Map<number, [number, number]> = new Map();
  private networkLabelCenters = new Map<number, [number, number]>();
  private regionBounds: Map<number, { minU: number; maxU: number; minV: number; maxV: number }> = new Map();

  private mesh: THREE.Mesh | null = null;
  private fillMaterial: THREE.ShaderMaterial | null = null;
  private outlineMaterial: LineSegments2 | null = null;
  private selectionContext: THREE.LineSegments | null = null;

  private highlightedId = 0;
  private selectedId = 0;

  // View state
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private rotation = 0;
  private rotationFrame: number | null = null;
  private bounds: { minX: number; maxX: number; minY: number; maxY: number } = { minX: -1, maxX: 1, minY: -1, maxY: 1 };
  private hemisphereBounds = new Map<string, { minX: number; maxX: number; minY: number; maxY: number }>();

  // Display toggles
  private showFills = true;
  private showGrid = true;
  private showTriEdges = true;
  private showLabels = false;
  private focusMode = false;
  private smoothLevel = 12;
  private outlineColor: string | null = null;
  private outlineWidth = 1.2;

  // Hover throttling
  private hoverPickPending: number | null = null;
  private pendingHoverX = 0;
  private pendingHoverY = 0;
  private dragging = false;
  private dragMoved = false;
  private lastX = 0;
  private lastY = 0;
  private downX = 0;
  private downY = 0;

  constructor(
    container: HTMLElement,
    onPick: (sel: Selection | null) => void,
    onHover: (name: string | null) => void,
    onToggleRegion: (regionId: number) => void = () => {},
    onPaletteChange: (id: MyelinPaletteId) => void = () => {},
  ) {
    this.container = container;
    this.onPick = onPick;
    this.onHover = onHover;
    this.onToggleRegion = onToggleRegion;
    this.onPaletteChange = onPaletteChange;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.setClearColor(0x0c1014, 1);
    this.renderer.autoClear = true;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.cursor = "grab";

    this.scene = new THREE.Scene();

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10);
    this.camera.position.z = 1;

    // 2D overlay canvas for grid + labels
    this.overlayCanvas = document.createElement("canvas");
    this.overlayCanvas.style.width = "100%";
    this.overlayCanvas.style.height = "100%";
    this.overlayCanvas.style.position = "absolute";
    this.overlayCanvas.style.top = "0";
    this.overlayCanvas.style.left = "0";
    this.overlayCanvas.style.pointerEvents = "none";
    this.overlayCtx = this.overlayCanvas.getContext("2d")!;
    container.appendChild(this.overlayCanvas);
    container.style.position = "relative";

    // A real button over the canvas scale also supports keyboard interaction.
    this.paletteButton = document.createElement("button");
    this.paletteButton.type = "button";
    this.paletteButton.className = "myelin-palette-trigger";
    this.paletteButton.hidden = true;
    this.paletteButton.setAttribute("aria-label", "Choose myelin color palette");
    this.paletteButton.setAttribute("aria-haspopup", "menu");
    this.paletteButton.setAttribute("aria-expanded", "false");
    container.appendChild(this.paletteButton);
    this.palettePopover = document.createElement("div");
    this.palettePopover.className = "myelin-palette-popover";
    this.palettePopover.popover = "auto";
    this.palettePopover.setAttribute("role", "menu");
    this.palettePopover.setAttribute("aria-label", "Myelin color palettes");
    container.appendChild(this.palettePopover);
    this.paletteButton.addEventListener("click", () => {
      this.updatePaletteMenu();
      this.palettePopover.togglePopover();
      if (this.palettePopover.matches(":popover-open")) {
        const button = this.paletteButton.getBoundingClientRect();
        const menu = this.palettePopover.getBoundingClientRect();
        this.palettePopover.style.left = `${Math.max(8, Math.min(window.innerWidth - menu.width - 8, button.left + (button.width - menu.width) / 2))}px`;
        this.palettePopover.style.top = `${Math.max(8, button.top - menu.height - 8)}px`;
        this.palettePopover.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
      }
    });
    this.palettePopover.addEventListener("toggle", () => {
      this.paletteButton.setAttribute("aria-expanded", String(this.palettePopover.matches(":popover-open")));
    });
    this.palettePopover.addEventListener("keydown", e => {
      const options = Array.from(this.palettePopover.querySelectorAll<HTMLButtonElement>("button"));
      const index = options.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
        e.preventDefault();
        options[e.key === "Home" ? 0 : e.key === "End" ? options.length - 1
          : (index + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length]?.focus();
      } else if (e.key === "Escape") {
        e.preventDefault(); this.palettePopover.hidePopover(); this.paletteButton.focus();
      }
    });

    this.bindEvents();
    this.bindResize();
  }

  // ---------------------------------------------------------------- public API

  private faceDataList: FaceData[] = [];

  setData(data: FlatMapResponse, preserveView = false): void {
    if (this.data?.parc_id !== data.parc_id) this.visibleRegions = null;
    this.data = data;
    this.regionStyles = regionPaletteStyles(data.regions, data.scalar ? originalRegionPalette : this.regionPalette);
    this.paletteButton.hidden = !data.scalar || this.bitmapImage !== null;
    if (!data.scalar) this.palettePopover.hidePopover();
    this.updatePaletteMenu();
    this.regionById = new Map();
    for (const r of data.regions) this.regionById.set(r.region_id, r);
    this.computeBounds();
    this.computeBoundaryEdges();
    this.computeSmoothedBoundaryUv();
    this.computeRegionCentroids();
    this.buildFaceData();
    this.buildMeshes();
    if (!preserveView) {
      this.zoom = 1;
      this.panX = 0;
      this.panY = 0;
      this.rotation = 0;
    }
    this.updateCamera();
    this.render();
  }

  private updatePaletteMenu(): void {
    if (!this.data?.scalar) return;
    const original = this.data.scalar.stops;
    this.paletteButton.title = `Change color palette · ${MYELIN_PALETTES.find(p => p.id === this.paletteId)!.label}`;
    this.palettePopover.replaceChildren();
    const title = document.createElement("div");
    title.className = "myelin-palette-heading";
    title.textContent = "Color palette";
    this.palettePopover.appendChild(title);
    for (const palette of MYELIN_PALETTES) {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "myelin-palette-option";
      option.setAttribute("role", "menuitemradio");
      option.setAttribute("aria-label", palette.label);
      option.setAttribute("aria-checked", String(palette.id === this.paletteId));
      const label = document.createElement("span");
      label.textContent = palette.label;
      const preview = document.createElement("span");
      preview.className = "myelin-palette-preview";
      preview.style.background = paletteGradient(paletteStops(palette.id, original));
      option.append(label, preview);
      option.addEventListener("click", () => {
        this.paletteId = palette.id;
        saveMyelinPalette(palette.id);
        this.updatePaletteColors();
        this.render();
        this.onPaletteChange(palette.id);
        this.palettePopover.hidePopover();
        this.paletteButton.focus();
        this.updatePaletteMenu();
      });
      this.palettePopover.appendChild(option);
    }
  }

  private updatePaletteColors(): void {
    if (!this.data?.scalar || !this.mesh) return;
    const scalar = this.data.scalar;
    const attr = this.mesh.geometry.getAttribute("aColor") as THREE.BufferAttribute;
    const colors = attr.array as Float32Array;
    let offset = 0;
    for (const hf of Object.values(this.data.hemispheres)) {
      const source = scalarColorBuffer(hf.scalar_values!, scalar.range, paletteStops(this.paletteId, scalar.stops));
      for (const face of hf.faces) for (const vertex of face) {
        for (let c = 0; c < 3; c++) colors[offset++] = source[vertex * 3 + c];
      }
    }
    attr.needsUpdate = true;
  }

  private displayedUv(hemi: string): number[][] {
    const hf = this.data!.hemispheres[hemi];
    const smoothed = this.smoothedUv.get(hemi);
    return hf.uv.map((point, v) => smoothed?.get(v) ?? point);
  }

  private buildFaceData(): void {
    this.faceDataList = [];
    this.networkLabelCenters.clear();
    if (!this.data) return;
    for (const [hemi, hf] of Object.entries(this.data.hemispheres)) {
      const uv = this.displayedUv(hemi);
      const faces = hf.faces;
      const faceRegion = hf.face_region_ids;
      for (let f = 0; f < faces.length; f++) {
        const rid = faceRegion[f];
        if (rid === 0) continue;
        const [i0, i1, i2] = faces[f];
        const u0 = uv[i0][0], v0 = uv[i0][1];
        const u1 = uv[i1][0], v1 = uv[i1][1];
        const u2 = uv[i2][0], v2 = uv[i2][1];
        this.faceDataList.push({
          hemi,
          regionId: rid,
          minU: Math.min(u0, u1, u2),
          maxU: Math.max(u0, u1, u2),
          minV: Math.min(v0, v1, v2),
          maxV: Math.max(v0, v1, v2),
          u0, v0, u1, v1, u2, v2,
        });
      }
    }
    // Distributed networks can have their mean in a different network or a hole.
    // Keep each label on a real triangle of its own network, nearest that mean.
    if (isFunctionalAtlas(this.data.parc_id)) {
      const distances = new Map<number, number>();
      for (const face of this.faceDataList) {
        const center = this.regionCentroids.get(face.regionId);
        if (!center) continue;
        const u = (face.u0 + face.u1 + face.u2) / 3;
        const v = (face.v0 + face.v1 + face.v2) / 3;
        const distance = (u - center[0]) ** 2 + (v - center[1]) ** 2;
        if (distance < (distances.get(face.regionId) ?? Infinity)) {
          distances.set(face.regionId, distance);
          this.networkLabelCenters.set(face.regionId, [u, v]);
        }
      }
    }
  }

  highlight(regionId: number): void {
    const next = regionId === 0 ? this.selectedId : regionId;
    if (next === this.highlightedId) return;
    this.highlightedId = next;
    this.updateHighlightUniform();
    this.render();
  }

  setHighlightFromExternal(regionId: number): void {
    this.selectedId = regionId;
    this.highlightedId = regionId;
    this.updateHighlightUniform();
    this.updateFocusUniform();
    if (this.focusMode && !this.selectingRegions && this.visibleRegions === null) this.buildOutlineLines();
    if (this.focusMode && !this.selectingRegions && this.visibleRegions === null) {
      if (regionId > 0) {
        this.focusOnRegion(regionId);
      } else {
        this.resetView();
      }
    } else {
      this.render();
    }
  }

  setShowFills(v: boolean): void { this.showFills = v; this.updateVisibility(); this.render(); }
  setRegionPalette(state:RegionPaletteState): void {
    const recolor=this.regionPalette.id!==state.id||this.regionPalette.gradient!==state.gradient||rasterMixEnabled(this.regionPalette)!==rasterMixEnabled(state);
    this.regionPalette={...state};
    if (!this.data) return;
    this.regionStyles=regionPaletteStyles(this.data.regions,this.data.scalar ? originalRegionPalette : state);
    if(recolor) this.updateRegionPaletteColors();
    this.buildOutlineLines();
    this.updateVisibility();
  }

  private updateRegionPaletteColors(): void {
    this.regionPaletteTexture?.dispose();
    this.regionPaletteTexture=null;
    if (this.fillMaterial) {
      this.fillMaterial.uniforms.uUseRegionPalette.value=0;
      this.fillMaterial.uniforms.uRegionPalette.value=null;
    }
    if (!this.mesh || !this.data || this.data.scalar) return;
    const geometry=this.mesh.geometry;
    const attr=geometry.getAttribute("aColor") as THREE.BufferAttribute;
    const colors=attr.array as Float32Array;
    const paletteUv=geometry.getAttribute("aPaletteUv") as THREE.BufferAttribute;
    const printPattern=geometry.getAttribute("aPrintPattern") as THREE.BufferAttribute;
    (paletteUv.array as Float32Array).fill(-1);
    (printPattern.array as Float32Array).fill(0);
    const gradientStyles=[...this.regionStyles].filter(([,style])=>style.stops?.length);
    const rows=new Map<number,number>();
    if (gradientStyles.length) {
      const width=512, height=gradientStyles.length;
      const pixels=new Uint8Array(width*height*4);
      gradientStyles.forEach(([id,style],row)=>{
        rows.set(id,(row+.5)/height);
        for (let x=0;x<width;x++) {
          const rgb=regionStyleColor(style,x/(width-1));
          pixels.set([...rgb.map(c=>Math.round(c*255)),255],(row*width+x)*4);
        }
      });
      const texture=new THREE.DataTexture(pixels,width,height);
      texture.minFilter=texture.magFilter=THREE.LinearFilter;
      texture.generateMipmaps=false;
      texture.needsUpdate=true;
      this.regionPaletteTexture=texture;
      this.fillMaterial!.uniforms.uRegionPalette.value=texture;
      this.fillMaterial!.uniforms.uUseRegionPalette.value=1;
    }
    const originalColors=this.regionPalette.id==="original"&&!this.regionPalette.gradient;
    if(originalColors) colors.set(this.originalFillColors);
    if(!originalColors||rasterMixEnabled(this.regionPalette)) {
      const ids=geometry.getAttribute("aRegionId");
      const positions=geometry.getAttribute("position");
      for (let i=0;i<ids.count;i++) {
        const id=ids.getX(i), style=this.regionStyles.get(id);
        if (!style) continue;
        const rb=this.regionBounds.get(id);
        const t=rb ? regionGradientPosition(positions.getX(i),positions.getY(i),
          {minX:rb.minU,maxX:rb.maxU,minY:rb.minV,maxY:rb.maxV}) : .5;
        if(!originalColors) colors.set(style.color,i*3);
        const row=rows.get(id);
        if (row!==undefined) paletteUv.setXY(i,t,row);
        if(style.pattern) printPattern.setXYZW(i,style.pattern.type==="dots"?1:2,...style.pattern.ink);
      }
    }
    attr.needsUpdate=true;
    paletteUv.needsUpdate=true;
    printPattern.needsUpdate=true;
  }
  get maxBitmapSize(): number { return Math.min(4096, this.renderer.capabilities.maxTextureSize); }

  setBitmapImage(image: BitmapImage | null): void {
    this.bitmapImage = image;
    this.bitmapTexture?.dispose();
    this.bitmapTexture = image ? new THREE.CanvasTexture(image.canvas) : null;
    if (this.bitmapTexture) {
      this.bitmapTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      // The custom shader outputs display RGB, just like the existing atlas colors.
      this.bitmapTexture.colorSpace = THREE.NoColorSpace;
    }
    if (this.fillMaterial) {
      this.fillMaterial.uniforms.uBitmap.value = this.bitmapTexture;
      this.fillMaterial.uniforms.uUseBitmap.value = image ? 1 : 0;
    }
    this.paletteButton.hidden = !this.data?.scalar || image !== null;
    if (image) this.palettePopover.hidePopover();
    this.render();
  }
  setShowGrid(v: boolean): void { this.showGrid = v; this.render(); }
  setShowTriEdges(v: boolean): void { this.showTriEdges = v; this.updateVisibility(); }
  setShowLabels(v: boolean): void { this.showLabels = v; this.render(); }
  setVisibleRegions(ids: Set<number> | null): void {
    this.visibleRegions = ids === null ? null : new Set(ids);
    this.updateFocusUniform();
    this.updateRegionVisibility();
    this.buildOutlineLines();
    this.onHover(null);
    this.render();
  }

  setRegionSelectionMode(active: boolean): void {
    this.selectingRegions = active;
    this.updateFocusUniform();
    if (this.fillMaterial) this.fillMaterial.uniforms.uSelectingRegions.value = active ? 1 : 0;
    this.updateSelectionContextUniform();
    this.buildOutlineLines();
    this.updateVisibility();
    this.renderer.domElement.style.cursor = active ? "crosshair" : "grab";
  }

  setHideOtherRegions(hide: boolean): void {
    this.hideOtherRegions = hide;
    this.updateSelectionContextUniform();
    this.onHover(null);
    this.updateVisibility();
  }

  private get showSelectionContext(): boolean {
    return this.selectingRegions && !this.hideOtherRegions;
  }

  private updateSelectionContextUniform(): void {
    if (this.fillMaterial) {
      this.fillMaterial.uniforms.uShowSelectionContext.value = this.showSelectionContext ? 1 : 0;
    }
  }

  private get focusedRegionId(): number {
    return mapFocusRegion(this.focusMode, this.selectingRegions, this.visibleRegions, this.selectedId);
  }

  private isRegionVisible = (id: number): boolean =>
    mapRegionVisible(id, this.visibleRegions, this.focusedRegionId);

  private updateRegionVisibility(): void {
    if (!this.mesh) return;
    const ids = this.mesh.geometry.getAttribute("aRegionId");
    const visible = this.mesh.geometry.getAttribute("aVisible") as THREE.BufferAttribute;
    for (let i = 0; i < ids.count; i++) visible.setX(i, this.visibleRegions === null || this.visibleRegions.has(ids.getX(i)) ? 1 : 0);
    visible.needsUpdate = true;
  }

  exportSvg(): string | null {
    if (!this.data) return null;
    if (this.data.overlay === "myelin") return null;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const dpr = window.devicePixelRatio || 1;
    const transform = createMapTransform(this.bounds, width, height, this.zoom, this.panX / dpr, this.panY / dpr, this.rotation);
    return createFlatMapSvg({
      width, height, title: `${this.data.parc_id} — ${this.data.projection}`,
      regions: this.data.regions.map(r=>({...r,rgba:[...(this.regionStyles.get(r.region_id)?.color ?? r.rgba.slice(0,3)),r.rgba[3]] as [number,number,number,number]})),
      regionGradients: new Map([...this.regionStyles].flatMap(([id,style])=>{
        const rb=this.regionBounds.get(id);
        if (!style.stops || !rb) return [];
        const [start,end]=regionGradientEndpoints({minX:rb.minU,maxX:rb.maxU,minY:rb.minV,maxY:rb.maxV});
        return [[id,{stops:style.stops,start,end}]] as const;
      })),
      regionPatterns: new Map([...this.regionStyles].flatMap(([id,style])=>style.pattern?[[id,style.pattern]] as const:[])),
      patternGrid:{origin:[this.bounds.minX,this.bounds.maxY],cellSize:this.printCellSize},
      hemispheres: Array.from(this.regionEdges, ([name, edges]) => ({name, edges, uv: this.displayedUv(name)})),
      toCanvas: transform.toCanvas, visible: this.isRegionVisible,
      showFills: this.showFills, outlineColor: this.outlineColor, outlineWidth: this.outlineWidth,
      outlineSrgb: this.regionPalette.id !== "original" && !this.data.scalar,
      grid: this.showGrid,
      bitmap: this.bitmapImage ? { dataUrl: this.bitmapImage.dataUrl, bounds: this.bounds } : undefined,
      labels: this.mapLabels(width * dpr, height * dpr, dpr).map(l => ({...l, x:l.x / dpr, y:l.y / dpr, size:l.size / dpr})),
    });
  }
  setFocusMode(v: boolean): void {
    this.focusMode = v;
    this.updateFocusUniform();
    this.buildOutlineLines();
    if (this.focusedRegionId > 0) {
      this.focusOnRegion(this.selectedId);
    } else if (!this.focusMode && this.visibleRegions === null && !this.selectingRegions) {
      this.resetView();
    } else {
      this.render();
    }
  }

  focusOnRegion(regionId: number): void {
    if (!this.data || regionId <= 0) {
      this.resetView();
      return;
    }
    const centroid = this.regionCentroids.get(regionId);
    const rb = this.regionBounds.get(regionId);
    if (!centroid || !rb) {
      this.resetView();
      return;
    }
    const [cx, cy] = centroid;
    const rw = Math.max(rb.maxU - rb.minU, 0.04);
    const rh = Math.max(rb.maxV - rb.minV, 0.04);

    const b = this.bounds;
    const dpr = window.devicePixelRatio || 1;
    const width = this.container.clientWidth * dpr, height = this.container.clientHeight * dpr;
    const currentTransform = this.viewTransform(width, height);

    // Calculate target zoom fitting the region neatly
    const rotatedW = Math.abs(currentTransform.cos) * rw + Math.abs(currentTransform.sin) * rh;
    const rotatedH = Math.abs(currentTransform.sin) * rw + Math.abs(currentTransform.cos) * rh;
    const baseScale = currentTransform.scale / this.zoom;
    const fitZoom = Math.min(width / rotatedW, height / rotatedH) * 0.9 * 0.45 / baseScale;
    this.zoom = Math.max(1.3, Math.min(8.0, fitZoom));

    // Calculate canvas scale with new zoom
    const { scale, cos, sin } = this.viewTransform(this.container.clientWidth * dpr, this.container.clientHeight * dpr);

    // Pan camera center to (cx, cy)
    const dx = cx - (b.minX + b.maxX) / 2, dy = cy - (b.minY + b.maxY) / 2;
    this.panX = (cos * dx + sin * dy) * scale;
    this.panY = (sin * dx - cos * dy) * scale;

    this.updateCamera();
    this.render();
  }

  setSmoothLevel(v: number): void {
    this.smoothLevel = Math.max(0, Math.min(20, Math.round(v)));
    this.computeSmoothedBoundaryUv();
    this.computeRegionCentroids();
    this.buildFaceData();
    this.buildMeshes();
    this.render();
  }
  setOutlineColor(color: string | null): void { this.outlineColor = color; this.buildOutlineLines(); this.render(); }
  setOutlineWidth(w: number): void {
    this.outlineWidth = Math.max(0.2, Math.min(6, w));
    // Screen-space width is a uniform; dragging the slider need not rebuild geometry.
    if (this.outlineMaterial) this.outlineMaterial.material.linewidth = this.outlineWidth;
    this.render();
  }

  setZoom(z: number): void {
    const newZoom = Math.max(0.25, Math.min(8, z));
    if (newZoom === this.zoom) return;
    this.zoom = newZoom;
    this.updateCamera();
    this.render();
  }
  zoomIn(): void { this.setZoom(this.zoom * 1.3); }
  zoomOut(): void { this.setZoom(this.zoom / 1.3); }
  startRotation(direction: 1 | -1 = 1): void {
    if (this.rotationFrame !== null || !this.data) return;
    let previous = performance.now();
    const tick = (now: number) => {
      const elapsed = Math.max(0, Math.min(0.05, (now - previous) / 1000));
      previous = now;
      const turn = 2 * Math.PI;
      // 90 degrees per second while either rotation button is held.
      this.rotation = ((this.rotation + direction * elapsed * Math.PI / 2) % turn + turn) % turn;
      this.render();
      this.rotationFrame = requestAnimationFrame(tick);
    };
    this.rotationFrame = requestAnimationFrame(tick);
  }
  stopRotation(): void {
    if (this.rotationFrame !== null) cancelAnimationFrame(this.rotationFrame);
    this.rotationFrame = null;
  }
  resetView(): void {
    this.stopRotation();
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.rotation = 0;
    this.updateCamera();
    this.render();
  }

  // ---------------------------------------------------------------- geometry

  private computeBounds(): void {
    this.hemisphereBounds.clear();
    if (!this.data) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const h of Object.values(this.data.hemispheres)) {
      for (const [u, v] of h.uv) {
        if (u < minX) minX = u;
        if (u > maxX) maxX = u;
        if (v < minY) minY = v;
        if (v > maxY) maxY = v;
      }
    }
    this.bounds = { minX, maxX, minY, maxY };
  }

  private computeBoundaryEdges(): void {
    if (!this.data) return;
    this.boundaryEdges.clear();
    this.regionEdges.clear();
    for (const [hemi, hf] of Object.entries(this.data.hemispheres)) {
      const edges = collectRegionEdges(hf.faces, hf.face_region_ids);
      this.regionEdges.set(hemi, edges);
      this.boundaryEdges.set(hemi, edges.map(([a, b, first, second]) => [a, b, second > 0 ? second : first]));
    }
  }

  private computeSmoothedBoundaryUv(): void {
    if (!this.data) return;
    // Measured scalar maps use the native coordinates, with no parcel reshaping.
    if (this.data.overlay === "myelin" || this.data.parc_id === "HCP1065") { this.smoothedUv.clear(); return; }
    const result = new Map<string, Map<number, [number, number]>>();
    for (const [hemi, edges] of this.boundaryEdges) {
      const hf = this.data.hemispheres[hemi];
      result.set(hemi, smoothBoundaryUv(hf.uv, hf.faces, edges, this.smoothLevel));
    }
    this.smoothedUv = result;
  }

  /** Compute the UV centroid & bounding box of each region. */
  private computeRegionCentroids(): void {
    const centroids = new Map<number, [number, number]>();
    const boundsMap = new Map<number, { minU: number; maxU: number; minV: number; maxV: number }>();
    if (!this.data) {
      this.regionCentroids = centroids;
      this.regionBounds = boundsMap;
      return;
    }
    for (const [hemi, hf] of Object.entries(this.data.hemispheres)) {
      const uv = this.displayedUv(hemi);
      const faces = hf.faces;
      const faceRegion = hf.face_region_ids;
      const sums = new Map<number, [number, number, number]>();
      for (let f = 0; f < faces.length; f++) {
        const rid = faceRegion[f];
        if (rid === 0) continue;
        const [a, b, c] = faces[f];
        let s = sums.get(rid);
        if (!s) { s = [0, 0, 0]; sums.set(rid, s); }
        s[0] += uv[a][0] + uv[b][0] + uv[c][0];
        s[1] += uv[a][1] + uv[b][1] + uv[c][1];
        s[2] += 3;

        let rb = boundsMap.get(rid);
        if (!rb) {
          rb = { minU: Infinity, maxU: -Infinity, minV: Infinity, maxV: -Infinity };
          boundsMap.set(rid, rb);
        }
        for (const idx of [a, b, c]) {
          const u = uv[idx][0], v = uv[idx][1];
          if (u < rb.minU) rb.minU = u;
          if (u > rb.maxU) rb.maxU = u;
          if (v < rb.minV) rb.minV = v;
          if (v > rb.maxV) rb.maxV = v;
        }
      }
      for (const [rid, [su, sv, cnt]] of sums) {
        centroids.set(rid, [su / cnt, sv / cnt]);
      }
    }
    this.regionCentroids = centroids;
    this.regionBounds = boundsMap;
  }

  // ---------------------------------------------------------------- meshes

  private buildMeshes(): void {
    if (!this.data) return;

    // Dispose old
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); }
    this.fillMaterial?.dispose();

    // Gather all triangles from all hemispheres into one big buffer.
    let totalFaces = 0;
    for (const hf of Object.values(this.data.hemispheres)) totalFaces += hf.faces.length;

    const positions = new Float32Array(totalFaces * 3 * 3); // x,y,0 for Three.js geometry
    const colors = new Float32Array(totalFaces * 3 * 3);
    const regionIds = new Float32Array(totalFaces * 3);
    let off = 0;
    for (const [hemi, hf] of Object.entries(this.data.hemispheres)) {
      const uv = this.displayedUv(hemi);
      const faces = hf.faces;
      const faceRegion = hf.face_region_ids;
      const scalar = this.data.scalar;
      const paletteColors = scalar && hf.scalar_values
        ? scalarColorBuffer(hf.scalar_values, scalar.range, paletteStops(this.paletteId, scalar.stops)) : null;
      for (let f = 0; f < faces.length; f++) {
        const [a, b, c] = faces[f];
        const rid = faceRegion[f];
        const r = rid > 0 ? this.regionById.get(rid) : null;
        const cr = r ? r.rgba[0] : 0.23;
        const cg = r ? r.rgba[1] : 0.25;
        const cb = r ? r.rgba[2] : 0.27;
        for (let vi = 0; vi < 3; vi++) {
          const viIdx = [a, b, c][vi];
          positions[off * 3] = uv[viIdx][0];
          positions[off * 3 + 1] = uv[viIdx][1];
          const scalarColor = hf.colors?.[viIdx];
          colors[off * 3] = paletteColors ? paletteColors[viIdx * 3] : scalarColor ? scalarColor[0] : cr;
          colors[off * 3 + 1] = paletteColors ? paletteColors[viIdx * 3 + 1] : scalarColor ? scalarColor[1] : cg;
          colors[off * 3 + 2] = paletteColors ? paletteColors[viIdx * 3 + 2] : scalarColor ? scalarColor[2] : cb;
          regionIds[off] = rid;
          off++;
        }
      }
    }

    // Fill mesh (triangles)
    const fillGeo = new THREE.BufferGeometry();
    fillGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    fillGeo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    fillGeo.setAttribute("aPaletteUv", new THREE.BufferAttribute(new Float32Array(off*2).fill(-1),2));
    fillGeo.setAttribute("aPrintPattern",new THREE.BufferAttribute(new Float32Array(off*4),4));
    fillGeo.setAttribute("aRegionId", new THREE.BufferAttribute(regionIds, 1));
    fillGeo.setAttribute("aVisible", new THREE.BufferAttribute(new Float32Array(off).fill(1), 1));

    this.fillMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uHighlightedId: { value: this.highlightedId },
        uSelectedId: { value: this.selectedId },
        uFocusMode: { value: this.focusedRegionId > 0 ? 1 : 0 },
        uShowTriEdges: { value: this.showTriEdges ? 1 : 0 },
        uSelectingRegions: { value: this.selectingRegions ? 1 : 0 },
        uShowSelectionContext: { value: this.showSelectionContext ? 1 : 0 },
        uBitmap: { value: this.bitmapTexture },
        uUseBitmap: { value: this.bitmapImage ? 1 : 0 },
        uRegionPalette: { value: this.regionPaletteTexture },
        uUseRegionPalette: { value: 0 },
        uPrintCellSize:{value:1},
        uPrintDensity:{value:.5},
        uPrintDotScale:{value:1},
        uPrintOrigin:{value:new THREE.Vector2(this.bounds.minX,this.bounds.maxY)},
        uBitmapBounds: { value: new THREE.Vector4(this.bounds.minX, this.bounds.minY,
          this.bounds.maxX - this.bounds.minX || 1, this.bounds.maxY - this.bounds.minY || 1) },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute vec2 aPaletteUv;
        attribute vec4 aPrintPattern;
        attribute float aRegionId;
        attribute float aVisible;
        uniform vec4 uBitmapBounds;
        varying vec2 vBitmapUv;
        varying vec2 vPaletteUv;
        varying vec4 vPrintPattern;
        varying vec2 vPrintPosition;
        varying float vVisible;
        varying vec3 vColor;
        varying float vRegionId;
        void main() {
          vColor = aColor;
          vPaletteUv = aPaletteUv;
          vPrintPattern=aPrintPattern;
          vPrintPosition=position.xy;
          vRegionId = aRegionId;
          vVisible = aVisible;
          vBitmapUv = (position.xy - uBitmapBounds.xy) / uBitmapBounds.zw;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uHighlightedId;
        uniform float uSelectedId;
        uniform float uFocusMode;
        uniform float uShowTriEdges;
        uniform float uSelectingRegions;
        uniform float uShowSelectionContext;
        uniform sampler2D uBitmap;
        uniform float uUseBitmap;
        uniform sampler2D uRegionPalette;
        uniform float uUseRegionPalette;
        uniform float uPrintCellSize;
        uniform float uPrintDensity;
        uniform float uPrintDotScale;
        uniform vec2 uPrintOrigin;
        varying vec2 vBitmapUv;
        varying vec2 vPaletteUv;
        varying vec4 vPrintPattern;
        varying vec2 vPrintPosition;
        varying vec3 vColor;
        varying float vRegionId;
        varying float vVisible;
        ${PRINT_MASK_GLSL}
        void main() {
          if (vVisible < 0.5 && uShowSelectionContext < 0.5) discard;
          float id = vRegionId;
          // Focus: hide non-selected regions
          float visible = 1.0;
          if (uFocusMode > 0.5 && uSelectedId > 0.5 && uSelectingRegions < 0.5) {
            visible = (abs(id - uSelectedId) < 0.5) ? 1.0 : 0.0;
          }
          if (visible < 0.5) discard;
          // Highlight brighten
          float isHi = (abs(id - uHighlightedId) < 0.5 && uHighlightedId > 0.5) ? 1.0 : 0.0;
          vec3 col = vColor;
          // Sample the complete ramp per pixel; coarse triangles retain smooth bands.
          if (uUseRegionPalette > 0.5 && vPaletteUv.y >= 0.0) {
            float t = (clamp(vPaletteUv.x,0.0,1.0)*511.0+0.5)/512.0;
            col = texture2D(uRegionPalette,vec2(t,vPaletteUv.y)).rgb;
          }
          float alpha = 1.0;
          if(uUseBitmap<0.5 && vPrintPattern.x>0.5) {
            vec2 p=vec2(vPrintPosition.x-uPrintOrigin.x,uPrintOrigin.y-vPrintPosition.y);
            col=mix(col,vPrintPattern.yzw,regionPrintMask(p,vPrintPattern.x,uPrintCellSize,uPrintDensity,uPrintDotScale));
          }
          if (uUseBitmap > 0.5) {
            vec4 pixel = texture2D(uBitmap, vBitmapUv);
            col = pixel.rgb;
            alpha = pixel.a;
            if (alpha < 0.001) discard;
          }
          col += isHi * 0.25;
          // Keep unchecked zones available as context while selecting on the map.
          if (vVisible < 0.5) col = mix(vec3(0.047, 0.063, 0.078), col, 0.18);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      side: THREE.DoubleSide,
      transparent: true,
    });

    this.mesh = new THREE.Mesh(fillGeo, this.fillMaterial);
    this.originalFillColors=colors.slice();
    this.updateRegionPaletteColors();
    this.scene.add(this.mesh);
    this.updateRegionVisibility();

    // Screen-space outlines support arbitrary CSS-pixel widths on every WebGL platform.
    this.buildOutlineLines();
    this.buildSelectionContext();

    this.updateVisibility();
  }

  private buildOutlineLines(): void {
    if (!this.data) return;
    if (this.outlineMaterial) {
      this.scene.remove(this.outlineMaterial);
      this.outlineMaterial.geometry.dispose();
      (this.outlineMaterial.material as THREE.Material).dispose();
      this.outlineMaterial = null;
    }
    // Collect all boundary edge endpoints across hemispheres.
    const pts: number[] = [];
    const cols: number[] = [];
    for (const [hemi, edges] of this.regionEdges) {
      const hf = this.data.hemispheres[hemi];
      if (!hf) continue;
      const uv = this.displayedUv(hemi);
      const useSmooth = this.smoothLevel > 0;
      const smoothed = useSmooth ? this.smoothedUv.get(hemi) : null;
      for (const edge of edges) {
        const rid = outlineRegion(edge, this.isRegionVisible);
        if (rid === null) continue;
        const [a, b] = edge;
        const pa = (useSmooth && smoothed?.get(a)) ?? null;
        const pb = (useSmooth && smoothed?.get(b)) ?? null;
        const ax = pa ? pa[0] : uv[a][0];
        const ay = pa ? pa[1] : uv[a][1];
        const bx = pb ? pb[0] : uv[b][0];
        const by = pb ? pb[1] : uv[b][1];
        pts.push(ax, ay, 0, bx, by, 0);
        if (this.outlineColor) {
          const c = new THREE.Color(this.outlineColor);
          cols.push(c.r, c.g, c.b, c.r, c.g, c.b);
        } else {
          const r = rid > 0 ? this.regionById.get(rid) : null;
          const color = this.regionStyles.get(rid)?.color ?? r?.rgba ?? [0.23,0.25,0.27];
          const [cr,cg,cb] = this.regionPalette.id !== "original" && !this.data.scalar
            ? color.slice(0,3).map(srgbChannelToLinear) : color;
          cols.push(cr, cg, cb, cr, cg, cb);
        }
      }
    }
    if (pts.length === 0) return;
    const geo = new LineSegmentsGeometry();
    geo.setPositions(pts);
    geo.setColors(cols);
    const mat = new LineMaterial({
      vertexColors: true,
      linewidth: this.outlineWidth,
      worldUnits: false,
      alphaToCoverage: true,
      toneMapped: false,
    });
    this.outlineMaterial = new LineSegments2(geo, mat);
    this.outlineMaterial.visible = !this.showFills;
    this.scene.add(this.outlineMaterial);
  }

  private buildSelectionContext(): void {
    if (this.selectionContext) {
      this.scene.remove(this.selectionContext);
      this.selectionContext.geometry.dispose();
      (this.selectionContext.material as THREE.Material).dispose();
      this.selectionContext = null;
    }
    if (!this.data) return;
    const positions: number[] = [];
    for (const [hemi, edges] of this.regionEdges) {
      const uv = this.displayedUv(hemi);
      for (const [a, b] of edges) positions.push(uv[a][0], uv[a][1], 0, uv[b][0], uv[b][1], 0);
    }
    if (!positions.length) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    this.selectionContext = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
      color: 0x8aa0b4, transparent: true, opacity: 0.25, depthWrite: false,
    }));
    this.selectionContext.position.z = -0.001;
    this.scene.add(this.selectionContext);
  }

  // ---------------------------------------------------------------- camera

  private viewTransform(width: number, height: number) {
    return createMapTransform(this.bounds, width, height, this.zoom, this.panX, this.panY, this.rotation);
  }
  private get printCellSize():number {
    const scale=createMapTransform(this.bounds,Math.max(1,this.container.clientWidth),Math.max(1,this.container.clientHeight),1,0,0,0).scale;
    return regionRasterSettings(this.regionPalette).size/Math.max(scale,.000001);
  }

  private updateCamera(): void {
    const cw = this.container.clientWidth;
    const ch = this.container.clientHeight;
    if (cw === 0 || ch === 0) return;
    if(this.fillMaterial) {
      this.fillMaterial.uniforms.uPrintCellSize.value=this.printCellSize;
      this.fillMaterial.uniforms.uPrintDensity.value=regionRasterSettings(this.regionPalette).density;
      this.fillMaterial.uniforms.uPrintDotScale.value=regionRasterSettings(this.regionPalette).dotScale;
      this.fillMaterial.uniforms.uPrintOrigin.value.set(this.bounds.minX,this.bounds.maxY);
    }
    const dpr = window.devicePixelRatio || 1;
    const W = cw * dpr;
    const H = ch * dpr;
    if (this.renderer.domElement.width !== Math.round(W) || this.renderer.domElement.height !== Math.round(H)) {
      this.renderer.setSize(cw, ch, false);
    }
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    if (this.overlayCanvas.width !== Math.round(W)) this.overlayCanvas.width = Math.round(W);
    if (this.overlayCanvas.height !== Math.round(H)) this.overlayCanvas.height = Math.round(H);

    const { scale, cx, cy } = this.viewTransform(W, H);
    const halfW = (W / scale) / 2;
    const halfH = (H / scale) / 2;
    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.position.set(cx, cy, 1);
    this.camera.up.set(-Math.sin(this.rotation), Math.cos(this.rotation), 0);
    this.camera.lookAt(cx, cy, 0);
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- uniforms

  private updateHighlightUniform(): void {
    if (this.fillMaterial) {
      this.fillMaterial.uniforms.uHighlightedId.value = this.highlightedId;
      this.fillMaterial.uniforms.uSelectedId.value = this.selectedId;
    }
  }

  private updateFocusUniform(): void {
    if (this.fillMaterial) {
      this.fillMaterial.uniforms.uFocusMode.value = this.focusedRegionId > 0 ? 1 : 0;
    }
  }

  private updateVisibility(): void {
    if (this.mesh) this.mesh.visible = this.showFills;
    if (this.outlineMaterial) this.outlineMaterial.visible = !this.showFills;
    if (this.selectionContext) this.selectionContext.visible = this.showSelectionContext && !this.showFills;
    if (this.fillMaterial) {
      this.fillMaterial.uniforms.uShowTriEdges.value = this.showTriEdges ? 1 : 0;
    }
    this.render();
  }

  // ---------------------------------------------------------------- render

  exportPng(): string | null {
    if (!this.data) return null;
    this.render();
    const canvas = document.createElement("canvas");
    canvas.width = this.renderer.domElement.width;
    canvas.height = this.renderer.domElement.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(this.renderer.domElement, 0, 0);
    ctx.drawImage(this.overlayCanvas, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  }

  private render(): void {
    this.updateCamera();
    const geometry=this.mesh?.geometry;
    const key=[geometry?.uuid,(geometry?.getAttribute("aColor") as THREE.BufferAttribute | undefined)?.version,
      (geometry?.getAttribute("aPaletteUv") as THREE.BufferAttribute | undefined)?.version,
      (geometry?.getAttribute("aPrintPattern") as THREE.BufferAttribute | undefined)?.version,
      this.printCellSize,regionRasterSettings(this.regionPalette).density,regionRasterSettings(this.regionPalette).dotScale,
      (geometry?.getAttribute("aVisible") as THREE.BufferAttribute | undefined)?.version,
      this.showFills,this.outlineWidth,this.outlineColor,this.focusedRegionId].join(":");
    if (key!==this.textureKey) {this.textureKey=key;this.textureListeners.forEach(listener=>listener());}
    this.renderer.render(this.scene, this.camera);
    this.drawOverlay();
  }

  private drawOverlay(): void {
    const ctx = this.overlayCtx;
    const dpr = window.devicePixelRatio || 1;
    const W = this.overlayCanvas.width;
    const H = this.overlayCanvas.height;
    ctx.clearRect(0, 0, W, H);
    if (!this.data) return;

    // Transform (shared by grid + labels).
    const { toCanvas: toPx } = this.viewTransform(W, H);

    // Graticule
    if (this.showGrid) {
      ctx.strokeStyle = "rgba(120,140,160,0.18)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      const [ex0, ey0] = toPx(-3, 0);
      const [ex1, ey1] = toPx(3, 0);
      ctx.moveTo(ex0, ey0);
      ctx.lineTo(ex1, ey1);
      ctx.stroke();
      ctx.beginPath();
      const [sx0, sy0] = toPx(0, 1.5);
      const [sx1, sy1] = toPx(0, -1.5);
      ctx.moveTo(sx0, sy0);
      ctx.lineTo(sx1, sy1);
      ctx.stroke();
    }

    for (const label of this.mapLabels(W, H, dpr)) {
      ctx.fillStyle = label.halo ? "#e6edf3" : "#8aa0b4";
      ctx.textBaseline = label.halo ? "middle" : "alphabetic";
      ctx.font = `${label.size}px sans-serif`;
      ctx.textAlign = "center";
      if (label.halo) {
        ctx.strokeStyle = "rgba(0,0,0,0.7)";
        ctx.lineWidth = 2.5 * dpr;
        ctx.strokeText(label.text, label.x, label.y);
      }
      ctx.fillText(label.text, label.x, label.y);
    }
    const scalar = this.data.scalar;
    if (scalar && !this.bitmapImage) {
      const width = Math.min(300 * dpr, W - 36 * dpr);
      const x = (W - width) / 2, y = H - 36 * dpr;
      ctx.fillStyle = "rgba(12,16,20,0.92)";
      ctx.fillRect(x - 10 * dpr, y - 22 * dpr, width + 20 * dpr, 58 * dpr);
      const gradient = ctx.createLinearGradient(x, 0, x + width, 0);
      const stops = paletteStops(this.paletteId, scalar.stops);
      stops.forEach((rgb, i) => gradient.addColorStop(i / (stops.length - 1), `rgb(${rgb.map(c => Math.round(c * 255)).join(",")})`));
      ctx.fillStyle = gradient;
      ctx.fillRect(x, y, width, 10 * dpr);
      ctx.font = `${10 * dpr}px sans-serif`;
      ctx.fillStyle = "#e6edf3";
      ctx.textAlign = "center";
      const paletteName = MYELIN_PALETTES.find(p => p.id === this.paletteId)!.label;
      ctx.fillText(`T1w/T2w · ${scalar.cohort} · ${scalar.density}k · ${paletteName} ▾`, W / 2, y - 7 * dpr, width);
      ctx.textAlign = "left";
      ctx.fillText(`${scalar.range[0].toFixed(3)} · P4`, x, y + 24 * dpr);
      ctx.textAlign = "right";
      ctx.fillText(`P96 · ${scalar.range[1].toFixed(3)}`, x + width, y + 24 * dpr);
    }
  }

  private mapLabels(W: number, H: number, dpr: number): SvgMapOptions["labels"] {
    const labels: SvgMapOptions["labels"] = [];
    if (!this.data) return labels;
    const { toCanvas: toPx } = this.viewTransform(W, H);
    // Hemisphere labels
    const labelY = H - 10 * dpr;
    if (this.showGrid) {
      for (const hemi of ["lh", "rh"]) {
        if (!this.data.hemispheres[hemi]) continue;
        if (!this.data.regions.some(r => r.hemisphere === hemi && this.isRegionVisible(r.region_id))) continue;
        const hb = this.boundsOf(hemi);
        const corners = [[hb.minX, hb.minY], [hb.minX, hb.maxY], [hb.maxX, hb.minY], [hb.maxX, hb.maxY]].map(([u, v]) => toPx(u, v));
        const [x] = toPx((hb.minX + hb.maxX) / 2, (hb.minY + hb.maxY) / 2);
        const y = this.rotation === 0 ? labelY : Math.min(labelY, Math.max(...corners.map(p => p[1])) + 16 * dpr);
        labels.push({ text: hemi === "lh" ? "Left hemisphere" : "Right hemisphere", x, y, size:12 * dpr });
      }
    }

    // Region name labels at centroids
    if (this.showLabels) {
      for (const r of this.data.regions) {
        if (!this.isRegionVisible(r.region_id)) continue;
        if (isFunctionalAtlas(this.data.parc_id) && !functionalNetworkInfo(this.data.parc_id, r.name)) continue;
        const c = this.networkLabelCenters.get(r.region_id) ?? this.regionCentroids.get(r.region_id);
        if (!c) continue;
        const [px, py] = toPx(c[0], c[1]);
        if (px < -20 || py < -20 || px > W + 20 || py > H + 20) continue;
        // Skip tiny regions when zoomed out to avoid clutter.
        const name = functionalNetworkInfo(this.data.parc_id, r.name)?.abbreviation
          ?? (r.name.length > 14 ? r.name.slice(0, 12) + "…" : r.name);
        labels.push({text:name, x:px, y:py, size:10 * dpr, halo:true});
      }
    }
    return labels;
  }

  private boundsOf(hemi: string): { minX: number; maxX: number; minY: number; maxY: number } {
    const cached = this.hemisphereBounds.get(hemi);
    if (cached) return cached;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const h = this.data!.hemispheres[hemi];
    for (const [u, v] of h.uv) {
      if (u < minX) minX = u;
      if (u > maxX) maxX = u;
      if (v < minY) minY = v;
      if (v > maxY) maxY = v;
    }
    const bounds = { minX, maxX, minY, maxY };
    this.hemisphereBounds.set(hemi, bounds);
    return bounds;
  }

  // ---------------------------------------------------------------- picking

  private pickAt(canvasX: number, canvasY: number): number {
    if (!this.data || this.faceDataList.length === 0) return 0;
    const dom = this.renderer.domElement;
    const W = dom.width;
    const H = dom.height;
    if (W <= 0 || H <= 0) return 0;

    const [targetU, targetV] = this.viewTransform(W, H).fromCanvas(canvasX, canvasY);

    for (let i = 0; i < this.faceDataList.length; i++) {
      const fd = this.faceDataList[i];
      if (targetU < fd.minU || targetU > fd.maxU || targetV < fd.minV || targetV > fd.maxV) {
        continue;
      }
      if (!this.showSelectionContext && !this.isRegionVisible(fd.regionId)) {
        continue;
      }
      if (this.selectingRegions) {
        const region = this.regionById.get(fd.regionId);
        if (!region || /^(unknown|\?{3}|FreeSurfer_Defined_Medial_Wall)(-(lh|rh))?$/i.test(region.name)) continue;
      }
      if (pointInTriangle2D(targetU, targetV, fd.u0, fd.v0, fd.u1, fd.v1, fd.u2, fd.v2)) {
        return fd.regionId;
      }
    }
    return 0;
  }

  // ---------------------------------------------------------------- events

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    const toCanvasCoords = (e: PointerEvent): [number, number] => {
      const rect = dom.getBoundingClientRect();
      return [
        ((e.clientX - rect.left) / rect.width) * dom.width,
        ((e.clientY - rect.top) / rect.height) * dom.height,
      ];
    };

    const onMove = (e: PointerEvent) => {
      if (this.dragging) {
        // Small pointer jitter is still a click; actual dragging pans the map.
        if (!this.dragMoved && Math.hypot(e.clientX - this.downX, e.clientY - this.downY) < 4) return;
        const rect = dom.getBoundingClientRect();
        // Convert screen-pixel delta to canvas-pixel delta.
        // panX/panY store canvas-pixel offsets; updateCamera divides by scale once.
        const dx = ((e.clientX - this.lastX) / rect.width) * dom.width;
        const dy = ((e.clientY - this.lastY) / rect.height) * dom.height;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        if (Math.abs(dx) > 0 || Math.abs(dy) > 0) {
          this.dragMoved = true;
          this.panX -= dx;
          this.panY -= dy;
          this.updateCamera();
          this.render();
        }
        return;
      }
      const [x, y] = toCanvasCoords(e);
      this.pendingHoverX = x;
      this.pendingHoverY = y;
      if (this.hoverPickPending !== null) return;
      this.hoverPickPending = requestAnimationFrame(() => {
        this.hoverPickPending = null;
        const id = this.pickAt(this.pendingHoverX, this.pendingHoverY);
        if (id > 0) {
          const r = this.regionById.get(id);
          this.onHover(r?.name ?? null);
          this.highlight(id);
          dom.style.cursor = "pointer";
        } else {
          this.onHover(null);
          this.highlight(0);
          dom.style.cursor = this.dragging ? "grabbing" : this.selectingRegions ? "crosshair" : "grab";
        }
      });
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      this.dragging = true;
      this.dragMoved = false;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.downX = e.clientX;
      this.downY = e.clientY;
      dom.style.cursor = "grabbing";
      dom.setPointerCapture(e.pointerId);
    };

    const onUp = (e: PointerEvent) => {
      const wasDragging = this.dragging;
      const wasMoved = this.dragMoved;
      this.dragging = false;
      this.dragMoved = false;
      dom.style.cursor = this.selectingRegions ? "crosshair" : "grab";
      try { dom.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      if (wasDragging && !wasMoved) {
        const [x, y] = toCanvasCoords(e);
        const id = this.pickAt(x, y);
        if (id > 0) {
          const r = this.regionById.get(id);
          if (r) {
            if (this.selectingRegions) {
              this.onToggleRegion(id);
              return;
            }
            if (r.region_id === this.selectedId) {
              this.onPick(null);
            } else {
              this.onPick({
                regionId: r.region_id, name: r.name, hemisphere: r.hemisphere,
                rgba: r.rgba, vertexCount: r.vertex_count,
              });
            }
          }
        }
      }
    };

    const onLeave = () => {
      if (!this.dragging) { this.onHover(null); this.highlight(0); }
    };
    const onCancel = () => {
      this.dragging = false;
      this.dragMoved = false;
      dom.style.cursor = this.selectingRegions ? "crosshair" : "grab";
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.0015);
      this.setZoom(this.zoom * factor);
    };

    dom.addEventListener("pointerdown", onDown);
    dom.addEventListener("pointerup", onUp);
    dom.addEventListener("pointercancel", onCancel);
    dom.addEventListener("lostpointercapture", onCancel);
    dom.addEventListener("pointermove", onMove);
    dom.addEventListener("pointerleave", onLeave);
    dom.addEventListener("wheel", onWheel, { passive: false });
    this.disposers.push(() => {
      dom.removeEventListener("pointerdown", onDown);
      dom.removeEventListener("pointerup", onUp);
      dom.removeEventListener("pointercancel", onCancel);
      dom.removeEventListener("lostpointercapture", onCancel);
      dom.removeEventListener("pointermove", onMove);
      dom.removeEventListener("pointerleave", onLeave);
      dom.removeEventListener("wheel", onWheel);
    });
  }

  private bindResize(): void {
    const onResize = () => this.render();
    window.addEventListener("resize", onResize);
    const observer = new ResizeObserver(onResize);
    observer.observe(this.container);
    this.disposers.push(() => {
      window.removeEventListener("resize", onResize);
      observer.disconnect();
    });
  }

  dispose(): void {
    this.stopRotation();
    for (const d of this.disposers) d();
    if (this.hoverPickPending !== null) cancelAnimationFrame(this.hoverPickPending);
    this.mesh?.geometry.dispose();
    this.outlineMaterial?.geometry.dispose();
    this.outlineMaterial?.material.dispose();
    this.selectionContext?.geometry.dispose();
    (this.selectionContext?.material as THREE.Material | undefined)?.dispose();
    this.fillMaterial?.dispose();
    this.bitmapTexture?.dispose();
    this.regionPaletteTexture?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
    if (this.overlayCanvas.parentElement === this.container) {
      this.container.removeChild(this.overlayCanvas);
    }
    this.paletteButton.remove();
    this.palettePopover.remove();
  }
}
