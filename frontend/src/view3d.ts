import * as THREE from "three";
import type { HemisphereSurface, RegionInfo, Selection, ScalarMapInfo, Hemisphere } from "./types";
import { paletteStops, scalarColorBuffer, storedMyelinPalette } from "./myelin-palettes";
import type { MyelinPaletteId } from "./myelin-palettes";
import { createRegionSurfaceGeometry } from "./surface-geometry";
import { createSliceGeometry, SLICE_AXIS_INDEX } from "./slice-geometry";
import type { SliceAxis } from "./slice-geometry";
import { attachRegionVisibility, updateRegionVisibility } from "./region-visibility";
import { storedRegionPalette, originalRegionPalette, regionPaletteStyles, regionStyleColor, regionGradientPosition, srgbChannelToLinear, rasterMixEnabled, regionRasterSettings } from "./region-palettes";
import { attachRegionPrint,updateRegionPrint } from "./region-print";
import type { RegionPaletteState, RegionStyle } from "./region-palettes";
import { HeadModelLayer } from "./head-model";
import type { HeadSettings } from "./head-model";
import { HeadLighting } from "./head-lighting";
import type { HeadLightingSettings, HeadLightPresetId } from "./head-lighting";

export interface SliceSettings {
  enabled: boolean;
  fraction: number;
  keepLower: boolean;
}

interface SceneResources {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  raycaster: THREE.Raycaster;
  hemiMeshes: Map<string, THREE.Mesh>;
  // vertex -> regionId lookup per hemisphere
  vertexRegion: Map<string, Int32Array>;
  // regionId -> base color (rgba) per hemisphere
  regionColor: Map<string, Map<number, THREE.Color>>;
  regionName: Map<number, string>;
  regionHemi: Map<number, Hemisphere>;
  regionVertexCount: Map<number, number>;
  disposers: Array<() => void>;
}

export class Brain3DView {
  private r: SceneResources;
  private container: HTMLElement;
  private onPick: (sel: Selection | null) => void;
  private highlightedId = 0;
  private selectedId = 0;
  private pointer: THREE.Vector2 | null = null;
  private pointerDirty = false;
  private cachedMeshes: THREE.Mesh[] = [];
  private hemisphereVisible = { lh: true, rh: true };
  private sliceSettings: Record<SliceAxis, SliceSettings> = {
    z: { enabled: false, fraction: 0.5, keepLower: true },
    y: { enabled: false, fraction: 0.5, keepLower: true },
    x: { enabled: false, fraction: 0.5, keepLower: true },
  };
  private sliceMode: "cutaway" | "only" = "cutaway";
  private sliceRegions = true;
  private sliceDirty = false;
  private sliceBounds = new THREE.Box3();
  private sliceGroup = new THREE.Group();
  private sliceObjects = new Map<string, { position: number; group: THREE.Group }>();
  private innerSurfaces = new Map<string, HemisphereSurface>();
  private innerGeometry = new Map<string, THREE.BufferGeometry>();
  private frameId = 0;
  private disposed = false;
  private myelinPalette = storedMyelinPalette();
  private scalar: ScalarMapInfo | null = null;
  private visibleRegions: Set<number> | null = null;
  private regionPalette=storedRegionPalette();
  private paletteRegions:RegionInfo[]=[];
  private regionStyles=new Map<number,RegionStyle>();
  private head:HeadModelLayer;
  private headLighting:HeadLighting;

  constructor(
    container: HTMLElement,
    onPick: (sel: Selection | null) => void,
  ) {
    this.container = container;
    this.onPick = onPick;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x101418);

    const w = container.clientWidth || container.parentElement?.clientWidth || 800;
    const h = container.clientHeight || container.parentElement?.clientHeight || 600;

    const camera = new THREE.PerspectiveCamera(
      45,
      w / h,
      1,
      2000,
    );
    camera.position.set(0, 0, 220);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha:true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(w, h);
    renderer.localClippingEnabled = true;
    container.appendChild(renderer.domElement);

