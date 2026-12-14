import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { markShared, weatherPaint } from '../engine/materials';
import { isDetailed, isUltra } from '../engine/gfxTier';
import { mechMats } from './mechMaterials';

/*
 * Articulated mech hands.
 *
 * A hand is a palm, three or four fingers and a thumb, each finger three phalanges on hinge joints. Every phalanx is
 * real geometry (a frame core, dorsal armour, a knuckle axle, a rubber grip pad) bound rigidly to its own bone, and
 * all pieces of one material are merged into one skinned mesh. A whole hand is five or six draw calls however many
 * pieces it has, and its fingers still move independently.
 *
 * Hand space: the wrist pivot is the origin, fingers point along +Z, the fingers are stacked along Y (index on top)
 * and the palm faces the body's centre line (-side along X), with the back of the hand outward. Fingers curl about
 * their own Y axis toward the palm. A fist closes round a cylinder along Y: held weapons hang from `grip`, at the
 * top of the fist in the middle of that cylinder.
 */

export type HandStyle = 'standard' | 'light' | 'heavy' | 'tube' | 'prism' | 'breaker' | 'mimic';
export type HandGrip = 'open' | 'relaxed' | 'fist' | 'gun';

/** Radius of every held grip or hilt (m): a hand closes until its fingers touch it. */
export const GRIP_R = 0.06;

type Look = 'plated' | 'slim' | 'heavy' | 'tube' | 'claw' | 'gauntlet' | 'human';
type MatKey = 'frame' | 'gunmetal' | 'steel' | 'rubber' | 'primary' | 'secondary';
const MAT_KEYS: MatKey[] = ['frame', 'gunmetal', 'steel', 'rubber', 'primary', 'secondary'];

interface FingerSpec { y: number; len: number; w: number; h: number; splay: number }
interface ThumbSpec { len: number; w: number; h: number; x: number; y: number; z: number; yaw: number; pitch: number; roll: number }
interface Spec { look: Look; t: number; palmL: number; palmW: number; palmT: number; fingers: FingerSpec[]; thumb: ThumbSpec }

/** Phalanx lengths as fractions of a finger, and of the thumb (metacarpal, proximal, distal). */
const SEG = [0.42, 0.33, 0.25];
const TSEG = [0.4, 0.34, 0.26];

/** Per arm style, in units of the arm's thickness t: palm length/width/thickness, finger lengths, width, depth, thumb length. */
const STYLES: Record<HandStyle, { look: Look; pl: number; pw: number; pt: number; len: number[]; w: number; h: number; tl: number }> = {
  standard: { look: 'plated', pl: 0.62, pw: 0.66, pt: 0.26, len: [0.86, 0.94, 0.88, 0.72], w: 0.15, h: 0.14, tl: 0.8 },
  light: { look: 'slim', pl: 0.6, pw: 0.6, pt: 0.22, len: [0.94, 1.02, 0.96, 0.8], w: 0.13, h: 0.12, tl: 0.84 },
  heavy: { look: 'heavy', pl: 0.6, pw: 0.72, pt: 0.3, len: [0.78, 0.82, 0.74], w: 0.215, h: 0.19, tl: 0.74 },
  tube: { look: 'tube', pl: 0.6, pw: 0.64, pt: 0.26, len: [0.86, 0.94, 0.88, 0.72], w: 0.14, h: 0.14, tl: 0.8 },
  prism: { look: 'claw', pl: 0.6, pw: 0.66, pt: 0.26, len: [0.98, 1.04, 0.94], w: 0.19, h: 0.16, tl: 0.86 },
  breaker: { look: 'gauntlet', pl: 0.62, pw: 0.74, pt: 0.3, len: [0.8, 0.86, 0.8, 0.68], w: 0.165, h: 0.17, tl: 0.76 },
  mimic: { look: 'human', pl: 0.6, pw: 0.62, pt: 0.24, len: [0.92, 1.0, 0.94, 0.76], w: 0.135, h: 0.12, tl: 0.82 },
};

/** The hand each arm part style comes with. */
export function handStyleFor(armStyle: string): HandStyle {
  return (armStyle in STYLES ? armStyle : 'standard') as HandStyle;
}

