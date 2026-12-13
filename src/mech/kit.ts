import * as THREE from 'three';
import { cachedGeo } from '../engine/materials';
import { isUltra } from '../engine/gfxTier';
import { mesh, rbox, xcyl, ycyl, zcyl } from './geometry';
import { mechMats } from './mechMaterials';

/*
 * Engineered components shared by every mech part: joint hubs, hydraulic actuators, louvred vents,
 * fasteners, cable runs and maintenance panels. Each piece is built the same way wherever it appears,
 * so the whole roster reads as hardware from one industrial design language.
 *
 * Fine fasteners and small panels only appear on Medium and up (isUltra); structure (hubs, actuators,
 * vents) is on every tier.
 */

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const _Y = new THREE.Vector3(0, 1, 0);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Hex bolt head facing +Z (rotate the mesh to face elsewhere). */
function boltGeo(r: number): THREE.BufferGeometry {
  return cachedGeo(`bolt:${r3(r)}`, () => {
    const g = new THREE.CylinderGeometry(r, r, r * 0.7, 6);
    g.rotateX(Math.PI / 2);
    return g;
  });
}

export type Axis = 'x' | 'y' | 'z';
const FACE: Record<Axis, THREE.Euler> = { x: new THREE.Euler(0, Math.PI / 2, 0), y: new THREE.Euler(-Math.PI / 2, 0, 0), z: new THREE.Euler(0, 0, 0) };

/** A row of n bolt heads between a and b, facing along axis (sign by `facing`). Medium and up. */
export function boltRow(p: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, n: number, r = 0.035, axis: Axis = 'z', facing: 1 | -1 = 1): void {
  if (!isUltra() || n <= 0) return;
  const M = mechMats();
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    const m = mesh(boltGeo(r), M.bolt, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t, false);
    m.rotation.copy(FACE[axis]);
    if (facing < 0) m.rotation.y += Math.PI;
    p.add(m);
  }
}

/** Bolt circle around an axle (axis 'x' or 'z'), Medium and up. */
export function boltCircle(p: THREE.Object3D, c: THREE.Vector3, radius: number, n: number, axis: 'x' | 'z', r = 0.03): void {
  if (!isUltra()) return;
  const M = mechMats();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const u = Math.cos(a) * radius, v = Math.sin(a) * radius;
    const m = axis === 'x' ? mesh(boltGeo(r), M.bolt, c.x, c.y + u, c.z + v, false) : mesh(boltGeo(r), M.bolt, c.x + u, c.y + v, c.z, false);
    m.rotation.copy(FACE[axis]);
    p.add(m);
  }
}

/**
 * Joint hub on the X axis: a bearing housing, machined end caps, a polished axle and (Medium+) a
 * bolt circle on the outer cap. `side` is which end faces outward (+1 = +X).
 */
export function jointHub(p: THREE.Object3D, x: number, y: number, z: number, r: number, len: number, side: 1 | -1 = 1): void {
  const M = mechMats();
  p.add(mesh(xcyl(r, len, 16), M.frame, x, y, z));
  p.add(mesh(xcyl(r * 0.8, len + 0.08, 16), M.gunmetal, x, y, z));
  p.add(mesh(xcyl(r * 0.34, len + 0.18, 12), M.steel, x, y, z, false));
  boltCircle(p, V(x + side * (len / 2 + 0.045), y, z), r * 0.57, 6, 'x', Math.max(0.022, r * 0.09));
}

/**
 * Static hydraulic actuator from a to b: a barrel with a gland collar, a polished rod and clevis eyes
 * at both ends. Use for linkages that do not change length; animated ones use MechModel's Piston.
 */
export function actuator(p: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number, sleeveFrac = 0.55): void {
  const M = mechMats();
  const dir = b.clone().sub(a);
  const len = dir.length();
  if (len < 0.02) return;
  dir.normalize();
  const g = new THREE.Group();
  g.position.copy(a);
  g.quaternion.setFromUnitVectors(_Y, dir);
  const sl = len * sleeveFrac;
  g.add(mesh(ycyl(r, r, sl, 10), M.steel, 0, sl / 2, 0));
  g.add(mesh(ycyl(r * 1.22, r * 1.22, r * 0.9, 10), M.gunmetal, 0, sl - r * 0.4, 0));
  g.add(mesh(ycyl(r * 0.55, r * 0.55, len - sl + 0.02, 8), M.chrome, 0, sl + (len - sl) / 2, 0, false));
  g.add(mesh(ycyl(r * 1.1, r * 1.1, r * 0.8, 8), M.gunmetal, 0, r * 0.4, 0));
  g.add(mesh(xcyl(r * 0.75, r * 1.5, 8), M.frame, 0, 0, 0, false));
  g.add(mesh(xcyl(r * 0.75, r * 1.5, 8), M.frame, 0, len, 0, false));
  // flatten into the parent so the merge pass can combine it with the rest of the bone
  g.updateMatrix();
  for (const c of [...g.children]) {
    c.applyMatrix4(g.matrix);
    p.add(c);
  }
}

