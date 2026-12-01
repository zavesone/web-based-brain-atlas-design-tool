import type { Brain3DView } from "./view3d";
import type { SliceAxis } from "./slice-geometry";

/** Compact controls within the 3D panel, retaining state when an atlas reloads. */
export function createSliceControls(view: Brain3DView): { button: HTMLButtonElement; panel: HTMLDivElement; refresh: () => void } {
  const panel = document.createElement("div");
  panel.className = "slice-controls";
  panel.id = "brain-slice-controls";
  panel.hidden = true;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "zoom-btn reset-btn slices-button";
  button.textContent = "Slices";
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", panel.id);
  button.addEventListener("click", () => {
    panel.hidden = !panel.hidden;
    button.setAttribute("aria-expanded", String(!panel.hidden));
  });

  const toolbar = document.createElement("div");
  toolbar.className = "slice-toolbar";
  const modeLabel = document.createElement("label");
  modeLabel.className = "slice-mode";
  modeLabel.append("Display ");
  const mode = document.createElement("select");
  mode.setAttribute("aria-label", "Slice display mode");
  for (const [value, text] of [["cutaway", "Cutaway"], ["only", "Slices only"]]) {
    const option = document.createElement("option");
    option.value = value; option.textContent = text; mode.append(option);
  }
  mode.addEventListener("change", () => view.setSliceMode(mode.value as "cutaway" | "only"));
  modeLabel.append(mode);
  const regionsLabel = document.createElement("label");
  regionsLabel.className = "toggle";
  const regions = document.createElement("input");
  regions.type = "checkbox"; regions.checked = true;
  regions.addEventListener("change", () => view.setSliceRegions(regions.checked));
  regionsLabel.append(regions, "Region colors");
  const reset = document.createElement("button");
  reset.type = "button"; reset.className = "zoom-btn reset-btn"; reset.textContent = "Reset slices";
  toolbar.append(modeLabel, regionsLabel, reset);
  panel.append(toolbar);

  const refreshers: Array<() => void> = [];
  for (const [axis, name] of [["z", "Axial"], ["y", "Coronal"], ["x", "Sagittal"]] as const) {
    const row = document.createElement("div");
    row.className = `slice-row slice-axis-${axis}`;
    const label = document.createElement("label");
    label.className = "toggle slice-axis-label";
    const enabled = document.createElement("input");
    enabled.type = "checkbox";
    enabled.setAttribute("aria-label", `Enable ${axis.toUpperCase()} slice`);
    const axisText = document.createElement("span");
    axisText.textContent = `${axis.toUpperCase()} · ${name}`;
    label.append(enabled, axisText);
    const slider = document.createElement("input");
    slider.type = "range"; slider.min = "0"; slider.max = "1000"; slider.step = "1";
    slider.setAttribute("aria-label", `${axis.toUpperCase()} slice position`);
    const value = document.createElement("output");
    value.className = "slice-position";
    const flip = document.createElement("button");
    flip.type = "button"; flip.className = "zoom-btn slice-flip";
    flip.setAttribute("aria-label", `Reverse ${axis.toUpperCase()} clipping side`);
    const align = document.createElement("button");
    align.type = "button"; align.className = "zoom-btn reset-btn"; align.textContent = "View";
    align.title = `Look perpendicular to the ${name.toLowerCase()} slice`;
    align.setAttribute("aria-label", `View ${axis.toUpperCase()} slice head-on`);
    align.addEventListener("click", () => view.lookAlongSlice(axis));
    const refresh = () => {
      const info = view.getSliceInfo(axis);
      enabled.checked = info.enabled; enabled.disabled = !info.ready;
      slider.value = String(Math.round(info.fraction * 1000)); slider.disabled = !info.ready || !info.enabled;
      value.textContent = info.ready ? `${info.position.toFixed(1)} mm` : "—";
      slider.setAttribute("aria-valuetext", `${info.position.toFixed(1)} millimeters`);
      flip.textContent = info.keepLower ? "≤" : "≥";
      flip.title = `Keep coordinates ${info.keepLower ? "below" : "above"} the slice; click to reverse`;
      flip.setAttribute("aria-pressed", String(!info.keepLower));
      flip.disabled = align.disabled = !info.ready || !info.enabled;
      row.classList.toggle("slice-active", info.enabled);
    };
    enabled.addEventListener("change", () => { view.setSlice(axis, { enabled: enabled.checked }); refreshAll(); });
    slider.addEventListener("input", () => { view.setSlice(axis, { fraction: Number(slider.value) / 1000 }); refresh(); });
    flip.addEventListener("click", () => { view.setSlice(axis, { keepLower: !view.getSliceInfo(axis).keepLower }); refresh(); });
    refreshers.push(refresh);
    row.append(label, slider, value, flip, align);
    panel.append(row);
  }
  const note = document.createElement("div");
  note.className = "slice-note";
  panel.append(note);
  function refreshAll(): void {
    for (const refresh of refreshers) refresh();
    const axes: SliceAxis[] = ["z", "y", "x"];
    const enabled = axes.filter(axis => view.getSliceInfo(axis).enabled);
    button.textContent = enabled.length ? `Slices · ${enabled.map(axis => axis.toUpperCase()).join(" + ")}` : "Slices";
    button.classList.toggle("slices-enabled", enabled.length > 0);
    const info = view.getSliceInfo("z");
    mode.disabled = regions.disabled = !info.ready;
    note.textContent = !info.ready ? "Load a surface to use slices." : info.filled
      ? "Cortical ribbon · click a colored zone to select it. Cortex only; no MRI or deep structures."
      : "Surface contours · this surface has no anatomical cortical thickness.";
  }
  reset.addEventListener("click", () => { view.resetSlices(); refreshAll(); });
  refreshAll();
  return { button, panel, refresh: refreshAll };
}
