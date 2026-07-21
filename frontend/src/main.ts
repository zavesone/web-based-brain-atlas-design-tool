import "./style.css";
import { listParcellations, listProjections, getSurfaceLowRes, getFlatMap } from "./api";
import { useStore } from "./store";
import { Brain3DView } from "./view3d";
import { FlatMapView } from "./flatmap";
import type {
  FlatMapResponse,
  ParcellationMeta,
  ProjectionMeta,
  Selection,
} from "./types";

function el<T extends HTMLElement = HTMLDivElement>(tag: string, cls?: string): T {
  const e = document.createElement(tag) as T;
  if (cls) e.className = cls;
  return e;
}

function populateSelect(
  sel: HTMLSelectElement,
  items: { id: string; label: string }[],
): void {
  sel.innerHTML = "";
  for (const it of items) {
    const o = document.createElement("option");
    o.value = it.id;
    o.textContent = it.label;
    sel.appendChild(o);
  }
}

function makeToggle(label: string, initialChecked: boolean, onChange: (v: boolean) => void): HTMLLabelElement {
  const wrap = document.createElement("label") as HTMLLabelElement;
  wrap.className = "toggle";
  const cb = document.createElement("input");
  cb.type = "checkbox";
  cb.checked = initialChecked;
  cb.addEventListener("change", () => onChange(cb.checked));
  const txt = document.createElement("span");
  txt.textContent = label;
  wrap.appendChild(cb);
  wrap.appendChild(txt);
  return wrap;
}

