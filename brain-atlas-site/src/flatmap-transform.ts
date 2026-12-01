export interface MapBounds { minX: number; maxX: number; minY: number; maxY: number }

/** One transform for drawing and picking, including rotation and screen-space pan. */
export function createMapTransform(
  bounds: MapBounds, width: number, height: number,
  zoom: number, panX: number, panY: number, angle: number,
) {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const dataW = bounds.maxX - bounds.minX || 1;
  const dataH = bounds.maxY - bounds.minY || 1;
  const rotatedW = Math.abs(cos) * dataW + Math.abs(sin) * dataH;
  const rotatedH = Math.abs(sin) * dataW + Math.abs(cos) * dataH;
  const scale = Math.min(width / rotatedW, height / rotatedH) * zoom * 0.9;
  const cx = (bounds.minX + bounds.maxX) / 2 + (cos * panX + sin * panY) / scale;
  const cy = (bounds.minY + bounds.maxY) / 2 + (sin * panX - cos * panY) / scale;
  return {
    cos, sin, scale, cx, cy, rotatedW, rotatedH,
    toCanvas(u: number, v: number): [number, number] {
      return [(cos * (u - cx) + sin * (v - cy)) * scale + width / 2,
        (sin * (u - cx) - cos * (v - cy)) * scale + height / 2];
    },
    fromCanvas(x: number, y: number): [number, number] {
      const dx = (x - width / 2) / scale, dy = (y - height / 2) / scale;
      return [cx + cos * dx + sin * dy, cy + sin * dx - cos * dy];
    },
  };
}
