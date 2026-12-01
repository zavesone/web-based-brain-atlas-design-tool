/** An explicit region set takes priority over the single-region inspector focus. */
export function mapFocusRegion(
  focus: boolean, selecting: boolean, regions: ReadonlySet<number> | null, inspectedId: number,
): number {
  return focus && !selecting && regions === null ? inspectedId : 0;
}

export function mapRegionVisible(id: number, regions: ReadonlySet<number> | null, focusedId: number): boolean {
  return regions === null ? focusedId <= 0 || focusedId === id : regions.has(id);
}
