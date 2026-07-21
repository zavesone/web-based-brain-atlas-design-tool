import * as THREE from "three";
import type { HemisphereSurface, RegionInfo, Selection } from "./types";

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
  regionHemi: Map<number, "lh" | "rh">;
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

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(w, h);
    container.appendChild(renderer.domElement);

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x222233, 0.9);
    scene.add(hemiLight);
    const dir = new THREE.DirectionalLight(0xffffff, 0.7);
    dir.position.set(100, 80, 120);
    scene.add(dir);
    const dir2 = new THREE.DirectionalLight(0xffffff, 0.4);
    dir2.position.set(-100, -60, -80);
    scene.add(dir2);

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
      const factor = Math.exp(e.deltaY * 0.001);
      this.orbit.distance = Math.max(
        60,
        Math.min(600, this.orbit.distance * factor),
      );
      updateCamera();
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
      this.r.raycaster.setFromCamera(ndc, this.r.camera);
      const hits = this.r.raycaster.intersectObjects(this.cachedMeshes, false);
      if (hits.length > 0) {
        const hit = hits[0];
        const mesh = hit.object as THREE.Mesh;
        const hemi = mesh.userData.hemi as string;
        const face = hit.face!;
        const a = face.a;
        const b = face.b;
        const c = face.c;
        const vr = this.r.vertexRegion.get(hemi);
        if (vr) {
          const ids = [vr[a], vr[b], vr[c]].filter((x) => x !== 0);
          if (ids.length > 0) {
            // majority vote
            const counts = new Map<number, number>();
            for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
            let best = ids[0];
            let bestC = 0;
            for (const [id, c2] of counts) {
              if (c2 > bestC) {
                best = id;
                bestC = c2;
              }
            }
            this.selectRegion(best);
          }
        }
      }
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
      const w = this.container.clientWidth || 800;
      const h = this.container.clientHeight || 600;
      this.r.camera.aspect = w / h;
      this.r.camera.updateProjectionMatrix();
      this.r.renderer.setSize(w, h);
    };
    window.addEventListener("resize", onResize);
    this.r.disposers.push(() => window.removeEventListener("resize", onResize));
  }

  private selectRegion(regionId: number): void {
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
    requestAnimationFrame(this.animate);
    // Only raycast when the pointer moved (not every frame) — major perf win.
    if (this.pointerDirty) {
      this.pointerDirty = false;
      if (this.pointer) {
        this.r.raycaster.setFromCamera(this.pointer, this.r.camera);
        const hits = this.r.raycaster.intersectObjects(this.cachedMeshes, false);
        if (hits.length > 0) {
          const hit = hits[0];
          const mesh = hit.object as THREE.Mesh;
          const hemi = mesh.userData.hemi as string;
          const face = hit.face!;
          const vr = this.r.vertexRegion.get(hemi);
          if (vr) {
            const ids = [vr[face.a], vr[face.b], vr[face.c]].filter((x) => x !== 0);
            if (ids.length > 0) {
              const counts = new Map<number, number>();
              for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
              let best = ids[0];
              let bestC = 0;
              for (const [id, c2] of counts) {
                if (c2 > bestC) {
                  best = id;
                  bestC = c2;
                }
              }
              this.highlight(best);
            }
          }
        } else {
          this.highlight(0);
        }
      } else {
        this.highlight(0);
      }
    }
    this.r.renderer.render(this.r.scene, this.r.camera);
  };

  /** Build/refresh the meshes from a low-res surface response. */
  setSurface(
    data: { hemispheres: Record<string, HemisphereSurface> },
    regions: RegionInfo[],
    surface: "pial" | "inflated" | "sphere",
  ): void {
    void surface;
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
      const overlap = xBounds.rh.min < xBounds.lh.max + gap;
      if (overlap) {
        rhOffsetX = xBounds.lh.max + gap - xBounds.rh.min;
      }
    }

    for (const [hemi, hs] of Object.entries(data.hemispheres)) {
      const n = hs.vertices.length;
      const positions = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        positions[i * 3] = hs.vertices[i][0];
        positions[i * 3 + 1] = hs.vertices[i][1];
        positions[i * 3 + 2] = hs.vertices[i][2];
      }
      const indices = new Uint32Array(hs.faces.length * 3);
      for (let i = 0; i < hs.faces.length; i++) {
        indices[i * 3] = hs.faces[i][0];
        indices[i * 3 + 1] = hs.faces[i][1];
        indices[i * 3 + 2] = hs.faces[i][2];
      }
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        colors[i * 3] = hs.colors[i][0];
        colors[i * 3 + 1] = hs.colors[i][1];
        colors[i * 3 + 2] = hs.colors[i][2];
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      geo.setIndex(new THREE.BufferAttribute(indices, 1));
      geo.computeVertexNormals();

      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.55,
        metalness: 0.0,
        flatShading: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.hemi = hemi;
      mesh.userData.baseColors = colors.slice();
      // Position the right hemisphere to the right (shift only if overlapping).
      if (hemi === "rh") mesh.position.x = rhOffsetX;
      this.r.scene.add(mesh);
      this.r.hemiMeshes.set(hemi, mesh);

      const vr = new Int32Array(n);
      for (let i = 0; i < n; i++) vr[i] = hs.vertex_region_ids[i] | 0;
      this.r.vertexRegion.set(hemi, vr);
    }
    this.cachedMeshes = Array.from(this.r.hemiMeshes.values());
    this.fitCameraToMeshes();
    this.highlight(this.highlightedId);
  }

  /** Auto-center and fit the camera to the loaded brain meshes. */
  private fitCameraToMeshes(): void {
    if (this.cachedMeshes.length === 0) return;
    const box = new THREE.Box3();
    for (const m of this.cachedMeshes) box.expandByObject(m);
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
        const dim = isSel ? 1.0 : 0.85;
        const boost = isSel ? 0.45 : 0.0;
        arr[i * 3] = Math.min(1, base[i * 3] * dim + boost);
        arr[i * 3 + 1] = Math.min(1, base[i * 3 + 1] * dim + boost);
        arr[i * 3 + 2] = Math.min(1, base[i * 3 + 2] * dim + boost);
      }
      colorAttr.needsUpdate = true;
    }
  }

  setHighlightFromExternal(regionId: number): void {
    this.selectedId = regionId;
    this.highlight(regionId);
  }

  dispose(): void {
    for (const d of this.r.disposers) d();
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