import * as THREE from 'three';
import { canvasTexture } from '../engine/materials';
import { realTex, realTexRepeat } from '../engine/realTex';
import { isDetailed } from '../engine/gfxTier';
import { grunge, grungeScene } from '../engine/grunge';
import { terrainize } from '../engine/terrainShader';
import { spillAtlas } from '../arena/props';
import { worldUV } from '../mech/geometry';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/*
 * Garage presentation: Bay 07, an enclosed military mech maintenance hall, laid out so it reads from
 * every side the inspection camera can orbit to.
 *
 *   back  (-z): the mech entrance, a vertical-lift armoured door in a heavy frame, under the bay sign
 *   left  (-x): logistics wall, pallet racking with crates and ammunition, a supply air duct, cable trays
 *   right (+x): service wall, the hydraulic power unit and air receivers fed by pipe runs, a weld/tool bay
 *   front (+z): the crew side, a control room on a mezzanine with its stair, lockers and workbenches below,
 *               a shutter door to the parts store
 *   above:      steel portal frames carrying roof trusses, purlins, a full-width overhead crane, high-bay lamps
 *
 * The mech stands on the bolted service pad between two access gantries. Everything is anchored to
 * the floor, a wall or the roof steel. Static geometry is merged per material (one draw call each);
 * textured surfaces use world-space UVs so tiles keep their real size on every wall.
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
  _floor.repeat.set(6, 6);
  return _floor;
}

/** A canvas label (stencilled paint or a printed sign). */
function stencil(text: string, w: number, h: number, ink = 'rgba(214,196,150,0.85)', bg?: string, sub?: string): THREE.Texture {
  return canvasTexture(512, (g, s) => {
    g.clearRect(0, 0, s, s);
    g.save(); g.scale(1, h / w);
    const H = s * (w / h);
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, s, H); g.strokeStyle = ink; g.lineWidth = s * 0.03; g.strokeRect(s * 0.03, s * 0.03 * (w / h) * 0.5, s * 0.94, H - s * 0.03 * (w / h)); }
    g.fillStyle = ink;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `bold ${Math.floor(s * (sub ? 0.2 : 0.36))}px "Arial Narrow", Arial, sans-serif`;
    g.fillText(text, s / 2, sub ? H * 0.38 : H / 2);
    if (sub) { g.font = `bold ${Math.floor(s * 0.1)}px "Arial Narrow", Arial, sans-serif`; g.fillText(sub, s / 2, H * 0.72); }
    g.restore();
  });
}

/** Diagonal yellow/black safety stripes, one 1 m tile (with world UVs). */
function hazardTexture(): THREE.Texture {
  const t = canvasTexture(128, (g, s) => {
    g.fillStyle = '#c8961c'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#151515';
    for (let i = -2; i < 4; i++) {
      g.beginPath();
      g.moveTo(i * s / 2, 0); g.lineTo(i * s / 2 + s / 4, 0); g.lineTo(i * s / 2 + s / 4 + s, s); g.lineTo(i * s / 2 + s, s);
      g.closePath(); g.fill();
    }
  });
  return t;
}

export interface Hangar {
  group: THREE.Group;
  /** The hall's interior: keep the camera inside it. */
  bounds: THREE.Box3;
  /** Spot lights aim at this point (the mech's chest); call when the mech changes height. */
  aimAt(y: number): void;
  /** Per frame: fades a gantry that stands between the camera and the mech. */
  update(camera: THREE.Vector3, dt: number): void;
  dispose(): void;
}

// hall extents (m): the mech stands at the origin facing +z
const W = 24, ZB = -22, ZF = 26, EAVE = 16, RIDGE = 19.5;
const roofY = (x: number) => EAVE + (RIDGE - EAVE) * (1 - Math.abs(x) / W);

