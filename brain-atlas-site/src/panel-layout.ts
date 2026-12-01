export interface PanelHeightControl {
  getHeight(): number;
  getLimits(): [number, number];
  setHeight(height: number): void;
  reset(): void;
}

/** Allocate the available screen height between the two synchronized rows. */
export function fitPanelRows(workspace: HTMLElement, rows: [HTMLElement, HTMLElement]): [PanelHeightControl, PanelHeightControl] {
  const storageKey = "brain-atlas-row-share-v2";
  let share = 0.7;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (typeof saved === "number" && Number.isFinite(saved)) share = saved;
    else {
      const upper = JSON.parse(localStorage.getItem("brain-atlas-view-sizes-v1") ?? "null")?.height;
      const lower = JSON.parse(localStorage.getItem("brain-atlas-info-sizes-v1") ?? "null")?.height;
      if (upper > 0 && lower > 0) share = upper / (upper + lower);
    }
  } catch { /* Layout persistence is optional. */ }
  share = Math.max(0, Math.min(1, share));
  const padding = (row: HTMLElement): number => {
    const style = getComputedStyle(row);
    return parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
  };
  const dimensions = () => {
    const upperPadding = padding(rows[0]);
    const lowerPadding = padding(rows[1]);
    const available = Math.max(0, workspace.clientHeight - upperPadding - lowerPadding);
    const titleHeight = Math.max(...Array.from(rows[0].querySelectorAll<HTMLElement>(".panel-title"), title => title.offsetHeight));
    const minUpper = Math.min(Math.max(200, titleHeight + 60), available * 0.7);
    const minLower = Math.min(140, available * 0.25);
    const upper = Math.max(minUpper, Math.min(available - minLower, available * share));
    return { available, upperPadding, minUpper, minLower, upper };
  };
  const apply = () => {
    const { upper, upperPadding } = dimensions();
    workspace.style.gridTemplateRows = `${upper + upperPadding}px minmax(0, 1fr)`;
  };
  const observer = new ResizeObserver(apply);
  observer.observe(workspace);
  rows[0].querySelectorAll<HTMLElement>(".panel-title").forEach(title => observer.observe(title));
  apply();
  return [0, 1].map(i => ({
    getHeight: () => { const d = dimensions(); return i === 0 ? d.upper : d.available - d.upper; },
    getLimits: (): [number, number] => {
      const d = dimensions();
      return i === 0 ? [d.minUpper, d.available - d.minLower] : [d.minLower, d.available - d.minUpper];
    },
    setHeight: (height: number) => {
      const d = dimensions();
      const upper = i === 0 ? height : d.available - height;
      share = d.available > 0 ? Math.max(d.minUpper, Math.min(d.available - d.minLower, upper)) / d.available : 0.7;
      apply();
      try { localStorage.setItem(storageKey, JSON.stringify(share)); } catch { /* Optional. */ }
    },
    reset: () => {
      share = 0.7;
      apply();
      try { localStorage.setItem(storageKey, JSON.stringify(share)); } catch { /* Optional. */ }
    },
  })) as [PanelHeightControl, PanelHeightControl];
}
