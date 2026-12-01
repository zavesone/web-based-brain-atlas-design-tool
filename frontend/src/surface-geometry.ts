import * as THREE from "three";
import type { HemisphereSurface } from "./types";

/** Keep the anatomical mesh and split only faces crossing a label boundary. */
export function createRegionSurfaceGeometry(surface: HemisphereSurface): {
  geometry: THREE.BufferGeometry; regionIds: Int32Array;
} {
  const n = surface.vertices.length;
  const originalPositions = new Float32Array(n * 3);
  surface.vertices.forEach((vertex, i) => originalPositions.set(vertex, i * 3));
  const source = new THREE.BufferGeometry();
  source.setAttribute("position", new THREE.BufferAttribute(originalPositions, 3));
  source.setIndex(surface.faces.flat());
  source.computeVertexNormals();
  const originalNormals = source.getAttribute("normal");
  const labels = surface.vertex_region_ids;
  if (surface.continuous_colors) {
    const colors = new Float32Array(n * 3);
    const color = new THREE.Color();
    for (let i = 0; i < n; i++) {
      color.setRGB(surface.colors[i][0], surface.colors[i][1], surface.colors[i][2], THREE.SRGBColorSpace);
      colors.set([color.r, color.g, color.b], i * 3);
    }
    source.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    source.computeBoundingBox();
    source.computeBoundingSphere();
    return { geometry: source, regionIds: Int32Array.from(labels) };
  }
  let extraVertices = 0, triangleCount = surface.faces.length;
  for (const [a, b, c] of surface.faces) {
    if (labels[a] === labels[b] && labels[b] === labels[c]) continue;
    const threeLabels = labels[a] !== labels[b] && labels[b] !== labels[c] && labels[c] !== labels[a];
    extraVertices += threeLabels ? 9 : 4;
    triangleCount += threeLabels ? 5 : 2;
  }
  const positions = new Float32Array((n + extraVertices) * 3);
  const normals = new Float32Array(positions.length);
  const colors = new Float32Array(positions.length);
  const regionIds = new Int32Array(n + extraVertices);
  const indices = new Uint32Array(triangleCount * 3);
  positions.set(originalPositions);
  normals.set(originalNormals.array);
  const color = new THREE.Color();
  for (let i = 0; i < n; i++) {
    color.setRGB(surface.colors[i][0], surface.colors[i][1], surface.colors[i][2], THREE.SRGBColorSpace);
    colors.set([color.r, color.g, color.b], i * 3);
    regionIds[i] = labels[i];
  }
  source.dispose();
  let nextVertex = n, nextIndex = 0;
  const triangle = (a: number, b: number, c: number) => {
    indices[nextIndex++] = a; indices[nextIndex++] = b; indices[nextIndex++] = c;
  };
  const interpolate = (vertices: number[], regionVertex: number) => {
    const index = nextVertex++;
    for (let axis = 0; axis < 3; axis++) {
      let position = 0, normal = 0;
      for (const vertex of vertices) {
        position += positions[vertex * 3 + axis];
        normal += normals[vertex * 3 + axis];
      }
      positions[index * 3 + axis] = position / vertices.length;
      normals[index * 3 + axis] = normal / vertices.length;
      colors[index * 3 + axis] = colors[regionVertex * 3 + axis];
    }
    regionIds[index] = labels[regionVertex];
    return index;
  };
  for (const face of surface.faces) {
    const [a, b, c] = face;
    if (labels[a] === labels[b] && labels[b] === labels[c]) {
      triangle(a, b, c);
    } else if (labels[a] === labels[b] || labels[b] === labels[c] || labels[c] === labels[a]) {
      const single = labels[a] === labels[b] ? 2 : labels[b] === labels[c] ? 0 : 1;
      const u = face[single], v = face[(single + 1) % 3], w = face[(single + 2) % 3];
      const uv = interpolate([u, v], u), uw = interpolate([u, w], u);
      const vu = interpolate([u, v], v), wu = interpolate([u, w], w);
      triangle(u, uv, uw);
      triangle(v, w, wu); triangle(v, wu, vu);
    } else {
      for (let corner = 0; corner < 3; corner++) {
        const u = face[corner], v = face[(corner + 1) % 3], w = face[(corner + 2) % 3];
        const uv = interpolate([u, v], u), center = interpolate(face, u), uw = interpolate([u, w], u);
        triangle(u, uv, center); triangle(u, center, uw);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { geometry, regionIds };
}
