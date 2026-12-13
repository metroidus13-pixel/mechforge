import * as THREE from 'three';
import { canvasTexture } from '../engine/materials';
import { realTexRepeat } from '../engine/realTex';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/*
 * Garage presentation: a military maintenance bay. The mech stands on a bolted service pad inside
 * painted bay markings, between two access gantries with catwalks, under a crane beam, in front of a
 * ribbed hangar wall. Lighting is a warm key spot, an overhead work light, cool rim lights from behind
 * and a dim fill, so armour layers, seams and bare metal read clearly.
 *
 * All static props are merged per material (a handful of draw calls).
 */

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

let _floor: THREE.Texture | null = null;
function concreteTexture(): THREE.Texture {
  if (_floor) return _floor;
  _floor = canvasTexture(1024, (g, s) => {
    const r = rng(42);
    g.fillStyle = '#5f6163'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 160; i++) {
      const x = r() * s, y = r() * s, rad = 20 + r() * 120;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      const v = r() < 0.55 ? 'rgba(40,40,38,0.18)' : 'rgba(120,120,116,0.12)';
      gr.addColorStop(0, v); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 26000; i++) { const v = 70 + r() * 60; g.fillStyle = `rgba(${v},${v},${v},0.25)`; g.fillRect(r() * s, r() * s, 1.5, 1.5); }
    // oil stains
    for (let i = 0; i < 10; i++) {
      const x = r() * s, y = r() * s, rad = 15 + r() * 40;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad);
      gr.addColorStop(0, 'rgba(20,18,16,0.45)'); gr.addColorStop(1, 'rgba(20,18,16,0)');
      g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, rad, rad * 0.6, r() * 3, 0, Math.PI * 2); g.fill();
    }
    // expansion joints: one slab is 4 m (a texture tile covers 8 m)
    g.strokeStyle = 'rgba(25,25,25,0.8)'; g.lineWidth = 3;
    for (const p of [0, s / 2]) { g.beginPath(); g.moveTo(p, 0); g.lineTo(p, s); g.stroke(); g.beginPath(); g.moveTo(0, p); g.lineTo(s, p); g.stroke(); }
  });
  _floor.repeat.set(7, 7);
  return _floor;
}