function makeSpec(style: HandStyle, t: number, side: 1 | -1): Spec {
  const S = STYLES[style];
  const n = S.len.length;
  const W = S.pw * t, w = S.w * t, h = S.h * t;
  const gap = Math.max(0.006, (W - n * w) / (n - 1));
  const span = n * w + (n - 1) * gap;
  // fingers fan out a little: the index points slightly up, the little finger down
  const splay = n === 4 ? [0.07, 0, -0.06, -0.13] : [0.06, -0.03, -0.12];
  const fingers = S.len.map((l, k) => ({ y: span / 2 - w / 2 - k * (w + gap), len: l * t, w, h, splay: splay[k] }));
  const tw = w * 1.12;
  return {
    look: S.look, t, palmL: S.pl * t, palmW: W, palmT: S.pt * t, fingers,
    // thumb: rooted on the palm side near the wrist, angled forward, out of the palm and a little up; the roll tilts
    // its curl so it closes down across the fingers
    thumb: { len: S.tl * t, w: tw, h: h * 1.06, x: -side * S.pt * t * 0.32, y: span / 2 - tw * 0.35, z: S.pl * t * 0.24, yaw: -side * 0.62, pitch: -0.16, roll: side * 0.95 },
  };
}

/* ───────────────────────── geometry ───────────────────────── */

interface Piece { bone: number; geo: THREE.BufferGeometry; mat: MatKey; m: THREE.Matrix4 }

const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
function put(P: Piece[], bone: number, geo: THREE.BufferGeometry, mat: MatKey, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
  P.push({ bone, geo, mat, m: new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _one) });
}

/** Build-time quality: hi = Medium and up (rounder pieces, pads and fine hardware), det = Low and up. */
let hi = true;
let det = true;

/**
 * Rounded box. Finger-sized pieces get a single-step edge roll: at hand size it reads the same as a finer one at a
 * third of the triangles. `fine` (palm-sized pieces) keeps two steps on Medium and up.
 */
function bx(w: number, h: number, d: number, round = 0.25, fine = false): THREE.BufferGeometry {
  if (!det || round <= 0) return new THREE.BoxGeometry(w, h, d);
  return new RoundedBoxGeometry(w, h, d, hi && fine ? 2 : 1, Math.min(w, h, d) * round);
}
/** Smooth normals across the rounded edges after a deformation; only real creases stay sharp. */
function creased(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.deleteAttribute('normal');
  const out = toCreasedNormals(g, Math.PI / 3.2);
  if (out !== g) g.dispose();
  return out;
}
/**
 * Armour shell (thickness along X, width along Y, length along Z): narrows to `narrow` of its width toward -Z and
 * domes outward toward s·X by `dome` in the middle, so a back-of-hand or finger plate reads as pressed, not cut.
 */
function shell(th: number, w: number, len: number, narrow: number, dome: number, s: number, fine = false, ridge = false): THREE.BufferGeometry {
  const g = bx(th, w, len, ridge ? 0.15 : 0.4, fine || ridge);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const f = THREE.MathUtils.clamp(p.getZ(i) / len + 0.5, 0, 1);
    const y = p.getY(i) * (narrow + (1 - narrow) * f);
    const ny = THREE.MathUtils.clamp(y / (w / 2), -1, 1);
    p.setY(i, y);
    // a ridge (two facets meeting down the middle) or a smooth dome
    p.setX(i, p.getX(i) + s * dome * (ridge ? 1 - Math.abs(ny) : 1 - ny * ny));
  }
  return creased(g);
}
function cylY(r: number, len: number, seg = 10): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(r, r, len, det ? (hi ? seg + 6 : seg) : 6);
}
/** Cylinder along Z; rt is the +Z end. */
function cylZ(rt: number, rb: number, len: number, seg = 12): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, len, det ? (hi ? seg + 6 : seg) : 6);
  g.rotateX(Math.PI / 2);
  return g;
}
function ball(r: number, seg = 12): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, det ? (hi ? seg + 4 : seg) : 8, det ? (hi ? seg / 2 + 2 : seg / 2) : 5);
}
function ringZ(r: number, tube: number): THREE.BufferGeometry {
  return new THREE.TorusGeometry(r, tube, det ? 6 : 4, det ? (hi ? 22 : 14) : 8);
}
/** Triangular prism along Z (back radius, front radius), one flat face up, faceted. */
function prismZ(rBack: number, rFront: number, len: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rFront, rBack, len, 3, 1);
  g.rotateY(Math.PI);
  g.rotateX(Math.PI / 2);
  const n = g.toNonIndexed();
  g.dispose();
  n.computeVertexNormals();
  return n;
}
/** Narrows a piece toward +Z: the far end is scaled by kx, ky. */
function taper(g: THREE.BufferGeometry, d: number, kx: number, ky: number): THREE.BufferGeometry {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const f = THREE.MathUtils.clamp(p.getZ(i) / d + 0.5, 0, 1);
    p.setX(i, p.getX(i) * (1 + (kx - 1) * f));
    p.setY(i, p.getY(i) * (1 + (ky - 1) * f));
  }
  return creased(g);
}
function squash(g: THREE.BufferGeometry, sx: number, sy: number, sz: number): THREE.BufferGeometry {
  g.scale(sx, sy, sz);
  return g;
}

