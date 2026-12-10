import * as THREE from 'three';
import type { WeaponDef, WeaponTuning } from '../mech/types';
import { glowMaterial, mats } from '../engine/materials';
import { group, mesh, plate, rbox, sphere, torusZ, xcyl, zcyl } from '../mech/geometry';

export interface WeaponModel {
  group: THREE.Group;
  muzzle: THREE.Object3D; // projectile spawn point, +Z forward
  barrel: THREE.Object3D; // part that kicks back on recoil / spins
  spinner?: THREE.Object3D; // rotary barrels
  blade?: THREE.Object3D;
}

/**
 * Builds a detailed procedural model for a weapon. Models face +Z with the mount point at the origin.
 * `scale` lets heavier hardpoints carry slightly bulkier versions.
 */
export function buildWeaponModel(w: WeaponDef, paint: THREE.Material, tuning?: WeaponTuning): WeaponModel {
  const M = mats();
  const glow = glowMaterial(w.color, 4);
  const g = group(0, 0, 0, `weapon:${w.id}`);
  const barrel = group(0, 0, 0, 'barrel');
  g.add(barrel);
  const muzzle = new THREE.Object3D();
  let spinner: THREE.Object3D | undefined;
  let blade: THREE.Object3D | undefined;

  switch (w.category) {
    case 'machinegun': {
      const s = w.mount === 'shoulder' ? 0.8 : 1;
      g.add(mesh(rbox(0.5 * s, 0.55 * s, 1.1 * s), M.gunmetal, 0, 0, 0.3 * s));
      g.add(mesh(plate(0.56 * s, 0.3 * s, 0.9 * s, 0.08), paint, 0, 0.3 * s, 0.25 * s));
      g.add(mesh(xcyl(0.28 * s, 0.32 * s), M.darkMetal, -0.38 * s, -0.05 * s, 0.1 * s)); // ammo drum
      spinner = group(0, 0, 0.85 * s);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        spinner.add(mesh(zcyl(0.045 * s, 0.045 * s, 1.3 * s, 8), M.barrel, Math.cos(a) * 0.13 * s, Math.sin(a) * 0.13 * s, 0.65 * s));
      }
      spinner.add(mesh(zcyl(0.2 * s, 0.2 * s, 0.12 * s), M.gunmetal, 0, 0, 0.2 * s));
      spinner.add(mesh(zcyl(0.19 * s, 0.19 * s, 0.1 * s), M.gunmetal, 0, 0, 1.2 * s));
      barrel.add(spinner);
      muzzle.position.set(0, 0, 2.2 * s);
      break;
    }
    case 'autocannon': {
      const s = w.size >= 3 ? 1.25 : 1;
      g.add(mesh(rbox(0.6 * s, 0.7 * s, 1.4 * s), M.gunmetal, 0, 0, 0.3 * s));
      g.add(mesh(plate(0.7 * s, 0.4 * s, 1.2 * s, 0.1, 0.15), paint, 0, 0.38 * s, 0.3 * s));
      g.add(mesh(rbox(0.3 * s, 0.6 * s, 0.4 * s), M.darkMetal, 0, -0.55 * s, 0.1 * s)); // magazine
      barrel.add(mesh(zcyl(0.12 * s, 0.14 * s, 2.0 * s, 14), M.barrel, 0, 0.05 * s, 1.9 * s));
      barrel.add(mesh(zcyl(0.2 * s, 0.2 * s, 0.35 * s, 8), M.gunmetal, 0, 0.05 * s, 2.9 * s)); // muzzle brake
      barrel.add(mesh(zcyl(0.16 * s, 0.16 * s, 0.5 * s, 12), M.frame, 0, 0.05 * s, 1.15 * s));
      muzzle.position.set(0, 0.05 * s, 3.1 * s);
      break;
    }
    case 'shotgun': {
      g.add(mesh(rbox(0.7, 0.62, 1.2), M.gunmetal, 0, 0, 0.25));
      g.add(mesh(plate(0.75, 0.3, 1.5, 0.1), paint, 0, 0.36, 0.6));
      barrel.add(mesh(zcyl(0.15, 0.15, 1.5, 14), M.barrel, -0.17, 0, 1.4));
      barrel.add(mesh(zcyl(0.15, 0.15, 1.5, 14), M.barrel, 0.17, 0, 1.4));
      barrel.add(mesh(rbox(0.72, 0.22, 0.7), M.darkMetal, 0, -0.22, 1.2)); // pump
      muzzle.position.set(0, 0, 2.2);
      break;
    }
    case 'sniper': {
      g.add(mesh(rbox(0.48, 0.6, 1.6), M.gunmetal, 0, 0, 0.2));
      g.add(mesh(plate(0.52, 0.28, 1.4, 0.08, 0.2), paint, 0, 0.36, 0.1));
      barrel.add(mesh(zcyl(0.08, 0.1, 3.6, 12), M.barrel, 0, 0.05, 2.6));
      for (let i = 0; i < 4; i++) barrel.add(mesh(rbox(0.04, 0.34, 0.5), M.frame, 0, 0.05, 1.4 + i * 0.75));
      barrel.add(mesh(zcyl(0.13, 0.13, 0.3, 10), M.gunmetal, 0, 0.05, 4.35));
      const scope = mesh(zcyl(0.1, 0.1, 0.8, 12), M.darkMetal, 0, 0.55, 0.4);
      g.add(scope);
      g.add(mesh(zcyl(0.08, 0.08, 0.02, 12), glowMaterial(w.color, 3), 0, 0.55, 0.81));
      muzzle.position.set(0, 0.05, 4.55);
      break;
    }
    case 'energyRifle': {
      const s = w.size >= 2 ? 1.1 : 1;
      g.add(mesh(plate(0.55 * s, 0.6 * s, 1.5 * s, 0.14), paint, 0, 0, 0.35 * s));
      g.add(mesh(rbox(0.3 * s, 0.25 * s, 1.0 * s), glow, 0, -0.32 * s, 0.4 * s)); // cell
      barrel.add(mesh(zcyl(0.1 * s, 0.12 * s, 1.6 * s, 12), M.gunmetal, 0, 0.02, 1.6 * s));
      for (let i = 0; i < 3; i++) barrel.add(mesh(torusZ(0.17 * s, 0.035 * s), glow, 0, 0.02, 1.2 * s + i * 0.38 * s));
      barrel.add(mesh(zcyl(0.15 * s, 0.1 * s, 0.25 * s, 10), M.frame, 0, 0.02, 2.4 * s));
      muzzle.position.set(0, 0.02, 2.6 * s);
      break;
    }
    case 'laser': {
      g.add(mesh(plate(0.9, 0.85, 1.7, 0.2), paint, 0, 0, 0.3));
      for (let i = 0; i < 6; i++) g.add(mesh(rbox(1.05, 0.05, 0.5), M.frame, 0, -0.35 + i * 0.14, -0.35)); // heat sinks
      barrel.add(mesh(zcyl(0.26, 0.32, 1.3, 16), M.gunmetal, 0, 0, 1.6));
      barrel.add(mesh(zcyl(0.36, 0.3, 0.25, 16), M.darkMetal, 0, 0, 2.3));
      barrel.add(mesh(zcyl(0.24, 0.24, 0.04, 16), glow, 0, 0, 2.44));
      barrel.add(mesh(torusZ(0.31, 0.04), glow, 0, 0, 1.2));
      muzzle.position.set(0, 0, 2.5);
      break;
    }
    case 'missile': {
      g.add(mesh(plate(1.2, 0.95, 1.4, 0.16), paint, 0, 0, 0.2));
      g.add(mesh(rbox(1.1, 0.85, 0.12), M.darkMetal, 0, 0, 0.92));
      for (let r = 0; r < 2; r++)
        for (let c = 0; c < 3; c++) {
          const x = -0.33 + c * 0.33, y = -0.18 + r * 0.36;
          g.add(mesh(zcyl(0.12, 0.12, 0.06, 10), M.rubber, x, y, 0.98));
          g.add(mesh(sphere(0.07, 8), glowMaterial('#ff4030', 2), x, y, 0.93));
        }
      g.add(mesh(rbox(0.25, 0.6, 1.0), M.frame, 0.7, 0, 0.1));
      muzzle.position.set(0, 0, 1.1);
      break;
    }
    case 'rocket': {
      g.add(mesh(zcyl(0.55, 0.55, 1.5, 16), paint, 0, 0, 0.3));
      g.add(mesh(zcyl(0.5, 0.5, 0.1, 16), M.darkMetal, 0, 0, 1.08));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        g.add(mesh(zcyl(0.1, 0.1, 0.06, 8), M.rubber, Math.cos(a) * 0.32, Math.sin(a) * 0.32, 1.13));
      }
      g.add(mesh(zcyl(0.12, 0.12, 0.06, 8), M.rubber, 0, 0, 1.13));
      g.add(mesh(torusZ(0.56, 0.05), M.frame, 0, 0, 0.0));
      g.add(mesh(torusZ(0.56, 0.05), M.frame, 0, 0, 0.7));
      muzzle.position.set(0, 0, 1.2);
      break;
    }
    case 'artillery': {
      g.add(mesh(plate(1.0, 0.9, 2.0, 0.18), paint, 0, 0, -0.1));
      g.add(mesh(rbox(0.9, 0.3, 1.4), M.darkMetal, 0, -0.55, -0.2));
      barrel.add(mesh(zcyl(0.22, 0.26, 3.4, 16), M.barrel, 0, 0.1, 2.3));
      barrel.add(mesh(zcyl(0.34, 0.34, 0.6, 16), M.gunmetal, 0, 0.1, 1.0));
      barrel.add(mesh(zcyl(0.32, 0.3, 0.5, 8), M.gunmetal, 0, 0.1, 4.0));
      g.add(mesh(xcyl(0.12, 1.3), M.chrome, 0, 0.0, 0.4));
      muzzle.position.set(0, 0.1, 4.3);
      break;
    }
    case 'melee': {
      g.add(mesh(rbox(0.55, 0.6, 0.8), M.gunmetal, 0, 0, 0.1));
      g.add(mesh(plate(0.62, 0.3, 0.7, 0.1), paint, 0, 0.35, 0.1));
      blade = group(0, 0, 0.45);
      if (w.id === 'ml_lance') {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 3.4, 6), M.chrome);
        cone.rotation.x = Math.PI / 2;
        cone.position.z = 1.8;
        cone.castShadow = true;
        blade.add(cone);
        const sheath = new THREE.Mesh(new THREE.ConeGeometry(0.3, 3.6, 6, 1, true), new THREE.MeshBasicMaterial({ color: w.color, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
        sheath.rotation.x = Math.PI / 2;
        sheath.position.z = 1.8;
        blade.add(sheath);
        muzzle.position.set(0, 0, 3.6);
      } else {
        const shape = new THREE.Shape();
        shape.moveTo(-0.08, 0);
        shape.lineTo(0.08, 0);
        shape.lineTo(0.42, 2.6);
        shape.lineTo(0.0, 3.1);
        shape.lineTo(-0.12, 2.6);
        shape.closePath();
        const bg = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1 });
        bg.rotateX(Math.PI / 2);
        bg.rotateZ(Math.PI / 2);
        const bm = new THREE.Mesh(bg, M.chrome);
        bm.castShadow = true;
        blade.add(bm);
        // glowing heated edge
        const edge = mesh(rbox(0.05, 0.05, 2.5), glow, 0.0, 0.2, 1.3);
        edge.rotation.x = -0.13;
        blade.add(edge);
        muzzle.position.set(0, 0, 2.8);
      }
      barrel.add(blade);
      break;
    }
  }
  barrel.add(muzzle);
  addModVisuals(w, g, barrel, muzzle, tuning);
  return { group: g, muzzle, barrel, spinner, blade };
}

