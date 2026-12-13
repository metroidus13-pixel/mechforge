import * as THREE from 'three';
import { canvasTexture } from '../engine/materials';

/**
 * Ground scatter for Medium and up: instanced, non-colliding pebbles, talus and dry grass.
 * Each call is one draw call (plus one shadow pass where it casts). Callers must use their own
 * random stream, never the arena's layout rng, so collision layouts match on every tier.
 */
export type Rand = () => number;

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

export function instanced(group: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], cast: boolean): THREE.InstancedMesh | null {
  if (!list.length) return null;
  const im = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((m, i) => im.setMatrixAt(i, m));
  im.castShadow = cast;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  im.userData.dynamic = true; // mergeStatic must not fold an instanced mesh into a plain one
  group.add(im);
  return im;
}

/** A rock-like transform: random tumble, squashed, half sunk into the ground. */
export function rockMatrix(x: number, z: number, size: number, rand: Rand, y0 = 0): THREE.Matrix4 {
  _e.set(rand() * 3, rand() * 6.3, rand() * 3);
  _q.setFromEuler(_e);
  _s.set(size * (0.8 + rand() * 0.5), size * (0.45 + rand() * 0.35), size * (0.8 + rand() * 0.5));
  _p.set(x, y0 + size * 0.18, z);
  return _m.compose(_p, _q, _s).clone();
}

/** Gaussian-ish offset (sum of uniforms), for clumped patches. */
export const blob = (rand: Rand, r: number): number => (rand() + rand() + rand() - 1.5) * r * 0.9;

let tuftGeo: THREE.BufferGeometry | null = null;
/** Three crossed blades-of-grass cards, 1 m wide and 1 m tall, base at y = 0. */
function tuftGeometry(): THREE.BufferGeometry {
  if (tuftGeo) return tuftGeo;
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(1, 1);
    p.translate(0, 0.5, 0);
    p.rotateY((i / 3) * Math.PI);
    parts.push(p);
  }
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  let off = 0;
  for (const p of parts) {
    pos.push(...(p.attributes.position.array as Float32Array));
    uv.push(...(p.attributes.uv.array as Float32Array));
    // normals point up, so the cards shade like the ground they grow from, not like walls
    for (let k = 0; k < p.attributes.position.count; k++) nor.push(0, 1, 0);
    idx.push(...Array.from(p.index!.array as Uint16Array, (v) => v + off));
    off += p.attributes.position.count;
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  g.userData.shared = true;
  tuftGeo = g;
  return g;
}

/** Alpha-tested dry grass material: tapered blades drawn on a canvas, tinted per arena. */
export function grassMaterial(base: string, tip: string): THREE.MeshStandardMaterial {
  const tex = canvasTexture(128, (g, s) => {
    g.clearRect(0, 0, s, s);
    for (let i = 0; i < 26; i++) {
      const x = s * (0.12 + Math.random() * 0.76), h = s * (0.45 + Math.random() * 0.52), lean = (Math.random() - 0.5) * s * 0.35, w = 2 + Math.random() * 3;
      const grad = g.createLinearGradient(0, s, 0, s - h);
      grad.addColorStop(0, base);
      grad.addColorStop(1, tip);
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(x - w, s);
      g.quadraticCurveTo(x + lean * 0.3, s - h * 0.5, x + lean, s - h);
      g.quadraticCurveTo(x + lean * 0.3 + w * 0.3, s - h * 0.5, x + w, s);
      g.closePath();
      g.fill();
    }
  });
  const m = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 1, metalness: 0 });
  m.addEventListener('dispose', () => tex.dispose());
  return m;
}

/** Clumps of grass tufts around the given centres. */
export function grassClumps(group: THREE.Group, mat: THREE.Material, centres: [number, number][], rand: Rand, perClump = 7, size = 1): THREE.InstancedMesh | null {
  const list: THREE.Matrix4[] = [];
  for (const [cx, cz] of centres) {
    const n = Math.max(2, Math.round(perClump * (0.5 + rand())));
    for (let k = 0; k < n; k++) {
      const sz = size * (0.45 + rand() * 0.7);
      _e.set((rand() - 0.5) * 0.25, rand() * 6.3, (rand() - 0.5) * 0.25);
      _q.setFromEuler(_e);
      _s.set(sz * (0.8 + rand() * 0.6), sz, sz * (0.8 + rand() * 0.6));
      _p.set(cx + blob(rand, 1.6), 0, cz + blob(rand, 1.6));
      list.push(_m.compose(_p, _q, _s).clone());
    }
  }
  return instanced(group, tuftGeometry(), mat, list, false);
}

/** Soft, blotchy ground-tint patches (wind-blown sand, gravel beds) to break up a large flat floor. */
export function patchMaterial(rgb: string, strength: number): THREE.MeshStandardMaterial {
  const tex = canvasTexture(256, (g, s) => {
    g.clearRect(0, 0, s, s);
    for (let i = 0; i < 40; i++) {
      const r = s * (0.08 + Math.random() * 0.2), x = s / 2 + blob(Math.random, s * 0.28), y = s / 2 + blob(Math.random, s * 0.28);
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `rgba(${rgb},${strength * (0.4 + Math.random() * 0.6)})`);
      grad.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    }
    // fine grain so a patch reads as gravel or drift, not a smudge
    const img = g.getImageData(0, 0, s, s);
    for (let i = 3; i < img.data.length; i += 4) img.data[i] *= 0.65 + Math.random() * 0.7;
    g.putImageData(img, 0, 0);
  });
  const m = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: 1, metalness: 0 });
  m.addEventListener('dispose', () => tex.dispose());
  return m;
}
