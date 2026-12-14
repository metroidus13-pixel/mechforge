import * as THREE from 'three';
import type { WeaponDef } from '../mech/types';
import { cachedGeo, glowMaterial, mats } from '../engine/materials';
import { group, mesh, plate, rbox, sphere, torusZ, xcyl, ycyl, zcyl } from '../mech/geometry';
import { mechMats } from '../mech/mechMaterials';
import { isUltra } from '../engine/gfxTier';

/*
 * Weapons held in a hand.
 *
 * Guns: the origin is the top of the pistol grip (where the hand's fist ends), the barrel points along +Z and the grip
 * rakes down and back by GUN_RAKE, so a hand holding it bends its wrist down a little, like a real pistol grip.
 * Blades: the origin is the top of the fist too; the blade rises along +Y with its edge facing +Z and the hilt runs
 * down through the fist. Daggers are held reversed: their origin is the bottom of the fist and the blade points down.
 */

export const GUN_RAKE = 0.28;

export interface HeldParts {
  group: THREE.Group;
  muzzle: THREE.Object3D;
  barrel: THREE.Object3D;
  blade?: THREE.Object3D;
  mag?: THREE.Object3D;
  pump?: THREE.Object3D;
  grip: 'gun' | 'fist' | 'reverse';
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** The pistol grip: a raked block with a rubber wrap, a frame spine and a base plate. */
function pistolGrip(g: THREE.Object3D, len: number, w = 0.13, d = 0.16): void {
  const M = mats(), K = mechMats();
  const grip = group(0, 0, 0, 'grip');
  grip.rotation.x = GUN_RAKE;
  grip.add(mesh(rbox(w, len, d, 0.04), K.rubber, 0, -len / 2, 0));
  grip.add(mesh(rbox(w * 0.6, len * 0.92, 0.05, 0.015), M.frame, 0, -len / 2, -d / 2 - 0.01)); // back strap
  grip.add(mesh(rbox(w * 1.1, 0.04, d * 1.1, 0.015), M.gunmetal, 0, -len - 0.01, 0));
  g.add(grip);
}

/** Trigger guard: a loop in front of the grip (the index finger rests inside it). */
function triggerGuard(g: THREE.Object3D, z0: number, len: number, drop: number): void {
  const M = mats();
  g.add(mesh(rbox(0.035, 0.035, len, 0.01), M.gunmetal, 0, -drop, z0 + len / 2));
  g.add(mesh(rbox(0.035, drop, 0.035, 0.01), M.gunmetal, 0, -drop / 2, z0 + len));
  g.add(mesh(rbox(0.02, drop * 0.6, 0.03, 0.006), M.chrome, 0, -drop * 0.35, z0 + len * 0.35)); // trigger blade
}

function vents(g: THREE.Object3D, n: number, x: number, y: number, z0: number, step: number, h: number): void {
  const M = mats();
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) g.add(mesh(rbox(0.012, h, 0.05, 0.004), M.darkMetal, s * x, y, z0 + i * step, false));
}