/** One phalanx (j = 0 proximal, 1 middle, 2 distal) on its bone, in the look of the arm it belongs to. */
function digit(P: Piece[], sp: Spec, bone: number, j: number, L: number, w: number, h: number, s: number, thumb: boolean): void {
  const tip = j === 2;
  const look = sp.look;
  if (look === 'tube') {
    // segmented tubes: a ball joint, a slim core, an armoured sleeve and a rounded tip
    put(P, bone, ball(h * 0.44), 'gunmetal', 0, 0, 0);
    put(P, bone, cylZ(h * 0.3, h * 0.34, L * 0.9), 'frame', 0, 0, L * 0.48);
    if (!tip) {
      put(P, bone, cylZ(h * 0.45, h * 0.47, L * 0.56, 14), 'primary', 0, 0, L * 0.5);
      if (det) put(P, bone, ringZ(h * 0.46, h * 0.055), 'steel', 0, 0, L * 0.84);
    } else {
      put(P, bone, cylZ(h * 0.34, h * 0.45, L * 0.48, 14), 'secondary', 0, 0, L * 0.42);
      put(P, bone, ball(h * 0.35), 'secondary', 0, 0, L * 0.68);
    }
    if (hi) put(P, bone, bx(h * 0.18, w * 0.5, L * 0.44, 0.3), 'rubber', -s * h * 0.4, 0, L * 0.5);
    return;
  }
  if (look === 'claw') {
    // faceted claws: a box core under a triangular armour ridge, ending in a steel talon
    put(P, bone, cylY(h * 0.38, w * 0.9, 8), 'gunmetal', 0, 0, 0);
    if (!tip) {
      put(P, bone, bx(h * 0.66, w * 0.72, L * 0.96, 0.2), 'frame', 0, 0, L * 0.5);
      put(P, bone, prismZ(w * 0.56, w * 0.48, L * 0.84), 'primary', s * h * 0.22, 0, L * 0.52, 0, 0, -s * Math.PI / 2);
    } else {
      put(P, bone, bx(h * 0.6, w * 0.66, L * 0.42, 0.2), 'frame', 0, 0, L * 0.22);
      put(P, bone, prismZ(w * 0.5, 0.01, L * 1.2), 'steel', 0, 0, L * 0.66, 0, 0, -s * Math.PI / 2);
    }
    if (hi) put(P, bone, bx(h * 0.18, w * 0.56, L * 0.48, 0.3), 'rubber', -s * h * 0.34, 0, L * 0.45);
    return;
  }
  if (look === 'human') {
    // humanoid: round knuckles, tapered segments and a thin armoured lame over the back of each
    put(P, bone, ball(w * 0.44), 'gunmetal', 0, 0, 0);
    put(P, bone, cylZ(w * (tip ? 0.3 : 0.37), w * 0.41, L * (tip ? 0.72 : 0.9)), 'frame', 0, 0, L * (tip ? 0.38 : 0.47));
    put(P, bone, bx(h * 0.24, w * 0.98, L * (tip ? 0.6 : 0.7), 0.4), tip ? 'secondary' : 'primary', s * h * 0.34, 0, L * (tip ? 0.42 : 0.5));
    if (tip && hi) put(P, bone, ball(w * 0.3), 'frame', 0, 0, L * 0.74);
    return;
  }
  // plated, slim, heavy and gauntlet: a tapered box-section phalanx under a domed dorsal plate that overlaps the next
  // joint like a scale, a rounded armoured fingertip, a grip pad underneath
  const heavy = look === 'heavy' || look === 'gauntlet', slim = look === 'slim';
  if (j > 0 || thumb) put(P, bone, cylY(h * 0.42, w * 0.9), 'gunmetal', 0, 0, 0);
  const coreL = tip ? L * 0.66 : L * 0.98;
  put(P, bone, taper(bx(h * 0.7, w * 0.8, coreL, 0.22), coreL, 0.88, 0.9), 'frame', 0, 0, coreL / 2);
  if (!tip) {
    if (!slim || j === 0 || thumb) {
      const th = h * (heavy ? 0.42 : 0.32), pl = L * (heavy ? 0.88 : 0.84);
      put(P, bone, taper(shell(th, w * (heavy ? 1.08 : 1.0), pl, 0.92, h * 0.07, s), pl, 1, 0.9), 'primary', s * h * (heavy ? 0.36 : 0.33), 0, L * 0.56);
    }
    if (look === 'gauntlet' && det) put(P, bone, taper(bx(h * 0.2, w * 0.34, L * 0.6, 0.4), L * 0.6, 1, 0.7), 'secondary', s * h * 0.7, 0, L * 0.54);
  } else {
    const cl = L * 0.74;
    put(P, bone, taper(shell(h * 0.84, w * 0.92, cl, 1, h * 0.05, s), cl, heavy ? 0.86 : 0.64, heavy ? 0.88 : 0.74), 'secondary', s * h * 0.04, 0, L * 0.56);
  }
  if (hi) put(P, bone, bx(h * 0.2, w * 0.64, L * (tip ? 0.46 : 0.56), 0.3), 'rubber', -s * h * 0.36, 0, L * 0.5);
}

