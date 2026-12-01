import * as THREE from "three";

/** Fragment clipping preserves anatomical geometry for normals and section calculations. */
export function attachRegionVisibility(geometry: THREE.BufferGeometry, material: THREE.Material, ids: Int32Array): void {
  geometry.setAttribute("aRegionVisible", new THREE.BufferAttribute(new Float32Array(ids.length).fill(1), 1));
  material.onBeforeCompile = shader => {
    shader.vertexShader = "attribute float aRegionVisible;\nvarying float vRegionVisible;\n" + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>",
      "#include <begin_vertex>\nvRegionVisible = aRegionVisible;");
    shader.fragmentShader = "varying float vRegionVisible;\n" + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace("void main() {", "void main() {\nif (vRegionVisible < 0.5) discard;");
  };
  material.customProgramCacheKey = () => "atlas-region-visibility-v1";
}

export function updateRegionVisibility(geometry: THREE.BufferGeometry, ids: Int32Array, visible: ReadonlySet<number> | null): void {
  const attr = geometry.getAttribute("aRegionVisible") as THREE.BufferAttribute;
  for (let i=0; i<ids.length; i++) attr.setX(i, visible === null || visible.has(ids[i]) ? 1 : 0);
  attr.needsUpdate = true;
}