export function buildHeldGun(w: WeaponDef, paint: THREE.Material, fistH: number): HeldParts {
  const M = mats(), K = mechMats();
  const glow = glowMaterial(w.color, 4);
  const g = group(0, 0, 0, `weapon:${w.id}`);
  const barrel = group(0, 0, 0, 'barrel'); // the part that cycles on each shot (bolt, slide)
  g.add(barrel);
  const muzzle = new THREE.Object3D();
  const gripLen = Math.max(0.42, fistH * 1.12);
  let mag: THREE.Object3D | undefined;
  let pump: THREE.Object3D | undefined;
  pistolGrip(g, gripLen);
  switch (w.category) {
    case 'assaultRifle': {
      // battle rifle: receiver, ribbed handguard, long barrel with a brake, a curved magazine and an optic
      g.add(mesh(rbox(0.2, 0.28, 1.0, 0.04), M.gunmetal, 0, 0.15, 0.06));
      g.add(mesh(plate(0.24, 0.13, 0.94, 0.05, 0.1), paint, 0, 0.33, 0.08));
      g.add(mesh(rbox(0.23, 0.22, 0.78, 0.05), paint, 0, 0.19, 0.95));
      vents(g, 5, 0.118, 0.19, 0.68, 0.13, 0.12);
      g.add(mesh(rbox(0.06, 0.04, 1.3, 0.01), M.darkMetal, 0, 0.41, 0.55)); // top rail
      g.add(mesh(zcyl(0.045, 0.05, 0.8, 12), M.barrel, 0, 0.2, 1.62));
      g.add(mesh(zcyl(0.075, 0.075, 0.2, 8), M.gunmetal, 0, 0.2, 2.0));
      for (const s of [-1, 1]) g.add(mesh(rbox(0.02, 0.05, 0.12, 0.006), M.darkMetal, s * 0.078, 0.2, 2.0, false));
      // optic with a lit lens
      g.add(mesh(rbox(0.11, 0.11, 0.3, 0.03), M.darkMetal, 0, 0.48, 0.14));
      g.add(mesh(zcyl(0.04, 0.04, 0.01, 10), glowMaterial(w.color, 2.5), 0, 0.48, 0.3, false));
      // stub stock over the wrist
      g.add(mesh(rbox(0.16, 0.2, 0.34, 0.04), M.frame, 0, 0.24, -0.6));
      g.add(mesh(rbox(0.18, 0.26, 0.06, 0.02), K.rubber, 0, 0.24, -0.79));
      // bolt on the side of the receiver: cycles with each shot
      barrel.add(mesh(rbox(0.05, 0.07, 0.24, 0.015), M.chrome, 0.11, 0.2, 0.1));
      triggerGuard(g, 0.02, 0.24, 0.14);
      // magazine: curved, raked forward
      mag = group(0, 0.02, 0.42, 'mag');
      const m1 = mesh(rbox(0.13, 0.34, 0.2, 0.03), M.darkMetal, 0, -0.17, 0);
      const m2 = mesh(rbox(0.13, 0.24, 0.19, 0.03), M.darkMetal, 0, -0.4, 0.07);
      m2.rotation.x = -0.35;
      mag.add(m1, m2, mesh(rbox(0.14, 0.03, 0.21, 0.01), M.hazard, 0, -0.52, 0.11, false));
      mag.rotation.x = -0.16;
      g.add(mag);
      muzzle.position.set(0, 0.2, 2.12);
      break;
    }
    case 'smg': {
      // machine pistol: a compact receiver, a perforated barrel shroud and the magazine in the grip
      g.add(mesh(rbox(0.18, 0.26, 0.66, 0.04), M.gunmetal, 0, 0.14, 0.1));
      g.add(mesh(plate(0.2, 0.1, 0.6, 0.04, 0.1), paint, 0, 0.3, 0.1));
      g.add(mesh(zcyl(0.07, 0.07, 0.36, 12), M.darkMetal, 0, 0.17, 0.6));
      for (let i = 0; i < 4; i++) g.add(mesh(torusZ(0.072, 0.012), M.gunmetal, 0, 0.17, 0.46 + i * 0.09, false));
      g.add(mesh(zcyl(0.035, 0.035, 0.14, 10), M.barrel, 0, 0.17, 0.84));
      // folding wire stock, folded over the top
      g.add(mesh(rbox(0.02, 0.02, 0.5, 0.005), M.chrome, 0.07, 0.31, -0.15));
      g.add(mesh(rbox(0.02, 0.02, 0.5, 0.005), M.chrome, -0.07, 0.31, -0.15));
      g.add(mesh(rbox(0.16, 0.08, 0.03, 0.01), M.frame, 0, 0.31, -0.41));
      barrel.add(mesh(rbox(0.05, 0.05, 0.16, 0.012), M.chrome, 0, 0.3, 0.05)); // cocking knob on top
      triggerGuard(g, 0.02, 0.2, 0.12);
      // the magazine slides up through the grip; its base plate shows below the fist
      mag = group(0, 0, 0, 'mag');
      mag.rotation.x = GUN_RAKE;
      mag.add(mesh(rbox(0.09, gripLen + 0.2, 0.11, 0.02), M.darkMetal, 0, -(gripLen + 0.2) / 2 + 0.05, 0.005));
      mag.add(mesh(rbox(0.12, 0.04, 0.15, 0.01), M.hazard, 0, -gripLen - 0.15, 0.005, false));
      g.add(mag);
      muzzle.position.set(0, 0.17, 0.92);
      break;
    }
    case 'shotgun': {
      // double-barrel pump gun: heavy receiver, heat shield, a pump forend under the barrels, shell carrier
      g.add(mesh(rbox(0.26, 0.32, 0.9, 0.05), M.gunmetal, 0, 0.17, 0.08));
      g.add(mesh(plate(0.3, 0.12, 0.88, 0.05, 0.1), paint, 0, 0.36, 0.1));
      for (const s of [-1, 1]) g.add(mesh(zcyl(0.07, 0.07, 1.3, 14), M.barrel, s * 0.075, 0.24, 1.15));
      g.add(mesh(rbox(0.3, 0.06, 1.0, 0.02), paint, 0, 0.33, 1.15)); // heat shield over the barrels
      for (const s of [-1, 1]) g.add(mesh(torusZ(0.072, 0.02), M.gunmetal, s * 0.075, 0.24, 1.8, false));
      // shell carrier on the receiver side
      for (let i = 0; i < 4; i++) g.add(mesh(xcyl(0.035, 0.06, 8), M.hazard, 0.15, 0.13, -0.18 + i * 0.09, false));
      g.add(mesh(rbox(0.16, 0.2, 0.3, 0.04), M.frame, 0, 0.22, -0.52)); // stub stock
      triggerGuard(g, 0.02, 0.24, 0.14);
      pump = group(0, 0, 0, 'pump');
      pump.add(mesh(rbox(0.28, 0.16, 0.46, 0.05), M.darkMetal, 0, 0.1, 1.0));
      for (let i = 0; i < 4; i++) pump.add(mesh(rbox(0.29, 0.02, 0.03, 0.005), K.rubber, 0, 0.18, 0.84 + i * 0.1, false));
      g.add(pump);
      muzzle.position.set(0, 0.24, 1.85);
      break;
    }
    case 'sniper': {
      // railgun: long receiver, twin rails with coils, a scope, a slug magazine and a raised skeleton stock
      g.add(mesh(rbox(0.22, 0.34, 1.2, 0.05), M.gunmetal, 0, 0.18, 0.05));
      g.add(mesh(plate(0.26, 0.14, 1.1, 0.05, 0.12), paint, 0, 0.38, 0.05));
      for (const s of [-1, 1]) g.add(mesh(rbox(0.04, 0.16, 2.3, 0.012), M.frame, s * 0.08, 0.2, 1.8));
      g.add(mesh(zcyl(0.045, 0.05, 2.4, 12), M.barrel, 0, 0.2, 1.85));
      for (let i = 0; i < 5; i++) g.add(mesh(torusZ(0.1, 0.022), i % 2 ? M.gunmetal : glow, 0, 0.2, 0.9 + i * 0.42, false));
      g.add(mesh(zcyl(0.08, 0.08, 0.18, 10), M.gunmetal, 0, 0.2, 3.02));
      g.add(mesh(zcyl(0.08, 0.08, 0.66, 14), M.darkMetal, 0, 0.56, 0.1)); // scope
      g.add(mesh(zcyl(0.06, 0.06, 0.012, 12), glowMaterial(w.color, 3), 0, 0.56, 0.44, false));
      for (const z of [-0.08, 0.28]) g.add(mesh(rbox(0.05, 0.12, 0.05, 0.01), M.frame, 0, 0.45, z));
      // skeleton stock raised above the forearm
      g.add(mesh(rbox(0.06, 0.06, 0.8, 0.015), M.frame, 0, 0.34, -0.85));
      g.add(mesh(rbox(0.06, 0.06, 0.7, 0.015), M.frame, 0, 0.16, -0.82).rotateX(-0.22));
      g.add(mesh(rbox(0.16, 0.34, 0.08, 0.02), K.rubber, 0, 0.26, -1.26));
      barrel.add(mesh(rbox(0.06, 0.08, 0.3, 0.015), M.chrome, 0.12, 0.24, -0.15)); // bolt
      triggerGuard(g, 0.02, 0.24, 0.14);
      mag = group(0, 0.02, 0.36, 'mag');
      mag.add(mesh(rbox(0.16, 0.3, 0.24, 0.03), M.darkMetal, 0, -0.15, 0));
      mag.add(mesh(rbox(0.17, 0.03, 0.25, 0.01), glowMaterial(w.color, 2), 0, -0.22, 0, false));
      g.add(mag);
      muzzle.position.set(0, 0.2, 3.12);
      break;
    }
    case 'energyRifle':
    default: {
      if (w.id === 'er_lantern') {
        // Lamplighter lantern: a caged amber core carried at the front of a slim rifle body
        g.add(mesh(rbox(0.2, 0.28, 0.9, 0.05), M.gunmetal, 0, 0.16, 0.05));
        g.add(mesh(plate(0.24, 0.12, 0.84, 0.05, 0.1), paint, 0, 0.33, 0.05));
        g.add(mesh(sphere(0.16, 16), glow, 0, 0.2, 0.86, false));
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          g.add(mesh(rbox(0.025, 0.025, 0.46, 0.006), M.gunmetal, Math.cos(a) * 0.2, 0.2 + Math.sin(a) * 0.2, 0.86));
        }
        for (const z of [0.62, 1.1]) g.add(mesh(torusZ(0.21, 0.03), M.gunmetal, 0, 0.2, z));
        g.add(mesh(zcyl(0.06, 0.08, 0.3, 10), M.gunmetal, 0, 0.2, 1.28));
        g.add(mesh(ycyl(0.03, 0.03, 0.22, 8), M.chrome, 0, 0.44, 0.86)); // carry ring post
        g.add(mesh(torusZ(0.07, 0.015), M.chrome, 0, 0.55, 0.86).rotateY(Math.PI / 2));
        triggerGuard(g, 0.02, 0.22, 0.13);
        barrel.add(mesh(rbox(0.04, 0.06, 0.2, 0.012), M.chrome, 0.11, 0.2, 0.0));
        muzzle.position.set(0, 0.2, 1.45);
        break;
      }
      // plasma rifle: a sculpted shell, a glowing cell under the barrel, focusing rings
      const s = w.size >= 2 ? 1.12 : 1;
      g.add(mesh(plate(0.24 * s, 0.3 * s, 1.15 * s, 0.1, 0.1), paint, 0, 0.17 * s, 0.25));
      g.add(mesh(rbox(0.18 * s, 0.2 * s, 0.9 * s, 0.04), M.gunmetal, 0, 0.12, 0.2));
      g.add(mesh(rbox(0.12 * s, 0.1 * s, 0.7 * s, 0.03), glow, 0, 0.02, 0.45, false)); // cell
      g.add(mesh(zcyl(0.06 * s, 0.075 * s, 0.9 * s, 12), M.gunmetal, 0, 0.2 * s, 1.1 * s));
      const rings = w.size >= 2 ? 4 : 3;
      for (let i = 0; i < rings; i++) g.add(mesh(torusZ(0.11 * s, 0.022 * s), glow, 0, 0.2 * s, 0.78 * s + i * 0.2 * s, false));
      g.add(mesh(zcyl(0.1 * s, 0.07 * s, 0.16 * s, 10), M.frame, 0, 0.2 * s, 1.6 * s));
      if (w.size >= 2) for (const sx of [-1, 1]) g.add(mesh(zcyl(0.03, 0.03, 0.7, 8), M.chrome, sx * 0.14, 0.3 * s, 1.0)); // twin field rails
      g.add(mesh(rbox(0.15, 0.18, 0.3, 0.04), M.frame, 0, 0.2, -0.5)); // stub stock
      triggerGuard(g, 0.02, 0.22, 0.13);
      barrel.add(mesh(rbox(0.04, 0.05, 0.16, 0.012), glowMaterial(w.color, 2.5), 0.12 * s, 0.17 * s, 0.0, false)); // charge indicator
      muzzle.position.set(0, 0.2 * s, 1.7 * s);
      break;
    }
  }
  g.add(muzzle);
  return { group: g, muzzle, barrel, mag, pump, grip: 'gun' };
}