async function main(): Promise<void> {
  const root = document.getElementById("app")!;

  const header = el("div", "header");
  const title = el("div", "title");
  title.textContent = "Brain Atlas Unwrap";
  header.appendChild(title);

  const controls = el("div", "controls") as HTMLDivElement;

  const parcLabel = el("label", "ctl");
  parcLabel.textContent = "Parcellation";
  const parcSel = document.createElement("select");
  parcLabel.appendChild(parcSel);

  const projLabel = el("label", "ctl");
  projLabel.textContent = "Projection";
  const projSel = document.createElement("select");
  projLabel.appendChild(projSel);

  const surfLabel = el("label", "ctl");
  surfLabel.textContent = "Surface";
  const surfSel = document.createElement("select");
  const optPial = document.createElement("option");
  optPial.value = "pial";
  optPial.textContent = "Pial";
  const optInf = document.createElement("option");
  optInf.value = "inflated";
  optInf.textContent = "Inflated";
  surfSel.appendChild(optPial);
  surfSel.appendChild(optInf);
  surfLabel.appendChild(surfSel);

  controls.appendChild(parcLabel);
  controls.appendChild(projLabel);
  controls.appendChild(surfLabel);
  header.appendChild(controls);
  root.appendChild(header);

  const status = el("div", "status");
  status.textContent = "Loading…";
  root.appendChild(status);

  const mainRow = el("div", "main-row");
  const view3dWrap = el("div", "panel panel-3d");
  const view3dTitle = el("div", "panel-title");
  view3dTitle.textContent = "3D Brain";
  const view3dContainer = el("div", "canvas-container");
  view3dWrap.appendChild(view3dTitle);
  view3dWrap.appendChild(view3dContainer);

  const mapWrap = el("div", "panel panel-map");
  const mapTitle = el("div", "panel-title map-title-row");
  const mapTitleText = el("span", "panel-title-text");
  mapTitleText.textContent = "2D Flat Map";
  mapTitle.appendChild(mapTitleText);
  const mapToggles = el("div", "map-toggles") as HTMLDivElement;
  mapTitle.appendChild(mapToggles);
  const mapContainer = el("div", "canvas-container");
  mapWrap.appendChild(mapTitle);
  mapWrap.appendChild(mapContainer);

  mainRow.appendChild(view3dWrap);
  mainRow.appendChild(mapWrap);
  root.appendChild(mainRow);

  const sideRow = el("div", "side-row");
  const legendWrap = el("div", "panel panel-legend");
  const legendTitle = el("div", "panel-title");
  legendTitle.textContent = "Regions";
  const legendList = el("div", "legend-list");
  legendWrap.appendChild(legendTitle);
  legendWrap.appendChild(legendList);

  const infoWrap = el("div", "panel panel-info");
  const infoTitle = el("div", "panel-title");
  infoTitle.textContent = "Selected Region";
  const infoBody = el("div", "info-body");
  infoWrap.appendChild(infoTitle);
  infoWrap.appendChild(infoBody);

  sideRow.appendChild(infoWrap);
  sideRow.appendChild(legendWrap);
  root.appendChild(sideRow);

  const hoverTip = el("div", "hover-tip");
  hoverTip.style.display = "none";
  document.body.appendChild(hoverTip);

  // Let the browser perform a layout reflow so the canvas containers have
  // non-zero clientWidth/clientHeight before the views read them.
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  // --- wire store + views ---
  const store = useStore;

  const view3d = new Brain3DView(view3dContainer, (sel: Selection | null) => {
    store.getState().setSelection(sel);
  });
  const flatmap = new FlatMapView(
    mapContainer,
    (sel: Selection | null) => store.getState().setSelection(sel),
    (name: string | null) => {
      store.getState().setHoverName(name);
    },
  );

  const togFills = makeToggle("Fills", true, (v) => {
    flatmap.setShowFills(v);
    colorWrap.style.display = v ? "none" : "inline-flex";
  });
  const togGrid = makeToggle("Grid", true, (v) => flatmap.setShowGrid(v));
  const togEdges = makeToggle("Tri edges", true, (v) => flatmap.setShowTriEdges(v));
  const togLabels = makeToggle("Labels", false, (v) => flatmap.setShowLabels(v));
  const togFocus = makeToggle("Focus", false, (v) => flatmap.setFocusMode(v));
  mapToggles.appendChild(togFills);
  mapToggles.appendChild(togGrid);
  mapToggles.appendChild(togEdges);
  mapToggles.appendChild(togLabels);
  mapToggles.appendChild(togFocus);

  // Smoothing intensity slider (0 = off, higher = smoother boundaries).
  const smoothWrap = el("div", "res-control") as HTMLDivElement;
  const smoothLabel = el("span", "res-label") as HTMLSpanElement;
  smoothLabel.textContent = "Smooth";
  const smoothSlider = document.createElement("input") as HTMLInputElement;
  smoothSlider.type = "range";
  smoothSlider.min = "0";
  smoothSlider.max = "20";
  smoothSlider.step = "1";
  smoothSlider.value = "12";
  smoothSlider.title = "Boundary smoothing intensity (0 = off)";
  const smoothValue = el("span", "res-value") as HTMLSpanElement;
  smoothValue.textContent = "12";
  smoothSlider.addEventListener("input", () => {
    smoothValue.textContent = smoothSlider.value;
    flatmap.setSmoothLevel(parseInt(smoothSlider.value, 10));
  });
  smoothWrap.appendChild(smoothLabel);
  smoothWrap.appendChild(smoothSlider);
  smoothWrap.appendChild(smoothValue);
  mapToggles.appendChild(smoothWrap);

  // Outline color picker (only visible when fills are off).
  const colorWrap = el("div", "color-control") as HTMLDivElement;
  colorWrap.style.display = "none";
  const colorLabel = el("span", "res-label") as HTMLSpanElement;
  colorLabel.textContent = "Outline";
  const colorPicker = document.createElement("input") as HTMLInputElement;
  colorPicker.type = "color";
  colorPicker.value = "#4aa3df";
  colorPicker.title = "Outline color (empty = per-region colors)";
  colorPicker.addEventListener("input", () => {
    flatmap.setOutlineColor(colorPicker.value);
  });
  // A "clear" button to revert to per-region colors.
  const colorClear = document.createElement("button") as HTMLButtonElement;
  colorClear.type = "button";
  colorClear.className = "zoom-btn reset-btn";
  colorClear.textContent = "Auto";
  colorClear.title = "Use per-region colors";
  colorClear.addEventListener("click", () => {
    flatmap.setOutlineColor(null);
    colorPicker.value = "#4aa3df";
  });
  colorWrap.appendChild(colorLabel);
  colorWrap.appendChild(colorPicker);
  colorWrap.appendChild(colorClear);

  // Line-width slider (always visible, controls outline thickness).
  const widthWrap = el("div", "res-control") as HTMLDivElement;
  const widthLabel = el("span", "res-label") as HTMLSpanElement;
  widthLabel.textContent = "Width";
  const widthSlider = document.createElement("input") as HTMLInputElement;
  widthSlider.type = "range";
  widthSlider.min = "0.2";
  widthSlider.max = "6";
  widthSlider.step = "0.2";
  widthSlider.value = "1.2";
  widthSlider.title = "Outline line width";
  const widthValue = el("span", "res-value") as HTMLSpanElement;
  widthValue.textContent = "1.2";
  widthSlider.addEventListener("input", () => {
    widthValue.textContent = widthSlider.value;
    flatmap.setOutlineWidth(parseFloat(widthSlider.value));
  });
  widthWrap.appendChild(widthLabel);
  widthWrap.appendChild(widthSlider);
  widthWrap.appendChild(widthValue);
  colorWrap.appendChild(widthWrap);
  mapToggles.appendChild(colorWrap);

  const zoomBtns = el("div", "zoom-buttons") as HTMLDivElement;
  const zoomInBtn = document.createElement("button");
  zoomInBtn.type = "button";
  zoomInBtn.className = "zoom-btn";
  zoomInBtn.textContent = "+";
  zoomInBtn.title = "Zoom in";
  zoomInBtn.addEventListener("click", () => flatmap.zoomIn());
  const zoomOutBtn = document.createElement("button");
  zoomOutBtn.type = "button";
  zoomOutBtn.className = "zoom-btn";
  zoomOutBtn.textContent = "−";
  zoomOutBtn.title = "Zoom out";
  zoomOutBtn.addEventListener("click", () => flatmap.zoomOut());
  zoomBtns.appendChild(zoomOutBtn);
  zoomBtns.appendChild(zoomInBtn);
  mapToggles.appendChild(zoomBtns);

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "zoom-btn reset-btn";
  resetBtn.textContent = "Reset";
  resetBtn.title = "Reset zoom and pan";
  resetBtn.addEventListener("click", () => flatmap.resetView());
  mapToggles.appendChild(resetBtn);

  // Resolution slider: re-fetch the flat-map at a higher/lower vertex count.
  // Higher = denser triangulation + clearer boundaries (slower fetch).
  let mapResolution = 50000;
  const resWrap = el("div", "res-control") as HTMLDivElement;
  const resLabel = el("span", "res-label") as HTMLSpanElement;
  resLabel.textContent = "Res";
  const resSlider = document.createElement("input") as HTMLInputElement;
  resSlider.type = "range";
  resSlider.min = "5000";
  resSlider.max = "160000";
  resSlider.step = "10000";
  resSlider.value = String(mapResolution);
  resSlider.title = "Flat-map resolution (vertices per hemisphere)";
  const resValue = el("span", "res-value") as HTMLSpanElement;
  resValue.textContent = `${(mapResolution / 1000).toFixed(0)}k`;
  let resDebounce: ReturnType<typeof setTimeout> | null = null;
  resSlider.addEventListener("input", () => {
    mapResolution = parseInt(resSlider.value, 10);
    resValue.textContent = `${(mapResolution / 1000).toFixed(0)}k`;
    status.textContent = `Loading flat-map @ ${resValue.textContent}…`;
    // Debounce: only re-fetch after the user stops dragging for 400ms.
    if (resDebounce) clearTimeout(resDebounce);
    resDebounce = setTimeout(() => {
      resDebounce = null;
      refreshFlatmapAt(mapResolution).then(() => (status.textContent = "Ready"));
    }, 400);
  });
  resWrap.appendChild(resLabel);
  resWrap.appendChild(resSlider);
  resWrap.appendChild(resValue);
  mapToggles.appendChild(resWrap);

  // Parcellations + projections lists
  let parcs: ParcellationMeta[] = [];
  let projs: ProjectionMeta[] = [];
  let currentRegions: FlatMapResponse["regions"] = [];

  try {
    parcs = await listParcellations();
    projs = await listProjections();
  } catch (e) {
    status.textContent = `Failed to reach backend: ${(e as Error).message}`;
    return;
  }
  populateSelect(parcSel, parcs);
  populateSelect(projSel, projs);
  parcSel.value = store.getState().parcId;
  projSel.value = store.getState().projection;

  renderLegend();
  await refreshAll();
  status.textContent = "Ready";

  // --- selectors ---
  parcSel.addEventListener("change", () => {
    store.getState().setParcId(parcSel.value);
    status.textContent = "Loading parcellation…";
    refreshAll().then(() => (status.textContent = "Ready"));
  });
  projSel.addEventListener("change", () => {
    store.getState().setProjection(projSel.value);
    status.textContent = "Reprojecting…";
    refreshFlatmap().then(() => (status.textContent = "Ready"));
  });
  surfSel.addEventListener("change", () => {
    store.getState().setSurface(surfSel.value as "pial" | "inflated" | "sphere");
    status.textContent = "Loading surface…";
    refreshSurface().then(() => (status.textContent = "Ready"));
  });

  // --- store subscriptions ---
  store.subscribe((s) => {
    view3d.setHighlightFromExternal(s.selection?.regionId ?? 0);
    flatmap.setHighlightFromExternal(s.selection?.regionId ?? 0);
    renderInfo(s.selection);
  });
  store.subscribe((s) => {
    hoverTip.textContent = s.hoverName ?? "";
    hoverTip.style.display = s.hoverName ? "block" : "none";
  });

  // hover tip follows pointer (for 2D map)
  mapContainer.addEventListener("pointermove", (e) => {
    hoverTip.style.left = `${e.clientX + 12}px`;
    hoverTip.style.top = `${e.clientY + 12}px`;
  });

  function renderInfo(sel: Selection | null): void {
    if (!sel) {
      infoBody.innerHTML = '<div class="info-empty">No region selected. Click the 3D brain or the 2D map.</div>';
      return;
    }
    const [r, g, b] = sel.rgba;
    const hex = `rgb(${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0})`;
    infoBody.innerHTML = `
      <div class="info-row"><span class="info-name">${escapeHtml(sel.name)}</span></div>
      <div class="info-row"><span class="info-swatch" style="background:${hex}"></span><span>${hex}</span></div>
      <div class="info-row"><span>Hemisphere</span><span>${sel.hemisphere === "lh" ? "Left" : "Right"}</span></div>
      <div class="info-row"><span>Region ID</span><span>${sel.regionId}</span></div>
      <div class="info-row"><span>Vertices</span><span>${sel.vertexCount.toLocaleString()}</span></div>
    `;
  }

  function renderLegend(): void {
    legendList.innerHTML = "";
    for (const r of currentRegions) {
      const row = el("div", "legend-row");
      row.dataset.regionId = String(r.region_id);
      const sw = el("span", "legend-swatch");
      const [cr, cg, cb] = r.rgba;
      sw.style.background = `rgb(${(cr * 255) | 0},${(cg * 255) | 0},${(cb * 255) | 0})`;
      const nm = el("span", "legend-name");
      nm.textContent = `${r.name} (${r.hemisphere === "lh" ? "L" : "R"})`;
      row.appendChild(sw);
      row.appendChild(nm);
      row.addEventListener("click", () => {
        const cur = store.getState().selection;
        if (cur && cur.regionId === r.region_id) {
          store.getState().setSelection(null);
        } else {
          store.getState().setSelection({
            regionId: r.region_id,
            name: r.name,
            hemisphere: r.hemisphere,
            rgba: r.rgba,
            vertexCount: r.vertex_count,
          });
        }
      });
      legendList.appendChild(row);
    }
  }

  async function refreshAll(): Promise<void> {
    const { parcId, projection, surface } = store.getState();
    const [surf, fm] = await Promise.all([
      getSurfaceLowRes(surface, parcId),
      getFlatMap(parcId, projection, mapResolution),
    ]);
    currentRegions = fm.regions;
    try { view3d.setSurface(surf, fm.regions, surface); } catch (e) { console.error("3D setSurface:", e); }
    try { flatmap.setData(fm); } catch (e) { console.error("2D setData:", e); }
    renderLegend();
  }

  async function refreshSurface(): Promise<void> {
    const { parcId, surface } = store.getState();
    const surf = await getSurfaceLowRes(surface, parcId);
    // Reuse current regions for coloring
    view3d.setSurface(surf, currentRegions, surface);
  }

  async function refreshFlatmap(): Promise<void> {
    const { parcId, projection } = store.getState();
    const fm = await getFlatMap(parcId, projection, mapResolution);
    currentRegions = fm.regions;
    flatmap.setData(fm);
    renderLegend();
  }

  async function refreshFlatmapAt(res: number): Promise<void> {
    const { parcId, projection } = store.getState();
    const fm = await getFlatMap(parcId, projection, res);
    currentRegions = fm.regions;
    flatmap.setData(fm);
    renderLegend();
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
}

main().catch((e) => {
  const status = document.querySelector(".status") as HTMLElement | null;
  if (status) status.textContent = `Error: ${(e as Error).message}`;
  else console.error(e);
});