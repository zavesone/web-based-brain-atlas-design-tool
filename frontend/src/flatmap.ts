import * as THREE from "three";
import type { FlatMapResponse, RegionInfo, Selection } from "./types";

/**
 * GPU-accelerated 2D flat-map renderer using Three.js WebGL.
 *
 * All region triangles are uploaded to the GPU once (BufferGeometry with
 * per-vertex region-id + color attributes). Highlighting is done in the
 * shader via a uniform (zero CPU work per hover). Zoom/pan is an orthographic
 * camera change (no triangle recompute). Picking uses an off-screen
 * color-id render target read back on click/hover.
 *
 * A thin 2D canvas overlay draws the graticule + hemisphere labels on top.
 */

export class FlatMapView {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  private pickScene: THREE.Scene;
  private overlayCanvas: HTMLCanvasElement;
  private overlayCtx: CanvasRenderingContext2D;
  private onPick: (sel: Selection | null) => void;
  private onHover: (name: string | null) => void;
  private disposers: Array<() => void> = [];

  private data: FlatMapResponse | null = null;
  private regionById: Map<number, RegionInfo> = new Map();
  private boundaryEdges: Map<string, Array<[number, number, number]>> = new Map();
  private smoothedUv: Map<string, Map<number, [number, number]>> = new Map();
  private regionCentroids: Map<number, [number, number]> = new Map();

  private mesh: THREE.Mesh | null = null;
  private pickMesh: THREE.Mesh | null = null;
  private fillMaterial: THREE.ShaderMaterial | null = null;
  private pickMaterial: THREE.ShaderMaterial | null = null;
  private outlineMaterial: THREE.LineSegments | null = null;

  private highlightedId = 0;
  private selectedId = 0;

  // View state
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private bounds: { minX: number; maxX: number; minY: number; maxY: number } = { minX: -1, maxX: 1, minY: -1, maxY: 1 };

  // Display toggles
  private showFills = true;
  private showGrid = true;
  private showTriEdges = true;
  private showLabels = false;
  private focusMode = false;
  private smoothLevel = 12;
  private outlineColor: string | null = null;
  private outlineWidth = 1.2;

  // Picking
  private pickRT: THREE.WebGLRenderTarget;
  private pickBuffer: Uint8Array;

  // Hover throttling
  private hoverPickPending: number | null = null;
  private pendingHoverX = 0;
  private pendingHoverY = 0;
  private dragging = false;
  private dragMoved = false;
  private lastX = 0;
  private lastY = 0;

  constructor(
    container: HTMLElement,
    onPick: (sel: Selection | null) => void,
    onHover: (name: string | null) => void,
  ) {
    this.container = container;
    this.onPick = onPick;
    this.onHover = onHover;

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
    this.pickScene = new THREE.Scene();

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -10, 10);
    this.camera.position.z = 1;

    // Pick render target (1x1, read on demand)
    this.pickRT = new THREE.WebGLRenderTarget(1, 1);
    this.pickBuffer = new Uint8Array(4);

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