/* ───────────────────────── blades ───────────────────────── */

interface Station { u: number; w: number; th: number; cz?: number }

/**
 * A blade lofted along +Y from cross-sections (width along Z with the edge at +Z, thickness along X). Single-edged
 * sections have a spine at -Z; double-edged ones are lozenge-shaped. `cz` bends the blade toward -Z (a katana's
 * curve). Material groups: 0 flats, 1 ground bevels, 2 glowing edge. Flat-shaded, so every facet reads as forged.
 */
function bladeGeometry(key: string, len: number, st: Station[], double: boolean): THREE.BufferGeometry {
  return cachedGeo(`blade:${key}:${r3(len)}`, () => {
    const sec = (s: Station): [number, number, number][] => {
      const y = s.u * len, w = s.w, t = s.th, c = s.cz ?? 0;
      const eg = Math.min(0.055, w * 0.2); // glowing edge strip
      if (!double) {
        const zr = -w / 2 + w * 0.55;
        return [[t / 2, y, -w / 2 + c], [t * 0.47, y, zr + c], [t * 0.12, y, w / 2 - eg + c], [0, y, w / 2 + c], [-t * 0.12, y, w / 2 - eg + c], [-t * 0.47, y, zr + c], [-t / 2, y, -w / 2 + c]];
      }
      const zr = w * 0.18;
      return [[0, y, -w / 2 + c], [t * 0.12, y, -w / 2 + eg + c], [t / 2, y, -zr + c], [t / 2, y, zr + c], [t * 0.12, y, w / 2 - eg + c], [0, y, w / 2 + c], [-t * 0.12, y, w / 2 - eg + c], [-t / 2, y, zr + c], [-t / 2, y, -zr + c], [-t * 0.12, y, -w / 2 + eg + c]];
    };
    const band = double ? [2, 1, 0, 1, 2, 2, 1, 0, 1, 2] : [0, 1, 2, 2, 1, 0, 0];
    const secs = st.map(sec);
    const n = secs[0].length;
    const pos: number[][] = [[], [], []];
    const tri = (m: number, a: number[], b: number[], c: number[]) => pos[m].push(...a, ...b, ...c);
    for (let i = 0; i < secs.length - 1; i++) {
      const A = secs[i], B = secs[i + 1];
      for (let j = 0; j < n; j++) {
        const k = (j + 1) % n;
        tri(band[j], A[j], A[k], B[k]);
        tri(band[j], A[j], B[k], B[j]);
      }
    }
    const b0 = secs[0];
    for (let j = 1; j < n - 1; j++) tri(0, b0[0], b0[j + 1], b0[j]);
    const geo = new THREE.BufferGeometry();
    const all = [...pos[0], ...pos[1], ...pos[2]];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(all, 3));
    const uv = new Float32Array((all.length / 3) * 2);
    for (let i = 0; i < all.length / 3; i++) { uv[i * 2] = all[i * 3 + 1] * 0.5; uv[i * 2 + 1] = all[i * 3 + 2] * 0.5 + all[i * 3] * 0.5; }
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    let start = 0;
    for (let m = 0; m < 3; m++) { geo.addGroup(start, pos[m].length / 3, m); start += pos[m].length / 3; }
    geo.computeVertexNormals();
    return geo;
  });
}

