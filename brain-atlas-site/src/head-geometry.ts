import * as THREE from "three";

export type HeadMapping = "uv" | "cylindrical" | "spherical";
export type HeadUpAxis = "y" | "z";

/** Generate wrap coordinates with a split seam, so triangles never cross the texture. */
export function projectedHeadGeometry(source: THREE.BufferGeometry, mapping: HeadMapping,
  up: HeadUpAxis, bounds: THREE.Box3): THREE.BufferGeometry {
  if (mapping === "uv") {
    if (!source.getAttribute("uv")) throw new Error("This model has no UV coordinates. Choose Cylindrical or Spherical.");
    return source.clone();
  }
  const geometry = source.index ? source.toNonIndexed() : source.clone();
  const positions = geometry.getAttribute("position");
  const uv = new Float32Array(positions.count * 2);
  const axis = up === "y" ? 1 : 2;
  const min = bounds.min.getComponent(axis), height = bounds.max.getComponent(axis) - min;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    const vertical = up === "y" ? y : z;
    const depth = up === "y" ? z : -y;
    uv[i * 2] = Math.atan2(depth, x) / (2 * Math.PI) + 0.5;
    uv[i * 2 + 1] = mapping === "cylindrical"
      ? (vertical - min) / Math.max(height, 1e-6)
      : Math.asin(THREE.MathUtils.clamp(vertical / Math.max(Math.hypot(x,y,z),1e-6), -1, 1)) / Math.PI + 0.5;
  }
  for (let i = 0; i < positions.count; i += 3) {
    const values = [uv[i*2], uv[(i+1)*2], uv[(i+2)*2]];
    if (Math.max(...values) - Math.min(...values) > 0.5) {
      for (let j=0;j<3;j++) if (uv[(i+j)*2] < 0.5) uv[(i+j)*2] += 1;
    }
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv,2));
  return geometry;
}

/** Bake nested transforms; reject invalid/empty geometry before replacing a working model. */
export function normalizeHeadModel(root: THREE.Object3D): { geometries: THREE.BufferGeometry[]; hasUV: boolean; bounds: THREE.Box3 } {
  root.updateMatrixWorld(true);
  const geometries: THREE.BufferGeometry[] = [];
  const bounds = new THREE.Box3();
  let vertices = 0;
  try {
    root.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const geometry = object.geometry.clone().applyMatrix4(object.matrixWorld);
      geometries.push(geometry);
      const positions = geometry.getAttribute("position");
      if (!positions || positions.count < 3) throw new Error("The model contains an empty mesh.");
      vertices += positions.count;
      if (vertices > 2_000_000) throw new Error("Model is too detailed. Export a version under 2 million vertices.");
      for (let i=0;i<positions.count;i++) {
        if (![positions.getX(i),positions.getY(i),positions.getZ(i)].every(Number.isFinite)) throw new Error("The model contains invalid coordinates.");
      }
      geometry.computeBoundingBox();
      bounds.union(geometry.boundingBox!);
    });
    if (!geometries.length || bounds.isEmpty()) throw new Error("No mesh found in the model.");
    const center=bounds.getCenter(new THREE.Vector3()), size=bounds.getSize(new THREE.Vector3());
    const extent=Math.max(size.x,size.y,size.z);
    if (!Number.isFinite(extent) || extent < 1e-7) throw new Error("The model has no measurable surface.");
    const scale=180/extent;
    bounds.makeEmpty();
    for (const geometry of geometries) {
      geometry.translate(-center.x,-center.y,-center.z).scale(scale,scale,scale);
      if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();
      geometry.computeBoundingBox(); bounds.union(geometry.boundingBox!);
    }
    return {geometries,hasUV:geometries.every(g=>!!g.getAttribute("uv")),bounds};
  } catch (error) {
    geometries.forEach(g=>g.dispose());
    throw error;
  }
}