export function buildHangar(): Hangar {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T) => { disposables.push(x); return x; };
  const R = rng(707);

  // ── materials ──
  const std = (p: THREE.MeshStandardMaterialParameters) => own(new THREE.MeshStandardMaterial(p));
  const tex = (set: 'concrete' | 'corrugated' | 'tread', col = true) => ({
    ...(col ? { map: own(realTexRepeat(set, set === 'concrete' ? 'lum' : 'col', 1, 1)) } : {}),
    normalMap: own(realTexRepeat(set, 'nor', 1, 1)), roughnessMap: own(realTexRepeat(set, 'rough', 1, 1)),
  });
  const mConcrete = std({ map: concreteTexture(), color: '#8a8c8e', roughness: 0.92, metalness: 0.05,
    normalMap: own(realTexRepeat('concrete', 'nor', 12, 12)), roughnessMap: own(realTexRepeat('concrete', 'rough', 12, 12)) });
  const mPlinth = std({ color: '#7d7a74', roughness: 0.95, metalness: 0.02, ...tex('concrete') });
  const mSteel = std({ color: '#3a3f44', roughness: 0.55, metalness: 0.75 });
  const mFrame = std({ color: '#4b5560', roughness: 0.6, metalness: 0.55 }); // painted structural steel
  const mYellow = std({ color: '#c7951e', roughness: 0.6, metalness: 0.3 });
  const mGrate = std({ color: '#4a4f52', roughness: 0.7, metalness: 0.6, ...tex('tread') });
  const mWall = std({ color: '#6a7178', roughness: 0.8, metalness: 0.35, ...tex('corrugated') });
  const mRoof = std({ color: '#3b4148', roughness: 0.8, metalness: 0.4, ...tex('corrugated', false) });
  const mPad = std({ color: '#6a6f73', roughness: 0.5, metalness: 0.8, ...tex('tread') });
  const mPaint = std({ color: '#c9a227', roughness: 0.7, metalness: 0.0 });
  const mHazard = std({ map: own(hazardTexture()), roughness: 0.65, metalness: 0.1 });
  const mDuct = std({ color: '#8d959c', roughness: 0.42, metalness: 0.85 });
  const mOlive = std({ color: '#4d5540', roughness: 0.62, metalness: 0.35 }); // machinery paint
  const mRed = std({ color: '#8e2420', roughness: 0.5, metalness: 0.3 });
  const mBlueRack = std({ color: '#29506b', roughness: 0.55, metalness: 0.4 });
  const mOrange = std({ color: '#b85a1c', roughness: 0.55, metalness: 0.35 });
  const mWood = std({ color: '#7a6244', roughness: 0.9, metalness: 0 });
  const mRubber = std({ color: '#151617', roughness: 0.85, metalness: 0 });
  const mLamp = std({ color: '#111', emissive: '#ffe3b8', emissiveIntensity: 3 });
  const mBlue = std({ color: '#111', emissive: '#6fb6ff', emissiveIntensity: 1.6 });
  const mAmber = std({ color: '#221100', emissive: '#ff8a1a', emissiveIntensity: 2.2 });
  const mGreenLed = std({ color: '#001a08', emissive: '#3dff7a', emissiveIntensity: 1.6 });
  const mSky = std({ color: '#0e1216', emissive: '#a9c4dc', emissiveIntensity: 0.55, roughness: 0.3, metalness: 0.2 }); // clerestory glazing / skylights
  const mWindow = std({ color: '#141a20', emissive: '#ffd9a0', emissiveIntensity: 0.75, roughness: 0.15, metalness: 0.4 }); // lit control-room glass
  const mScreen = std({ color: '#02060a', emissive: '#58c8ff', emissiveIntensity: 1.2 });
  // world-UV scale per textured material (1 / metres per texture tile)
  const uvScale = new Map<THREE.Material, number>([[mPlinth, 1 / 3], [mGrate, 0.5], [mWall, 0.3], [mRoof, 0.3], [mPad, 0.5], [mHazard, 1]]);

  // ── merge buckets: material -> geometries ──
  const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
  const putM = (geo: THREE.BufferGeometry, mat: THREE.Material, m: THREE.Matrix4) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(m);
    const k = uvScale.get(mat);
    if (k) worldUV(g, k);
    let b = buckets.get(mat);
    if (!b) buckets.set(mat, (b = []));
    b.push(g);
  };
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
    putM(geo, mat, _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _one));
  const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => put(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz);
  const cyl = (rt: number, rb: number, h: number, mat: THREE.Material, x: number, y: number, z: number, seg = 16, rx = 0, ry = 0, rz = 0) => put(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, rx, ry, rz);
  /** A square-section member between two points (truss webs, braces, stair stringers). */
  const member = (a: THREE.Vector3, b: THREE.Vector3, sx: number, sz: number, mat: THREE.Material) => {
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    putM(new THREE.BoxGeometry(sx, len, sz), mat, _m.compose(_v.addVectors(a, b).multiplyScalar(0.5), _q, _one));
  };
  /** A round pipe through a list of points, with a collar at each bend. */
  const pipe = (pts: [number, number, number][], r: number, mat: THREE.Material) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = new THREE.Vector3(...pts[i]), b = new THREE.Vector3(...pts[i + 1]);
      const d = new THREE.Vector3().subVectors(b, a), len = d.length();
      _q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
      putM(new THREE.CylinderGeometry(r, r, len, 10, 1, true), mat, _m.compose(_v.addVectors(a, b).multiplyScalar(0.5), _q, _one));
      if (i > 0) putM(new THREE.SphereGeometry(r * 1.05, 10, 6), mat, _m.compose(a, _q.identity(), _one));
    }
  };
  /** Vertical I-section column; `along` is the axis the flanges run along ('x' or 'z'). */
  const column = (x: number, z: number, h: number, along: 'x' | 'z', depth = 0.55, fw = 0.4) => {
    if (along === 'z') { box(0.08, h, depth, mFrame, x, h / 2, z); for (const s of [-1, 1]) box(fw, h, 0.06, mFrame, x, h / 2, z + s * depth / 2); }
    else { box(depth, h, 0.08, mFrame, x, h / 2, z); for (const s of [-1, 1]) box(0.06, h, fw, mFrame, x + s * depth / 2, h / 2, z); }
    box(depth + 0.3, 0.05, depth + 0.3, mSteel, x, 0.025, z); // base plate
  };

  // ── floor ──
  const floor = new THREE.Mesh(own(new THREE.PlaneGeometry(2 * W, ZF - ZB)), mConcrete);
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = (ZF + ZB) / 2;
  floor.receiveShadow = true;
  group.add(floor);
  // Low and up: a worked-in floor. Large-scale colour variation breaks the tiling, photographed concrete
  // detail, darker damp feet along the walls and the odd damp patch.
  const worn = isDetailed();
  if (worn) terrainize(mConcrete, { macro: 0.6, antiTile: 0.45, foot: 0.25, footHeight: 1.2, wet: 0.08, detail: { tex: realTex('concrete', 'lum'), scale: 4, amount: 0.75, bump: 1.1 } });

  // service pad: a bolted steel deck with a raised rim
  cyl(4.2, 4.3, 0.08, mPad, 0, 0.04, 0, 48);
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; cyl(0.05, 0.05, 0.04, mSteel, Math.cos(a) * 3.95, 0.1, Math.sin(a) * 3.95, 6); }
  for (let i = 0; i < 4; i++) box(8.2, 0.02, 0.05, mGrate, 0, 0.085, 0, 0, (i * Math.PI) / 4, 0);
  // painted bay markings and hazard edge
  for (const s of [-1, 1]) {
    box(0.16, 0.01, 11, mPaint, s * 5.6, 0.006, 0.5);
    box(11.36, 0.01, 0.16, mPaint, 0, 0.006, 0.5 + s * 5.5);
  }
  box(5.6, 0.012, 0.9, mHazard, 0, 0.007, 6.5);
  // pedestrian walkway lines 2.5 m in from the walls, tie-down anchors and floor drains around the bay
  for (const s of [-1, 1]) box(0.14, 0.01, ZF - ZB - 6, mPaint, s * (W - 2.6), 0.006, (ZF + ZB) / 2 + 0.5);
  box(2 * W - 5.2, 0.01, 0.14, mPaint, 0, 0.006, ZF - 6.4);
  for (const x of [-9, 9]) for (const z of [-6, 0, 6]) { box(0.6, 0.03, 0.6, mSteel, x, 0.015, z); cyl(0.12, 0.12, 0.05, mSteel, x, 0.04, z, 10); }
  for (const [x, z] of [[-4.6, -5.2], [4.6, -5.2], [-4.6, 6.2], [4.6, 6.2]]) box(0.7, 0.02, 0.7, mGrate, x, 0.01, z);
  // threshold stripes in front of the bay door
  box(18, 0.012, 1.2, mHazard, 0, 0.007, ZB + 1.6);

  // ── walls: concrete plinth, steel columns and girts, corrugated cladding, clerestory glazing ──
  const PL = 1.6, WIN0 = 11.4, WIN1 = 13.4;
  const clad = (len: number, cx: number, cz: number, axis: 'x' | 'z', out: number) => {
    // `axis` = the direction the wall runs; `out` = signed outward offset of the cladding plane
    const t = 0.3;
    const at = (y0: number, y1: number, mat: THREE.Material, th = t) => axis === 'z'
      ? box(th, y1 - y0, len, mat, cx + out, (y0 + y1) / 2, cz)
      : box(len, y1 - y0, th, mat, cx, (y0 + y1) / 2, cz + out);
    at(0, PL, mPlinth, 0.5);
    at(PL, WIN0, mWall);
    at(WIN0, WIN1, mSky, 0.12);
    at(WIN1, EAVE + 0.2, mWall);
    // girts (horizontal rails) and the glazing frame
    for (const y of [PL, 5.5, 9.0, WIN0, WIN1]) axis === 'z'
      ? box(0.16, 0.22, len, mFrame, cx + out * 0.55, y, cz)
      : box(len, 0.22, 0.16, mFrame, cx, y, cz + out * 0.55);
    // glazing mullions every 1.5 m
    for (let u = -len / 2 + 0.75; u < len / 2; u += 1.5) axis === 'z'
      ? box(0.1, WIN1 - WIN0, 0.08, mFrame, cx + out * 0.7, (WIN0 + WIN1) / 2, cz + u)
      : box(0.08, WIN1 - WIN0, 0.1, mFrame, cx + u, (WIN0 + WIN1) / 2, cz + out * 0.7);
  };
  // side walls
  for (const s of [-1, 1]) {
    clad(ZF - ZB, s * W, (ZF + ZB) / 2, 'z', s * 0.35);
    for (let z = ZB; z <= ZF + 0.01; z += 6) column(s * W, z, EAVE, 'z');
  }
  // back wall (around the bay door opening, |x| < 9.9, h 13.6) and front wall
  const DOORW = 9.9, DOORH = 13.6;
  for (const s of [-1, 1]) {
    const len = W - DOORW, cx = s * (DOORW + len / 2);
    clad(len, cx, ZB, 'x', -0.35);
  }
  box(2 * DOORW, EAVE - DOORH + 0.2, 0.3, mWall, 0, (DOORH + EAVE + 0.2) / 2, ZB - 0.35);
  clad(2 * W, 0, ZF, 'x', 0.35);
  for (let x = -W; x <= W + 0.01; x += 6) {
    if (Math.abs(x) > DOORW + 0.5) column(x, ZB, EAVE, 'x');
    column(x, ZF, EAVE, 'x');
  }
  // gables: corrugated triangles up to the ridge, with louvred vents
  for (const [z, o] of [[ZB, -0.35], [ZF, 0.35]] as const) {
    const sh = new THREE.Shape();
    sh.moveTo(-W - 0.4, EAVE); sh.lineTo(W + 0.4, EAVE); sh.lineTo(0, RIDGE + 0.25); sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: false });
    put(g, mWall, 0, 0, z + o - 0.15);
    for (const x of [-6, 6]) { box(2.2, 1.4, 0.2, mFrame, x, EAVE + 1.4, z + o * 0.5); for (let k = 0; k < 5; k++) box(2.0, 0.08, 0.3, mSteel, x, EAVE + 0.85 + k * 0.26, z + o * 0.4, 0.5); }
  }

  // ── roof: portal trusses on the column lines, purlins, corrugated roof with skylight strips ──
  for (let z = ZB + 6; z <= ZF - 5.99; z += 6) {
    box(2 * W, 0.34, 0.26, mFrame, 0, EAVE, z); // bottom chord
    for (const s of [-1, 1]) {
      member(new THREE.Vector3(s * W, EAVE + 0.3, z), new THREE.Vector3(0, RIDGE - 0.2, z), 0.32, 0.26, mFrame); // top chord
      for (let i = 1; i < 6; i++) {
        const x = s * i * 4;
        member(new THREE.Vector3(x, EAVE, z), new THREE.Vector3(x, roofY(x) - 0.25, z), 0.12, 0.12, mFrame);
        const xn = s * (i - 1) * 4;
        if (i % 2) member(new THREE.Vector3(xn, EAVE, z), new THREE.Vector3(x, roofY(x) - 0.25, z), 0.1, 0.1, mFrame);
        else member(new THREE.Vector3(xn, roofY(xn) - 0.25, z), new THREE.Vector3(x, EAVE, z), 0.1, 0.1, mFrame);
      }
      // knee brace into the column
      member(new THREE.Vector3(s * W, EAVE - 2.2, z), new THREE.Vector3(s * (W - 2.4), EAVE, z), 0.14, 0.14, mFrame);
    }
    box(0.1, RIDGE - EAVE - 0.4, 0.1, mFrame, 0, (EAVE + RIDGE) / 2 - 0.2, z);
  }
  for (const x of [-21, -15, -9, -3, 3, 9, 15, 21]) box(0.16, 0.24, ZF - ZB, mSteel, x, roofY(x) - 0.05, (ZF + ZB) / 2);
  for (const s of [-1, 1]) {
    const run = Math.hypot(W, RIDGE - EAVE), ang = Math.atan2(RIDGE - EAVE, W);
    const cx = s * W / 2, cy = (EAVE + RIDGE) / 2 + 0.28;
    // two roof panels per slope with a skylight strip between them
    const seg = [[0, 0.42], [0.5, 1]] as const;
    for (const [a, b] of seg) {
      const u = (a + b) / 2 - 0.5, l = (b - a) * run;
      box(l, 0.12, ZF - ZB + 0.8, mRoof, cx + s * u * W, cy - u * (RIDGE - EAVE), (ZF + ZB) / 2, 0, 0, -s * ang);
    }
    const u = 0.46 - 0.5;
    box(0.08 * run, 0.06, ZF - ZB, mSky, cx + s * u * W, cy - u * (RIDGE - EAVE) - 0.05, (ZF + ZB) / 2, 0, 0, -s * ang);
  }
  // ridge ventilator along the roof
  box(1.6, 0.6, ZF - ZB, mSteel, 0, RIDGE + 0.5, (ZF + ZB) / 2);

  // high-bay lamps hanging from the bottom chords
  for (let z = ZB + 6; z <= ZF - 5.99; z += 6) for (const x of [-14, -4, 6, 16]) {
    const x2 = x + (z % 12 === 0 ? 0 : -2);
    box(0.04, 1.3, 0.04, mSteel, x2, EAVE - 0.8, z);
    cyl(0.18, 0.62, 0.55, mSteel, x2, EAVE - 1.65, z, 16);
    cyl(0.56, 0.56, 0.03, mLamp, x2, EAVE - 1.94, z, 16);
  }

  // ── overhead crane: runway beams on column corbels, a full-width bridge, trolley and hook block ──
  const RY = 12.8;
  for (const s of [-1, 1]) {
    box(0.5, 0.8, ZF - ZB, mFrame, s * (W - 0.9), RY, (ZF + ZB) / 2);
    box(0.12, 0.12, ZF - ZB, mSteel, s * (W - 0.9), RY + 0.46, (ZF + ZB) / 2);
    for (let z = ZB; z <= ZF + 0.01; z += 6) { box(1.0, 0.5, 0.5, mFrame, s * (W - 0.6), RY - 0.6, z); member(new THREE.Vector3(s * (W - 0.25), RY - 2, z), new THREE.Vector3(s * (W - 1.0), RY - 0.8, z), 0.14, 0.14, mFrame); }
  }
  const BZ = -0.6;
  for (const dz of [-0.55, 0.55]) box(2 * (W - 0.9), 0.95, 0.4, mYellow, 0, RY + 1.0, BZ + dz);
  for (const s of [-1, 1]) { box(0.9, 0.7, 2.6, mYellow, s * (W - 0.9), RY + 0.85, BZ); box(0.5, 0.18, 2.8, mHazard, s * (W - 0.9), RY + 1.28, BZ); }
  box(2.2, 0.9, 1.9, mSteel, 1.6, RY + 1.2, BZ);
  cyl(0.35, 0.35, 1.6, mOlive, 1.6, RY + 0.55, BZ, 14, Math.PI / 2);
  for (const dx of [-0.15, 0.15]) cyl(0.03, 0.03, RY - 9.6, mSteel, 1.6 + dx, (RY + 9.6) / 2, BZ, 6);
  box(0.55, 0.7, 0.4, mYellow, 1.6, 9.35, BZ);
  cyl(0.06, 0.06, 0.5, mSteel, 1.6, 8.8, BZ, 8);
  put(new THREE.TorusGeometry(0.22, 0.06, 8, 16, Math.PI * 1.4), mSteel, 1.6, 8.45, BZ, 0, 0, -Math.PI * 0.2);

  const [mSteelB, mGrateB, mYellowB, mLampB, mRubberB] = [mSteel, mGrate, mYellow, mLamp, mRubber];
  // ── access gantries either side of the pad (unchanged layout, now with stairs and top rails) ──
  // Each gantry has its own copies of its materials so it can fade out when it stands between the
  // camera and the mech (side views would otherwise look at the mech through a scaffold).
  const gantryMats: Record<number, THREE.MeshStandardMaterial[]> = {};
  for (const s of [-1, 1]) {
    const [mSteel, mGrate, mYellow, mLamp, mRubber] = [mSteelB, mGrateB, mYellowB, mLampB, mRubberB].map((m) => own(m.clone()));
    uvScale.set(mGrate, uvScale.get(mGrateB)!);
    gantryMats[s] = [mSteel, mGrate, mYellow, mLamp, mRubber];
    const x0 = s * 5.8, x1 = s * 7.4;
    for (const x of [x0, x1]) for (const z of [-2.6, 1.4]) box(0.22, 11, 0.22, mSteel, x, 5.5, z);
    for (const y of [4.3, 7.4, 10.6]) {
      const xi = s * 3.8, deck = y < 10;
      if (deck) {
        box(Math.abs(x1 - xi) + 0.2, 0.1, 4.2, mGrate, (x1 + xi) / 2, y, -0.6);
        box(Math.abs(x1 - xi) + 0.2, 0.06, 0.06, mYellow, (x1 + xi) / 2, y + 1.05, 1.45);
        box(Math.abs(x1 - xi) + 0.2, 0.06, 0.06, mYellow, (x1 + xi) / 2, y + 0.55, 1.45);
        box(0.06, 0.06, 4.2, mYellow, xi, y + 1.05, -0.6);
        for (let k = 0; k < 4; k++) box(0.05, 1.05, 0.05, mYellow, xi + (s * k * (Math.abs(x1 - xi))) / 3, y + 0.53, 1.45);
        box(0.05, 1.05, 0.05, mYellow, xi, y + 0.53, -2.6);
        box(Math.abs(x1 - xi) + 0.2, 0.15, 0.03, mYellow, (x1 + xi) / 2, y + 0.12, 1.45); // toe board
      } else {
        // tower cap frame
        for (const z of [-2.6, 1.4]) box(1.8, 0.2, 0.22, mSteel, (x0 + x1) / 2, 11, z);
        for (const x of [x0, x1]) box(0.22, 0.2, 4.2, mSteel, x, 11, -0.6);
      }
    }
    for (let k = 0; k < 4; k++) {
      const y = 1.4 + k * 2.6;
      box(0.08, 4.4, 0.08, mSteel, x1 + s * 0.1, y, -0.6, Math.atan2(4.0, 2.6) * (k % 2 ? 1 : -1), 0, 0);
    }
    // ladder up the outer face of each tower
    for (const dz of [-0.25, 0.25]) box(0.05, 10.8, 0.05, mYellow, x1 + s * 0.35, 5.4, -1.6 + dz);
    for (let y = 0.4; y < 10.6; y += 0.32) box(0.04, 0.04, 0.5, mSteel, x1 + s * 0.35, y, -1.6);
    // work lamps on the gantry facing the mech
    for (const y of [5.9, 9.0]) {
      cyl(0.22, 0.32, 0.4, mSteel, s * 5.55, y, 1.45, 14, 0, 0, s * Math.PI / 2.6);
      cyl(0.2, 0.2, 0.02, mLamp, s * 5.35, y - 0.08, 1.45, 14, 0, 0, s * Math.PI / 2.6);
    }
    // umbilical: a power/coolant line from each gantry down to the pad
    pipe([[x0, 9.6, 1.2], [s * 4.6, 9.2, 1.2], [s * 4.2, 2.0, 1.8], [s * 3.6, 0.15, 2.4]], 0.07, mRubber);
  }

  // ── back wall: the armoured bay door ──
  for (let i = 0; i < 10; i++) {
    const y = 0.68 + i * 1.32;
    box(2 * DOORW - 0.4, 1.26, 0.32, i === 0 ? mHazard : mSteel, 0, y, ZB - 0.05);
    box(2 * DOORW - 0.4, 0.12, 0.42, mFrame, 0, y + 0.62, ZB);
    for (let x = -8; x <= 8.01; x += 4) box(0.16, 1.1, 0.4, mFrame, x, y, ZB); // panel stiffeners
  }
  for (const s of [-1, 1]) {
    box(1.1, DOORH + 1.4, 1.2, mYellow, s * (DOORW + 0.4), (DOORH + 1.4) / 2, ZB + 0.25); // jamb
    box(0.6, DOORH, 0.05, mHazard, s * (DOORW - 0.12), DOORH / 2, ZB + 0.88);
    box(0.4, DOORH + 1.6, 0.4, mSteel, s * (DOORW - 0.35), (DOORH + 1.6) / 2, ZB - 0.3); // guide rail
    cyl(0.22, 0.22, 0.35, mAmber, s * (DOORW + 0.4), DOORH + 1.65, ZB + 0.6, 12); // rotating beacon
    cyl(0.25, 0.25, 0.12, mSteel, s * (DOORW + 0.4), DOORH + 1.42, ZB + 0.6, 12);
  }
  box(2 * DOORW + 2.4, 1.4, 1.3, mFrame, 0, DOORH + 0.7, ZB + 0.25); // header beam
  box(2 * DOORW + 2.4, 0.35, 0.06, mHazard, 0, DOORH + 0.25, ZB + 0.92);
  box(2.6, 1.6, 1.2, mOlive, DOORW - 2.2, DOORH + 2.2, ZB + 0.2); // lift motor
  cyl(0.45, 0.45, 1.8, mSteel, DOORW - 4.2, DOORH + 2.2, ZB + 0.2, 14, 0, 0, Math.PI / 2);
  // door control post and personnel door beside the frame
  box(0.5, 1.5, 0.35, mOlive, -DOORW - 2.2, 0.75, ZB + 0.6);
  box(0.36, 0.5, 0.05, mScreen, -DOORW - 2.2, 1.25, ZB + 0.8);
  box(1.3, 2.3, 0.12, mSteel, DOORW + 3.2, 1.15, ZB + 0.15);
  box(1.6, 0.12, 0.2, mFrame, DOORW + 3.2, 2.36, ZB + 0.2);
  box(0.5, 0.2, 0.06, mGreenLed, DOORW + 3.2, 2.6, ZB + 0.25);
  for (const s of [-1, 1]) box(0.12, 3.0, 0.12, mBlue, s * 13.5, 4.6, ZB + 0.05);

  // ── left wall: logistics. Pallet racking, crates and ammunition, supply duct, cable trays ──
  const LX = -W + 0.3;
  for (let z = -16; z <= 10.01; z += 2.6) for (const dx of [0.2, 1.3]) box(0.1, 6.2, 0.1, mBlueRack, LX + dx, 3.1, z);
  for (const y of [0.2, 2.1, 4.0, 5.9]) for (const dx of [0.2, 1.3]) box(0.08, 0.14, 26.1, mOrange, LX + dx, y, -2.95);
  for (let z = -16; z < 10; z += 2.6) for (const y of [0.27, 2.17, 4.07]) {
    // a pallet with a load of crates, ammunition cans or a covered part
    const zc = z + 1.3, kind = R();
    box(1.0, 0.12, 1.1, mWood, LX + 0.75, y + 0.06, zc);
    if (kind < 0.4) { const h = 0.6 + R() * 0.9; box(0.95, h, 1.0, mWood, LX + 0.75, y + 0.12 + h / 2, zc); box(0.97, 0.06, 1.02, mSteel, LX + 0.75, y + 0.12 + h * 0.7, zc); }
    else if (kind < 0.75) { for (const dz of [-0.26, 0.26]) for (let k = 0; k < 2; k++) box(0.8, 0.36, 0.44, mOlive, LX + 0.75, y + 0.3 + k * 0.38, zc + dz); }
    else if (kind < 0.9) { cyl(0.28, 0.28, 0.9, mOlive, LX + 0.75, y + 0.57, zc - 0.25, 12); cyl(0.28, 0.28, 0.9, mRed, LX + 0.75, y + 0.57, zc + 0.25, 12); }
    else { box(0.9, 1.2, 1.0, mRubber, LX + 0.75, y + 0.72, zc, 0, 0, 0.04); }
  }
  // supply air duct with drops and diffusers
  const DY = 9.6;
  box(1.2, 1.0, ZF - ZB - 2, mDuct, -W + 1.4, DY, (ZF + ZB) / 2);
  for (let z = ZB + 2; z < ZF - 1; z += 3) { box(1.3, 0.06, 0.08, mSteel, -W + 1.4, DY - 0.55, z); box(0.06, 1.1, 0.06, mSteel, -W + 0.6, DY, z); }
  for (let z = ZB + 5; z < ZF - 3; z += 6) { box(0.7, 1.2, 0.7, mDuct, -W + 1.4, DY - 1.0, z); box(0.9, 0.12, 0.9, mSteel, -W + 1.4, DY - 1.65, z); for (let k = 0; k < 4; k++) box(0.8, 0.03, 0.06, mRubber, -W + 1.4, DY - 1.72, z - 0.3 + k * 0.2); }
  // cable tray with bundled cables, conduits dropping to the distribution boards
  const CY = 7.4;
  box(0.6, 0.04, ZF - ZB - 2, mSteel, -W + 0.8, CY, (ZF + ZB) / 2);
  for (const dx of [-0.3, 0.3]) box(0.03, 0.14, ZF - ZB - 2, mSteel, -W + 0.8 + dx, CY + 0.07, (ZF + ZB) / 2);
  for (const dx of [-0.15, 0, 0.15]) cyl(0.05, 0.05, ZF - ZB - 2, mRubber, -W + 0.8 + dx, CY + 0.07, (ZF + ZB) / 2, 8, Math.PI / 2);
  for (const z of [14.5, 16.5, 18.5]) {
    box(0.4, 2.0, 1.4, mFrame, -W + 0.4, 2.2, z); // distribution boards
    box(0.05, 0.12, 0.3, mGreenLed, -W + 0.62, 2.9, z - 0.3);
    box(0.05, 0.12, 0.3, mAmber, -W + 0.62, 2.9, z + 0.3);
    cyl(0.05, 0.05, CY - 3.2, mSteel, -W + 0.5, (CY + 3.2) / 2, z, 8);
  }
  // fire point
  box(0.3, 1.2, 0.9, mRed, -W + 0.35, 1.4, -19);

  // ── right wall: service. Pipe runs, hydraulic power unit, air receivers, weld and tool bay, spare armour ──
  const RX = W - 0.35;
  const runs: [number, number, THREE.Material][] = [[4.0, 0.2, mRed], [4.7, 0.13, mYellow], [5.4, 0.26, mSteel], [6.1, 0.1, mOlive]];
  for (const [y, r, mat] of runs) pipe([[RX - 0.5, y, ZB + 1], [RX - 0.5, y, ZF - 1]], r, mat);
  for (let z = ZB + 2; z < ZF - 1; z += 3) { box(0.7, 2.5, 0.12, mSteel, RX - 0.35, 5.05, z); }
  // hydraulic power unit, fed from the runs
  const HZ = -6;
  box(2.4, 2.0, 5.2, mOlive, RX - 1.7, 1.0, HZ);
  box(2.5, 0.12, 5.3, mSteel, RX - 1.7, 2.06, HZ);
  cyl(0.55, 0.55, 1.6, mSteel, RX - 1.7, 2.7, HZ - 1.2, 16, Math.PI / 2);
  for (let k = 0; k < 3; k++) cyl(0.22, 0.22, 0.9, mRed, RX - 2.4 + k * 0.6, 2.55, HZ + 1.5, 12);
  box(0.06, 0.6, 1.2, mScreen, RX - 2.93, 1.3, HZ + 1.6);
  pipe([[RX - 0.5, 5.4, HZ - 1.2], [RX - 1.2, 5.4, HZ - 1.2], [RX - 1.7, 3.5, HZ - 1.2]], 0.16, mSteel);
  pipe([[RX - 0.5, 4.0, HZ + 2.2], [RX - 1.0, 4.0, HZ + 2.2], [RX - 1.0, 2.1, HZ + 2.2]], 0.12, mRed);
  // high-pressure hoses snaking across the floor to the pad
  pipe([[RX - 2.9, 0.4, HZ + 0.6], [RX - 4.5, 0.08, HZ + 1.4], [10, 0.08, 1.2], [6.8, 0.08, 1.6]], 0.06, mRubber);
  // air receivers
  for (const z of [4, 7.2]) {
    cyl(0.85, 0.85, 3.6, mOlive, RX - 1.3, 2.6, z, 20);
    put(new THREE.SphereGeometry(0.85, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), mOlive, RX - 1.3, 4.4, z);
    put(new THREE.SphereGeometry(0.85, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mOlive, RX - 1.3, 0.8, z);
    for (let k = 0; k < 3; k++) { const a = k * 2.1; box(0.1, 0.8, 0.1, mSteel, RX - 1.3 + Math.cos(a) * 0.65, 0.3, z + Math.sin(a) * 0.65); }
    cyl(0.08, 0.08, 0.3, mSteel, RX - 1.3, 4.95, z, 8);
    pipe([[RX - 1.3, 5.1, z], [RX - 1.3, 5.4, z], [RX - 0.5, 5.4, z]], 0.07, mSteel);
  }
  // weld and tool bay: bench, tool board, roll cabinets, a welding set
  const TZ = 14.5;
  box(1.0, 0.08, 4.0, mSteel, RX - 0.9, 0.95, TZ);
  for (const dz of [-1.9, 1.9]) for (const dx of [-0.4, 0.4]) box(0.07, 0.95, 0.07, mSteel, RX - 0.9 + dx, 0.47, TZ + dz);
  box(0.08, 1.6, 3.6, mGrate, RX - 0.25, 2.1, TZ);
  for (let k = 0; k < 8; k++) box(0.08, 0.06 + R() * 0.4, 0.06, mSteel, RX - 0.32, 1.9 + R() * 0.8, TZ - 1.5 + k * 0.42);
  for (const dz of [-3.4, -2.6]) { box(0.7, 1.1, 0.7, mRed, RX - 0.8, 0.6, TZ + dz); for (let k = 0; k < 4; k++) box(0.02, 0.02, 0.6, mSteel, RX - 1.16, 0.3 + k * 0.22, TZ + dz); }
  box(0.7, 0.9, 0.5, mOlive, RX - 1.4, 0.55, TZ + 3.1);
  for (const dz of [-0.15, 0.15]) cyl(0.12, 0.12, 0.08, mRubber, RX - 1.4, 0.1, TZ + 3.1 + dz, 10, Math.PI / 2);
  // spare armour stood in a cradle (same military olive as the stock frames)
  for (let k = 0; k < 4; k++) box(0.25, 2.4 - k * 0.2, 1.8, mOlive, RX - 1.0 - k * 0.42, 1.25 - k * 0.1, -15, 0, 0, -0.12);
  box(2.2, 0.3, 2.2, mSteel, RX - 1.6, 0.15, -15);
  box(0.12, 1.6, 0.12, mSteel, RX - 0.4, 0.8, -15.9); box(0.12, 1.6, 0.12, mSteel, RX - 0.4, 0.8, -14.1);

  // ── front wall: crew side. Control-room mezzanine with stair, lockers, workbenches, parts-store shutter ──
  const MX0 = 5, MX1 = W - 0.4, MZ = 19.5, MY = 5.2, RT = 8.8;
  box(MX1 - MX0, 0.4, ZF - MZ, mFrame, (MX0 + MX1) / 2, MY, (MZ + ZF) / 2); // deck
  for (const x of [MX0 + 0.2, (MX0 + MX1) / 2, MX1 - 0.4]) column(x, MZ + 0.2, MY - 0.2, 'x', 0.35, 0.3);
  box(MX1 - MX0, 0.3, 0.3, mYellow, (MX0 + MX1) / 2, MY + 0.35, MZ + 0.15); // edge kerb
  // room: glazed front, solid ends, roof slab with plant on top
  box(MX1 - MX0, 0.7, 0.2, mFrame, (MX0 + MX1) / 2, MY + 0.55, MZ + 0.4);
  box(MX1 - MX0, RT - MY - 1.9, 0.1, mWindow, (MX0 + MX1) / 2, MY + 0.9 + (RT - MY - 1.9) / 2, MZ + 0.45, -0.12, 0, 0);
  for (let x = MX0; x <= MX1 + 0.01; x += 1.6) box(0.12, RT - MY - 0.6, 0.14, mFrame, x, MY + 0.2 + (RT - MY - 0.6) / 2, MZ + 0.45);
  box(MX1 - MX0 + 0.3, 0.5, ZF - MZ, mFrame, (MX0 + MX1) / 2, RT, (MZ + ZF) / 2);
  box(0.2, RT - MY, ZF - MZ, mWall, MX0, (MY + RT) / 2, (MZ + ZF) / 2);
  for (const x of [MX0 + 2, MX0 + 6]) { box(2.4, 1.2, 1.6, mOlive, x, RT + 0.85, 23); box(1.8, 0.1, 1.8, mSteel, x, RT + 1.5, 23); }
  box(0.9, 2.1, 0.1, mSteel, MX0 + 0.05, MY + 1.25, MZ + 2.2, 0, Math.PI / 2, 0); // room door
  // stair: a straight flight along the room's end wall up to a landing
  const SX = MX0 - 1.0, S0 = 10.6, SR = 15, rise = MY / SR, run = 0.5;
  for (let i = 0; i < SR; i++) box(1.5, 0.06, 0.32, mGrate, SX, rise * (i + 1) - 0.03, S0 + i * run + 0.25);
  for (const dx of [-0.8, 0.8]) {
    member(new THREE.Vector3(SX + dx, 0, S0), new THREE.Vector3(SX + dx, MY, S0 + SR * run), 0.08, 0.3, mSteel);
    member(new THREE.Vector3(SX + dx, 1.0, S0), new THREE.Vector3(SX + dx, MY + 1.0, S0 + SR * run), 0.05, 0.05, mYellow);
    for (let i = 0; i <= SR; i += 5) box(0.05, 1.0, 0.05, mYellow, SX + dx, rise * i + 0.5, S0 + i * run);
  }
  box(1.6, 0.12, 2.0, mGrate, SX, MY, S0 + SR * run + 0.9); // landing
  column(SX - 0.7, S0 + SR * run + 1.7, MY, 'x', 0.3, 0.25);
  column(SX + 0.7, S0 + SR * run + 1.7, MY, 'x', 0.3, 0.25);
  // under the mezzanine: lockers against the wall, two workstations facing the bay
  for (let x = MX0 + 0.8; x < MX1 - 0.4; x += 0.62) {
    box(0.58, 2.1, 0.55, (Math.round(x * 10) % 3 === 0) ? mOlive : mSteel, x, 1.05, ZF - 0.7);
    box(0.02, 0.25, 0.02, mRubber, x + 0.2, 1.2, ZF - 0.98);
    for (let k = 0; k < 3; k++) box(0.3, 0.02, 0.02, mRubber, x, 1.8 + k * 0.06, ZF - 0.98);
  }
  for (const x of [MX0 + 3.5, MX0 + 10.5]) {
    box(3.0, 0.08, 1.1, mSteel, x, 0.92, MZ + 2.2);
    for (const dx of [-1.4, 1.4]) box(0.08, 0.9, 1.0, mFrame, x + dx, 0.46, MZ + 2.2);
    for (const dx of [-0.8, 0.8]) { box(0.9, 0.55, 0.06, mRubber, x + dx, 1.35, MZ + 2.55, -0.15); box(0.82, 0.48, 0.02, mScreen, x + dx, 1.35, MZ + 2.51, -0.15); }
    box(0.5, 0.5, 0.5, mRubber, x - 0.2, 0.5, MZ + 1.1);
  }
  // parts-store roller shutter and personnel door on the left half
  const SHX = -13;
  for (let i = 0; i < 18; i++) box(6.0, 0.3, 0.1, mSteel, SHX, 0.15 + i * 0.33, ZF - 0.12);
  box(6.6, 0.9, 0.9, mFrame, SHX, 6.4, ZF - 0.5);
  for (const s of [-1, 1]) box(0.35, 6.4, 0.35, mYellow, SHX + s * 3.2, 3.2, ZF - 0.25);
  box(6.0, 0.4, 0.04, mHazard, SHX, 0.2, ZF - 0.2);
  box(1.3, 2.3, 0.12, mSteel, -4.5, 1.15, ZF - 0.12);
  box(0.5, 0.2, 0.06, mGreenLed, -4.5, 2.55, ZF - 0.2);
  // parts shelving between the shutter and the corner
  for (const x of [-22.4, -19.6]) for (const dz of [-0.5, 0.5]) box(0.08, 3.6, 0.08, mBlueRack, x, 1.8, ZF - 0.9 + dz);
  for (const y of [0.4, 1.6, 2.8]) {
    box(2.9, 0.06, 1.1, mSteel, -21, y, ZF - 0.9);
    for (let k = 0; k < 3; k++) { const h = 0.3 + R() * 0.5; box(0.7, h, 0.8, k % 2 ? mOlive : mWood, -22.0 + k * 0.95, y + 0.03 + h / 2, ZF - 0.9); }
  }

  // ── wear and tear (Low and up): oil spills, hydraulic drips, track scuffs from the bay door, dust drifts ──
  if (worn) {
    const atlas = (rgba: string, core: number, hard = 0) => {
      const t = own(canvasTexture(256, (g, sz) => { g.clearRect(0, 0, sz, sz); spillAtlas(g, sz, rgba, core, hard); }, false));
      return t;
    };
    const mOil = std({ color: '#0b0a09', roughness: 0.28, metalness: 0, alphaMap: atlas('rgba(255,255,255,', 0.9, 0.35), transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    const mGrime = std({ color: '#26231f', roughness: 0.95, metalness: 0, alphaMap: atlas('rgba(255,255,255,', 0.55), transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const mDust = std({ color: '#8d8578', roughness: 1, metalness: 0, alphaMap: atlas('rgba(255,255,255,', 0.5), transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    // track scuffs: long rubber streaks, faded at both ends
    const scuffTex = own(canvasTexture(256, (g, sz) => {
      g.clearRect(0, 0, sz, sz);
      for (let i = 0; i < 40; i++) {
        const y = sz * (0.15 + R() * 0.7), h = 1 + R() * 4, a = 0.15 + R() * 0.35;
        const gr = g.createLinearGradient(0, 0, sz, 0);
        gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.2 + R() * 0.2, `rgba(255,255,255,${a})`);
        gr.addColorStop(0.6 + R() * 0.2, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, y, sz, h);
      }
    }, false));
    const mScuff = std({ color: '#121110', roughness: 0.7, metalness: 0, alphaMap: scuffTex, transparent: true, opacity: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const decal = (mat: THREE.Material, x: number, z: number, w: number, d: number, rot = R() * Math.PI, y = 0.012, cell = true) => {
      const g = new THREE.PlaneGeometry(w, d);
      if (cell) {
        const cx = R() < 0.5 ? 0 : 0.5, cy = R() < 0.5 ? 0 : 0.5;
        const uv = g.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, cx + uv.getX(i) * 0.5, cy + uv.getY(i) * 0.5);
      }
      put(g, mat, x, y, z, -Math.PI / 2, 0, rot);
    };
    // oil and hydraulic fluid where the mechs stand and where they are serviced
    for (let i = 0; i < 5; i++) { const a = R() * Math.PI * 2, r = 1.5 + R() * 2.2; decal(mOil, Math.cos(a) * r, Math.sin(a) * r, 0.8 + R() * 1.2, 0.7 + R(), undefined, 0.095); }
    for (let i = 0; i < 5; i++) { const a = R() * Math.PI * 2, r = 5 + R() * 2; decal(mOil, Math.cos(a) * r, Math.sin(a) * r + 0.5, 1.2 + R() * 2, 1 + R() * 1.4); }
    for (let i = 0; i < 6; i++) decal(mOil, W - 3 - R() * 3, -6 + (R() - 0.5) * 6, 1 + R() * 1.6, 0.8 + R() * 1.4); // under the HPU
    for (let i = 0; i < 5; i++) decal(mOil, (R() - 0.5) * 14, ZB + 3 + R() * 6, 1.5 + R() * 2.5, 1 + R() * 2); // by the door
    for (let i = 0; i < 4; i++) decal(mOil, W - 3 - R() * 2, 12 + R() * 5, 0.8 + R(), 0.7 + R()); // weld bay
    // general grime: big soft patches across the hall
    for (let i = 0; i < 22; i++) decal(mGrime, (R() - 0.5) * (2 * W - 6), ZB + 3 + R() * (ZF - ZB - 6), 3 + R() * 6, 3 + R() * 6);
    // dust drifts along the walls and in the corners
    for (let i = 0; i < 16; i++) { const s = R() < 0.5 ? -1 : 1; decal(mDust, s * (W - 1.2 - R() * 1.5), ZB + 2 + R() * (ZF - ZB - 4), 2 + R() * 3, 1.5 + R() * 2); }
    for (let i = 0; i < 8; i++) decal(mDust, (R() - 0.5) * (2 * W - 6), ZF - 1.4 - R() * 1.5, 2.5 + R() * 3, 1.2 + R() * 1.5);
    // track scuffs: frames walk in through the bay door and turn onto the pad
    for (const s of [-1, 1]) {
      for (let k = 0; k < 3; k++) decal(mScuff, s * (1.3 + k * 0.5) + (R() - 0.5) * 0.4, ZB + 7 + k * 0.8, 2.2 + R() * 0.8, 9 + R() * 3, Math.PI / 2 + (R() - 0.5) * 0.12, 0.011, false);
    }
    for (let i = 0; i < 6; i++) decal(mScuff, (R() - 0.5) * 10, (R() - 0.5) * 8 - 2, 1.4 + R(), 4 + R() * 3, R() * Math.PI, 0.011, false);
  }

  for (const [mat, geos] of buckets) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    own(merged);
    const m = new THREE.Mesh(merged, mat);
    const glow = mat === mLamp || mat === mBlue || mat === mAmber || mat === mGreenLed || mat === mScreen || mat === mSky || mat === mWindow || gantryMats[-1][3] === mat || gantryMats[1][3] === mat;
    m.castShadow = !glow && !mat.transparent && mat !== mPaint && mat !== mHazard && mat !== mWall && mat !== mRoof && mat !== mPlinth;
    m.receiveShadow = !glow;
    group.add(m);
  }

  // Low and up: world-space weathering on every plain surface (grime, rain streaks, rust on bare steel, dust
  // on top faces, damp feet), the same wear the arenas get. The floor has its own shader; lamps, glass and
  // decals are left alone.
  if (worn) {
    // tread plate on the pad and the gantry decks is walked on and kept up: scuffed, hardly rusted
    for (const m of [mPad, mGrate, gantryMats[-1][1], gantryMats[1][1]]) grunge(m, { amount: 0.6, rust: 0.08, dust: '#857e72', dustAmount: 0.15, wet: 0.1 });
    grungeScene(group, { amount: 0.85, rust: 0.4, dust: '#857e72', dustAmount: 0.28, wet: 0.2 });
  }

  // stencilled and printed signs
  const sign = (text: string, w: number, h: number, x: number, y: number, z: number, ry: number, ink?: string, bg?: string, sub?: string, op = 0.9) => {
    const m = new THREE.Mesh(own(new THREE.PlaneGeometry(w, h)), own(new THREE.MeshBasicMaterial({ map: own(stencil(text, w, h, ink, bg, sub)), transparent: true, depthWrite: false, toneMapped: false, opacity: op, polygonOffset: true, polygonOffsetFactor: -2 })));
    m.position.set(x, y, z); m.rotation.y = ry;
    group.add(m);
  };
  sign('BAY 07', 7, 2.1, 0, EAVE + 1.0, ZB + 0.12, 0, undefined, undefined, undefined, 0.85);
  sign('CAUTION', 2.4, 1.4, -DOORW - 2.2, 3.2, ZB + 0.08, 0, '#151515', 'rgba(220,170,30,0.95)', 'DOOR IN MOTION');
  sign('SECTOR 3', 6, 1.6, -W + 0.2, 7.2 + 1.8, 0, Math.PI / 2, undefined, undefined, 'LOGISTICS / ORDNANCE');
  sign('HYDRAULICS', 4, 1.3, W - 0.2, 7.6, HZ, -Math.PI / 2, '#151515', 'rgba(220,170,30,0.95)', '210 BAR  ·  ISOLATE BEFORE SERVICE');
  sign('NO OPEN FLAME', 2.6, 1.2, W - 0.2, 3.6, TZ + 1.0, -Math.PI / 2, '#f2efe6', 'rgba(150,30,26,0.95)', 'WELD BAY · HOT WORK PERMIT');
  sign('PARTS STORE', 5, 1.2, SHX, 7.5, ZF - 0.2, Math.PI, undefined, undefined, undefined, 0.85);
  sign('BAY CONTROL', 4.6, 1.0, (MX0 + MX1) / 2, RT + 0.05, MZ + 0.24, Math.PI, '#e8e4d8', 'rgba(32,38,44,0.95)');

  // ── lighting ──
  const key = new THREE.SpotLight('#ffe2c4', 400, 40, 0.42, 0.55, 1.6);
  key.position.set(7, 13, 10);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 2;
  key.shadow.camera.near = 4;
  key.shadow.camera.far = 40;
  const top = new THREE.SpotLight('#dfe8f2', 240, 30, 0.5, 0.7, 1.6);
  top.position.set(-1.5, 15, 1.5);
  const rimL = new THREE.DirectionalLight('#7fb4ff', 1.5);
  rimL.position.set(-9, 7, -9);
  const rimR = new THREE.DirectionalLight('#a9c8ff', 1.0);
  rimR.position.set(9, 5, -8);
  const fill = new THREE.HemisphereLight('#8a96a4', '#2b2520', 0.5);
  const front = new THREE.DirectionalLight('#ffffff', 0.35);
  front.position.set(-3, 4, 12);
  // the high-bay lamps wash the side walls and the crew side (no shadows: these only lift the hall out of the dark)
  const washL = new THREE.SpotLight('#ffe9cc', 260, 46, 0.9, 0.9, 1.4);
  washL.position.set(-8, EAVE - 2, 2); washL.target.position.set(-W, 3, 2);
  const washR = new THREE.SpotLight('#ffe9cc', 260, 46, 0.9, 0.9, 1.4);
  washR.position.set(8, EAVE - 2, 2); washR.target.position.set(W, 3, 2);
  const washF = new THREE.SpotLight('#ffdcb0', 150, 40, 0.75, 0.9, 1.4);
  washF.position.set(0, EAVE - 1, 6); washF.target.position.set(0, 5, ZF);
  group.add(key, key.target, top, top.target, rimL, rimR, fill, front, washL, washL.target, washR, washR.target, washF, washF.target);

  const aimAt = (y: number) => {
    key.target.position.set(0, y, 0);
    top.target.position.set(0, y * 0.6, 0);
    key.target.updateMatrixWorld();
    top.target.updateMatrixWorld();
  };
  aimAt(4);

  const fade: Record<number, number> = { [-1]: 1, [1]: 1 };
  const update = (cam: THREE.Vector3, dt: number) => {
    for (const side of [-1, 1]) {
      // where the line from the mech to the eye crosses the gantry's middle plane (x = ±5.6)
      let block = false;
      if (cam.x * side > 3.6) {
        const k = 5.6 / Math.abs(cam.x);
        const zc = cam.z * Math.min(1, k);
        block = zc > -3.4 && zc < 2.2;
      }
      const want = block ? 0.14 : 1;
      const f = (fade[side] += (want - fade[side]) * Math.min(1, dt * 7));
      const see = f > 0.985;
      for (const m of gantryMats[side]) {
        if (m.transparent === see) { m.transparent = !see; m.depthWrite = see; m.needsUpdate = true; }
        m.opacity = see ? 1 : f;
      }
    }
  };

  return {
    group,
    bounds: new THREE.Box3(new THREE.Vector3(-W + 2.2, 0.35, ZB + 2.4), new THREE.Vector3(W - 2.2, EAVE - 2.6, ZF - 2.4)),
    aimAt,
    update,
    dispose: () => { for (const d of disposables) d.dispose(); group.removeFromParent(); },
  };
}