/** A wrapped hilt running down from the origin through the fist: wrap, binding rings and a pommel. */
function hilt(g: THREE.Object3D, len: number, r: number, wrap: THREE.Material, pommel: THREE.Material, dir = -1): void {
  const M = mats();
  g.add(mesh(ycyl(r, r * 1.05, len, 12), wrap, 0, dir * len / 2, 0));
  const rings = Math.max(3, Math.round(len / 0.12));
  if (isUltra()) for (let i = 1; i < rings; i++) g.add(mesh(ycyl(r * 1.12, r * 1.12, 0.018, 12), M.gunmetal, 0, dir * (len * i) / rings, 0, false));
  g.add(mesh(ycyl(r * 1.2, r * 1.4, 0.07, 12), pommel, 0, dir * (len + 0.035), 0));
  g.add(mesh(sphere(r * 1.25, 12), pommel, 0, dir * (len + 0.1), 0));
}

export function buildHeldBlade(w: WeaponDef, paint: THREE.Material, fistH: number): HeldParts {
  const M = mats(), K = mechMats();
  const glow = glowMaterial(w.color, 4);
  const g = group(0, 0, 0, `weapon:${w.id}`);
  const barrel = group(0, 0, 0, 'barrel');
  g.add(barrel);
  const muzzle = new THREE.Object3D();
  const blade = new THREE.Object3D();
  const bladeMats = [K.steel, M.chrome, glow];
  const bm = (geo: THREE.BufferGeometry) => { const m = new THREE.Mesh(geo, bladeMats); m.castShadow = true; m.receiveShadow = true; return m; };
  let grip: HeldParts['grip'] = 'fist';
  switch (w.blade) {
    case 'katana': {
      // curved single-edged blade with a long point, a round guard and a wrapped hilt
      const L = 3.0;
      barrel.add(bm(bladeGeometry('katana', L, [
        { u: 0, w: 0.27, th: 0.07 }, { u: 0.08, w: 0.27, th: 0.068, cz: -0.006 }, { u: 0.35, w: 0.255, th: 0.062, cz: -0.04 },
        { u: 0.65, w: 0.24, th: 0.054, cz: -0.1 }, { u: 0.86, w: 0.225, th: 0.046, cz: -0.16 }, { u: 0.92, w: 0.2, th: 0.04, cz: -0.18 },
        { u: 0.97, w: 0.11, th: 0.024, cz: -0.16 }, { u: 1, w: 0.008, th: 0.005, cz: -0.13 },
      ], false)).translateY(0.06));
      barrel.add(mesh(rbox(0.1, 0.14, 0.3, 0.025), M.gunmetal, 0, 0.06, -0.01)); // collar
      const tsuba = mesh(ycyl(0.26, 0.26, 0.05, 18), M.gunmetal, 0, 0.0, 0);
      tsuba.scale.set(0.8, 1, 1);
      g.add(tsuba);
      if (isUltra()) for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.4; g.add(mesh(sphere(0.035, 8), K.steel, Math.cos(a) * 0.15, 0.025, Math.sin(a) * 0.19, false)); }
      hilt(g, fistH + 0.18, 0.062, K.rubber, M.gunmetal);
      blade.position.set(0, 0.3, 0);
      muzzle.position.set(0, L + 0.06, -0.1);
      break;
    }
    case 'spear': {
      // haft through the fist: a leaf blade with glowing edges on top, collar rings, a butt spike behind
      const up = 2.5, down = Math.max(1.3, fistH + 1.0);
      g.add(mesh(ycyl(0.055, 0.055, up + down, 12), M.gunmetal, 0, (up - down) / 2, 0));
      g.add(mesh(ycyl(0.068, 0.068, fistH + 0.16, 12), K.rubber, 0, -fistH / 2, 0)); // grip wrap
      for (const y of [0.25, 1.2, up - 0.06]) g.add(mesh(ycyl(0.085, 0.085, 0.08, 12), M.frame, 0, y, 0));
      barrel.add(bm(bladeGeometry('spearhead', 0.95, [
        { u: 0, w: 0.12, th: 0.08 }, { u: 0.2, w: 0.36, th: 0.075 }, { u: 0.45, w: 0.42, th: 0.068 }, { u: 0.75, w: 0.28, th: 0.055 }, { u: 1, w: 0.01, th: 0.008 },
      ], true)).translateY(up));
      barrel.add(mesh(ycyl(0.06, 0.09, 0.22, 10), M.gunmetal, 0, up - 0.05, 0)); // socket
      g.add(mesh(cachedGeo('spearButt', () => new THREE.ConeGeometry(0.07, 0.3, 8).rotateX(Math.PI)), M.chrome, 0, -down - 0.15, 0)); // butt spike
      blade.position.set(0, up + 0.1, 0);
      muzzle.position.set(0, up + 0.95, 0);
      break;
    }
    case 'dagger': {
      // reverse grip: guard at the bottom of the fist, blade down, hilt up through the fist
      grip = 'reverse';
      // a fang: single-edged and hooked toward its edge
      const L = 1.35;
      const bl = bm(bladeGeometry('fang', L, [
        { u: 0, w: 0.24, th: 0.075 }, { u: 0.15, w: 0.28, th: 0.07, cz: 0.01 }, { u: 0.55, w: 0.25, th: 0.06, cz: 0.05 }, { u: 0.8, w: 0.18, th: 0.046, cz: 0.12 },
        { u: 0.93, w: 0.1, th: 0.03, cz: 0.19 }, { u: 1, w: 0.008, th: 0.006, cz: 0.24 },
      ], false));
      bl.rotation.x = Math.PI; // point down
      bl.position.y = -0.05;
      barrel.add(bl);
      g.add(mesh(rbox(0.1, 0.06, 0.34, 0.02), M.gunmetal, 0, -0.02, 0)); // crossguard
      for (const s of [-1, 1]) g.add(mesh(sphere(0.04, 8), glow, 0, -0.02, s * 0.18, false));
      hilt(g, fistH + 0.12, 0.055, K.rubber, M.gunmetal, 1);
      blade.position.set(0, -0.25, 0);
      muzzle.position.set(0, -L - 0.05, 0);
      break;
    }
    case 'longsword': {
      // two-handed longsword: long double-edged blade with a fuller glow, wide crossguard, a hilt for two fists
      const L = 3.5;
      barrel.add(bm(bladeGeometry('longsword', L, [
        { u: 0, w: 0.42, th: 0.09 }, { u: 0.1, w: 0.4, th: 0.086 }, { u: 0.7, w: 0.34, th: 0.07 }, { u: 0.9, w: 0.23, th: 0.055 }, { u: 1, w: 0.01, th: 0.008 },
      ], true)).translateY(0.08));
      barrel.add(mesh(rbox(0.1, L * 0.7, 0.07, 0.015), glow, 0, 0.08 + L * 0.38, 0, false)); // fuller light
      g.add(mesh(rbox(0.16, 0.11, 1.0, 0.035), M.gunmetal, 0, 0.02, 0)); // crossguard
      for (const s of [-1, 1]) g.add(mesh(rbox(0.13, 0.2, 0.13, 0.035), M.frame, 0, 0.07, s * 0.52));
      g.add(mesh(rbox(0.16, 0.16, 0.2, 0.04), paint, 0, 0.03, 0));
      hilt(g, fistH * 2 + 0.16, 0.064, K.rubber, M.gunmetal);
      blade.position.set(0, 0.4, 0);
      muzzle.position.set(0, L + 0.08, 0);
      break;
    }
    case 'greatblade': {
      // Ashbrand: a broad single-edged greatblade with a white-hot edge
      const L = 3.25;
      barrel.add(bm(bladeGeometry('greatblade', L, [
        { u: 0, w: 0.46, th: 0.11 }, { u: 0.12, w: 0.58, th: 0.11 }, { u: 0.55, w: 0.62, th: 0.095, cz: 0.02 }, { u: 0.82, w: 0.6, th: 0.08, cz: 0.05 },
        { u: 0.93, w: 0.45, th: 0.065, cz: 0.09 }, { u: 1, w: 0.025, th: 0.012, cz: 0.25 },
      ], false)).translateY(0.08));
      g.add(mesh(rbox(0.16, 0.12, 0.66, 0.04), M.gunmetal, 0, 0.03, 0.02));
      g.add(mesh(rbox(0.12, 0.2, 0.18, 0.03), glow, 0, 0.06, -0.24, false));
      hilt(g, fistH + 0.22, 0.068, K.rubber, M.frame);
      blade.position.set(0, 0.45, 0);
      muzzle.position.set(0, L + 0.08, 0.1);
      break;
    }
    case 'sword':
    default: {
      // Herald's Edge / Last Light: a straight double-edged blade with a glowing fuller and a swept guard
      const L = 2.85;
      barrel.add(bm(bladeGeometry('sword', L, [
        { u: 0, w: 0.36, th: 0.08 }, { u: 0.1, w: 0.35, th: 0.076 }, { u: 0.75, w: 0.29, th: 0.062 }, { u: 0.92, w: 0.19, th: 0.046 }, { u: 1, w: 0.01, th: 0.008 },
      ], true)).translateY(0.07));
      barrel.add(mesh(rbox(0.09, L * 0.62, 0.06, 0.012), glow, 0, 0.07 + L * 0.36, 0, false));
      g.add(mesh(rbox(0.14, 0.1, 0.76, 0.03), M.gunmetal, 0, 0.02, 0));
      for (const s of [-1, 1]) { const q = mesh(rbox(0.1, 0.24, 0.1, 0.025), M.gunmetal, 0, 0.12, s * 0.38); q.rotation.x = s * 0.5; g.add(q); }
      g.add(mesh(sphere(0.06, 10), glow, 0, 0.03, 0, false));
      hilt(g, fistH + 0.16, 0.06, K.rubber, M.gunmetal);
      blade.position.set(0, 0.35, 0);
      muzzle.position.set(0, L + 0.07, 0);
      break;
    }
  }
  barrel.add(blade);
  barrel.add(muzzle);
  return { group: g, muzzle, barrel, blade, grip };
}
