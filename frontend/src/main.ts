import "./style.css";
import { listParcellations, listProjections, getSurfaceLowRes, getFlatMap } from "./api";
import { useStore } from "./store";
import { Brain3DView } from "./view3d";
import { createSliceControls } from "./slice-controls";
import { FlatMapView } from "./flatmap";
import { createBitmapControls } from "./bitmap-controls";
import { createHeadControls } from "./head-controls";
import { functionalNetworks, functionalNetworkInfo, networkDisplayName, isFunctionalAtlas, toggleNetworkRegions } from "./functional-networks";
import type { FunctionalNetwork } from "./functional-networks";
import { createRegionPaletteControls } from "./region-palette-controls";
import { storedRegionPalette, originalRegionPalette, regionPaletteStyles, regionStyleCss } from "./region-palettes";
import type { RegionStyle } from "./region-palettes";
import { addPanelSizing } from "./panel-controls";
import { fitPanelRows } from "./panel-layout";
import type {
  FlatMapResponse,
  ParcellationMeta,
  ProjectionMeta,
  Selection,
  SurfaceLowResResponse,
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

function populateAtlases(sel: HTMLSelectElement, items: ParcellationMeta[]): void {
  sel.replaceChildren();
  const groups = new Map<string, HTMLOptGroupElement>();
  for (const atlas of items) {
    const family = atlas.family ?? "Cortical atlases";
    let group = groups.get(family);
    if (!group) {
      group = document.createElement("optgroup"); group.label = family;
      groups.set(family, group); sel.appendChild(group);
    }
    const option = document.createElement("option");
    option.value = atlas.id; option.textContent = atlas.label;
    group.appendChild(option);
  }
}

const regionCaption = (region: {name: string; hemisphere: string}) =>
  region.name + (region.hemisphere === "whole" ? "" : ` (${region.hemisphere === "lh" ? "L" : "R"})`);

async function main(): Promise<void> {
  const root = document.getElementById("app")!;

  const header = el("div", "header");
  const title = el("div", "title");
  title.textContent = "Web Based Brain Atlas Design Tool";
  header.appendChild(title);

  const controls = el("div", "controls") as HTMLDivElement;

  const parcLabel = el("label", "ctl");
  parcLabel.textContent = "Atlas";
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
  const layerLabel = el("label", "ctl");
  layerLabel.textContent = "Map";
  const layerSel = document.createElement("select");
  layerSel.className = "layer-select";
  populateSelect(layerSel, [{ id: "regions", label: "Atlas regions" }, { id: "myelin", label: "Myelin · HCP" }]);
  layerLabel.appendChild(layerSel);
  controls.appendChild(layerLabel);
  const hcpButton = el<HTMLButtonElement>("button", "hcp-preset");
  hcpButton.type = "button";
  hcpButton.textContent = "HCP Myelin";
  hcpButton.title = "Show HCP flat surfaces and the measured myelin map, like BALSA";
  controls.appendChild(hcpButton);
  header.appendChild(controls);
  root.appendChild(header);
  const mapSource = el("div", "map-source");
  mapSource.hidden = true;
  root.appendChild(mapSource);

  const progressBanner = el("div", "progress-banner");
  const progressInner = el("div", "progress-banner-inner");
  const progressLabel = el("div", "progress-banner-label");
  const progressWrapper = el("div", "progress-bar-wrapper");
  const progressBarFill = el("div", "progress-bar-fill");
  const progressBarText = el("div", "progress-bar-text");
  progressWrapper.appendChild(progressBarFill);
  progressWrapper.appendChild(progressBarText);
  progressInner.appendChild(progressLabel);
  progressInner.appendChild(progressWrapper);
  progressBanner.appendChild(progressInner);
  root.appendChild(progressBanner);

  const status = el("div", "status");
  status.textContent = "Loading…";
  header.appendChild(status);

  function showProgress(msg: string, pct = 0): void {
    progressBanner.style.display = "block";
    progressLabel.textContent = msg;
    if (pct > 0) {
      progressWrapper.classList.remove("indeterminate");
      progressBarFill.style.width = `${pct}%`;
      progressBarText.textContent = `${pct}%`;
      status.innerHTML = `<span class="status-badge"><span class="status-spinner"></span> ${msg} (${pct}%)</span>`;
    } else {
      progressWrapper.classList.add("indeterminate");
      progressBarFill.style.width = "40%";
      progressBarText.textContent = "Processing…";
      status.innerHTML = `<span class="status-badge"><span class="status-spinner"></span> ${msg}</span>`;
    }
  }

  function hideProgress(msg = "Ready"): void {
    progressBarFill.style.width = "100%";
    progressBarText.textContent = "100%";
    setTimeout(() => {
      progressBanner.style.display = "none";
      progressBarFill.style.width = "0%";
      progressBarText.textContent = "";
      status.textContent = msg;
    }, 300);
  }

  const mainRow = el("div", "main-row");
  const view3dWrap = el("div", "panel panel-3d");
  const view3dTitle = el("div", "panel-title brain-title-row");
  const view3dTitleText = el("span", "panel-title-text");
  view3dTitleText.textContent = "3D Brain";
  view3dTitle.appendChild(view3dTitleText);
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
  const workspace = el("div", "workspace");
  root.appendChild(workspace);
  workspace.appendChild(mainRow);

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
  workspace.appendChild(sideRow);
  const [viewHeights, infoHeights] = fitPanelRows(workspace, [mainRow, sideRow]);

  const viewHeight = Math.round(Math.max(320, Math.min(800, window.innerHeight - 380)) / 10) * 10;
  addPanelSizing(
    [view3dWrap, mapWrap], ["3D Brain", "2D Flat Map"],
    "brain-atlas-view-sizes-v1", 50, viewHeight, 240, 1200, viewHeights,
  );
  addPanelSizing(
    [infoWrap, legendWrap], ["Selected Region", "Regions"],
    "brain-atlas-info-sizes-v1", 25, 260, 160, 800, infoHeights,
  );

  const hoverTip = el("div", "hover-tip");
  hoverTip.style.display = "none";
  document.body.appendChild(hoverTip);

  // Let the browser perform a layout reflow so the canvas containers have
  // non-zero clientWidth/clientHeight before the views read them.
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  // --- wire store + views ---
  const store = useStore;
  const initialHcp = new URLSearchParams(window.location.search).get("preset") === "hcp-myelin";
  if (initialHcp) {
    store.getState().setParcId(new URLSearchParams(window.location.search).get("density") === "32" ? "HCP32" : "HCP164");
    store.getState().setProjection("hcp_flat");
    store.getState().setSurface("inflated");
    layerSel.value = "myelin";
    surfSel.value = "inflated";
  }

  const view3d = new Brain3DView(view3dContainer, (sel: Selection | null) => {
    store.getState().setSelection(sel);
  });
  const hemisphereControls = el("div", "hemisphere-controls");
  hemisphereControls.setAttribute("role", "group");
  hemisphereControls.setAttribute("aria-label", "3D hemisphere visibility");
  const hemisphereLabel = el("span", "res-label");
  hemisphereLabel.textContent = "Hemispheres";
  hemisphereControls.appendChild(hemisphereLabel);
  for (const [hemi, label, name] of [["lh", "L", "left"], ["rh", "R", "right"]] as const) {
    const button = el<HTMLButtonElement>("button", "zoom-btn hemisphere-btn");
    button.type = "button";
    button.textContent = label;
    button.setAttribute("aria-label", `${name === "left" ? "Left" : "Right"} hemisphere`);
    button.setAttribute("aria-pressed", "true");
    button.title = `Hide ${name} hemisphere`;
    button.addEventListener("click", () => {
      const visible = button.getAttribute("aria-pressed") !== "true";
      view3d.setHemisphereVisible(hemi, visible);
      button.setAttribute("aria-pressed", String(visible));
      button.title = `${visible ? "Hide" : "Show"} ${name} hemisphere`;
    });
    hemisphereControls.appendChild(button);
  }
  view3dTitle.appendChild(hemisphereControls);
  const sliceControls = createSliceControls(view3d);
  view3dTitle.appendChild(sliceControls.button);
  view3dWrap.insertBefore(sliceControls.panel, view3dContainer);
  const regionCount = el("div", "atlas-region-count");
  regionCount.hidden = true;
  view3dContainer.appendChild(regionCount);
  const flatmap = new FlatMapView(
    mapContainer,
    (sel: Selection | null) => store.getState().setSelection(sel),
    (name: string | null) => {
      store.getState().setHoverName(name ? networkDisplayName(store.getState().parcId, name) : null);
    },
    toggleRegionOnMap,
    paletteId => view3d.setMyelinPalette(paletteId),
  );
  let headSurfaceKey="",headSurfaceRequest=0;
  const headControls=createHeadControls(view3d,flatmap,()=>{
    const active=view3d.isHeadActive,atlas=store.getState().parcId;
    hemisphereControls.style.display=active || nativeAtlas(atlas) ? "none" : "";
    sliceControls.button.disabled=active || nativeAtlas(atlas);
    if(active){sliceControls.panel.hidden=true;sliceControls.button.setAttribute("aria-expanded","false");}
    surfSel.disabled=active;
    view3dTitleText.textContent=active ? "3D Head · Brain surface projection" : atlas==="HCP1065" ? "3D Tracts" : nativeAtlas(atlas) ? "3D Cerebellum" : "3D Brain";
  },loadHeadSurface);
  view3dTitle.append(headControls.element);

  const togFills = makeToggle("Fills", true, (v) => {
    flatmap.setShowFills(v);
    colorWrap.style.display = v ? "none" : "inline-flex";
  });
  const togGrid = makeToggle("Grid", !initialHcp, (v) => flatmap.setShowGrid(v));
  if (initialHcp) flatmap.setShowGrid(false);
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

  // Outline thickness control (visible when fills are off).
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
  widthSlider.setAttribute("aria-label", "Outline line width");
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
  resetBtn.title = "Reset zoom, pan and rotation";
  resetBtn.addEventListener("click", () => flatmap.resetView());
  mapToggles.appendChild(resetBtn);

  const rotateButtons = el("div", "rotation-buttons");
  rotateButtons.setAttribute("role", "group");
  rotateButtons.setAttribute("aria-label", "Map rotation");
  let activeRotateButton: HTMLButtonElement | null = null;
  let rotatePointer: number | null = null;
  let rotateKey: string | null = null;
  const stopRotate = () => {
    flatmap.stopRotation();
    const button = activeRotateButton;
    activeRotateButton = null;
    button?.setAttribute("aria-pressed", "false");
    const pointer = rotatePointer;
    rotatePointer = null;
    rotateKey = null;
    if (pointer !== null && button?.hasPointerCapture(pointer)) button.releasePointerCapture(pointer);
  };
  for (const [direction, icon, label] of [
    [-1, "↺", "Rotate counterclockwise"],
    [1, "↻", "Rotate clockwise"],
  ] as const) {
    const rotateBtn = el<HTMLButtonElement>("button", "zoom-btn rotate-btn");
    rotateBtn.type = "button";
    rotateBtn.textContent = icon;
    rotateBtn.title = `Hold to ${label.toLowerCase()}`;
    rotateBtn.setAttribute("aria-label", label);
    rotateBtn.setAttribute("aria-pressed", "false");
    const stopThisRotation = () => { if (activeRotateButton === rotateBtn) stopRotate(); };
    rotateBtn.addEventListener("pointerdown", event => {
      if (event.button !== 0 || activeRotateButton !== null) return;
      event.preventDefault();
      rotateBtn.focus({ preventScroll: true });
      activeRotateButton = rotateBtn;
      rotatePointer = event.pointerId;
      rotateBtn.setPointerCapture(event.pointerId);
      rotateBtn.setAttribute("aria-pressed", "true");
      flatmap.startRotation(direction);
    });
    rotateBtn.addEventListener("pointerup", event => { if (event.pointerId === rotatePointer) stopThisRotation(); });
    rotateBtn.addEventListener("pointercancel", stopThisRotation);
    rotateBtn.addEventListener("lostpointercapture", stopThisRotation);
    rotateBtn.addEventListener("keydown", event => {
      if (event.key !== " " && event.key !== "Enter") return;
      event.preventDefault();
      if (event.repeat || activeRotateButton !== null) return;
      activeRotateButton = rotateBtn;
      rotateKey = event.key;
      rotateBtn.setAttribute("aria-pressed", "true");
      flatmap.startRotation(direction);
    });
    rotateBtn.addEventListener("keyup", event => { if (event.key === rotateKey) { event.preventDefault(); stopThisRotation(); } });
    rotateBtn.addEventListener("blur", stopThisRotation);
    rotateButtons.appendChild(rotateBtn);
  }
  window.addEventListener("blur", stopRotate);
  document.addEventListener("visibilitychange", () => { if (document.hidden) stopRotate(); });
  mapToggles.appendChild(rotateButtons);

  // Resolution slider: re-fetch the flat-map at a higher/lower vertex count.
  // Higher = denser triangulation + clearer boundaries (slower fetch).
  const fsaverageResolutions = [5000, 15000, 30000, 60000, 100000, 140000, 163842];
  const hcpResolutions = [5000, 15000, 30000, 32492];
  let resolutions = store.getState().parcId === "HCP32" ? hcpResolutions : fsaverageResolutions;
  let mapResolution = resolutions[resolutions.length - 1];
  const resWrap = el("div", "res-control") as HTMLDivElement;
  const resLabel = el("span", "res-label") as HTMLSpanElement;
  resLabel.textContent = "Res";
  const resSlider = document.createElement("input") as HTMLInputElement;
  resSlider.type = "range";
  resSlider.min = "0";
  resSlider.max = String(resolutions.length - 1);
  resSlider.step = "1";
  resSlider.value = resSlider.max;
  resSlider.title = `Flat-map resolution: up to ${mapResolution.toLocaleString()} vertices per hemisphere`;
  resSlider.setAttribute("aria-label", "Flat-map resolution");
  resSlider.setAttribute("aria-valuetext", `${mapResolution.toLocaleString()} vertices per hemisphere (full detail)`);
  const resValue = el("span", "res-value") as HTMLSpanElement;
  resValue.textContent = `${(mapResolution / 1000).toFixed(0)}k`;
  let resDebounce: ReturnType<typeof setTimeout> | null = null;
  resSlider.addEventListener("input", () => {
    mapResolution = resolutions[parseInt(resSlider.value, 10)];
    resSlider.setAttribute("aria-valuetext", `${mapResolution.toLocaleString()} vertices per hemisphere`);
    resValue.textContent = `${(mapResolution / 1000).toFixed(0)}k`;
    status.textContent = `Loading flat-map @ ${resValue.textContent}…`;
    // Debounce: only re-fetch after the user stops dragging for 400ms.
    if (resDebounce) clearTimeout(resDebounce);
    resDebounce = setTimeout(() => {
      resDebounce = null;
      refreshFlatmapAt(mapResolution).catch(loadError);
    }, 400);
  });
  resWrap.appendChild(resLabel);
  resWrap.appendChild(resSlider);
  resWrap.appendChild(resValue);
  const fullResBtn = document.createElement("button");
  fullResBtn.type = "button";
  fullResBtn.className = "zoom-btn reset-btn";
  fullResBtn.textContent = "Full";
  fullResBtn.title = "Use all native surface vertices";
  fullResBtn.addEventListener("click", () => {
    resSlider.value = resSlider.max;
    resSlider.dispatchEvent(new Event("input"));
  });
  resWrap.appendChild(fullResBtn);
  mapToggles.appendChild(resWrap);

  let selectedRegionIds: Set<number> | null = null;
  let regionPaletteState=storedRegionPalette();
  let currentRegionStyles=new Map<number,RegionStyle>();
  let selectingOnMap = false;
  let hideOtherRegions = false;
  const selectionHint = el("div", "map-selection-hint");
  selectionHint.hidden = true;
  const selectionHintText = el("span");
  selectionHintText.setAttribute("role", "status");
  const hideOtherRegionsBtn = el<HTMLButtonElement>("button", "zoom-btn reset-btn select-map-btn");
  hideOtherRegionsBtn.type = "button";
  hideOtherRegionsBtn.textContent = "Hide others";
  hideOtherRegionsBtn.setAttribute("aria-label", "Hide other regions");
  hideOtherRegionsBtn.setAttribute("aria-pressed", "false");
  hideOtherRegionsBtn.title = "Hide unselected regions while keeping Select active";
  hideOtherRegionsBtn.addEventListener("click", () => setHideOtherRegions(!hideOtherRegions));
  const finishSelectionBtn = el<HTMLButtonElement>("button", "zoom-btn reset-btn");
  finishSelectionBtn.type = "button";
  finishSelectionBtn.textContent = "Done";
  finishSelectionBtn.title = "Show all chosen regions";
  finishSelectionBtn.addEventListener("click", () => setMapSelectionMode(false));
  selectionHint.append(selectionHintText, hideOtherRegionsBtn, finishSelectionBtn);
  mapContainer.appendChild(selectionHint);
  const regionSelectButtons = el("div", "region-select-buttons");
  const selectRegionsBtn = el<HTMLButtonElement>("button", "zoom-btn reset-btn select-map-btn");
  selectRegionsBtn.type = "button";
  selectRegionsBtn.textContent = "Select · All";
  selectRegionsBtn.setAttribute("aria-label", "Select regions");
  selectRegionsBtn.setAttribute("aria-pressed", "false");
  selectRegionsBtn.title = "Select regions by clicking the map";
  selectRegionsBtn.disabled = true;
  const regionPopover = el("div", "region-select-popover");
  regionPopover.id = "region-select-popover";
  regionPopover.setAttribute("popover", "auto");
  regionPopover.setAttribute("role", "dialog");
  regionPopover.setAttribute("aria-label", "Select map regions");
  const regionListBtn = el<HTMLButtonElement>("button", "zoom-btn");
  regionListBtn.type = "button";
  regionListBtn.textContent = "▾";
  regionListBtn.title = "Choose regions from the list";
  regionListBtn.setAttribute("aria-label", "Open region list");
  regionListBtn.setAttribute("aria-haspopup", "dialog");
  regionListBtn.setAttribute("aria-expanded", "false");
  regionListBtn.setAttribute("aria-controls", regionPopover.id);
  regionListBtn.setAttribute("popovertarget", regionPopover.id);
  regionListBtn.disabled = true;
  const regionSearch = el<HTMLInputElement>("input", "region-search");
  regionSearch.type = "search";
  regionSearch.placeholder = "Search regions…";
  regionSearch.setAttribute("aria-label", "Search regions");
  const regionSelectActions = el("div", "region-select-actions");
  const regionSelectSummary = el("span", "res-label");
  for (const [label, ids] of [["All", null], ["None", new Set<number>()]] as const) {
    const button = el<HTMLButtonElement>("button", "zoom-btn reset-btn");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", () => {
      selectedRegionIds = ids === null ? null : new Set(ids);
      applyRegionVisibility();
      updateRegionSelector();
    });
    regionSelectActions.appendChild(button);
  }
  regionSelectActions.appendChild(regionSelectSummary);
  const pickNetworksBtn = el<HTMLButtonElement>("button", "zoom-btn reset-btn");
  pickNetworksBtn.type = "button";
  pickNetworksBtn.textContent = "Pick on map";
  pickNetworksBtn.hidden = true;
  pickNetworksBtn.addEventListener("click", () => {
    regionPopover.hidePopover();
    setMapSelectionMode(true);
  });
  regionSelectActions.appendChild(pickNetworksBtn);
  const regionOptions = el("div", "region-options");
  const networkHelp = el("div", "network-help");
  networkHelp.hidden = true;
  const networkHelpText = el("span");
  networkHelpText.textContent = "Галочки включают сети в обоих полушариях. Only — показать одну сеть.";
  const networkSource = el<HTMLAnchorElement>("a");
  networkSource.textContent = "Yeo / CBIG · названия сетей";
  networkSource.target = "_blank";
  networkSource.rel = "noopener noreferrer";
  networkHelp.append(networkHelpText, networkSource);
  regionPopover.append(regionSearch, regionSelectActions, regionOptions, networkHelp);
  document.body.appendChild(regionPopover);
  const positionRegionPopover = () => {
    const rect = selectRegionsBtn.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - 24);
    const top = Math.min(rect.bottom + 6, Math.max(12, window.innerHeight - 160));
    regionPopover.style.width = `${width}px`;
    regionPopover.style.left = `${Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12))}px`;
    regionPopover.style.top = `${top}px`;
    regionPopover.style.maxHeight = `${Math.max(120, window.innerHeight - top - 12)}px`;
  };
  selectRegionsBtn.addEventListener("click", (event) => {
    if (isFunctionalAtlas(store.getState().parcId) && !selectingOnMap) {
      positionRegionPopover();
      return;
    }
    event.preventDefault();
    regionPopover.hidePopover();
    setMapSelectionMode(!selectingOnMap);
  });
  regionListBtn.addEventListener("click", () => {
    positionRegionPopover();
  });
  regionPopover.addEventListener("toggle", () => {
    const open = regionPopover.matches(":popover-open");
    regionListBtn.setAttribute("aria-expanded", String(open));
    if (isFunctionalAtlas(store.getState().parcId)) selectRegionsBtn.setAttribute("aria-expanded", String(open));
    if (open) regionSearch.focus({preventScroll:true});
  });
  window.addEventListener("resize", positionRegionPopover);
  regionSearch.addEventListener("input", filterRegionOptions);
  regionSelectButtons.append(selectRegionsBtn, regionListBtn);
  mapToggles.appendChild(regionSelectButtons);
  const bitmapControls=createBitmapControls(flatmap);
  const regionPaletteControls=createRegionPaletteControls(state=>{
    regionPaletteState=state;
    bitmapControls.clear();
    flatmap.setRegionPalette(state);
    view3d.setRegionPalette(state);
    renderLegend();
  });
  mapToggles.append(regionPaletteControls.element,bitmapControls.element);

  const exportSvgBtn = el<HTMLButtonElement>("button", "zoom-btn reset-btn");
  exportSvgBtn.type = "button";
  exportSvgBtn.textContent = "SVG";
  exportSvgBtn.title = "Export visible map regions as SVG";
  exportSvgBtn.setAttribute("aria-label", "Export SVG");
  exportSvgBtn.disabled = true;
  exportSvgBtn.addEventListener("click", () => {
    if (layerSel.value === "myelin") {
      const png = flatmap.exportPng();
      if (!png) return;
      const bytes = Uint8Array.from(atob(png.split(",")[1]), c => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
      const link = el<HTMLAnchorElement>("a");
      link.href = url;
      link.download = `${store.getState().parcId}-myelin-${store.getState().projection}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    const svg = flatmap.exportSvg();
    if (svg === null) return;
    const {parcId, projection} = store.getState();
    const url = URL.createObjectURL(new Blob([svg], {type:"image/svg+xml;charset=utf-8"}));
    const link = el<HTMLAnchorElement>("a");
    link.href = url;
    link.download = `${parcId}-${projection}${selectedRegionIds === null ? "" : "-selected"}.svg`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  mapToggles.appendChild(exportSvgBtn);

  function updateResolutionControl(fm: FlatMapResponse): void {
    const nativePatch = fm.projection === "flat_patch" || fm.projection === "hcp_flat" || nativeAtlas(fm.parc_id);
    resSlider.disabled = nativePatch;
    fullResBtn.disabled = nativePatch;
    resValue.textContent = nativePatch ? (fm.parc_id === "HCP32" ? "Native 32k" : fm.parc_id === "HCP164" ? "Native 164k" : "Native") : `${(fm.n_vertices_per_hemi / 1000).toFixed(0)}k`;
    resValue.title = Object.entries(fm.hemispheres)
      .map(([hemi, hf]) => `${hemi}: ${hf.uv.length.toLocaleString()} vertices`).join("; ");
    resSlider.title = nativePatch
      ? "Anatomical unwrap preserves the native mesh at full detail"
      : fm.parc_id === "HCP32" ? "HCP source: 32,492 vertices per hemisphere. Higher mesh density needs a separate 164k dataset."
      : "Flat-map resolution: up to 163,842 vertices per hemisphere";
    if (nativePatch) resSlider.setAttribute("aria-valuetext", "Native anatomical mesh");
    else resSlider.setAttribute("aria-valuetext", `${fm.n_vertices_per_hemi.toLocaleString()} vertices per hemisphere`);
  }

  function configureResolution(parcId: string): void {
    const next = parcId === "HCP32" ? hcpResolutions : fsaverageResolutions;
    if (resolutions === next) return;
    if (resDebounce) { clearTimeout(resDebounce); resDebounce = null; }
    resolutions = next;
    mapResolution = next[next.length - 1];
    resSlider.max = String(next.length - 1);
    resSlider.value = resSlider.max;
  }

  // Parcellations + projections lists
  let parcs: ParcellationMeta[] = [];
  let projs: ProjectionMeta[] = [];
  let currentRegions: FlatMapResponse["regions"] = [];
  let currentRegionsParcId = "";
  let mapRequest = 0;
  let surfaceRequest = 0;
  let pendingSurface: {
    data: SurfaceLowResResponse;
    version: number;
    parcId: string;
    overlay: "regions" | "myelin";
    surface: "pial" | "inflated" | "sphere" | "midthickness";
  } | null = null;
  let mapController: AbortController | null = null;
  let surfaceController: AbortController | null = null;

  function loadError(e: Error): void {
    if (e.name !== "AbortError") hideProgress(`Failed to load: ${e.message}`);
  }

  function applyPendingSurface(): void {
    const pending = pendingSurface;
    const state = store.getState();
    if (!pending || pending.version !== surfaceRequest || state.parcId !== pending.parcId
      || state.surface !== pending.surface || layer() !== pending.overlay
      || currentRegionsParcId !== pending.parcId) return;
    view3d.setSurface(pending.data, currentRegions, pending.surface);
    sliceControls.refresh();
    pendingSurface = null;
  }

  try {
    parcs = await listParcellations();
    projs = await listProjections();
  } catch (e) {
    status.textContent = `Failed to reach backend: ${(e as Error).message}`;
    return;
  }
  populateAtlases(parcSel, parcs);
  populateSelect(projSel, projs);
  parcSel.value = store.getState().parcId;
  projSel.value = store.getState().projection;
  configureSurfaceOptions(store.getState().parcId);
  configureProjectionOptions(store.getState().parcId);

  renderLegend();

  function layer(): "regions" | "myelin" { return layerSel.value === "myelin" ? "myelin" : "regions"; }
  function isHcp(parcId: string): boolean { return parcId === "HCP32" || parcId === "HCP164"; }
  function nativeAtlas(parcId: string): boolean { return parcId.startsWith("SUIT_") || parcId === "HCP1065"; }
  function configureProjectionOptions(parcId: string): void {
    const meta = parcs.find(p => p.id === parcId);
    const allowed = meta?.projections ?? (isHcp(parcId)
      ? ["hcp_flat", "mollweide", "equirectangular", "robinson", "orthographic"]
      : ["mollweide", "flat_patch", "equirectangular", "robinson", "orthographic"]);
    const current = store.getState().projection;
    populateSelect(projSel, projs.filter(p => allowed.includes(p.id)));
    const desired = allowed.includes(current) ? current : allowed[0];
    projSel.value = desired;
    store.getState().setProjection(desired);
    const native = nativeAtlas(parcId);
    hemisphereControls.style.display = native || view3d.isHeadActive ? "none" : "";
    sliceControls.button.disabled = native || view3d.isHeadActive;
    if (native) {
      view3d.resetSlices(); view3d.setSliceMode("cutaway");
      sliceControls.panel.hidden = true;
      sliceControls.button.setAttribute("aria-expanded", "false");
      flatmap.setShowGrid(false);
      (togGrid.querySelector("input") as HTMLInputElement).checked = false;
    }
    (togGrid.querySelector("input") as HTMLInputElement).disabled = native;
    (layerSel.querySelector('option[value="myelin"]') as HTMLOptionElement).disabled = native;
    view3dTitleText.textContent = view3d.isHeadActive ? "3D Head · Brain surface projection" : parcId === "HCP1065" ? "3D Tracts" : native ? "3D Cerebellum" : "3D Brain";
  }
  function configureSurfaceOptions(parcId: string): void {
    populateSelect(surfSel, nativeAtlas(parcId) ? [{id:"pial", label:parcId === "HCP1065" ? "Tract tubes" : "SUIT native surface"}] : parcId === "HCP164"
      ? [{id:"inflated",label:"Inflated"},{id:"midthickness",label:"Midthickness (folded)"}]
      : [{id:"pial",label:"Pial"},{id:"inflated",label:"Inflated"}]);
    const current = store.getState().surface;
    const desired = Array.from(surfSel.options).some(o => o.value === current) ? current : nativeAtlas(parcId) ? "pial" : "inflated";
    surfSel.value = desired;
    store.getState().setSurface(desired);
  }

  function updateMapDescription(fm: FlatMapResponse): void {
    regionPaletteControls.setEnabled(!fm.scalar);
    mapTitleText.textContent = fm.scalar ? "HCP · Myelin Map" : fm.parc_id === "HCP1065" ? "2D Tract Projection" : fm.parc_id.startsWith("SUIT_") ? "SUIT · Cerebellum Flatmap" : "2D Flat Map";
    exportSvgBtn.textContent = fm.scalar ? "Export PNG" : "Export SVG";
    exportSvgBtn.setAttribute("aria-label", fm.scalar ? "Export PNG" : "Export SVG");
    exportSvgBtn.title = fm.scalar ? "Save the smooth myelin map with its color scale" : "Export editable region contours";
    smoothSlider.disabled = !!fm.scalar || fm.parc_id === "HCP1065";
    smoothSlider.title = fm.scalar ? "Measured myelin uses the native HCP coordinates" : "Boundary smoothing intensity (0 = off)";
    mapSource.hidden = !fm.scalar;
    if (fm.scalar) {
      mapSource.replaceChildren();
      const description = el("span");
      description.textContent = `${fm.scalar.cohort} · native ${fm.scalar.density}k myelin (T1w/T2w) · P4–P96. ${fm.scalar.density === 164 ? "Glasser labels resampled 32k → 164k. " : ""}`;
      const source = el<HTMLAnchorElement>("a");
      source.href = fm.scalar.source;
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      source.textContent = "Data & attribution";
      source.title = fm.scalar.description;
      mapSource.append(description, source);
    } else {
      const meta = parcs.find(p => p.id === fm.parc_id);
      mapSource.hidden = !meta?.source;
      mapSource.replaceChildren();
      if (meta?.source) {
        const description = el("span"); description.textContent = meta.description + " ";
        const source = el<HTMLAnchorElement>("a"); source.href = meta.source;
        source.target = "_blank"; source.rel = "noopener noreferrer"; source.textContent = "Data & attribution";
        mapSource.append(description, source);
      }
    }
  }

  function activateHcpMyelin(): void {
    layerSel.value = "myelin";
    parcSel.value = "HCP164";
    parcSel.dispatchEvent(new Event("change"));
  }
  hcpButton.addEventListener("click", activateHcpMyelin);
  layerSel.addEventListener("change", () => {
    if (layer() === "myelin" && !isHcp(store.getState().parcId)) activateHcpMyelin();
    else refreshAll().catch(loadError);
  });

  // --- selectors ---
  parcSel.addEventListener("change", () => {
    setMapSelectionMode(false);
    setHideOtherRegions(false);
    selectedRegionIds = null;
    regionSearch.value = "";
    regionPopover.hidePopover();
    selectRegionsBtn.disabled = true;
    regionListBtn.disabled = true;
    flatmap.setVisibleRegions(null);
    view3d.setVisibleRegions(null);
    regionCount.hidden = true;
    store.getState().setParcId(parcSel.value);
    configureResolution(parcSel.value);
    configureSurfaceOptions(parcSel.value);
    configureProjectionOptions(parcSel.value);
    if (isHcp(parcSel.value)) {
      projSel.value = "hcp_flat";
      surfSel.value = "inflated";
      store.getState().setProjection("hcp_flat");
      store.getState().setSurface("inflated");
      flatmap.setShowGrid(false);
      (togGrid.querySelector("input") as HTMLInputElement).checked = false;
    } else {
      layerSel.value = "regions";
    }
    showProgress("Loading parcellation…");
    refreshAll().catch(loadError);
  });
  projSel.addEventListener("change", () => {
    if (projSel.value === "hcp_flat" && !isHcp(store.getState().parcId)) {
      parcSel.value = "HCP164";
      parcSel.dispatchEvent(new Event("change"));
      return;
    }
    if (projSel.value === "flat_patch" && isHcp(store.getState().parcId)) {
      store.getState().setProjection("flat_patch");
      parcSel.value = "HCPMMP1";
      parcSel.dispatchEvent(new Event("change"));
      return;
    }
    store.getState().setProjection(projSel.value);
    showProgress(`Reprojecting (${projSel.options[projSel.selectedIndex]?.text ?? projSel.value})…`);
    refreshFlatmap().catch(loadError);
  });
  surfSel.addEventListener("change", () => {
    store.getState().setSurface(surfSel.value as "pial" | "inflated" | "sphere" | "midthickness");
    showProgress("Loading surface…");
    refreshSurface().catch(loadError);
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

  // Bind selectors before fetching the large native mesh, so choices made
  // during startup are handled and supersede the initial map request.
  await refreshAll().catch(loadError);

  function renderInfo(sel: Selection | null): void {
    if (selectingOnMap || selectedRegionIds !== null) {
      const chosen = currentRegions.filter(r => r.vertex_count > 0 && r.rgba[3] > 0
        && !/^(unknown|\?{3}|FreeSurfer_Defined_Medial_Wall)(-(lh|rh))?$/i.test(r.name)
        && (selectedRegionIds === null || selectedRegionIds.has(r.region_id)));
      if (isFunctionalAtlas(store.getState().parcId)) {
        const networks = functionalNetworks(store.getState().parcId, chosen);
        infoTitle.textContent = "Selected Networks";
        infoBody.replaceChildren();
        const summary = el("div", "info-name");
        summary.textContent = `${networks.length} networks selected · L + R`;
        infoBody.appendChild(summary);
        for (const n of networks) {
          const row = el("div", "network-info-row");
          const name = el("div");
          name.textContent = `${n.name} · ${n.abbreviation}`;
          const description = el("div", "network-description");
          description.textContent = n.description;
          row.append(name, description);
          infoBody.appendChild(row);
        }
        return;
      }
      infoTitle.textContent = "Selected Regions";
      infoBody.replaceChildren();
      const summary = el("div", "info-name");
      summary.textContent = `${chosen.length} regions selected`;
      const help = el("div", "info-empty");
      help.textContent = selectingOnMap
        ? hideOtherRegions
          ? "Show others to select more regions. Click a chosen region to remove it."
          : "Click more regions to add them. Click a chosen region again to remove it."
        : "Use Select to add or remove regions on the map.";
      infoBody.append(summary, help);
      for (const region of chosen) {
        const row = el("div", "info-row");
        const name = el("span");
        name.textContent = regionCaption(region);
        row.appendChild(name);
        infoBody.appendChild(row);
      }
      return;
    }
    infoTitle.textContent = isFunctionalAtlas(store.getState().parcId) ? "Selected Network" : "Selected Region";
    if (!sel) {
      infoBody.innerHTML = '<div class="info-empty">No region selected. Click the 3D brain or the 2D map.</div>';
      return;
    }
    const displayStyle=currentRegionStyles.get(sel.regionId);
    const [r, g, b] = displayStyle?.color ?? sel.rgba;
    const hex = `rgb(${(r * 255) | 0},${(g * 255) | 0},${(b * 255) | 0})`;
    infoBody.innerHTML = `
      <div class="info-row"><span class="info-name">${escapeHtml(networkDisplayName(store.getState().parcId, sel.name))}</span></div>
      ${functionalNetworkInfo(store.getState().parcId, sel.name) ? `<div class="network-description">${escapeHtml(functionalNetworkInfo(store.getState().parcId, sel.name)!.description)}</div>` : ""}
      <div class="info-row"><span class="info-swatch" style="background:${displayStyle ? regionStyleCss(displayStyle) : hex}"></span><span>${hex}</span></div>
      <div class="info-row"><span>Hemisphere</span><span>${sel.hemisphere === "whole" ? "Whole geometry" : sel.hemisphere === "lh" ? "Left" : "Right"}</span></div>
      <div class="info-row"><span>Region ID</span><span>${sel.regionId}</span></div>
      <div class="info-row"><span>Vertices</span><span>${sel.vertexCount.toLocaleString()}</span></div>
      <div class="info-actions" style="margin-top: 10px; display: flex; gap: 8px;">
        <button type="button" class="zoom-btn reset-btn focus-region-btn" style="flex: 1; padding: 6px 12px; font-weight: 600;">рџ”Ќ Focus Region</button>
      </div>
    `;
    const btn = infoBody.querySelector(".focus-region-btn");
    if (btn) {
      btn.addEventListener("click", () => {
        flatmap.focusOnRegion(sel.regionId);
        view3d.focusOnRegion(sel.regionId);
      });
    }
  }

  function renderLegend(): void {
    currentRegionStyles=regionPaletteStyles(currentRegions,layer()==="myelin" ? originalRegionPalette : regionPaletteState);
    updateRegionSelector();
    const regions = currentRegions.filter(r => r.vertex_count > 0 && r.rgba[3] > 0
      && !/^(unknown|\?{3}|FreeSurfer_Defined_Medial_Wall)(-(lh|rh))?$/i.test(r.name));
    const left = regions.filter(r => r.hemisphere === "lh").length;
    const right = regions.filter(r => r.hemisphere === "rh").length;
    const networks = functionalNetworks(store.getState().parcId, regions);
    regionCount.textContent = networks.length ? `${networks.length} networks · ${regions.length} hemisphere regions` : `${regions.length} regions · L ${left} · R ${right}`;
    if (nativeAtlas(store.getState().parcId)) regionCount.textContent = `${regions.length} ${store.getState().parcId === "HCP1065" ? "tract bundles" : "cerebellar regions"}`;
    regionCount.setAttribute("aria-label", `${regions.length} atlas regions: ${left} left, ${right} right. Background and unassigned areas excluded.`);
    if (nativeAtlas(store.getState().parcId)) regionCount.setAttribute("aria-label", regionCount.textContent);
    regionCount.hidden = currentRegions.length === 0;
    legendList.innerHTML = "";
    legendTitle.textContent = networks.length ? "Functional Networks · L + R" : "Regions";
    legendList.classList.toggle("network-legend", networks.length > 0);
    if (networks.length) {
      for (const n of networks) legendList.appendChild(networkOption(n));
      return;
    }
    for (const r of currentRegions) {
      const row = el("div", "legend-row");
      row.dataset.regionId = String(r.region_id);
      const sw = el("span", "legend-swatch");
      const [cr, cg, cb] = r.rgba;
      const style=currentRegionStyles.get(r.region_id);
      sw.style.background = style ? regionStyleCss(style) : `rgb(${(cr * 255) | 0},${(cg * 255) | 0},${(cb * 255) | 0})`;
      const nm = el("span", "legend-name");
      nm.textContent = regionCaption(r);
      row.appendChild(sw);
      row.appendChild(nm);
      row.addEventListener("click", () => {
        if (selectingOnMap) {
          toggleRegionOnMap(r.region_id);
          return;
        }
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

  function updateRegionSelector(): void {
    const regions = currentRegions.filter(r => r.vertex_count > 0 && r.rgba[3] > 0
      && !/^(unknown|\?{3}|FreeSurfer_Defined_Medial_Wall)(-(lh|rh))?$/i.test(r.name));
    selectRegionsBtn.disabled = regions.length === 0;
    regionListBtn.disabled = regions.length === 0;
    const count = selectedRegionIds === null ? regions.length : regions.filter(r => selectedRegionIds!.has(r.region_id)).length;
    const functional = isFunctionalAtlas(store.getState().parcId);
    const networks = functionalNetworks(store.getState().parcId, regions);
    const chosen = networks.filter(n => selectedRegionIds === null || n.regions.some(r => selectedRegionIds!.has(r.region_id)));
    selectRegionsBtn.textContent = functional
      ? `${selectingOnMap ? "Selecting" : "Networks"} · ${selectedRegionIds === null ? "All" : chosen.length}`
      : `${selectingOnMap ? "Selecting" : "Select"} · ${selectedRegionIds === null ? "All" : count}`;
    selectRegionsBtn.setAttribute("aria-label", functional ? "Select networks" : "Select regions");
    if (functional) {
      selectRegionsBtn.setAttribute("aria-haspopup", "dialog");
      selectRegionsBtn.setAttribute("aria-expanded", String(regionPopover.matches(":popover-open")));
      if (!selectingOnMap) selectRegionsBtn.setAttribute("popovertarget", regionPopover.id);
      else selectRegionsBtn.removeAttribute("popovertarget");
    } else {
      selectRegionsBtn.removeAttribute("aria-haspopup");
      selectRegionsBtn.removeAttribute("aria-expanded");
      selectRegionsBtn.removeAttribute("popovertarget");
    }
    selectRegionsBtn.title = selectingOnMap ? "Finish selection and show only chosen regions"
      : functional ? "Choose functional networks for both hemispheres" : "Select regions by clicking the map";
    regionPopover.setAttribute("aria-label", functional ? "Select functional networks" : "Select map regions");
    regionSearch.placeholder = functional ? "Search networks…" : "Search regions…";
    regionSearch.setAttribute("aria-label", functional ? "Search networks" : "Search regions");
    networkHelp.hidden = !functional;
    pickNetworksBtn.hidden = !functional;
    networkSource.href = `https://github.com/ThomasYeoLab/CBIG/blob/master/stable_projects/brain_parcellation/Yeo2011_fcMRI_clustering/1000subjects_reference/${store.getState().parcId === "Yeo7" ? 7 : 17}NetworksOrderedNames.csv`;
    selectionHint.hidden = !selectingOnMap;
    selectionHintText.textContent = selectionStatus(count);
    renderInfo(store.getState().selection);
    regionSelectSummary.textContent = functional ? `${chosen.length} / ${networks.length} networks` : `${count} / ${regions.length}`;
    regionOptions.replaceChildren();
    if (functional) {
      for (const n of networks) regionOptions.appendChild(networkOption(n));
      if (legendList.classList.contains("network-legend")) {
        legendList.replaceChildren(...networks.map(n => networkOption(n)));
      }
      filterRegionOptions();
      return;
    }
    for (const region of regions) {
      const row = el<HTMLLabelElement>("label", "region-option");
      row.dataset.name = region.name.toLowerCase();
      const checkbox = el<HTMLInputElement>("input");
      checkbox.type = "checkbox";
      checkbox.checked = selectedRegionIds === null || selectedRegionIds.has(region.region_id);
      const swatch = el("span", "legend-swatch");
      const style=currentRegionStyles.get(region.region_id);
      swatch.style.background = style ? regionStyleCss(style) : `rgb(${region.rgba.slice(0,3).map(c => Math.round(c * 255)).join(",")})`;
      const name = el("span", "legend-name");
      name.textContent = regionCaption(region);
      checkbox.addEventListener("change", () => {
        if (selectedRegionIds === null) selectedRegionIds = new Set(regions.map(r => r.region_id));
        if (checkbox.checked) selectedRegionIds.add(region.region_id);
        else selectedRegionIds.delete(region.region_id);
        applyRegionVisibility();
        selectRegionsBtn.textContent = `${selectingOnMap ? "Selecting" : "Select"} · ${selectedRegionIds.size}`;
        regionSelectSummary.textContent = `${selectedRegionIds.size} / ${regions.length}`;
        selectionHintText.textContent = selectionStatus(selectedRegionIds.size);
        renderInfo(store.getState().selection);
      });
      row.append(checkbox, swatch, name);
      regionOptions.appendChild(row);
    }
    filterRegionOptions();
  }

  function setMapSelectionMode(active: boolean): void {
    selectingOnMap = active;
    if (active && selectedRegionIds === null) {
      setHideOtherRegions(false);
      selectedRegionIds = new Set();
      applyRegionVisibility();
    }
    flatmap.setRegionSelectionMode(active);
    selectRegionsBtn.setAttribute("aria-pressed", String(active));
    selectRegionsBtn.title = active
      ? "Finish selection and show only chosen regions"
      : "Select regions by clicking the map";
    updateRegionSelector();
  }

  function selectionStatus(count: number): string {
    if (isFunctionalAtlas(store.getState().parcId)) {
      const n = functionalNetworks(store.getState().parcId, currentRegions)
        .filter(n => selectedRegionIds === null || n.regions.some(r => selectedRegionIds!.has(r.region_id))).length;
      return `${n} networks selected · L + R${hideOtherRegions ? " · Others hidden" : ""}`;
    }
    return hideOtherRegions
      ? `${count} selected · Others hidden`
      : `${count} selected · Click regions to add / remove`;
  }

  function setHideOtherRegions(hide: boolean): void {
    hideOtherRegions = hide;
    hideOtherRegionsBtn.textContent = hide ? "Show others" : "Hide others";
    hideOtherRegionsBtn.setAttribute("aria-pressed", String(hide));
    hideOtherRegionsBtn.title = hide
      ? "Show other regions to add more to the selection"
      : "Hide unselected regions while keeping Select active";
    flatmap.setHideOtherRegions(hide);
    updateRegionSelector();
  }

  function toggleRegionOnMap(regionId: number): void {
    if (!selectingOnMap) return;
    const region = currentRegions.find(r => r.region_id === regionId);
    if (!region || region.vertex_count <= 0 || region.rgba[3] <= 0
      || /^(unknown|\?{3}|FreeSurfer_Defined_Medial_Wall)(-(lh|rh))?$/i.test(region.name)) return;
    const networks = functionalNetworks(store.getState().parcId, currentRegions);
    const network = networks.find(n => n.regions.some(r => r.region_id === regionId));
    if (network) {
      selectedRegionIds = toggleNetworkRegions(selectedRegionIds, network, networks);
      applyRegionVisibility();
      updateRegionSelector();
      return;
    }
    if (selectedRegionIds === null) {
      selectedRegionIds = new Set(currentRegions.filter(r => r.vertex_count > 0 && r.rgba[3] > 0
        && !/^(unknown|\?{3}|FreeSurfer_Defined_Medial_Wall)(-(lh|rh))?$/i.test(r.name)).map(r => r.region_id));
    }
    if (selectedRegionIds.has(regionId)) selectedRegionIds.delete(regionId);
    else selectedRegionIds.add(regionId);
    applyRegionVisibility();
    updateRegionSelector();
  }

  function applyRegionVisibility(): void {
    flatmap.setVisibleRegions(selectedRegionIds);
    const parcId = store.getState().parcId;
    view3d.setVisibleRegions(isFunctionalAtlas(parcId) || nativeAtlas(parcId) || parcId.startsWith("Schaefer_") ? selectedRegionIds : null);
    const selection = store.getState().selection;
    if (selection && selectedRegionIds !== null && !selectedRegionIds.has(selection.regionId)) {
      store.getState().setSelection(null);
    }
  }

  function networkOption(network: FunctionalNetwork): HTMLElement {
    const row = el("div", "network-option");
    row.dataset.name = `${network.name} ${network.abbreviation} ${network.description} ${network.id}`.toLowerCase();
    const label = el<HTMLLabelElement>("label", "network-option-label");
    label.title = `${network.description} · Yeo #${network.id} · L + R`;
    const checkbox = el<HTMLInputElement>("input");
    checkbox.type = "checkbox";
    const selected = network.regions.filter(r => selectedRegionIds === null || selectedRegionIds.has(r.region_id)).length;
    checkbox.checked = selected === network.regions.length;
    checkbox.indeterminate = selected > 0 && !checkbox.checked;
    checkbox.setAttribute("aria-label", `${network.name} · ${network.abbreviation}`);
    const swatch = el("span", "legend-swatch");
    const style=currentRegionStyles.get(network.regions[0].region_id);
    swatch.style.background = style ? regionStyleCss(style) : `rgb(${network.regions[0].rgba.slice(0,3).map(c=>Math.round(c*255)).join(",")})`;
    const texts = el("span", "network-option-text");
    const name = el("span", "network-name");
    name.textContent = `${network.name} · ${network.abbreviation}`;
    const description = el("span", "network-description");
    description.textContent = `${network.description} · #${network.id}`;
    texts.append(name, description);
    label.append(checkbox, swatch, texts);
    checkbox.addEventListener("change", () => {
      selectedRegionIds = toggleNetworkRegions(selectedRegionIds, network, functionalNetworks(store.getState().parcId, currentRegions));
      applyRegionVisibility();
      updateRegionSelector();
    });
    const only = el<HTMLButtonElement>("button", "zoom-btn reset-btn network-only-btn");
    only.type = "button";
    only.textContent = "Only";
    only.setAttribute("aria-label", `Show only ${network.name}`);
    only.title = `Показать только: ${network.description}`;
    only.addEventListener("click", () => {
      setMapSelectionMode(false);
      selectedRegionIds = new Set(network.regions.map(r=>r.region_id));
      applyRegionVisibility();
      updateRegionSelector();
    });
    row.append(label, only);
    return row;
  }

  function filterRegionOptions(): void {
    const search = regionSearch.value.trim().toLowerCase();
    for (const row of regionOptions.children) {
      const option = row as HTMLElement;
      option.hidden = !option.dataset.name!.includes(search);
    }
  }

  async function loadHeadSurface():Promise<void>{
    const {parcId}=store.getState(),overlay=layer(),key=`${parcId}:${overlay}`;
    if(nativeAtlas(parcId))throw new Error("SUIT and HCP1065 do not describe the cortical scalp. Choose Schaefer, HCP cortical or another cortical atlas.");
    if(headSurfaceKey===key&&view3d.hasHeadSurface)return;
    const version=++headSurfaceRequest;
    view3d.clearHeadSurface();
    const folded=parcId==="HCP32"||parcId==="HCP164"?"midthickness":"pial";
    const data=await getSurfaceLowRes(folded,parcId,0,undefined,overlay);
    if(version!==headSurfaceRequest||store.getState().parcId!==parcId||layer()!==overlay)throw new Error("Atlas changed while loading. Select the head again after the atlas loads.");
    view3d.setHeadSurface(data);headSurfaceKey=key;
  }

  async function refreshAll(): Promise<void> {
    exportSvgBtn.disabled = true;
    const request = ++mapRequest;
    const { parcId, projection, surface } = store.getState();
    const overlay = layer();
    const surfaceVersion = ++surfaceRequest;
    mapController?.abort(); surfaceController?.abort();
    mapController = new AbortController(); surfaceController = new AbortController();
    showProgress("Downloading brain atlas dataset…");
    const [, fm] = await Promise.all([
      getSurfaceLowRes(surface, parcId, 0, undefined, overlay, surfaceController.signal).then(data => {
        // A projection change cancels only the map request. Keep its independent
        // 3D response and apply it when the current atlas's region metadata arrives.
        if (surfaceVersion === surfaceRequest) {
          pendingSurface = { data, version: surfaceVersion, parcId, overlay, surface };
          applyPendingSurface();
        }
      }).catch((error: Error) => {
        // A surface switch cancels its 3D request; the atlas map can still finish.
        if (error.name !== "AbortError") throw error;
      }),
      getFlatMap(parcId, projection, mapResolution, (pct) => {
        if (request === mapRequest) showProgress(`Fetching projection (${projection})…`, pct);
      }, overlay, mapController.signal),
    ]);
    if (request !== mapRequest) return;
    showProgress("Rendering 3D & 2D views…", 95);
    currentRegions = fm.regions;
    currentRegionsParcId = parcId;
    applyPendingSurface();
    flatmap.setData(fm);
    await headControls.refresh();
    updateResolutionControl(fm);
    updateMapDescription(fm);
    renderLegend();
    exportSvgBtn.disabled = false;
    hideProgress();
  }

  async function refreshSurface(): Promise<void> {
    const { parcId, surface } = store.getState();
    const overlay = layer();
    const surfaceVersion = ++surfaceRequest;
    surfaceController?.abort(); surfaceController = new AbortController();
    showProgress("Updating 3D surface mesh…");
    const surf = await getSurfaceLowRes(surface, parcId, 0, (pct) => {
      showProgress("Fetching 3D surface…", pct);
    }, overlay, surfaceController.signal);
    if (surfaceVersion !== surfaceRequest || store.getState().parcId !== parcId || store.getState().surface !== surface || layer() !== overlay) return;
    pendingSurface = { data: surf, version: surfaceVersion, parcId, overlay, surface };
    applyPendingSurface();
    hideProgress();
  }

  async function refreshFlatmap(): Promise<void> {
    exportSvgBtn.disabled = true;
    const request = ++mapRequest;
    mapController?.abort(); mapController = new AbortController();
    const { parcId, projection } = store.getState();
    showProgress(`Calculating ${projection} projection…`);
    const fm = await getFlatMap(parcId, projection, mapResolution, (pct) => {
      if (request === mapRequest) showProgress(`Downloading ${projection} flatmap…`, pct);
    }, layer(), mapController.signal);
    if (request !== mapRequest) return;
    currentRegions = fm.regions;
    currentRegionsParcId = parcId;
    applyPendingSurface();
    flatmap.setData(fm);
    await headControls.refresh();
    updateResolutionControl(fm);
    updateMapDescription(fm);
    renderLegend();
    exportSvgBtn.disabled = false;
    hideProgress();
  }

  async function refreshFlatmapAt(res: number): Promise<void> {
    exportSvgBtn.disabled = true;
    const request = ++mapRequest;
    mapController?.abort(); mapController = new AbortController();
    const { parcId, projection } = store.getState();
    showProgress(`Updating resolution (${(res / 1000).toFixed(0)}k)…`);
    const fm = await getFlatMap(parcId, projection, res, (pct) => {
      if (request === mapRequest) showProgress(`Loading ${(res / 1000).toFixed(0)}k flatmap…`, pct);
    }, layer(), mapController.signal);
    if (request !== mapRequest) return;
    currentRegions = fm.regions;
    currentRegionsParcId = parcId;
    applyPendingSurface();
    flatmap.setData(fm, true);
    updateResolutionControl(fm);
    updateMapDescription(fm);
    renderLegend();
    exportSvgBtn.disabled = false;
    hideProgress();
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