/** Louvred vent facing +Z: dark recess, a frame and n angled slats. Rotate via ry to face sideways. */
export function vent(p: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, n: number, ry = 0, glow?: THREE.Material): void {
  const M = mechMats();
  const g = new THREE.Group();
  g.add(mesh(rbox(w, h, 0.08, 0.02), M.void, 0, 0, 0, false));
  g.add(mesh(rbox(w + 0.06, 0.04, 0.1, 0.012), M.frame, 0, h / 2 + 0.01, 0.01, false));
  g.add(mesh(rbox(w + 0.06, 0.04, 0.1, 0.012), M.frame, 0, -h / 2 - 0.01, 0.01, false));
  if (glow) g.add(mesh(rbox(w * 0.8, h * 0.6, 0.02), glow, 0, 0, 0.02, false));
  const step = h / n;
  for (let i = 0; i < n; i++) {
    const s = mesh(rbox(w * 0.96, 0.025, step * 0.95, 0.008), M.gunmetal, 0, -h / 2 + step * (i + 0.5), 0.05, false);
    s.rotation.x = 0.6;
    g.add(s);
  }
  g.position.set(x, y, z);
  g.rotation.y = ry;
  g.updateMatrix();
  for (const c of [...g.children]) { c.applyMatrix4(g.matrix); p.add(c); }
}

/** Flexible hose or cable bundle along a curve through pts. */
export function cable(p: THREE.Object3D, key: string, pts: THREE.Vector3[], r: number, mat?: THREE.Material): void {
  const M = mechMats();
  const curve = new THREE.CatmullRomCurve3(pts);
  const k = `cable:${key}:${pts.map((v) => `${r3(v.x)},${r3(v.y)},${r3(v.z)}`).join(';')}:${r3(r)}`;
  const m = new THREE.Mesh(cachedGeo(k, () => new THREE.TubeGeometry(curve, Math.max(6, pts.length * 5), r, 6)), mat ?? M.rubber);
  m.castShadow = true;
  m.receiveShadow = true;
  p.add(m);
}

/**
 * Small maintenance hatch facing +Z (Medium and up): a recessed frame, a cover plate, a latch handle
 * and corner screws. Rotate via ry.
 */
export function hatch(p: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, cover: THREE.Material, ry = 0): void {
  if (!isUltra()) return;
  const M = mechMats();
  const g = new THREE.Group();
  g.add(mesh(rbox(w + 0.05, h + 0.05, 0.03, 0.01), M.void, 0, 0, 0, false));
  g.add(mesh(rbox(w, h, 0.05, 0.015), cover, 0, 0, 0.012, false));
  g.add(mesh(rbox(w * 0.36, 0.035, 0.04, 0.01), M.steel, 0, -h * 0.22, 0.045, false));
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(mesh(boltGeo(0.018), M.bolt, sx * (w / 2 - 0.04), sy * (h / 2 - 0.04), 0.04, false));
  g.position.set(x, y, z);
  g.rotation.y = ry;
  g.updateMatrix();
  for (const c of [...g.children]) { c.applyMatrix4(g.matrix); p.add(c); }
}

/** Sensor lens facing +Z: a machined bezel, dark glass and a small emissive pupil. */
export function lens(p: THREE.Object3D, x: number, y: number, z: number, r: number, glow: THREE.Material, depth = 0.12): void {
  const M = mechMats();
  p.add(mesh(zcyl(r * 1.25, r * 1.35, depth, 16), M.gunmetal, x, y, z));
  p.add(mesh(zcyl(r, r, depth + 0.02, 16), M.glass, x, y, z + 0.01, false));
  p.add(mesh(zcyl(r * 0.42, r * 0.42, 0.02, 12), glow, x, y, z + depth / 2 + 0.012, false));
}

export { V };