    this.bindEvents();
    this.bindResize();
  }

  // ---------------------------------------------------------------- public API

  setData(data: FlatMapResponse): void {
    this.data = data;
    this.regionById = new Map();
    for (const r of data.regions) this.regionById.set(r.region_id, r);
    this.computeBounds();
    this.computeBoundaryEdges();
    this.computeSmoothedBoundaryUv();
    this.computeRegionCentroids();
    this.buildMeshes();
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.updateCamera();
    this.render();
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
    this.render();
  }

  setShowFills(v: boolean): void { this.showFills = v; this.updateVisibility(); this.render(); }
  setShowGrid(v: boolean): void { this.showGrid = v; this.render(); }
  setShowTriEdges(v: boolean): void { this.showTriEdges = v; this.updateVisibility(); }
  setShowLabels(v: boolean): void { this.showLabels = v; this.render(); }
  setFocusMode(v: boolean): void { this.focusMode = v; this.updateFocusUniform(); this.render(); }
  setSmoothLevel(v: number): void {
    this.smoothLevel = Math.max(0, Math.min(20, Math.round(v)));
    this.computeSmoothedBoundaryUv();
    this.buildOutlineLines();
    this.render();
  }
  setOutlineColor(color: string | null): void { this.outlineColor = color; this.buildOutlineLines(); this.render(); }
  setOutlineWidth(w: number): void { this.outlineWidth = Math.max(0.2, Math.min(6, w)); this.buildOutlineLines(); this.render(); }

  setZoom(z: number): void {
    const newZoom = Math.max(0.25, Math.min(8, z));
    if (newZoom === this.zoom) return;
    this.zoom = newZoom;
    this.updateCamera();
    this.render();
  }
  zoomIn(): void { this.setZoom(this.zoom * 1.3); }
  zoomOut(): void { this.setZoom(this.zoom / 1.3); }
  resetView(): void {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.updateCamera();
    this.render();
  }

  // ---------------------------------------------------------------- geometry

  private computeBounds(): void {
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
    const result = new Map<string, Array<[number, number, number]>>();
    for (const [hemi, hf] of Object.entries(this.data.hemispheres)) {
      const faces = hf.faces;
      const faceRegion = hf.face_region_ids;
      const firstFace = new Map<string, number>();
      const boundary = new Array<[number, number, number]>();
      const addEdge = (a: number, b: number, fi: number): void => {
        const lo = a < b ? a : b;
        const hi = a < b ? b : a;
        const key = `${lo},${hi}`;
        const rid = faceRegion[fi];
        const existing = firstFace.get(key);
        if (existing === undefined) {
          firstFace.set(key, rid);
          return;
        }
        if (existing !== rid) {
          boundary.push([lo, hi, rid > 0 ? rid : existing]);
        }
        firstFace.delete(key);
      };
      for (let f = 0; f < faces.length; f++) {
        const [ia, ib, ic] = faces[f];
        addEdge(ia, ib, f);
        addEdge(ib, ic, f);
        addEdge(ic, ia, f);
      }
      for (const [key, rid] of firstFace) {
        const [lo, hi] = key.split(",").map((n) => parseInt(n, 10));
        boundary.push([lo, hi, rid]);
      }
      result.set(hemi, boundary);
    }
    this.boundaryEdges = result;
  }

  private computeSmoothedBoundaryUv(): void {
    if (!this.data) return;
    const result = new Map<string, Map<number, [number, number]>>();
    for (const [hemi, edges] of this.boundaryEdges) {
      const hf = this.data.hemispheres[hemi];
      if (!hf) continue;
      const uv = hf.uv;
      const adj = new Map<number, Set<number>>();
      for (const [a, b] of edges) {
        let s = adj.get(a);
        if (!s) { s = new Set<number>(); adj.set(a, s); }
        s.add(b);
        s = adj.get(b);
        if (!s) { s = new Set<number>(); adj.set(b, s); }
        s.add(a);
      }
      const pos = new Map<number, [number, number]>();
      for (const v of adj.keys()) pos.set(v, [uv[v][0], uv[v][1]]);
      const iters = this.smoothLevel;
      const lambda = 0.6;
      for (let it = 0; it < iters; it++) {
        const next = new Map<number, [number, number]>();
        for (const [v, neighbors] of adj) {
          const [px, py] = pos.get(v)!;
          let sx = 0, sy = 0, cnt = 0;
          for (const n of neighbors) {
            const [nx, ny] = pos.get(n)!;
            sx += nx; sy += ny; cnt++;
          }
          if (cnt > 0) {
            next.set(v, [px + lambda * (sx / cnt - px), py + lambda * (sy / cnt - py)]);
          } else {
            next.set(v, [px, py]);
          }
        }
        for (const [v, p] of next) pos.set(v, p);
      }
      result.set(hemi, pos);
    }
    this.smoothedUv = result;
  }

  /** Compute the UV centroid of each region (average of its face vertex UVs). */
  private computeRegionCentroids(): void {
    const result = new Map<number, [number, number]>();
    if (!this.data) { this.regionCentroids = result; return; }
    for (const hf of Object.values(this.data.hemispheres)) {
      const uv = hf.uv;
      const faces = hf.faces;
      const faceRegion = hf.face_region_ids;
      const sums = new Map<number, [number, number, number]>(); // rid -> [sumU, sumV, count]
      for (let f = 0; f < faces.length; f++) {
        const rid = faceRegion[f];
        if (rid === 0) continue;
        const [a, b, c] = faces[f];
        let s = sums.get(rid);
        if (!s) { s = [0, 0, 0]; sums.set(rid, s); }
        s[0] += uv[a][0] + uv[b][0] + uv[c][0];
        s[1] += uv[a][1] + uv[b][1] + uv[c][1];
        s[2] += 3;
      }
      for (const [rid, [su, sv, cnt]] of sums) {
        result.set(rid, [su / cnt, sv / cnt]);
      }
    }
    this.regionCentroids = result;
  }

  // ---------------------------------------------------------------- meshes

  private buildMeshes(): void {
    if (!this.data) return;

    // Dispose old
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); }
    if (this.pickMesh) { this.pickScene.remove(this.pickMesh); this.pickMesh.geometry.dispose(); }
    if (this.outlineMaterial) { this.scene.remove(this.outlineMaterial); this.outlineMaterial.geometry.dispose(); }
    this.fillMaterial?.dispose();
    this.pickMaterial?.dispose();

    // Gather all triangles from all hemispheres into one big buffer.
    let totalFaces = 0;
    for (const hf of Object.values(this.data.hemispheres)) totalFaces += hf.faces.length;

    const positions = new Float32Array(totalFaces * 3 * 2); // 2D: x,y per vertex, 3 verts per face
    const colors = new Float32Array(totalFaces * 3 * 3);
    const regionIds = new Float32Array(totalFaces * 3);
    const pickColors = new Float32Array(totalFaces * 3 * 3); // local-id + hemi encoded as RGB
    let off = 0;
    let faceIdx = 0;
    for (const [hemi, hf] of Object.entries(this.data.hemispheres)) {
      const uv = hf.uv;
      const faces = hf.faces;
      const faceRegion = hf.face_region_ids;
      const faceLocal = hf.face_local_ids;
      const hemiCode = hemi === "rh" ? 2 : 1;
      for (let f = 0; f < faces.length; f++) {
        const [a, b, c] = faces[f];
        const rid = faceRegion[f];
        const localId = faceLocal[f];
        const r = rid > 0 ? this.regionById.get(rid) : null;
        const cr = r ? r.rgba[0] : 0.23;
        const cg = r ? r.rgba[1] : 0.25;
        const cb = r ? r.rgba[2] : 0.27;
        for (let vi = 0; vi < 3; vi++) {
          const viIdx = [a, b, c][vi];
          positions[off * 2] = uv[viIdx][0];
          positions[off * 2 + 1] = uv[viIdx][1];
          colors[off * 3] = cr;
          colors[off * 3 + 1] = cg;
          colors[off * 3 + 2] = cb;
          regionIds[off] = rid;
          // pick color: localId in R, hemiCode in G
          pickColors[off * 3] = localId / 255;
          pickColors[off * 3 + 1] = hemiCode / 255;
          pickColors[off * 3 + 2] = 0;
          off++;
        }
        faceIdx++;
      }
    }

    // Fill mesh (triangles)
    const fillGeo = new THREE.BufferGeometry();
    fillGeo.setAttribute("position", new THREE.BufferAttribute(positions, 2));
    fillGeo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    fillGeo.setAttribute("aRegionId", new THREE.BufferAttribute(regionIds, 1));

    this.fillMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uHighlightedId: { value: this.highlightedId },
        uSelectedId: { value: this.selectedId },
        uFocusMode: { value: this.focusMode ? 1 : 0 },
        uShowTriEdges: { value: this.showTriEdges ? 1 : 0 },
      },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aRegionId;
        varying vec3 vColor;
        varying float vRegionId;
        void main() {
          vColor = aColor;
          vRegionId = aRegionId;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uHighlightedId;
        uniform float uSelectedId;
        uniform float uFocusMode;
        uniform float uShowTriEdges;
        varying vec3 vColor;
        varying float vRegionId;
        void main() {
          float id = vRegionId;
          // Focus: hide non-selected regions
          float visible = 1.0;
          if (uFocusMode > 0.5 && uSelectedId > 0.5) {
            visible = (abs(id - uSelectedId) < 0.5) ? 1.0 : 0.0;
          }
          if (visible < 0.5) discard;
          // Highlight brighten
          float isHi = (abs(id - uHighlightedId) < 0.5 && uHighlightedId > 0.5) ? 1.0 : 0.0;
          vec3 col = vColor;
          col += isHi * 0.25;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(fillGeo, this.fillMaterial);
    this.scene.add(this.mesh);

    // Pick mesh (uses same geometry but pick-color attribute)
    const pickGeo = new THREE.BufferGeometry();
    pickGeo.setAttribute("position", new THREE.BufferAttribute(positions, 2));
    pickGeo.setAttribute("aPickColor", new THREE.BufferAttribute(pickColors, 3));
    this.pickMaterial = new THREE.ShaderMaterial({
      vertexShader: `
        attribute vec3 aPickColor;
        varying vec3 vPickColor;
        void main() {
          vPickColor = aPickColor;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vPickColor;
        void main() {
          gl_FragColor = vec4(vPickColor, 1.0);
        }
      `,
      side: THREE.DoubleSide,
    });
    this.pickMesh = new THREE.Mesh(pickGeo, this.pickMaterial);
    this.pickScene.add(this.pickMesh);

    // Outlines (LineSegments)
    this.buildOutlineLines();

    this.updateVisibility();
  }

  private buildOutlineLines(): void {
    if (!this.data) return;
    if (this.outlineMaterial) {
      this.scene.remove(this.outlineMaterial);
      this.outlineMaterial.geometry.dispose();
      (this.outlineMaterial.material as THREE.Material).dispose();
    }
    // Collect all boundary edge endpoints across hemispheres.
    const pts: number[] = [];
    const cols: number[] = [];
    for (const [hemi, edges] of this.boundaryEdges) {
      const hf = this.data.hemispheres[hemi];
      if (!hf) continue;
      const uv = hf.uv;
      const useSmooth = this.smoothLevel > 0;
      const smoothed = useSmooth ? this.smoothedUv.get(hemi) : null;
      for (const [a, b, rid] of edges) {
        const pa = (useSmooth && smoothed?.get(a)) ?? null;
        const pb = (useSmooth && smoothed?.get(b)) ?? null;
        const ax = pa ? pa[0] : uv[a][0];
        const ay = pa ? pa[1] : uv[a][1];
        const bx = pb ? pb[0] : uv[b][0];
        const by = pb ? pb[1] : uv[b][1];
        pts.push(ax, ay, bx, by);
        if (this.outlineColor) {
          const c = new THREE.Color(this.outlineColor);
          cols.push(c.r, c.g, c.b, c.r, c.g, c.b);
        } else {
          const r = rid > 0 ? this.regionById.get(rid) : null;
          const cr = r ? r.rgba[0] : 0.23;
          const cg = r ? r.rgba[1] : 0.25;
          const cb = r ? r.rgba[2] : 0.27;
          cols.push(cr, cg, cb, cr, cg, cb);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pts), 2));
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(cols), 3));
    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      linewidth: this.outlineWidth, // NOTE: WebGL linewidth is always 1px on most platforms
    });
    this.outlineMaterial = new THREE.LineSegments(geo, mat);
    this.scene.add(this.outlineMaterial);
  }

  // ---------------------------------------------------------------- camera

  private updateCamera(): void {
    const cw = this.container.clientWidth;
    const ch = this.container.clientHeight;
    if (cw === 0 || ch === 0) return;
    const dpr = window.devicePixelRatio || 1;
    const W = cw * dpr;
    const H = ch * dpr;
    this.renderer.setSize(W, H, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.overlayCanvas.width = W;
    this.overlayCanvas.height = H;

    const b = this.bounds;
    const dataW = b.maxX - b.minX || 1;
    const dataH = b.maxY - b.minY || 1;
    // Fit data into view with zoom
    const scale = Math.min(W / dataW, H / dataH) * this.zoom * 0.9;
    const halfW = (W / scale) / 2;
    const halfH = (H / scale) / 2;
    const cx = (b.minX + b.maxX) / 2 + this.panX / scale;
    const cy = (b.minY + b.maxY) / 2 - this.panY / scale;
    this.camera.left = cx - halfW;
    this.camera.right = cx + halfW;
    this.camera.top = cy + halfH;
    this.camera.bottom = cy - halfH;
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
      this.fillMaterial.uniforms.uFocusMode.value = this.focusMode ? 1 : 0;
    }
  }

  private updateVisibility(): void {
    if (this.mesh) this.mesh.visible = this.showFills;
    if (this.outlineMaterial) this.outlineMaterial.visible = !this.showFills;
    if (this.fillMaterial) {
      this.fillMaterial.uniforms.uShowTriEdges.value = this.showTriEdges ? 1 : 0;
    }
    this.render();
  }

  // ---------------------------------------------------------------- render

  private render(): void {
    this.updateCamera();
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
    const b = this.bounds;
    const dataW = b.maxX - b.minX || 1;
    const dataH = b.maxY - b.minY || 1;
    const scale = Math.min(W / dataW, H / dataH) * this.zoom * 0.9;
    const cx = (b.minX + b.maxX) / 2 + this.panX / scale;
    const cy = (b.minY + b.maxY) / 2 - this.panY / scale;
    const toPx = (u: number, v: number): [number, number] => [
      (u - cx) * scale + W / 2,
      -(v - cy) * scale + H / 2,
    ];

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

    // Hemisphere labels
    ctx.fillStyle = "#8aa0b4";
    ctx.font = `${12 * dpr}px sans-serif`;
    ctx.textAlign = "center";
    const labelY = H - 10 * dpr;
    if (this.showGrid) {
      if (this.data.hemispheres.lh) {
        const bL = this.boundsOf("lh");
        const [lx, _] = toPx((bL.minX + bL.maxX) / 2, bL.minY);
        ctx.fillText("Left hemisphere", lx, labelY);
      }
      if (this.data.hemispheres.rh) {
        const bR = this.boundsOf("rh");
        const [rx, _2] = toPx((bR.minX + bR.maxX) / 2, bR.minY);
        ctx.fillText("Right hemisphere", rx, labelY);
      }
    }

    // Region name labels at centroids
    if (this.showLabels) {
      ctx.font = `${10 * dpr}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const r of this.data.regions) {
        const c = this.regionCentroids.get(r.region_id);
        if (!c) continue;
        const [px, py] = toPx(c[0], c[1]);
        if (px < -20 || py < -20 || px > W + 20 || py > H + 20) continue;
        // Skip tiny regions when zoomed out to avoid clutter.
        const name = r.name.length > 14 ? r.name.slice(0, 12) + "…" : r.name;
        // Outline for readability.
        ctx.strokeStyle = "rgba(0,0,0,0.7)";
        ctx.lineWidth = 2.5 * dpr;
        ctx.strokeText(name, px, py);
        ctx.fillStyle = "#e6edf3";
        ctx.fillText(name, px, py);
      }
    }
  }

  private boundsOf(hemi: string): { minX: number; maxX: number; minY: number; maxY: number } {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const h = this.data!.hemispheres[hemi];
    for (const [u, v] of h.uv) {
      if (u < minX) minX = u;
      if (u > maxX) maxX = u;
      if (v < minY) minY = v;
      if (v > maxY) maxY = v;
    }
    return { minX, maxX, minY, maxY };
  }

  // ---------------------------------------------------------------- picking

  private pickAt(canvasX: number, canvasY: number): number {
    if (!this.data || !this.pickMesh) return 0;
    const dpr = window.devicePixelRatio || 1;
    const px = Math.floor(canvasX * dpr);
    const py = Math.floor(canvasY * dpr);
    if (px < 0 || py < 0) return 0;

    // Render 1x1 pixel at the cursor into the pick RT
    this.pickRT.setSize(1, 1);
    // Set scissor to the single pixel
    const oldRT = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.pickRT);
    this.renderer.setScissor(px, this.renderer.domElement.height - py, 1, 1);
    this.renderer.setScissorTest(true);
    // Adjust pick camera viewport
    this.camera.viewport?.set(px, this.renderer.domElement.height - py, 1, 1);
    this.renderer.render(this.pickScene, this.camera);
    this.renderer.setScissorTest(false);
    this.renderer.setRenderTarget(oldRT);

    this.renderer.readRenderTargetPixels(this.pickRT, 0, 0, 1, 1, this.pickBuffer);
    const localId = this.pickBuffer[0];
    const hemiCode = this.pickBuffer[1];
    if (localId === 0) return 0;
    const hemi = hemiCode === 2 ? "rh" : "lh";
    for (const r of this.data.regions) {
      if (r.hemisphere === hemi && r.local_id + 1 === localId) return r.region_id;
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
        } else {
          this.onHover(null);
          this.highlight(0);
        }
      });
    };

    const onDown = (e: PointerEvent) => {
      this.dragging = true;
      this.dragMoved = false;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      dom.style.cursor = "grabbing";
      dom.setPointerCapture(e.pointerId);
    };

    const onUp = (e: PointerEvent) => {
      const wasDragging = this.dragging;
      const wasMoved = this.dragMoved;
      this.dragging = false;
      this.dragMoved = false;
      dom.style.cursor = "grab";
      try { dom.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      if (wasDragging && !wasMoved) {
        const [x, y] = toCanvasCoords(e);
        const id = this.pickAt(x, y);
        if (id > 0) {
          const r = this.regionById.get(id);
          if (r) {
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

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.0015);
      this.setZoom(this.zoom * factor);
    };

    dom.addEventListener("pointerdown", onDown);
    dom.addEventListener("pointerup", onUp);
    dom.addEventListener("pointermove", onMove);
    dom.addEventListener("pointerleave", onLeave);
    dom.addEventListener("wheel", onWheel, { passive: false });
    this.disposers.push(() => {
      dom.removeEventListener("pointerdown", onDown);
      dom.removeEventListener("pointerup", onUp);
      dom.removeEventListener("pointermove", onMove);
      dom.removeEventListener("pointerleave", onLeave);
      dom.removeEventListener("wheel", onWheel);
    });
  }

  private bindResize(): void {
    const onResize = () => this.render();
    window.addEventListener("resize", onResize);
    this.disposers.push(() => window.removeEventListener("resize", onResize));
  }

  dispose(): void {
    for (const d of this.disposers) d();
    if (this.hoverPickPending !== null) cancelAnimationFrame(this.hoverPickPending);
    this.fillMaterial?.dispose();
    this.pickMaterial?.dispose();
    this.pickRT.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
    if (this.overlayCanvas.parentElement === this.container) {
      this.container.removeChild(this.overlayCanvas);
    }
  }
}