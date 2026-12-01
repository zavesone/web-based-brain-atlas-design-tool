import { COLOR_TABLES } from "./palette-tables.ts";

export const MYELIN_PALETTES = [
  { id: "hcp", label: "HCP original" },
  { id: "viridis", label: "Viridis" },
  { id: "plasma", label: "Plasma" },
  { id: "inferno", label: "Inferno" },
  { id: "turbo", label: "Turbo" },
  { id: "grayscale", label: "Grayscale" },
] as const;
export type MyelinPaletteId = typeof MYELIN_PALETTES[number]["id"];
const storageKey = "brain-atlas-myelin-palette";
const tables = Object.fromEntries(Object.entries(COLOR_TABLES).map(([name, hex]) => [name,
  hex.trim().split(/\s+/).map(c => [0, 2, 4].map(offset => parseInt(c.slice(offset, offset + 2), 16) / 255)),
]));

export function isMyelinPalette(id: string): id is MyelinPaletteId {
  return MYELIN_PALETTES.some(p => p.id === id);
}

export function storedMyelinPalette(): MyelinPaletteId {
  try {
    const id = localStorage.getItem(storageKey);
    if (id && isMyelinPalette(id)) return id;
  } catch { /* Storage may be unavailable in an embedded browser. */ }
  return "hcp";
}

export function saveMyelinPalette(id: MyelinPaletteId): void {
  try { localStorage.setItem(storageKey, id); } catch { /* Keep the session choice. */ }
}

export function paletteStops(id: MyelinPaletteId, original: number[][]): number[][] {
  return id === "hcp" ? original : id === "grayscale" ? [[0, 0, 0], [1, 1, 1]] : tables[id];
}

export function paletteGradient(stops: number[][]): string {
  return `linear-gradient(to right, ${stops.map((rgb, i) =>
    `rgb(${rgb.map(c => Math.round(c * 255)).join(",")}) ${i / (stops.length - 1) * 100}%`).join(",")})`;
}

/** Recolor measurements on the same fixed scale; missing cortex remains gray. */
export function scalarColorBuffer(
  values: (number | null)[], range: [number, number], stops: number[][], linear = false,
): Float32Array {
  const colors = new Float32Array(values.length * 3);
  const width = range[1] - range[0];
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    const valid = value !== null && Number.isFinite(value) && value > 0;
    const t = valid ? Math.max(0, Math.min(1, (value - range[0]) / width)) * (stops.length - 1) : 0;
    const lo = Math.floor(t), hi = Math.min(lo + 1, stops.length - 1), fraction = t - lo;
    for (let c = 0; c < 3; c++) {
      let color = valid ? stops[lo][c] * (1 - fraction) + stops[hi][c] * fraction : [0.23, 0.25, 0.27][c];
      if (linear) color = color <= 0.04045 ? color / 12.92 : Math.pow((color + 0.055) / 1.055, 2.4);
      colors[i * 3 + c] = color;
    }
  }
  return colors;
}