/** Palm, wrist ball and thumb socket on bone 0. */
function palm(P: Piece[], sp: Spec, s: number): void {
  const { palmL: L, palmW: W, palmT: T, look } = sp;
  const h = sp.fingers[0].h;
  const heavy = look === 'heavy' || look === 'gauntlet';
  const th = sp.thumb;
  // wrist: a ball joint and a short collar into the palm
  put(P, 0, ball(T * 0.62, 14), 'gunmetal', 0, 0, 0);
  put(P, 0, bx(T * 0.86, W * 0.6, L * 0.34, 0.3), 'frame', 0, 0, L * 0.15);
  // knuckle axle across the finger roots
  put(P, 0, cylY(h * 0.38, W * 0.98, 12), 'gunmetal', 0, 0, L);
  // thumb socket
  put(P, 0, ball(th.w * 0.6, 12), 'gunmetal', th.x, th.y, th.z);
  if (look === 'tube') {
    // a flattened drum for a palm, banded, with a rounded back shell
    put(P, 0, squash(cylZ(W * 0.5, W * 0.5, L * 0.86, 18), T / W, 1, 1), 'frame', 0, 0, L * 0.52);
    put(P, 0, squash(cylZ(W * 0.53, W * 0.54, L * 0.62, 18), (T * 0.5) / W, 1, 1), 'primary', s * T * 0.3, 0, L * 0.5);
    if (det) for (const z of [0.2, 0.84]) put(P, 0, squash(ringZ(W * 0.5, h * 0.07), T / W, 1, 1), 'steel', 0, 0, L * z);
  } else if (look === 'claw') {
    put(P, 0, bx(T, W * 0.92, L * 0.86, 0.15), 'frame', 0, 0, L * 0.52);
    // faceted back: two angled facets meeting in a ridge, a second smaller ridged plate on top, and a forward spike
    // over the knuckles
    put(P, 0, shell(T * 0.3, W * 1.02, L * 0.86, 0.7, T * 0.3, s, true, true), 'primary', s * T * 0.5, 0, L * 0.48);
    put(P, 0, shell(T * 0.14, W * 0.4, L * 0.5, 0.5, T * 0.14, s, false, true), 'secondary', s * T * 0.86, 0, L * 0.44);
    put(P, 0, prismZ(T * 0.3, 0.01, L * 0.36), 'secondary', s * T * 0.56, 0, L * 1.0, 0, 0, -s * Math.PI / 2);
  } else if (look === 'human') {
    put(P, 0, bx(T, W * 0.9, L * 0.86, 0.35), 'frame', 0, 0, L * 0.52);
    put(P, 0, bx(T * 0.3, W * 0.98, L * 0.78, 0.45), 'primary', s * T * 0.5, 0, L * 0.52);
    // knuckle bosses
    for (const f of sp.fingers) put(P, 0, ball(f.w * 0.4), 'secondary', s * T * 0.42, f.y, L * 0.95);
  } else {
    // a frame core narrowing to the wrist, under a domed back shell with a raised spine, and an armoured cap over
    // each knuckle
    put(P, 0, taper(bx(T, W * 0.94, L * 0.88, 0.2, true), L * 0.88, 1, 1.0), 'frame', 0, 0, L * 0.52);
    const th = T * (heavy ? 0.42 : 0.34), dome = T * (heavy ? 0.16 : 0.13);
    const sx = s * T * (heavy ? 0.56 : 0.52);
    put(P, 0, shell(th, W * 1.02, L * 0.86, look === 'slim' ? 0.74 : 0.8, dome, s, true), 'primary', sx, 0, L * 0.47);
    if (look !== 'slim') put(P, 0, shell(T * 0.12, W * 0.24, L * 0.6, 0.6, T * 0.03, s), 'primary', sx + s * (th * 0.5 + dome * 0.9), 0, L * 0.44);
    for (const f of sp.fingers) {
      const kw = f.w * (heavy ? 1.12 : 1.04);
      put(P, 0, shell(T * (heavy ? 0.5 : 0.42), kw, h * (heavy ? 1.15 : 0.95), 1, T * 0.06, s), look === 'slim' ? 'frame' : 'secondary', s * T * 0.36, f.y, L * 0.98);
      // heavy: a stud on each knuckle cap
      if (look === 'heavy' && det) put(P, 0, cylY(h * 0.17, h * 0.16, 8), 'steel', s * T * 0.66, f.y, L * 0.98, 0, 0, Math.PI / 2);
    }
    if (look === 'gauntlet') {
      // flared cuff and a raised ridge down the back of the hand
      put(P, 0, squash(cylZ(W * 0.56, W * 0.5, L * 0.3, 16), (T * 1.15) / W, 1, 1), 'secondary', 0, 0, L * 0.12);
      put(P, 0, shell(T * 0.2, W * 0.32, L * 0.7, 0.7, T * 0.04, s), 'secondary', sx + s * (th * 0.5 + dome * 0.9), 0, L * 0.5);
    }
  }
  // palm pad
  if (hi && look !== 'human') put(P, 0, bx(T * 0.2, W * 0.82, L * 0.68, 0.3), 'rubber', -s * T * 0.55, 0, L * 0.54);
}