    const atlasLights = new THREE.Group();
    scene.add(atlasLights);
    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x222233, 0.9);
    atlasLights.add(hemiLight);
    const dir = new THREE.DirectionalLight(0xffffff, 0.7);
    dir.position.set(100, 80, 120);
    atlasLights.add(dir);
    const dir2 = new THREE.DirectionalLight(0xffffff, 0.4);
    dir2.position.set(-100, -60, -80);
    atlasLights.add(dir2);

    const raycaster = new THREE.Raycaster();
    raycaster.params.Mesh.threshold = 0;

    this.r = {
      scene,
      camera,
      renderer,
      raycaster,
      hemiMeshes: new Map(),
      vertexRegion: new Map(),
      regionColor: new Map(),
      regionName: new Map(),
      regionHemi: new Map(),
      regionVertexCount: new Map(),
      disposers: [],
    };
    scene.add(this.sliceGroup);
    this.head=new HeadModelLayer(scene,renderer);
    this.headLighting=new HeadLighting(scene,renderer,atlasLights,(texture,intensity,rotation)=>this.head.setEnvironment(texture,intensity,rotation));

    this.setupOrbit();
    this.bindPointer();
    this.animate();
    this.bindResize();

    // Re-measure after the next frame in case the container was 0 at construction.
    requestAnimationFrame(() => {
      const w = this.container.clientWidth || 800;
      const h = this.container.clientHeight || 600;
      this.r.camera.aspect = w / h;
      this.r.camera.updateProjectionMatrix();
      this.r.renderer.setSize(w, h);
    });
  }

  private orbit = {
    target: new THREE.Vector3(0, 0, 0),
    azimuth: 0.5,
    elevation: 0.15,
    distance: 220,
    dragging: false,
    lastX: 0,
    lastY: 0,
  };

  private setupOrbit(): void {
    const dom = this.r.renderer.domElement;
    const updateCamera = () => this.updateCameraFromOrbit();
    updateCamera();

    const onDown = (e: PointerEvent) => {
      this.orbit.dragging = true;
      this.orbit.lastX = e.clientX;
      this.orbit.lastY = e.clientY;
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    };
    const onUp = (e: PointerEvent) => {
      this.orbit.dragging = false;
      try {
        (e.target as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };
    const onMove = (e: PointerEvent) => {
      if (this.orbit.dragging) {
        const dx = e.clientX - this.orbit.lastX;
        const dy = e.clientY - this.orbit.lastY;
        this.orbit.lastX = e.clientX;
        this.orbit.lastY = e.clientY;
        this.orbit.azimuth -= dx * 0.005;
        this.orbit.elevation = Math.max(
          -1.4,
          Math.min(1.4, this.orbit.elevation + dy * 0.005),
        );
        updateCamera();
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.setZoom(this.r.camera.zoom * Math.exp(-e.deltaY * 0.001));
    };
    dom.addEventListener("pointerdown", onDown);
    dom.addEventListener("pointerup", onUp);
    dom.addEventListener("pointermove", onMove);
    dom.addEventListener("wheel", onWheel, { passive: false });
    this.r.disposers.push(() => {
      dom.removeEventListener("pointerdown", onDown);
      dom.removeEventListener("pointerup", onUp);
      dom.removeEventListener("pointermove", onMove);
      dom.removeEventListener("wheel", onWheel);
    });
  }

  private bindPointer(): void {
    const dom = this.r.renderer.domElement;
    const onMove = (e: PointerEvent) => {
      const rect = dom.getBoundingClientRect();
      this.pointer = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      this.pointerDirty = true;
    };
    const onLeave = () => {
      this.pointer = null;
      this.pointerDirty = true; // trigger revert to selectedId on next frame
    };
    const onClick = (e: PointerEvent) => {
      const rect = dom.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      const regionId = this.pickRegion(ndc);
      if (regionId > 0) this.selectRegion(regionId);
    };
    dom.addEventListener("pointermove", onMove);
    dom.addEventListener("pointerleave", onLeave);
    dom.addEventListener("click", onClick);
    this.r.disposers.push(() => {
      dom.removeEventListener("pointermove", onMove);
      dom.removeEventListener("pointerleave", onLeave);
      dom.removeEventListener("click", onClick);
    });
  }

  private bindResize(): void {
    const onResize = () => {
      const w = Math.max(1, this.container.clientWidth);
      const h = Math.max(1, this.container.clientHeight);
      this.r.camera.aspect = w / h;
      this.r.camera.updateProjectionMatrix();
      this.r.renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);
    const observer = new ResizeObserver(onResize);
    observer.observe(this.container);
    this.r.disposers.push(() => {
      window.removeEventListener("resize", onResize);
      observer.disconnect();
    });
  }

  setZoom(zoom: number): void {
    this.r.camera.zoom = Math.max(0.25, Math.min(8, zoom));
    this.r.camera.updateProjectionMatrix();
  }

  setHemisphereVisible(hemi: "lh" | "rh", visible: boolean): void {
    this.hemisphereVisible[hemi] = visible;
    this.sliceDirty = true;
    this.updateSurfaceVisibility();
  }

  get isHeadActive():boolean {return this.head.active;}
  async loadHeadModel(data:ArrayBuffer,name:string,attribution=""):Promise<{hasUV:boolean;name:string}> {
    const info=await this.head.load(data,name,attribution);
    this.setHeadActive(true);return info;
  }
  setHeadActive(active:boolean):void {
    this.head.setActive(active);this.sliceGroup.visible=!this.head.active;
    this.headLighting.setActive(this.head.active);
    this.updateSurfaceVisibility();this.fitCameraToMeshes();
  }
  setHeadSettings(settings:Partial<HeadSettings>):void {this.head.setSettings(settings);}
  get headLightPreset():HeadLightPresetId {return this.headLighting.preset;}
  get headLightSettings():HeadLightingSettings {return {...this.headLighting.settings};}
  get headLightingStatus():string {return this.headLighting.status;}
  onHeadLightingChange(listener:()=>void):()=>void {return this.headLighting.subscribe(listener);}
  setHeadLighting(preset:HeadLightPresetId,settings:Partial<HeadLightingSettings>={}):void {
    this.headLighting.set(preset,settings);
  }
  get hasHeadSurface():boolean{return this.head.hasBrain;}
  clearHeadSurface():void{this.head.setBrain([]);}
  setHeadSurface(data:{hemispheres:Record<string,HemisphereSurface>}):void{
    if(!data.hemispheres.lh||!data.hemispheres.rh){this.clearHeadSurface();throw new Error("Scalp projection requires a cortical atlas with anatomical hemispheres.");}
    this.head.setBrain(Object.values(data.hemispheres).map(hs=>{const {geometry,regionIds}=createRegionSurfaceGeometry(hs);geometry.userData.continuousColors=!!hs.continuous_colors;return {geometry,ids:regionIds};}));
    this.refreshHeadProjection();
  }
  refreshHeadProjection():void{
    this.head.recolorBrain((id,_x,_z,original)=>{
      if(this.scalar || (this.regionPalette.id==="original"&&!this.regionPalette.gradient))return original;
      const style=this.regionStyles.get(id);return style?regionStyleColor(style,.5).map(srgbChannelToLinear) as [number,number,number]:original;
    });
  }
  exportHeadGlb():Promise<ArrayBuffer | null> {return this.head.exportGlb();}
  exportHeadPng():string | null {
    if (!this.head.active) return null;
    const {renderer,camera,scene}=this.r;
    const oldSize=renderer.getSize(new THREE.Vector2()),ratio=renderer.getPixelRatio();
    const background=scene.background,alpha=renderer.getClearAlpha();
    const width=Math.max(1,Math.round(2048*oldSize.x/Math.max(oldSize.x,oldSize.y)));
    const height=Math.max(1,Math.round(2048*oldSize.y/Math.max(oldSize.x,oldSize.y)));
    try {
      renderer.setPixelRatio(1);renderer.setSize(width,height,false);scene.background=null;
      renderer.setClearAlpha(0);this.headLighting.update(camera);renderer.render(scene,camera);return renderer.domElement.toDataURL("image/png");
    } finally {
      scene.background=background;renderer.setClearAlpha(alpha);renderer.setPixelRatio(ratio);
      renderer.setSize(oldSize.x,oldSize.y,false);renderer.render(scene,camera);
    }
  }

  getSliceInfo(axis: SliceAxis): SliceSettings & { min: number; max: number; position: number; ready: boolean; filled: boolean } {
    const component = SLICE_AXIS_INDEX[axis];
    const ready = !this.sliceBounds.isEmpty();
    const min = ready ? this.sliceBounds.min.getComponent(component) : 0;
    const max = ready ? this.sliceBounds.max.getComponent(component) : 0;
    const settings = this.sliceSettings[axis];
    return { ...settings, min, max, position: min + settings.fraction * (max - min), ready, filled: this.innerSurfaces.size > 0 };
  }

  setSlice(axis: SliceAxis, settings: Partial<SliceSettings>): void {
    const fraction = settings.fraction;
    if (fraction !== undefined && !Number.isFinite(fraction)) return;
    this.sliceSettings[axis] = { ...this.sliceSettings[axis], ...settings };
    this.sliceSettings[axis].fraction = Math.max(0, Math.min(1, this.sliceSettings[axis].fraction));
    this.sliceDirty = true;
    this.pointerDirty = true;
  }

  setSliceMode(mode: "cutaway" | "only"): void {
    this.sliceMode = mode;
    this.sliceDirty = true;
    this.pointerDirty = true;
  }

  setSliceRegions(visible: boolean): void {
    this.sliceRegions = visible;
    this.sliceDirty = true;
  }

  resetSlices(): void {
    for (const axis of ["x", "y", "z"] as const) {
      this.sliceSettings[axis] = { enabled: false, fraction: 0.5, keepLower: true };
    }
    this.sliceDirty = true;
    this.pointerDirty = true;
  }

  lookAlongSlice(axis: SliceAxis): void {
    this.fitCameraToMeshes();
    this.orbit.azimuth = axis === "x" ? Math.PI / 2 : 0;
    this.orbit.elevation = axis === "y" ? Math.PI / 2 - 0.001 : 0;
    this.updateCameraFromOrbit();
    this.pointerDirty = true;
  }

  private updateSurfaceVisibility(): void {
    const only = this.sliceMode === "only" && Object.values(this.sliceSettings).some(s => s.enabled);
    for (const [hemi, mesh] of this.r.hemiMeshes) {
      mesh.visible = !this.head.active && (this.hemisphereVisible[hemi as "lh" | "rh"] ?? true) && !only;
    }
    this.cachedMeshes = Array.from(this.r.hemiMeshes.values()).filter(mesh => mesh.visible);
    this.pointerDirty = true;
  }

  private disposeSliceGroup(group: THREE.Group): void {
    for (const child of group.children) {
      const object = child as THREE.Mesh;
      object.geometry.dispose();
      (object.material as THREE.Material).dispose();
    }
    this.sliceGroup.remove(group);
  }

  setVisibleRegions(ids: Set<number> | null): void {
    this.visibleRegions = ids === null ? null : new Set(ids);
    this.head.setVisibleRegions(this.visibleRegions);
    for (const [hemi, mesh] of this.r.hemiMeshes) {
      updateRegionVisibility(mesh.geometry, this.r.vertexRegion.get(hemi)!, this.visibleRegions);
    }
    for (const { group } of this.sliceObjects.values()) {
      for (const object of group.children as Array<THREE.Mesh | THREE.LineSegments>) {
        const ids = object.userData.regionIds as Int32Array | undefined;
        if (ids) updateRegionVisibility(object.geometry, ids, this.visibleRegions);
      }
    }
    this.pointerDirty = true;
  }

  private clearSlices(): void {
    for (const { group } of this.sliceObjects.values()) this.disposeSliceGroup(group);
    this.sliceObjects.clear();
    for (const geometry of this.innerGeometry.values()) geometry.dispose();
    this.innerGeometry.clear();
  }

  private updateSlices(): void {
    if (this.sliceBounds.isEmpty()) return;
    const planes = new Map<SliceAxis, THREE.Plane>();
    for (const axis of ["z", "y", "x"] as const) {
      const info = this.getSliceInfo(axis);
      if (!info.enabled) continue;
      const sign = info.keepLower ? -1 : 1;
      const normal = new THREE.Vector3().setComponent(SLICE_AXIS_INDEX[axis], sign);
      planes.set(axis, new THREE.Plane(normal, -sign * info.position));
    }
    for (const [hemi, mesh] of this.r.hemiMeshes) {
      (mesh.material as THREE.Material).clippingPlanes = Array.from(planes.values());
      for (const axis of ["z", "y", "x"] as const) {
        const key = `${hemi}:${axis}`;
        const info = this.getSliceInfo(axis);
        let entry = this.sliceObjects.get(key);
        if (!info.enabled) {
          if (entry) this.disposeSliceGroup(entry.group);
          this.sliceObjects.delete(key);
          continue;
        }
        const localPosition = info.position - mesh.position.getComponent(SLICE_AXIS_INDEX[axis]);
        if (!entry || entry.position !== localPosition) {
          if (entry) this.disposeSliceGroup(entry.group);
          let inner = this.innerGeometry.get(hemi);
          const innerSurface = this.innerSurfaces.get(hemi);
          if (!inner && innerSurface) {
            inner = createRegionSurfaceGeometry(innerSurface).geometry;
            this.innerGeometry.set(hemi, inner);
          }
          const result = createSliceGeometry(mesh.geometry, this.r.vertexRegion.get(hemi)!, axis, localPosition, inner);
          const group = new THREE.Group();
          group.position.copy(mesh.position);
          const fill = new THREE.Mesh(result.fill, new THREE.MeshBasicMaterial({
            vertexColors: true, side: THREE.DoubleSide,
            polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
          }));
          fill.userData.hemi = hemi;
          fill.userData.regionIds = result.regionIds;
          fill.userData.baseColors = (result.fill.getAttribute("color").array as Float32Array).slice();
          attachRegionVisibility(fill.geometry, fill.material, result.regionIds);
          updateRegionVisibility(fill.geometry, result.regionIds, this.visibleRegions);
          const contours = new THREE.LineSegments(result.contours, new THREE.LineBasicMaterial({ vertexColors: true }));
          contours.userData.hemi = hemi;
          contours.userData.regionIds = result.contourRegionIds;
          contours.userData.baseColors = (result.contours.getAttribute("color").array as Float32Array).slice();
          attachRegionVisibility(contours.geometry, contours.material, result.contourRegionIds);
          updateRegionVisibility(contours.geometry, result.contourRegionIds, this.visibleRegions);
          group.add(fill, contours);
          // A frame locates the section plane without obscuring cortical regions.
          const component = SLICE_AXIS_INDEX[axis], u = (component + 1) % 3, v = (component + 2) % 3;
          const bounds = mesh.geometry.boundingBox!;
          const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => {
            const point = new THREE.Vector3().setComponent(component, localPosition);
            point.setComponent(u, (a ? bounds.max : bounds.min).getComponent(u) + (a ? 4 : -4));
            point.setComponent(v, (b ? bounds.max : bounds.min).getComponent(v) + (b ? 4 : -4));
            return point;
          });
          const frame = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(corners),
            new THREE.LineBasicMaterial({ color: axis === "z" ? 0x65bde9 : axis === "y" ? 0xe5b968 : 0xbb94ed, transparent: true, opacity: 0.4 }));
          group.add(frame);
          this.sliceGroup.add(group);
          entry = { position: localPosition, group };
          this.sliceObjects.set(key, entry);
        }
        entry.group.visible = this.hemisphereVisible[hemi as "lh" | "rh"] ?? true;
        const clipping = this.sliceMode === "cutaway" ? Array.from(planes).filter(([other]) => other !== axis).map(([, plane]) => plane) : [];
        for (const object of entry.group.children as Array<THREE.Mesh | THREE.LineSegments>) {
          if (!object.userData.regionIds) continue;
          const material = object.material as THREE.MeshBasicMaterial | THREE.LineBasicMaterial;
          material.clippingPlanes = clipping;
        }
      }
    }
    this.updateSurfaceVisibility();
    this.highlightedId = -1;
    this.highlight(this.selectedId);
  }

  private selectRegion(regionId: number): void {
    if (this.head.active) return;
    if (regionId === this.selectedId) {
      this.onPick(null);
      return;
    }
    const name = this.r.regionName.get(regionId) ?? "Unknown";
    const hemi = this.r.regionHemi.get(regionId) ?? "lh";
    const rgba = this.regionRgba(regionId, hemi);
    const vc = this.r.regionVertexCount.get(regionId) ?? 0;
    this.onPick({
      regionId,
      name,
      hemisphere: hemi,
      rgba,
      vertexCount: vc,
    });
  }

  private regionRgba(regionId: number, hemi: string): [number, number, number, number] {
    const cm = this.r.regionColor.get(hemi);
    const c = cm?.get(regionId);
    if (c) return [c.r, c.g, c.b, 1];
    return [0.6, 0.6, 0.6, 1];
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.frameId = requestAnimationFrame(this.animate);
    if (this.sliceDirty) {
      this.sliceDirty = false;
      this.updateSlices();
    }
    if (this.pointerDirty) {
      this.pointerDirty = false;
      this.highlight(this.pointer ? this.pickRegion(this.pointer) : 0);
    }
    this.headLighting.update(this.r.camera);
    this.r.renderer.render(this.r.scene, this.r.camera);
  };

  /** Three's raycaster ignores shader clipping; filter against the same planes. */
  private pickRegion(pointer: THREE.Vector2): number {
    if (this.head.active) return 0;
    this.r.scene.updateMatrixWorld(true);
    this.r.raycaster.setFromCamera(pointer, this.r.camera);
    const objects: THREE.Object3D[] = [...this.cachedMeshes];
    for (const { group } of this.sliceObjects.values()) {
      if (group.visible) objects.push(...group.children.filter(child => child.userData.regionIds));
    }
    const hits = this.r.raycaster.intersectObjects(objects, false);
    for (const hit of hits) {
      const object = hit.object as THREE.Mesh | THREE.LineSegments;
      const material = object.material as THREE.Material;
      if (material.clippingPlanes?.some(plane => plane.distanceToPoint(hit.point) < -1e-5)) continue;
      const ids = object.userData.regionIds as Int32Array | undefined
        ?? this.r.vertexRegion.get(object.userData.hemi);
      const index = hit.face?.a ?? hit.index;
      if (ids && index !== undefined && ids[index] > 0
        && (this.visibleRegions === null || this.visibleRegions.has(ids[index]))) return ids[index];
    }
    return 0;
  }

  /** Build the anatomical meshes with discrete parcellation boundaries. */
  setSurface(
    data: { hemispheres: Record<string, HemisphereSurface>; scalar?: ScalarMapInfo },
    regions: RegionInfo[],
    surface: "pial" | "inflated" | "sphere" | "midthickness",
  ): void {
    this.scalar = data.scalar ?? null;
    this.paletteRegions=regions;
    this.regionStyles=regionPaletteStyles(regions,this.scalar ? originalRegionPalette : this.regionPalette);
    this.clearSlices();
    this.innerSurfaces.clear();
    // Clear previous meshes
    for (const m of this.r.hemiMeshes.values()) {
      this.r.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.r.hemiMeshes.clear();
    this.r.vertexRegion.clear();
    this.r.regionColor.clear();
    this.r.regionName = new Map();
    this.r.regionHemi = new Map();
    this.r.regionVertexCount = new Map();

    for (const r of regions) {
      this.r.regionName.set(r.region_id, r.name);
      this.r.regionHemi.set(r.region_id, r.hemisphere);
      this.r.regionVertexCount.set(r.region_id, r.vertex_count);
      let cm = this.r.regionColor.get(r.hemisphere);
      if (!cm) {
        cm = new Map();
        this.r.regionColor.set(r.hemisphere, cm);
      }
      cm.set(
        r.region_id,
        new THREE.Color(r.rgba[0], r.rgba[1], r.rgba[2]),
      );
    }

    // Compute per-hemisphere x-bounds to position them side-by-side.
    // FreeSurfer's inflated/sphere surfaces center BOTH hemispheres at the
    // origin (unlike pial which is anatomically positioned), so we must shift
    // the right hemisphere to +x to separate them.
    const xBounds: Record<string, { min: number; max: number }> = {};
    for (const [hemi, hs] of Object.entries(data.hemispheres)) {
      let minX = Infinity, maxX = -Infinity;
      for (let i = 0; i < hs.vertices.length; i++) {
        const x = hs.vertices[i][0];
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
      xBounds[hemi] = { min: minX, max: maxX };
    }
    // Shift rh so its left edge sits just right of lh's right edge + a gap.
    const gap = 8;
    let rhOffsetX = 0;
    if (xBounds.lh && xBounds.rh) {
      // Only shift if the hemispheres overlap (inflated/sphere case).
      // For pial they're already separated, so keep natural positions.
      const overlap = surface !== "pial" && xBounds.rh.min < xBounds.lh.max + gap;
      if (overlap) {
        rhOffsetX = xBounds.lh.max + gap - xBounds.rh.min;
      }
    }

    for (const [hemi, hs] of Object.entries(data.hemispheres)) {
      const { geometry: geo, regionIds: vr } = createRegionSurfaceGeometry(hs);
      if (hs.white_vertices) this.innerSurfaces.set(hemi, { ...hs, vertices: hs.white_vertices });
      const colors = (geo.getAttribute("color") as THREE.BufferAttribute).array as Float32Array;

      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.85,
        metalness: 0.0,
        flatShading: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      attachRegionVisibility(geo, mat, vr);
      attachRegionPrint(geo,mat);
      updateRegionVisibility(geo, vr, this.visibleRegions);
      mesh.userData.hemi = hemi;
      mesh.visible = !this.head.active && (this.hemisphereVisible[hemi as "lh" | "rh"] ?? true);
      mesh.userData.baseColors = colors.slice();
      mesh.userData.originalColors = colors.slice();
      if (hs.continuous_colors) mesh.userData.scalarValues = hs.scalar_values;
      // Position the right hemisphere to the right (shift only if overlapping).
      if (hemi === "rh") mesh.position.x = rhOffsetX;
      this.r.scene.add(mesh);
      this.r.hemiMeshes.set(hemi, mesh);

      this.r.vertexRegion.set(hemi, vr);
    }
    this.cachedMeshes = Array.from(this.r.hemiMeshes.values()).filter((m) => m.visible);
    this.sliceBounds.makeEmpty();
    for (const mesh of this.r.hemiMeshes.values()) this.sliceBounds.expandByObject(mesh);
    this.sliceDirty = true;
    this.setRegionPalette(this.regionPalette);
    this.setMyelinPalette(this.myelinPalette);
    if (!this.head.active) this.fitCameraToMeshes();
    const highlight = this.highlightedId;
    this.highlightedId = -1;
    this.highlight(highlight);
  }

  setMyelinPalette(id: MyelinPaletteId): void {
    this.myelinPalette = id;
    if (!this.scalar) return;
    for (const mesh of this.r.hemiMeshes.values()) {
      const values = mesh.userData.scalarValues as (number | null)[] | undefined;
      if (!values) continue;
      mesh.userData.baseColors = scalarColorBuffer(values, this.scalar.range,
        paletteStops(id, this.scalar.stops), true);
    }
    // Reapply the current highlight against the newly colored native vertices.
    const highlighted = this.highlightedId;
    this.highlightedId = -1;
    this.highlight(highlighted);
  }

  setRegionPalette(state:RegionPaletteState): void {
    const recolor=this.regionPalette.id!==state.id||this.regionPalette.gradient!==state.gradient||rasterMixEnabled(this.regionPalette)!==rasterMixEnabled(state);
    this.regionPalette={...state};
    if (this.scalar) return;
    this.regionStyles=regionPaletteStyles(this.paletteRegions,state);
    for(const mesh of this.r.hemiMeshes.values()) {
      const u=(mesh.material as THREE.Material).userData.regionPrint;
      const settings=regionRasterSettings(state);
      u.uPrintCellSize.value=settings.size*.45;
      u.uPrintDensity.value=settings.density;
      u.uPrintDotScale.value=settings.dotScale;
    }
    if(!recolor && this.r.hemiMeshes.size && this.r.hemiMeshes.values().next().value?.userData.paletteApplied) return;
    for (const [hemi,mesh] of this.r.hemiMeshes) {
      const ids=this.r.vertexRegion.get(hemi)!;
      const positions=mesh.geometry.getAttribute("position");
      const bounds=new Map<number,{minX:number;maxX:number;minY:number;maxY:number}>();
      for (let i=0;i<ids.length;i++) {
        const x=positions.getX(i), y=positions.getZ(i);
        const b=bounds.get(ids[i]) ?? {minX:x,maxX:x,minY:y,maxY:y};
        b.minX=Math.min(b.minX,x); b.maxX=Math.max(b.maxX,x);
        b.minY=Math.min(b.minY,y); b.maxY=Math.max(b.maxY,y);
        bounds.set(ids[i],b);
      }
      const original=mesh.userData.originalColors as Float32Array;
      const colors=original.slice();
      if (state.id!=="original" || state.gradient) {
        for (let i=0;i<ids.length;i++) {
          const style=this.regionStyles.get(ids[i]);
          if (!style) continue;
          const t=regionGradientPosition(positions.getX(i),positions.getZ(i),bounds.get(ids[i])!);
          const rgb=regionStyleColor(style,t);
          colors.set(rgb.map(srgbChannelToLinear),i*3);
        }
      }
      mesh.userData.baseColors=colors;
      updateRegionPrint(mesh.geometry,ids,this.regionStyles);
      mesh.userData.paletteApplied=true;
    }
    this.clearSlices();
    this.sliceDirty=true;
    const highlighted=this.highlightedId;
    this.highlightedId=-1;
    this.highlight(highlighted);
  }

  /** Auto-center and fit the camera to the loaded brain meshes. */
  private fitCameraToMeshes(): void {
    const meshes = this.head.active ? this.head.group.children as THREE.Mesh[]
      : Array.from(this.r.hemiMeshes).filter(([hemi]) => this.hemisphereVisible[hemi as "lh" | "rh"] ?? true).map(([, mesh]) => mesh);
    if (meshes.length === 0) return;
    this.setZoom(1);
    const box = new THREE.Box3();
    for (const m of meshes) {
      m.geometry.computeBoundingBox();
      m.updateWorldMatrix(true,false);
      box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld));
    }
    const center = new THREE.Vector3();
    box.getCenter(center);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z);
    // Fit: distance so the largest dimension fills ~70% of the view at 45° FOV.
    const fitDist = (maxDim / 2) / Math.tan((45 * Math.PI / 180) / 2) / 0.7;
    this.orbit.target.copy(center);
    this.orbit.distance = Math.max(60, Math.min(600, fitDist));
    this.updateCameraFromOrbit();
  }

  /** Auto-center and fit camera onto a specific region. */
  focusOnRegion(regionId: number): void {
    if (this.head.active) {this.fitCameraToMeshes();return;}
    if (regionId <= 0) {
      this.fitCameraToMeshes();
      return;
    }
    let sumX = 0, sumY = 0, sumZ = 0, count = 0;
    for (const [hemi, vr] of this.r.vertexRegion) {
      const mesh = this.r.hemiMeshes.get(hemi);
      if (!mesh || this.hemisphereVisible[hemi as "lh" | "rh"] === false) continue;
      const pos = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      const offsetX = mesh.position.x;
      for (let i = 0; i < vr.length; i++) {
        if (vr[i] === regionId) {
          sumX += pos.getX(i) + offsetX;
          sumY += pos.getY(i);
          sumZ += pos.getZ(i);
          count++;
        }
      }
    }
    if (count > 0) {
      this.setZoom(1);
      this.orbit.target.set(sumX / count, sumY / count, sumZ / count);
      this.orbit.distance = 110;
      this.updateCameraFromOrbit();
    }
  }

  private updateCameraFromOrbit(): void {
    const { target, azimuth, elevation, distance } = this.orbit;
    const x = distance * Math.cos(elevation) * Math.sin(azimuth);
    const y = distance * Math.sin(elevation);
    const z = distance * Math.cos(elevation) * Math.cos(azimuth);
    this.r.camera.position.set(target.x + x, target.y + y, target.z + z);
    this.r.camera.lookAt(target);
  }

  /** Highlight a region across all meshes by boosting its vertices' color. */
  highlight(regionId: number): void {
    const next = regionId === 0 ? this.selectedId : regionId;
    if (next === this.highlightedId) return;
    this.highlightedId = next;
    for (const [hemi, mesh] of this.r.hemiMeshes) {
      const base = mesh.userData.baseColors as Float32Array;
      const vr = this.r.vertexRegion.get(hemi);
      if (!vr) continue;
      const colorAttr = mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
      const arr = colorAttr.array as Float32Array;
      for (let i = 0; i < vr.length; i++) {
        const rid = vr[i];
        const isSel = rid === this.highlightedId && this.highlightedId !== 0;
        // For selected region: brighten; for others: keep base but slightly dim.
        const dim = this.highlightedId === 0 || isSel ? 1.0 : 0.85;
        const boost = isSel ? 0.45 : 0.0;
        arr[i * 3] = Math.min(1, base[i * 3] * dim + boost);
        arr[i * 3 + 1] = Math.min(1, base[i * 3 + 1] * dim + boost);
        arr[i * 3 + 2] = Math.min(1, base[i * 3 + 2] * dim + boost);
      }
      colorAttr.needsUpdate = true;
    }
    for (const { group } of this.sliceObjects.values()) {
      for (const object of group.children as Array<THREE.Mesh | THREE.LineSegments>) {
        const ids = object.userData.regionIds as Int32Array | undefined;
        if (!ids) continue;
        const base = object.userData.baseColors as Float32Array;
        const attr = object.geometry.getAttribute("color") as THREE.BufferAttribute;
        const colors = attr.array as Float32Array;
        for (let i = 0; i < ids.length; i++) {
          const selected = ids[i] === next && next > 0;
          const dim = next === 0 || selected ? 1 : 0.6;
          for (let c = 0; c < 3; c++) colors[i * 3 + c] = Math.min(1, (this.sliceRegions ? base[i * 3 + c] : 0.4) * dim + (selected ? 0.4 : 0));
        }
        attr.needsUpdate = true;
      }
    }
  }

  setHighlightFromExternal(regionId: number): void {
    this.selectedId = regionId;
    this.highlight(regionId);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    this.clearSlices();
    for (const d of this.r.disposers) d();
    this.headLighting.dispose();
    this.head.dispose();
    for (const m of this.r.hemiMeshes.values()) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.r.renderer.dispose();
    if (this.r.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.r.renderer.domElement);
    }
  }
}