/** A canvas label painted on the hangar wall. */
function stencil(text: string, w: number, h: number): THREE.Texture {
  return canvasTexture(512, (g, s) => {
    g.clearRect(0, 0, s, s);
    g.fillStyle = 'rgba(214,196,150,0.85)';
    g.font = `bold ${Math.floor(s * 0.36)}px "Arial Narrow", Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.save(); g.scale(1, h / w); g.fillText(text, s / 2, (s / 2) * (w / h)); g.restore();
  });
}

export interface Hangar {
  group: THREE.Group;
  /** Spot lights aim at this point (the mech's chest); call when the mech changes height. */
  aimAt(y: number): void;
  dispose(): void;
}

export function buildHangar(): Hangar {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T) => { disposables.push(x); return x; };

  // photographed worn concrete relief under the painted bay markings
  const mConcrete = own(new THREE.MeshStandardMaterial({ map: concreteTexture(), color: '#8a8c8e', roughness: 0.92, metalness: 0.05,
    normalMap: realTexRepeat('concrete', 'nor', 14, 14), roughnessMap: realTexRepeat('concrete', 'rough', 14, 14) }));
  const mSteel = own(new THREE.MeshStandardMaterial({ color: '#3a3f44', roughness: 0.55, metalness: 0.75 }));
  const mYellow = own(new THREE.MeshStandardMaterial({ color: '#c7951e', roughness: 0.6, metalness: 0.3 }));
  const mGrate = own(new THREE.MeshStandardMaterial({ color: '#4a4f52', roughness: 0.7, metalness: 0.6, map: realTexRepeat('tread', 'col', 2, 2), normalMap: realTexRepeat('tread', 'nor', 2, 2), roughnessMap: realTexRepeat('tread', 'rough', 2, 2) }));
  const mWall = own(new THREE.MeshStandardMaterial({ color: '#6a7178', roughness: 0.8, metalness: 0.35, map: realTexRepeat('corrugated', 'col', 18, 6), normalMap: realTexRepeat('corrugated', 'nor', 18, 6), roughnessMap: realTexRepeat('corrugated', 'rough', 18, 6) }));
  const mPad = own(new THREE.MeshStandardMaterial({ color: '#6a6f73', roughness: 0.5, metalness: 0.8, map: realTexRepeat('tread', 'col', 4, 4), normalMap: realTexRepeat('tread', 'nor', 4, 4), roughnessMap: realTexRepeat('tread', 'rough', 4, 4) }));
  const mPaint = own(new THREE.MeshStandardMaterial({ color: '#c9a227', roughness: 0.7, metalness: 0.0 }));
  const mLamp = own(new THREE.MeshStandardMaterial({ color: '#111', emissive: '#ffe3b8', emissiveIntensity: 3 }));
  const mBlue = own(new THREE.MeshStandardMaterial({ color: '#111', emissive: '#6fb6ff', emissiveIntensity: 1.6 }));

  // merge buckets: material -> geometries
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
    const g = (geo.index ? geo.toNonIndexed() : geo.clone());
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    let b = buckets.get(mat);
    if (!b) buckets.set(mat, (b = []));
    b.push(g);
  };
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => put(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz);
  const cyl = (rt: number, rb: number, h: number, mat: THREE.Material, x: number, y: number, z: number, seg = 16, rx = 0, ry = 0, rz = 0) => put(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, rx, ry, rz);

  // floor
  const floor = new THREE.Mesh(own(new THREE.PlaneGeometry(56, 56)), mConcrete);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // service pad: a bolted steel deck with a raised rim
  cyl(4.2, 4.3, 0.08, mPad, 0, 0.04, 0, 48);
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; cyl(0.05, 0.05, 0.04, mSteel, Math.cos(a) * 3.95, 0.1, Math.sin(a) * 3.95, 6); }
  for (let i = 0; i < 4; i++) box(8.2, 0.02, 0.05, mGrate, 0, 0.085, 0, 0, (i * Math.PI) / 4, 0);
  // painted bay markings and hazard edge
  for (const s of [-1, 1]) {
    box(0.16, 0.01, 11, mPaint, s * 5.6, 0.006, 0.5);
    box(11.36, 0.01, 0.16, mPaint, 0, 0.006, 0.5 + s * 5.5);
  }
  for (let i = 0; i < 14; i++) box(0.36, 0.012, 0.9, i % 2 ? mPaint : mGrate, -2.6 + i * 0.4, 0.007, 6.5, 0, 0.6, 0);

  // two access gantries with catwalks either side of the bay
  for (const s of [-1, 1]) {
    const x0 = s * 5.8, x1 = s * 7.4;
    for (const x of [x0, x1]) for (const z of [-2.6, 1.4]) box(0.22, 11, 0.22, mSteel, x, 5.5, z);
    for (const y of [4.3, 7.4]) {
      // grating deck reaching in towards the mech, railings and toe boards
      const xi = s * 3.8;
      box(Math.abs(x1 - xi) + 0.2, 0.1, 4.2, mGrate, (x1 + xi) / 2, y, -0.6);
      box(Math.abs(x1 - xi) + 0.2, 0.06, 0.06, mYellow, (x1 + xi) / 2, y + 1.05, 1.45);
      box(Math.abs(x1 - xi) + 0.2, 0.06, 0.06, mYellow, (x1 + xi) / 2, y + 0.55, 1.45);
      box(0.06, 0.06, 4.2, mYellow, xi, y + 1.05, -0.6);
      for (let k = 0; k < 4; k++) box(0.05, 1.05, 0.05, mYellow, xi + (s * k * (Math.abs(x1 - xi))) / 3, y + 0.53, 1.45);
      box(0.05, 1.05, 0.05, mYellow, xi, y + 0.53, -2.6);
    }
    // cross bracing on the outer face
    for (let k = 0; k < 4; k++) {
      const y = 1.4 + k * 2.6;
      box(0.08, 4.4, 0.08, mSteel, x1 + s * 0.1, y, -0.6, Math.atan2(4.0, 2.6) * (k % 2 ? 1 : -1), 0, 0);
    }
    // work lamps on the gantry facing the mech
    for (const y of [5.9, 9.0]) {
      cyl(0.22, 0.32, 0.4, mSteel, s * 5.55, y, 1.45, 14, 0, 0, s * Math.PI / 2.6);
      cyl(0.2, 0.2, 0.02, mLamp, s * 5.35, y - 0.08, 1.45, 14, 0, 0, s * Math.PI / 2.6);
    }
    // tool cabinet and a parts crate for scale
    box(1.2, 1.4, 0.7, mSteel, s * 9.2, 0.7, -3.2);
    box(1.22, 0.06, 0.72, mYellow, s * 9.2, 1.0, -3.2);
    box(1.4, 0.9, 1.4, mGrate, s * 9.0, 0.45, 3.4, 0, 0.3, 0);
  }

  // overhead crane: a bridge beam across the bay on two end rails, with a trolley and hook block
  box(17.5, 0.7, 0.6, mYellow, 0, 12.2, -0.6);
  for (const s of [-1, 1]) box(0.5, 0.5, 24, mSteel, s * 8.6, 12.6, -2);
  box(1.1, 0.6, 1.0, mSteel, 1.6, 11.6, -0.6);
  cyl(0.03, 0.03, 2.2, mSteel, 1.45, 10.2, -0.6, 6);
  cyl(0.03, 0.03, 2.2, mSteel, 1.75, 10.2, -0.6, 6);
  box(0.5, 0.6, 0.35, mYellow, 1.6, 8.9, -0.6);

  // ribbed hangar wall with a lit bay sign
  box(60, 22, 0.4, mWall, 0, 11, -10.5);
  for (let i = -14; i <= 14; i++) box(0.35, 22, 0.35, mSteel, i * 2, 11, -10.2);
  box(60, 0.45, 0.5, mSteel, 0, 6.5, -10.15);
  for (let i = 0; i < 30; i++) box(1.0, 0.4, 0.04, i % 2 ? mPaint : mGrate, -14.5 + i * 1.0, 1.0, -10.1);
  for (const s of [-1, 1]) box(0.12, 3.0, 0.12, mBlue, s * 6.5, 3.6, -10.05);

  for (const [mat, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    own(merged);
    const m = new THREE.Mesh(merged, mat);
    m.castShadow = mat !== mPaint && mat !== mLamp && mat !== mBlue && mat !== mWall;
    m.receiveShadow = true;
    group.add(m);
  }

  const sign = new THREE.Mesh(own(new THREE.PlaneGeometry(6, 1.8)), own(new THREE.MeshBasicMaterial({ map: own(stencil('BAY 07', 6, 1.8)), transparent: true, depthWrite: false, toneMapped: false, opacity: 0.85 })));
  sign.position.set(0, 9.2, -10.25);
  group.add(sign);

  // ── lighting ──
  const key = new THREE.SpotLight('#ffe2c4', 400, 40, 0.42, 0.55, 1.6);
  key.position.set(7, 13, 10);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.camera.near = 4;
  key.shadow.camera.far = 40;
  const top = new THREE.SpotLight('#dfe8f2', 240, 30, 0.5, 0.7, 1.6);
  top.position.set(-1.5, 15, 1.5);
  const rimL = new THREE.DirectionalLight('#7fb4ff', 1.5);
  rimL.position.set(-9, 7, -9);
  const rimR = new THREE.DirectionalLight('#a9c8ff', 1.0);
  rimR.position.set(9, 5, -8);
  const fill = new THREE.HemisphereLight('#8a96a4', '#2b2520', 0.4);
  const front = new THREE.DirectionalLight('#ffffff', 0.35);
  front.position.set(-3, 4, 12);
  group.add(key, key.target, top, top.target, rimL, rimR, fill, front);

  const aimAt = (y: number) => {
    key.target.position.set(0, y, 0);
    top.target.position.set(0, y * 0.6, 0);
    key.target.updateMatrixWorld();
    top.target.updateMatrixWorld();
  };
  aimAt(4);

  return {
    group,
    aimAt,
    dispose: () => { for (const d of disposables) d.dispose(); group.removeFromParent(); },
  };
}
