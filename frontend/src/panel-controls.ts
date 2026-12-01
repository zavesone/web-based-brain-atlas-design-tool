import type { PanelHeightControl } from "./panel-layout";

/** Resize panel pairs from their edges with a shared row height. */
export function addPanelSizing(
  panels: [HTMLElement, HTMLElement], names: [string, string],
  storageKey: string, initialWidth: number, initialHeight: number,
  minHeight: number, maxHeight: number,
  heightControl?: PanelHeightControl,
): void {
  let width = initialWidth;
  let height = initialHeight;
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (Number.isFinite(saved?.width)) width = clamp(saved.width, 20, 80);
    if (Number.isFinite(saved?.height)) {
      height = clamp(saved.height, minHeight, maxHeight);
    } else if (Array.isArray(saved?.heights)) {
      // Migrate the previous independent panel heights without clipping content.
      const previousHeights = saved.heights.filter((value: unknown) => typeof value === "number" && Number.isFinite(value));
      if (previousHeights.length) height = clamp(Math.max(...previousHeights), minHeight, maxHeight);
    }
  } catch { /* Use defaults if storage is unavailable or invalid. */ }

  const apply = (save = true) => {
    const actualHeight = heightControl?.getHeight() ?? height;
    const limits = heightControl?.getLimits() ?? [minHeight, maxHeight];
    panels.forEach((panel, i) => {
      const share = i === 0 ? width : 100 - width;
      panel.style.flex = `${share} 1 0px`;
      panel.style.height = heightControl ? "100%" : `${height}px`;
      panel.querySelectorAll<HTMLElement>(".panel-resize-handle[role=separator]").forEach((handle) => {
        handle.setAttribute("aria-valuenow", String(handle.dataset.axis === "width" ? Math.round(share) : Math.round(actualHeight)));
        if (handle.dataset.axis === "height") {
          handle.setAttribute("aria-valuemin", String(Math.round(limits[0])));
          handle.setAttribute("aria-valuemax", String(Math.round(limits[1])));
        }
      });
    });
    if (save) {
      try { localStorage.setItem(storageKey, JSON.stringify({ width, height: actualHeight })); } catch { /* Optional persistence. */ }
    }
  };
  const setHeight = (value: number) => {
    if (heightControl) heightControl.setHeight(value);
    else height = clamp(value, minHeight, maxHeight);
  };
  const edges = [
    ["e", "правую границу"], ["w", "левую границу"],
    ["s", "нижнюю границу"], ["n", "верхнюю границу"],
    ["se", "правый нижний угол"], ["sw", "левый нижний угол"],
    ["ne", "правый верхний угол"], ["nw", "левый верхний угол"],
  ];
  panels.forEach((panel, i) => {
    for (const [edge, description] of edges) {
      const handle = document.createElement("div");
      handle.className = `panel-resize-handle resize-${edge}`;
      handle.dataset.edge = edge;
      handle.tabIndex = 0;
      handle.setAttribute("aria-label", `${names[i]}: перетянуть ${description}`);
      handle.title = "Перетяните для изменения размера. Двойной щелчок — сброс.";
      const horizontal = edge.includes("e") || edge.includes("w");
      const vertical = edge.includes("n") || edge.includes("s");
      const cursor = edge.length === 2 ? (edge === "se" || edge === "nw" ? "nwse-resize" : "nesw-resize") : (horizontal ? "ew-resize" : "ns-resize");
      if (edge.length === 1) {
        handle.setAttribute("role", "separator");
        handle.dataset.axis = horizontal ? "width" : "height";
        handle.setAttribute("aria-orientation", horizontal ? "vertical" : "horizontal");
        handle.setAttribute("aria-valuemin", String(horizontal ? 20 : minHeight));
        handle.setAttribute("aria-valuemax", String(horizontal ? 80 : maxHeight));
      } else {
        handle.setAttribute("role", "button");
      }
      let drag: { pointerId: number; x: number; y: number; width: number; height: number; available: number; cursor: string } | null = null;
      const finish = () => {
        if (!drag) return;
        document.body.style.cursor = drag.cursor;
        document.body.classList.remove("panel-resizing");
        handle.classList.remove("is-resizing");
        const pointerId = drag.pointerId;
        drag = null;
        if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
        apply();
      };
      const cancel = () => {
        if (!drag) return;
        width = drag.width;
        setHeight(drag.height);
        finish();
      };
      handle.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || drag) return;
        event.preventDefault();
        event.stopPropagation();
        handle.focus({ preventScroll: true });
        drag = {
          pointerId: event.pointerId, x: event.clientX, y: event.clientY, width, height: heightControl?.getHeight() ?? height,
          available: panels[0].getBoundingClientRect().width + panels[1].getBoundingClientRect().width,
          cursor: document.body.style.cursor,
        };
        handle.setPointerCapture(event.pointerId);
        document.body.style.cursor = cursor;
        document.body.classList.add("panel-resizing");
        handle.classList.add("is-resizing");
      });
      handle.addEventListener("pointermove", (event) => {
        if (!drag || event.pointerId !== drag.pointerId) return;
        if (horizontal) {
          const direction = (edge.includes("e") ? 1 : -1) * (i === 0 ? 1 : -1);
          width = clamp(drag.width + (event.clientX - drag.x) * direction / Math.max(1, drag.available) * 100, 20, 80);
        }
        if (vertical) setHeight(drag.height + (event.clientY - drag.y) * (edge.includes("s") ? 1 : -1));
        apply(false);
      });
      handle.addEventListener("pointerup", finish);
      handle.addEventListener("pointercancel", cancel);
      handle.addEventListener("lostpointercapture", finish);
      handle.addEventListener("dblclick", () => {
        width = initialWidth;
        height = initialHeight;
        heightControl?.reset();
        apply();
      });
      handle.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && drag) { event.preventDefault(); cancel(); return; }
        const dx = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        const dy = event.key === "ArrowDown" ? 10 : event.key === "ArrowUp" ? -10 : 0;
        if ((!horizontal || !dx) && (!vertical || !dy)) return;
        event.preventDefault();
        if (horizontal && dx) width = clamp(width + dx * (edge.includes("e") ? 1 : -1) * (i === 0 ? 1 : -1), 20, 80);
        if (vertical && dy) setHeight((heightControl?.getHeight() ?? height) + dy * (edge.includes("s") ? 1 : -1));
        apply();
      });
      panel.appendChild(handle);
    }
  });
  if (heightControl && panels[0].parentElement) {
    new ResizeObserver(() => apply(false)).observe(panels[0].parentElement);
  }
  apply();
}
