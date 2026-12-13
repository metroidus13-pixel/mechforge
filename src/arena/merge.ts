import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Merge every static mesh in an arena group into one mesh per material and shadow setting.
 * Arenas are built from hundreds of boxes; merging cuts draw calls from hundreds to a few dozen.
 * Meshes flagged `userData.dynamic` (blinking lights, the sky) are left alone.
 */
export function mergeStatic(group: THREE.Group): { before: number; after: number } {
  group.updateMatrixWorld(true);
  const buckets = new Map<string, { mat: THREE.Material; cast: boolean; recv: boolean; geos: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }>();
  let before = 0;
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    before++;
    // instanced meshes are already one draw call; merging would keep only the base shape at the origin
    if (m.userData.dynamic || (m as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material) || m.children.length) return;
    const mat = m.material as THREE.Material;
    if ((mat as THREE.ShaderMaterial).isShaderMaterial) return;
    const g = m.geometry.index ? m.geometry : mergeVertices(m.geometry);
    if (!g.index || !g.attributes.position || !g.attributes.normal || !g.attributes.uv) return;
    const key = `${mat.uuid}|${m.castShadow ? 1 : 0}|${m.receiveShadow ? 1 : 0}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { mat, cast: m.castShadow, recv: m.receiveShadow, geos: [], meshes: [] }));
    const cg = new THREE.BufferGeometry();
    cg.setIndex(g.index.clone());
    for (const name of ['position', 'normal', 'uv'] as const) cg.setAttribute(name, g.attributes[name].clone());
    cg.applyMatrix4(m.matrixWorld);
    b.geos.push(cg);
    b.meshes.push(m);
  });
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert();
  for (const b of buckets.values()) {
    if (b.meshes.length < 2) { b.geos.forEach((g) => g.dispose()); continue; }
    const merged = mergeGeometries(b.geos, false);
    b.geos.forEach((g) => g.dispose());
    if (!merged) continue;
    merged.applyMatrix4(inv);
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.recv;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    for (const m of b.meshes) {
      m.removeFromParent();
      if (!m.geometry.userData.shared) m.geometry.dispose();
    }
  }
  let after = 0;
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh) after++; });
  return { before, after };
}
