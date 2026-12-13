import * as THREE from 'three';

/**
 * Soft contact shadows for a mech: one blob under the frame and one under each foot, in a single
 * draw call. Shadow maps miss the tight darkening where steel meets the ground (and Performance has
 * no shadow map at all), so this grounds the frame on every tier. The quads live in the mech's root
 * space at y = 0, which is the ground plane the legs plant on.
 */
let tex: THREE.Texture | null = null;
function blobTexture(): THREE.Texture {
  if (tex) return tex;
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  tex = new THREE.CanvasTexture(c);
  return tex;
}

export class ContactShadow {
  readonly mesh: THREE.Mesh;
  private pos: THREE.BufferAttribute;
  private col: THREE.BufferAttribute;
  private readonly tmp = new THREE.Vector3();

  /** strength: peak darkness (stronger where there is no real shadow map). */
  constructor(private bodyW: number, private bodyD: number, private footR: number, private footH: number, private strength: number) {
    const geo = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(12 * 3), 3);
    this.col = new THREE.BufferAttribute(new Float32Array(12 * 4), 4);
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.col.setUsage(THREE.DynamicDrawUsage);
    const uv = new Float32Array(12 * 2), idx: number[] = [];
    for (let q = 0; q < 3; q++) {
      uv.set([0, 0, 1, 0, 1, 1, 0, 1], q * 8);
      const o = q * 4;
      idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
    }
    geo.setAttribute('position', this.pos);
    geo.setAttribute('color', this.col);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 8);
    const mat = new THREE.MeshBasicMaterial({
      color: '#000000', alphaMap: blobTexture(), vertexColors: true, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false, fog: true,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.renderOrder = 1;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.userData.noMerge = true;
    this.mesh.userData.noAO = true;
    this.mesh.frustumCulled = false;
  }

  private quad(q: number, x: number, z: number, hw: number, hd: number, a: number): void {
    const p = this.pos.array as Float32Array, c = this.col.array as Float32Array;
    const y = 0.03, o = q * 12;
    p.set([x - hw, y, z - hd, x + hw, y, z - hd, x + hw, y, z + hd, x - hw, y, z + hd], o);
    for (let i = 0; i < 4; i++) c.set([0, 0, 0, a], (q * 4 + i) * 4);
  }

  /** root: the mech's root group; feet: foot groups; air: 0 grounded .. 1 airborne. */
  update(root: THREE.Object3D, feet: THREE.Object3D[], air: number): void {
    const ground = 1 - air;
    this.quad(0, 0, 0.1, this.bodyW, this.bodyD, this.strength * 0.75 * ground);
    for (let i = 0; i < 2; i++) {
      const f = feet[i];
      if (!f) { this.quad(1 + i, 0, 0, 0, 0, 0); continue; }
      f.updateWorldMatrix(true, false);
      const lp = root.worldToLocal(this.tmp.setFromMatrixPosition(f.matrixWorld));
      // a lifted foot's shadow spreads and fades
      const h = Math.max(0, lp.y - this.footH - 0.1);
      const r = this.footR * (1 + h * 0.5);
      this.quad(1 + i, lp.x, lp.z + 0.2, r, r * 1.35, this.strength * ground / (1 + h * 2.5));
    }
    this.pos.needsUpdate = true;
    this.col.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