interface HandGeo { geos: Map<MatKey, THREE.BufferGeometry>; bind: THREE.Matrix4[] }
const _geoCache = new Map<string, HandGeo>();

/** Bones in a fixed order: 0 palm, then 3 per finger, then the thumb's base and its 3 segments. */
function buildBones(sp: Spec): { bones: THREE.Bone[]; palm: THREE.Bone; fingers: THREE.Bone[][]; thumb: THREE.Bone[] } {
  const palmB = new THREE.Bone();
  palmB.name = 'palm';
  const bones = [palmB];
  const fingers: THREE.Bone[][] = [];
  for (const f of sp.fingers) {
    const chain: THREE.Bone[] = [];
    let parent: THREE.Object3D = palmB;
    for (let j = 0; j < 3; j++) {
      const b = new THREE.Bone();
      if (j === 0) { b.position.set(0, f.y, sp.palmL); b.rotation.x = -f.splay; } else b.position.set(0, 0, SEG[j - 1] * f.len);
      parent.add(b);
      parent = b;
      chain.push(b);
      bones.push(b);
    }
    fingers.push(chain);
  }
  const th = sp.thumb;
  const base = new THREE.Bone();
  base.position.set(th.x, th.y, th.z);
  base.rotation.set(th.pitch, th.yaw, th.roll, 'YXZ');
  palmB.add(base);
  bones.push(base);
  const thumb: THREE.Bone[] = [];
  let parent: THREE.Object3D = base;
  for (let j = 0; j < 3; j++) {
    const b = new THREE.Bone();
    if (j > 0) b.position.set(0, 0, TSEG[j - 1] * th.len);
    parent.add(b);
    parent = b;
    thumb.push(b);
    bones.push(b);
  }
  return { bones, palm: palmB, fingers, thumb };
}