/** Visible hardware for installed mods so tuned weapons read differently at a glance. */
function addModVisuals(w: WeaponDef, g: THREE.Group, barrel: THREE.Group, muzzle: THREE.Object3D, t?: WeaponTuning): void {
  if (!t) return;
  const M = mats();
  const mz = muzzle.position.clone();
  const r = w.mount === 'shoulder' || w.size >= 3 ? 0.2 : 0.14;
  if (t.barrel === 'b_extended' && w.category !== 'melee') {
    barrel.add(mesh(zcyl(r * 0.8, r * 0.9, 0.9, 12), M.barrel, mz.x, mz.y, mz.z + 0.45));
    barrel.add(mesh(zcyl(r * 1.1, r * 1.1, 0.12, 12), M.gunmetal, mz.x, mz.y, mz.z + 0.05));
    muzzle.position.z += 0.9;
  } else if (t.barrel === 'b_comp') {
    barrel.add(mesh(zcyl(r * 1.4, r * 1.3, 0.4, 8), M.gunmetal, mz.x, mz.y, mz.z + 0.15));
    for (const s of [-1, 1]) barrel.add(mesh(rbox(0.05, r * 1.6, 0.25), M.frame, mz.x + s * r * 1.3, mz.y, mz.z + 0.15));
    muzzle.position.z += 0.35;
  } else if (t.barrel === 'b_rapid') {
    for (let i = 0; i < 3; i++) barrel.add(mesh(torusZ(r * 1.5, 0.04), M.chrome, mz.x, mz.y, mz.z - 0.3 - i * 0.22));
  }
  // Fit the hardware to this weapon's body (the section around the mount) instead of fixed offsets,
  // so it neither floats beside a slim gun nor disappears inside a bulky one.
  const B = bodyExtents(g);
  const cy = (B.minY + B.maxY) / 2;
  if (t.core === 'c_ap' || t.core === 'c_extmag') {
    const h = t.core === 'c_extmag' ? 0.9 : 0.45;
    g.add(mesh(rbox(0.32, h, 0.5), M.hazard, 0, B.minY - h / 2 + 0.06, 0.1));
  } else if (t.core === 'c_he') g.add(mesh(rbox(Math.max(0.4, B.maxX - B.minX), 0.12, 0.7), M.hazard, (B.minX + B.maxX) / 2, B.maxY + 0.04, -0.1));
  else if (t.core === 'c_overcharge') g.add(mesh(torusZ(Math.max(B.maxX - B.minX, B.maxY - B.minY) / 2 + 0.03, 0.05), glowMaterial('#ffffff', 3), (B.minX + B.maxX) / 2, cy, 0.15));
  else if (t.core === 'c_seeker') g.add(mesh(sphere(0.18, 10), glowMaterial('#ff4030', 2), 0, B.maxY + 0.12, 0.3));
  if (t.cooling === 'h_sink') for (let i = 0; i < 4; i++) for (const s of [-1, 1]) g.add(mesh(rbox(0.06, Math.min(0.4, (B.maxY - B.minY) * 0.9), 0.3), M.chrome, s > 0 ? B.maxX + 0.02 : B.minX - 0.02, cy, -0.2 + i * 0.22));
  else if (t.cooling === 'h_cap') g.add(mesh(rbox(0.16, 0.3, 0.6), glowMaterial('#66e0ff', 3), B.maxX + 0.06, cy, 0.1));
  else if (t.cooling === 'h_loader') g.add(mesh(xcyl(0.24, 0.3), M.darkMetal, B.maxX + 0.13, cy - 0.05, -0.1));
}

/** Width/height of the weapon body in the slab around the mount point (z between -0.5 and 0.7). */
function bodyExtents(g: THREE.Group): { minX: number; maxX: number; minY: number; maxY: number } {
  g.updateMatrixWorld(true);
  const inv = g.matrixWorld.clone().invert();
  const v = new THREE.Vector3();
  const B = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const pos = m.geometry.attributes.position;
    const mat = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mat);
      if (v.z < -0.5 || v.z > 0.7) continue;
      if (v.x < B.minX) B.minX = v.x; if (v.x > B.maxX) B.maxX = v.x;
      if (v.y < B.minY) B.minY = v.y; if (v.y > B.maxY) B.maxY = v.y;
    }
  });
  if (!isFinite(B.minX)) return { minX: -0.2, maxX: 0.2, minY: -0.2, maxY: 0.2 };
  return B;
}
