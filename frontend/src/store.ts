import type { Selection } from "./types";

export interface AppState {
  parcId: string;
  projection: string;
  surface: "pial" | "inflated" | "sphere" | "midthickness";
  selection: Selection | null;
  hoverName: string | null;
  setParcId: (id: string) => void;
  setProjection: (id: string) => void;
  setSurface: (s: "pial" | "inflated" | "sphere" | "midthickness") => void;
  setSelection: (s: Selection | null) => void;
  setHoverName: (n: string | null) => void;
}

type Listener = (state: AppState) => void;

/**
 * Minimal vanilla store implementing the subset of the zustand API used by
 * the app: `getState()`, `subscribe(listener)`, and setter methods that do a
 * shallow merge and notify listeners. No React dependency.
 */
class VanillaStore {
  private state: AppState;
  private listeners: Set<Listener> = new Set();

  constructor() {
    const set = (partial: Partial<AppState>) => {
      this.state = { ...this.state, ...partial };
      for (const l of this.listeners) l(this.state);
    };
    this.state = {
      parcId: "aparc",
      projection: "mollweide",
      surface: "pial",
      selection: null,
      hoverName: null,
      setParcId: (id) => set({ parcId: id, selection: null }),
      setProjection: (id) => set({ projection: id }),
      setSurface: (s: "pial" | "inflated" | "sphere" | "midthickness") => set({ surface: s }),
      setSelection: (s) => set({ selection: s }),
      setHoverName: (n) => set({ hoverName: n }),
    };
  }

  getState(): AppState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export const useStore = new VanillaStore();