function handGeometry(style: HandStyle, sp: Spec, side: 1 | -1, bones: THREE.Bone[]): HandGeo {
  hi = isUltra();
  det = isDetailed();
  const key = `${style}:${Math.round(sp.t * 1000)}:${side}:${hi ? 'u' : det ? 'd' : 'n'}`;
  const hit = _geoCache.get(key);
  if (hit) return hit;
  const bind = bones.map((b) => b.matrixWorld.clone());
  const P: Piece[] = [];
  palm(P, sp, side);
  sp.fingers.forEach((f, k) => {
    for (let j = 0; j < 3; j++) digit(P, sp, 1 + k * 3 + j, j, SEG[j] * f.len, f.w, f.h, side, false);
  });
  const t0 = 1 + sp.fingers.length * 3 + 1;
  for (let j = 0; j < 3; j++) digit(P, sp, t0 + j, j, TSEG[j] * sp.thumb.len, sp.thumb.w, sp.thumb.h, side, true);
  // merge per material, every vertex bound to its piece's bone
  const lists = new Map<MatKey, THREE.BufferGeometry[]>();
  const M = new THREE.Matrix4();
  for (const pc of P) {
    const src = pc.geo.clone();
    if (!src.attributes.normal) src.computeVertexNormals();
    const raw = new THREE.BufferGeometry();
    raw.setAttribute('position', src.attributes.position);
    raw.setAttribute('normal', src.attributes.normal);
    if (src.index) raw.setIndex(src.index);
    // indexed, with shared vertices welded (creased pieces come unindexed): a skinned vertex is the costly kind
    const g = mergeVertices(raw);
    raw.dispose();
    g.applyMatrix4(M.multiplyMatrices(bind[pc.bone], pc.m));
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { si[i * 4] = pc.bone; sw[i * 4] = 1; }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    // below Medium the small dark-metal and rubber parts share the frame's material: three draws a hand, not six
    const mk: MatKey = hi || pc.mat === 'primary' || pc.mat === 'secondary' ? pc.mat : 'frame';
    let l = lists.get(mk);
    if (!l) lists.set(mk, (l = []));
    l.push(g);
    pc.geo.dispose();
    src.dispose();
  }
  const geos = new Map<MatKey, THREE.BufferGeometry>();
  for (const k of MAT_KEYS) {
    const l = lists.get(k);
    if (!l?.length) continue;
    const merged = mergeGeometries(l, false);
    l.forEach((g) => g.dispose());
    if (!merged) continue;
    boxUV(merged, 0.45); // the same panel scale as the rest of the hull
    merged.computeBoundingSphere();
    geos.set(k, markShared(merged));
  }
  const out = { geos, bind };
  _geoCache.set(key, out);
  return out;
}

/** Box-projected UVs (the brushed and anisotropic metals need real texture directions). */
function boxUV(g: THREE.BufferGeometry, k: number): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const [u, v] = ax >= ay && ax >= az ? [z, y] : ay >= az ? [x, z] : [x, y];
    uv[i * 2] = u * k + 0.5;
    uv[i * 2 + 1] = v * k + 0.5;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/* ───────────────────────── grip fitting ───────────────────────── */

/** Curl split over the three joints of a closing finger (knuckle, middle, tip). */
const RATIO = [0.8, 1, 0.64];

/** Points P0..P3 of a curled finger in the curl plane: (m = toward the palm side, z = forward). */
function fingerPts(L: number[], c: number[], z0: number, out: number[]): void {
  let m = 0, z = z0, b = 0;
  out[0] = 0; out[1] = z0;
  for (let j = 0; j < 3; j++) {
    b += c[j];
    m += L[j] * Math.sin(b);
    z += L[j] * Math.cos(b);
    out[2 + 2 * j] = m; out[3 + 2 * j] = z;
  }
}
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const u = l2 > 0 ? THREE.MathUtils.clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1) : 0;
  return Math.hypot(px - ax - u * dx, pz - az - u * dz);
}
function fingerGap(cm: number, cz: number, pts: number[], hh: number): number {
  let d = Infinity;
  for (let j = 0; j < 3; j++) d = Math.min(d, segDist(cm, cz, pts[2 * j], pts[2 * j + 1], pts[2 * j + 2], pts[2 * j + 3]) - hh);
  return d;
}

interface GripFit { m: number; z: number; fist: number[][] }
const _fitCache = new Map<string, GripFit>();

/**
 * Closes the longest finger until a grip of radius R no longer fits between it and the palm: that circle is the
 * hole every held weapon passes through. Then each other finger closes until it touches the same circle.
 */
function fitGrip(style: HandStyle, sp: Spec, R: number): GripFit {
  const key = `${style}:${Math.round(sp.t * 1000)}:${R}`;
  const hit = _fitCache.get(key);
  if (hit) return hit;
  const pts = [0, 0, 0, 0, 0, 0, 0, 0];
  const m0 = sp.palmT * 0.6; // the palm pad's face
  let kRef = 0;
  sp.fingers.forEach((f, i) => { if (f.len > sp.fingers[kRef].len) kRef = i; });
  const ref = sp.fingers[kRef];
  const Lr = SEG.map((s) => s * ref.len);
  const hhR = ref.h * 0.46;
  let cm = m0 + R, cz = sp.palmL - R;
  const inscribed = (k: number, m1: number, m2: number, z1: number, z2: number, n: number): [number, number, number] => {
    fingerPts(Lr, RATIO.map((r) => r * k), sp.palmL, pts);
    let bd = -Infinity, bm = m1, bz = z1;
    for (let i = 0; i <= n; i++) for (let jz = 0; jz <= n; jz++) {
      const m = m1 + ((m2 - m1) * i) / n, z = z1 + ((z2 - z1) * jz) / n;
      const d = Math.min(m - m0, fingerGap(m, z, pts, hhR));
      if (d > bd) { bd = d; bm = m; bz = z; }
    }
    return [bd, bm, bz];
  };
  let kHit = 2.6;
  for (let k = 0.5; k <= 2.6; k += 0.02) {
    const [d, m, z] = inscribed(k, m0, m0 + 4 * R, sp.palmL - 4 * R, sp.palmL + 2 * R, 28);
    if (d <= R) {
      kHit = k;
      // refine the centre
      const [, m2, z2] = inscribed(k, m - R * 0.3, m + R * 0.3, z - R * 0.3, z + R * 0.3, 16);
      cm = m2; cz = z2;
      break;
    }
  }
  void kHit;
  const fist = sp.fingers.map((f) => {
    const L = SEG.map((s) => s * f.len), hh = f.h * 0.46;
    for (let k = 0.4; k <= 2.9; k += 0.01) {
      const c = RATIO.map((r) => r * k);
      fingerPts(L, c, sp.palmL, pts);
      if (fingerGap(cm, cz, pts, hh) <= R) return c;
    }
    return RATIO.map((r) => r * 2.9);
  });
  const out = { m: cm, z: cz, fist };
  _fitCache.set(key, out);
  return out;
}

/* ───────────────────────── skinned material variants ───────────────────────── */

const _skinned = new Map<string, THREE.Material>();
/**
 * A copy of a material used only by skinned meshes. Drawing one material on both skinned and rigid meshes makes
 * the renderer swap shader programs at every switch, so hands get their own copies (same textures, same look).
 */
export function skinnedVariant<T extends THREE.Material>(m: T): T {
  let c = _skinned.get(m.uuid) as T | undefined;
  if (!c) {
    c = m.clone() as T;
    // weathered paint: a finger is small enough that the screen-space edge detection reads all of it as edge, so
    // hands get a much lighter edge wear (one program per tier, whatever the colour)
    if (m.customProgramCacheKey().startsWith('weatherPaint') && (c as unknown as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
      weatherPaint(c as unknown as THREE.MeshStandardMaterial, 0.16);
    } else {
      c.onBeforeCompile = m.onBeforeCompile;
      c.customProgramCacheKey = m.customProgramCacheKey;
    }
    markShared(c);
    _skinned.set(m.uuid, c);
  }
  return c;
}
/** Shadow depth for skinned meshes only, for the same reason. */
export const SKIN_DEPTH = markShared(new THREE.MeshDepthMaterial());

/* ───────────────────────── the hand ───────────────────────── */

interface Chain { bones: THREE.Bone[]; cur: number[]; fist: number[]; relax: number[] }

const THUMB_POSE: Record<HandGrip, number[]> = {
  open: [0.06, 0.04, 0.0],
  relaxed: [0.3, 0.22, 0.14],
  fist: [0.78, 0.6, 0.45],
  gun: [0.42, 0.16, 0.08],
};
/** Index finger on a trigger, and how far a full squeeze adds. */
const TRIGGER_POSE = [0.24, 0.86, 0.5];
const SQUEEZE = [0.12, 0.38, 0.28];

export class Hand {
  readonly root = new THREE.Group();
  /** Top of the fist, centred in the grip: hilts and gun grips hang down from here (local +Y is the grip axis). */
  readonly grip = new THREE.Object3D();
  /** Bottom of the fist: reverse grips (blade down) start here. */
  readonly gripLow = new THREE.Object3D();
  /** Fist height along the grip. */
  readonly height: number;
  /** Wrist to fingertip, open. */
  readonly length: number;
  readonly meshes: THREE.SkinnedMesh[] = [];
  /** 0..1 trigger squeeze (index finger), set by the owner and eased here. */
  trigger = 0;
  private pose: HandGrip = 'relaxed';
  private fingers: Chain[] = [];
  private thumb: Chain;
  private skeleton: THREE.Skeleton;
  private time = Math.random() * 10;
  private squeeze = 0;

  constructor(readonly style: HandStyle, t: number, readonly side: 1 | -1, primary: THREE.Material, secondary: THREE.Material) {
    const sp = makeSpec(style, t, side);
    this.root.name = 'hand';
    this.root.userData.noMerge = true;
    const B = buildBones(sp);
    this.root.add(B.palm);
    this.root.updateMatrixWorld(true); // the root is not parented yet: world = hand space
    const G = handGeometry(style, sp, side, B.bones);
    this.skeleton = new THREE.Skeleton(B.bones);
    const K = mechMats();
    const mats: Record<MatKey, THREE.Material> = { frame: K.frame, gunmetal: K.gunmetal, steel: K.steel, rubber: K.rubber, primary, secondary };
    const ident = new THREE.Matrix4();
    for (const [k, geo] of G.geos) {
      const m = new THREE.SkinnedMesh(geo, skinnedVariant(mats[k]));
      m.bind(this.skeleton, ident);
      m.castShadow = k !== 'rubber';
      m.receiveShadow = true;
      m.customDepthMaterial = SKIN_DEPTH;
      m.userData.noMerge = true;
      // bind-pose bounds (the open hand) hold every closed pose
      m.boundingSphere = geo.boundingSphere!.clone();
      m.boundingSphere.radius *= 1.1;
      this.root.add(m);
      this.meshes.push(m);
    }
    const fit = fitGrip(style, sp, GRIP_R);
    const n = sp.fingers.length;
    sp.fingers.forEach((_, k) => {
      const relax = [0.3 + k * 0.08, 0.48 + k * 0.1, 0.34 + k * 0.06];
      this.fingers.push({ bones: B.fingers[k], cur: relax.slice(), fist: fit.fist[k], relax });
    });
    this.thumb = { bones: B.thumb, cur: THUMB_POSE.relaxed.slice(), fist: THUMB_POSE.fist, relax: THUMB_POSE.relaxed };
    const yTop = sp.fingers[0].y + sp.fingers[0].w / 2;
    const yBot = sp.fingers[n - 1].y - sp.fingers[n - 1].w / 2;
    this.height = yTop - yBot;
    this.length = sp.palmL + Math.max(...sp.fingers.map((f) => f.len));
    this.grip.position.set(-side * fit.m, yTop, fit.z);
    this.gripLow.position.set(-side * fit.m, yBot, fit.z);
    B.palm.add(this.grip, this.gripLow);
    this.apply();
  }

  get grip0(): HandGrip { return this.pose; }

  setGrip(g: HandGrip, instant = false): void {
    this.pose = g;
    if (instant) {
      for (let k = 0; k < this.fingers.length; k++) { const f = this.fingers[k]; const tg = this.target(k); for (let j = 0; j < 3; j++) f.cur[j] = tg[j]; }
      const tp = THUMB_POSE[g];
      for (let j = 0; j < 3; j++) this.thumb.cur[j] = tp[j];
      this.apply();
    }
  }

  private _tg = [0, 0, 0];
  private target(k: number): number[] {
    const f = this.fingers[k];
    const o = this._tg;
    switch (this.pose) {
      case 'open': o[0] = 0.05; o[1] = 0.08; o[2] = 0.05; break;
      case 'relaxed': o[0] = f.relax[0]; o[1] = f.relax[1]; o[2] = f.relax[2]; break;
      case 'fist': o[0] = f.fist[0]; o[1] = f.fist[1]; o[2] = f.fist[2]; break;
      case 'gun':
        if (k === 0) for (let j = 0; j < 3; j++) o[j] = TRIGGER_POSE[j] + SQUEEZE[j] * this.squeeze;
        else { o[0] = f.fist[0]; o[1] = f.fist[1]; o[2] = f.fist[2]; }
        break;
    }
    return o;
  }

  update(dt: number): void {
    this.time += dt;
    // the trigger snaps in and eases back out
    this.squeeze = this.trigger > this.squeeze ? this.trigger : this.squeeze + (this.trigger - this.squeeze) * Math.min(1, dt * 9);
    const closed = this.pose === 'fist' || this.pose === 'gun';
    const a = 1 - Math.exp(-dt * (closed ? 20 : 7));
    for (let k = 0; k < this.fingers.length; k++) {
      const f = this.fingers[k];
      const tg = this.target(k);
      // idle servo drift on a relaxed hand: each finger settles on its own slow rhythm
      const drift = this.pose === 'relaxed' ? Math.sin(this.time * (0.7 + k * 0.23) + k * 1.7) * 0.05 : 0;
      for (let j = 0; j < 3; j++) f.cur[j] += (tg[j] + drift * (j === 0 ? 1 : 0.6) - f.cur[j]) * a;
    }
    const tp = THUMB_POSE[this.pose];
    for (let j = 0; j < 3; j++) this.thumb.cur[j] += (tp[j] - this.thumb.cur[j]) * a;
    this.apply();
  }

  private apply(): void {
    const s = this.side;
    for (const f of this.fingers) for (let j = 0; j < 3; j++) f.bones[j].rotation.y = -s * f.cur[j];
    for (let j = 0; j < 3; j++) this.thumb.bones[j].rotation.y = -s * this.thumb.cur[j];
  }

  dispose(): void {
    this.skeleton.dispose();
  }
}
