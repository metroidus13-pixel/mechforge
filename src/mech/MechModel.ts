import { DEFAULT_DECAL, emblemMaterial, stencilMaterial } from './decals';
import * as THREE from 'three';
import type { Loadout, PartDef, WeaponDef, WeaponSlot } from './types';
import { WEAPON_SLOTS } from './types';
import { resolveParts, resolveWeapons } from './stats';
import { glowMaterial, cachedGeo } from '../engine/materials';
import { contactShadowStrength, isUltra } from '../engine/gfxTier';
import { ContactShadow } from './contactShadow';
import { diamond, group, mesh, plate, pyramid, rbox, sphere, torusZ, triPlate, triY, triZ, xcyl, ycyl, zcyl } from './geometry';
import { buildWeaponModel, type WeaponModel } from '../weapons/weaponModels';
import { armourPaint, mechMats } from './mechMaterials';
import { abdomen, actuator, bellows, boltCircle, boltRow, cable, dome, gorget, hatch, jointHub, lens, V, vent } from './kit';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bladedRotor, blurAlpha, blurDisc, compressorStage, containmentRing, coreLitMetal, ductLip, fingerGuard, hub, impeller, spinner, statorRing, wallRing } from './turbine';
import { Hand, handStyleFor } from './hand';
import { solveArm, wristFor, type ArmAngles, type ArmChain } from './armIK';
import { evalMove, moveSetFor, type GripPose, type Move, type MoveSet } from './meleeMoves';
import { GUN_RAKE } from '../weapons/heldModels';

/** The hull material set under the names the builders use (see mechMaterials for the actual finishes). */
function mats() {
  const K = mechMats();
  return { darkMetal: K.frame, frame: K.gunmetal, chrome: K.chrome, rubber: K.rubber, gunmetal: K.gunmetal, hazard: K.hazard, glass: K.glass, steel: K.steel };
}

/* ───────────────────────── dimension tables ───────────────────────── */

const LEG_DIMS = {
  biped: { L1: 2.1, L2: 2.2, hipW: 1.3, t: 0.62, footH: 0.42 },
  reverse: { L1: 2.0, L2: 2.5, hipW: 1.15, t: 0.5, footH: 0.4 },
  heavy: { L1: 2.0, L2: 2.05, hipW: 1.7, t: 0.95, footH: 0.5 },
  stalker: { L1: 2.1, L2: 2.6, hipW: 1.2, t: 0.48, footH: 0.4 },
  pillar: { L1: 2.05, L2: 2.1, hipW: 1.55, t: 0.82, footH: 0.46 },
  tri: { L1: 2.1, L2: 2.3, hipW: 1.4, t: 0.66, footH: 0.42 },
  mimic: { L1: 2.3, L2: 2.4, hipW: 1.05, t: 0.5, footH: 0.36 },
} as const;

/** Jet exhaust: white-hot at the nozzle, glow colour further out, soft at the rim, with travelling shock diamonds. */
const PLUME_VERT = /* glsl */ `
varying float vLen;
varying vec3 vN;
varying vec3 vV;
varying float vAng;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  vLen = clamp(-position.y / 2.4, 0.0, 1.0);
  vAng = atan(position.z, position.x);
  gl_Position = projectionMatrix * mv;
}`;
const PLUME_FRAG = /* glsl */ `
uniform float uTime;
uniform float uBoost;
uniform vec3 uColor;
varying float vLen;
varying vec3 vN;
varying vec3 vV;
varying float vAng;
void main() {
  float rim = abs(dot(normalize(vN), normalize(vV)));
  float body = pow(rim, 1.6);
  float diamonds = 0.7 + 0.3 * sin(vLen * 34.0 - uTime * 46.0);
  float flick = 0.85 + 0.15 * sin(vAng * 5.0 + uTime * 70.0 + vLen * 9.0);
  float fade = pow(1.0 - vLen, 1.7) * smoothstep(0.0, 0.04, vLen);
  vec3 hot = vec3(1.0, 0.96, 0.9);
  vec3 col = mix(hot, uColor * 1.6, smoothstep(0.02, 0.4, vLen));
  float a = body * fade * diamonds * flick * clamp(uBoost, 0.0, 1.0);
  gl_FragColor = vec4(col * a * 2.2, a);
}`;

const TORSO_DIMS: Record<string, { W: number; H: number; D: number }> = {
  orb: { W: 2.4, H: 1.95, D: 2.1 },
  hex: { W: 2.9, H: 2.1, D: 2.3 },
  wedge: { W: 2.6, H: 1.8, D: 2.2 },
  prism: { W: 2.7, H: 2.0, D: 2.2 },
  breaker: { W: 3.0, H: 2.2, D: 2.0 },
  mimic: { W: 2.35, H: 2.05, D: 1.7 },
  standard: { W: 2.5, H: 1.9, D: 2.0 },
  light: { W: 2.05, H: 1.65, D: 1.8 },
  heavy: { W: 3.2, H: 2.3, D: 2.5 },
  angular: { W: 2.55, H: 1.85, D: 2.1 },
};

const ARM_DIMS: Record<string, { U: number; F: number; t: number }> = {
  standard: { U: 1.35, F: 1.5, t: 0.55 },
  light: { U: 1.25, F: 1.35, t: 0.42 },
  heavy: { U: 1.45, F: 1.75, t: 0.78 },
  tube: { U: 1.4, F: 1.55, t: 0.5 },
  prism: { U: 1.4, F: 1.6, t: 0.6 },
  breaker: { U: 1.5, F: 1.7, t: 0.6 },
  mimic: { U: 1.5, F: 1.45, t: 0.46 },
};

/* ───────────────────────── hydraulic piston ───────────────────────── */

function unitZ(r: number) {
  return cachedGeo(`unitz:${r}`, () => {
    const g = new THREE.CylinderGeometry(r, r, 1, 10);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, 0.5);
    return g;
  });
}

const _Z = new THREE.Vector3(0, 0, 1);
const _XA = new THREE.Vector3(1, 0, 0);

const _tq = new THREE.Quaternion();
function copyPose(to: GripPose, from: GripPose): void {
  to.p.copy(from.p);
  to.q.copy(from.q);
  to.tw = from.tw;
  to.ln = from.ln;
  to.dip = from.dip;
}
/** pose = from blended toward pose by k (0 = all from, 1 = pose). */
function blendPose(pose: GripPose, from: GripPose, k: number): void {
  pose.p.lerp(from.p, 1 - k);
  _tq.copy(pose.q);
  pose.q.copy(from.q).slerp(_tq, k);
  pose.tw += (from.tw - pose.tw) * (1 - k);
  pose.ln += (from.ln - pose.ln) * (1 - k);
  pose.dip += (from.dip - pose.dip) * (1 - k);
}

class Piston {
  readonly group = new THREE.Group();
  private sleeve: THREE.Mesh;
  private rod: THREE.Mesh;
  private dir = new THREE.Vector3();
  constructor(readonly a: THREE.Vector3, radius: number) {
    const M = mats();
    this.sleeve = new THREE.Mesh(unitZ(radius), M.darkMetal);
    this.rod = new THREE.Mesh(unitZ(radius * 0.55), M.chrome);
    this.sleeve.castShadow = this.rod.castShadow = true;
    this.group.add(this.sleeve, this.rod);
    this.group.userData.noMerge = true; // its meshes are scaled every frame
    this.group.position.copy(a);
  }
  /** b is in the same space as a. */
  update(b: THREE.Vector3): void {
    this.dir.subVectors(b, this.a);
    const len = Math.max(0.01, this.dir.length());
    this.dir.divideScalar(len);
    this.group.quaternion.setFromUnitVectors(_Z, this.dir);
    this.sleeve.scale.set(1, 1, len * 0.55);
    this.rod.scale.set(1, 1, len);
  }
}

/* ───────────────────────── melee blade trail ───────────────────────── */

/** Seconds per melee swing, and the swing progress at which the hit lands (WeaponSystem resolves it then). */
export const SWING_TIME = 0.55;
export const SWING_HIT = 0.4;

/**
 * Additive ribbon swept by a blade, fading out over a few frames. It is brightest along the path of the tip and fades
 * to nothing toward the hilt and toward its tail, so a cut reads as a crescent streak rather than a solid sheet. The
 * frame-rate samples are smoothed with Catmull-Rom (SUB points per sample), so a fast cut stays round at 30 fps.
 * Samples live in a ring buffer: nothing is allocated per frame.
 */
class BladeTrail {
  static readonly N = 20;
  static readonly SUB = 3;
  static readonly LIFE = 0.16;
  /** Rows across the ribbon (0 = trail root partway up the blade, 1 = tip) and their brightness. */
  static readonly ROWS = [0, 0.62, 0.9, 1];
  static readonly GAIN = [0, 0.16, 0.62, 1.05];
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private col: Float32Array;
  private base: THREE.Vector3[] = [];
  private tip: THREE.Vector3[] = [];
  private age: Float32Array;
  private head = 0;
  private count = 0;
  private color: THREE.Color;
  private inv = new THREE.Matrix4();
  private _b = new THREE.Vector3();
  private _t = new THREE.Vector3();
  constructor(color: string) {
    const { N, SUB, ROWS } = BladeTrail;
    const R = ROWS.length, V = (N - 1) * SUB + 1;
    this.color = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.3);
    for (let i = 0; i < N; i++) { this.base.push(new THREE.Vector3()); this.tip.push(new THREE.Vector3()); }
    this.age = new Float32Array(N);
    this.pos = new Float32Array(V * R * 3);
    this.col = new Float32Array(V * R * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < V - 1; i++) {
      for (let r = 0; r < R - 1; r++) {
        const a = i * R + r, c = a + R;
        idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
    }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh.frustumCulled = false;
    this.mesh.userData.noMerge = true;
    this.mesh.visible = false;
    this.mesh.castShadow = false;
  }
  /** i-th newest sample's slot in the ring. */
  private at(i: number): number {
    const N = BladeTrail.N;
    return (this.head - i + N) % N;
  }
  update(dt: number, active: boolean, blade: THREE.Object3D, tip: THREE.Object3D, space: THREE.Object3D): void {
    const { N, SUB, LIFE, ROWS } = BladeTrail;
    for (let i = 0; i < this.count; i++) this.age[this.at(i)] += dt;
    while (this.count && this.age[this.at(this.count - 1)] > LIFE) this.count--;
    if (active) {
      // world positions (these update the parent chain) into the space the ribbon is drawn in
      blade.getWorldPosition(this._b);
      tip.getWorldPosition(this._t);
      this.inv.copy(space.matrixWorld).invert();
      this.head = (this.head + 1) % N;
      const h = this.head;
      this.tip[h].copy(this._t).applyMatrix4(this.inv);
      this.base[h].copy(this._b).applyMatrix4(this.inv).lerp(this.tip[h], 0.3); // the trail starts partway up the blade
      this.age[h] = 0;
      this.count = Math.min(N, this.count + 1);
    }
    const n = this.count;
    this.mesh.visible = n >= 2;
    if (n < 2) return;
    let v = 0;
    for (let j = 0; j < n - 1; j++) for (let s = 0; s < SUB; s++) this.emit(v++, j, s / SUB, n);
    this.emit(v++, n - 1, 0, n);
    const g = this.mesh.geometry;
    g.setDrawRange(0, (v - 1) * (ROWS.length - 1) * 6);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }
  /** Writes ribbon column v: Catmull-Rom between samples j and j+1 (newest first) at u, ends clamped. */
  private emit(v: number, j: number, u: number, n: number): void {
    const { LIFE, ROWS, GAIN } = BladeTrail;
    const i0 = this.at(Math.max(0, j - 1)), i1 = this.at(j), i2 = this.at(Math.min(n - 1, j + 1)), i3 = this.at(Math.min(n - 1, j + 2));
    const u2 = u * u, u3 = u2 * u;
    const w0 = -0.5 * u3 + u2 - 0.5 * u, w1 = 1.5 * u3 - 2.5 * u2 + 1, w2 = -1.5 * u3 + 2 * u2 + 0.5 * u, w3 = 0.5 * u3 - 0.5 * u2;
    const B = this.base, T = this.tip;
    const bx = B[i0].x * w0 + B[i1].x * w1 + B[i2].x * w2 + B[i3].x * w3;
    const by = B[i0].y * w0 + B[i1].y * w1 + B[i2].y * w2 + B[i3].y * w3;
    const bz = B[i0].z * w0 + B[i1].z * w1 + B[i2].z * w2 + B[i3].z * w3;
    const tx = T[i0].x * w0 + T[i1].x * w1 + T[i2].x * w2 + T[i3].x * w3;
    const ty = T[i0].y * w0 + T[i1].y * w1 + T[i2].y * w2 + T[i3].y * w3;
    const tz = T[i0].z * w0 + T[i1].z * w1 + T[i2].z * w2 + T[i3].z * w3;
    const age = this.age[i1] + (this.age[i2] - this.age[i1]) * u;
    // fade with age (eased) and along the ribbon toward its tail
    const life = Math.max(0, 1 - age / LIFE);
    const tail = 1 - (j + u) / (n - 1);
    const f = life * life * (0.35 + 0.65 * tail);
    const R = ROWS.length, c = this.color, pos = this.pos, col = this.col;
    for (let r = 0; r < R; r++) {
      const k = ROWS[r], o = (v * R + r) * 3, g = GAIN[r] * f;
      pos[o] = bx + (tx - bx) * k; pos[o + 1] = by + (ty - by) * k; pos[o + 2] = bz + (tz - bz) * k;
      col[o] = c.r * g; col[o + 1] = c.g * g; col[o + 2] = c.b * g;
    }
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/* ───────────────────────── rig types ───────────────────────── */

interface LegRig {
  side: 1 | -1;
  hip: THREE.Group;
  thigh: THREE.Group;
  knee: THREE.Group;
  ankle: THREE.Group;
  foot: THREE.Group;
  L1: number;
  L2: number;
  reverse: boolean;
  offset: number;
  lastQ: number;
  piston: Piston;
  pistonB: THREE.Vector3; // anchor in knee space
}

interface ArmRig {
  side: 1 | -1;
  joint: THREE.Group; // shoulder joint: yaw + pitch
  upper: THREE.Group;
  elbow: THREE.Group;
  mount: THREE.Group;
  swing: number; // melee swing progress (0 = idle)
  swingDir: 1 | -1; // alternates forehand / backhand slashes
  trail: BladeTrail | null;
  restUpper: number;
  piston: Piston;
  pistonB: THREE.Vector3;
  /** The arm's hand and wrist; absent when its weapon is built into the forearm. */
  hand: Hand | null;
  wrist: THREE.Group | null;
  chain: ArmChain;
  jointBase: THREE.Vector3;
  /**
   * gun: aiming a held gun; blade: a hand-held blade (IK-driven moves); offhand: gripping the other arm's two-handed
   * weapon; empty: nothing in the hand; built: a weapon built into the forearm (no hand).
   */
  mode: 'gun' | 'blade' | 'offhand' | 'empty' | 'built';
  moves: MoveSet | null;
  move: Move | null;
  moveT: number;
  moveDur: number;
  /** Grip pose this frame (blade arms). */
  pose: GripPose;
  reloadT: number;
  reloadDur: number;
  pumpT: number;
  trig: number;
  /** A move started mid-motion eases in from the pose it interrupted over BLEND_IN seconds. */
  from: GripPose;
  blend: number;
}

const BLEND_IN = 0.09;

export interface MechAnimInput {
  localVel: THREE.Vector3; // velocity in mech root space (z forward)
  grounded: boolean;
  boost: number; // 0..1
  twist: number; // torso yaw relative to legs
  aimPitch: number;
  aimDistance: number;
  /** Leg yaw speed in rad/s: turning on the spot steps the feet round. */
  yawRate?: number;
  /** Seconds of stagger left: the frame sags and stumbles. */
  stagger?: number;
}

/* ───────────────────────── model ───────────────────────── */

/**
 * Procedurally modelled, fully rigged mech assembled from a loadout.
 * The same class is used in the garage preview and in combat.
 */
export class MechModel {
  readonly root = new THREE.Group();
  readonly pelvis: THREE.Group;
  readonly torso: THREE.Group; // yaw group
  readonly head: THREE.Group;
  readonly weapons: Record<WeaponSlot, WeaponModel | null> = { armL: null, armR: null, shoulderL: null, shoulderR: null };
  readonly weaponDefs: Record<WeaponSlot, WeaponDef | null>;
  readonly smokePoints: THREE.Object3D[] = [];
  readonly thrusterPoints: THREE.Object3D[] = [];
  readonly debrisParts: THREE.Object3D[] = [];
  readonly hipHeight: number;
  readonly height: number;
  readonly radius: number;
  readonly legLength: number;
  readonly heavyFrame: boolean;

  private legs: LegRig[] = [];
  private torsoStyle = 'standard';
  private arms: Record<'L' | 'R', ArmRig>;
  /** Two-handed weapon: which arm holds it and which grips below. */
  private twoHand: { main: 'L' | 'R'; off: 'L' | 'R' } | null = null;
  private shoulderMounts: Record<'L' | 'R', THREE.Group | null> = { L: null, R: null };
  private flames: THREE.Mesh[] = [];
  /** Spinning machinery (engine fans, compressor stages, reactor rings): each with its axis, direction and speeds. */
  private rotors: { obj: THREE.Object3D; axis: 'y' | 'z'; dir: number; idle: number; boost: number; maxStep: number }[] = [];
  /** Engine spool 0..1: follows thrust with inertia (spins up quickly, runs down slowly). */
  private spool = 0;
  private blurMat: THREE.MeshStandardMaterial | null = null;
  private coreGlow: THREE.MeshStandardMaterial | null = null;
  private coreBase = 2.4;
  private nozzleGlow: THREE.MeshStandardMaterial;
  private plumeMat: THREE.ShaderMaterial;
  private radar: THREE.Object3D | null = null;
  private recoil: Record<WeaponSlot, number> = { armL: 0, armR: 0, shoulderL: 0, shoulderR: 0 };
  private spin: Record<WeaponSlot, number> = { armL: 0, armR: 0, shoulderL: 0, shoulderR: 0 };
  private gaitPhase = 0;
  private walkBlend = 0;
  private airBlend = 0;
  /** Weight transfer: a damped spring on body pitch driven by acceleration (lean in when setting off, rock back when stopping). */
  private surge = 0;
  private surgeVel = 0;
  private lastFwd = 0;
  private lastLat = 0;
  private sway = 0;
  private swayVel = 0;
  private moveDir = new THREE.Vector2(0, 1);
  /** Hit flinch: damped springs on torso pitch and roll, kicked by hitReact(). */
  private flinchP = 0;
  private flinchPV = 0;
  private flinchR = 0;
  private flinchRV = 0;
  /** Landing compression: a damped spring on pelvis height, kicked by land(). */
  private landY = 0;
  private landYV = 0;
  /** Booster ignition flare (1 → 0). */
  private igniteT = 0;
  private staggerBlend = 0;
  private pelvisBaseY: number;
  private footH: number;
  private time = Math.random() * 10;
  onFootstep?: (side: 1 | -1) => void;

  /** Uniform size multiplier (boss frames). Height and radius are reported in world units. */
  readonly scale: number;
  private _lv = new THREE.Vector3();

  constructor(loadout: Loadout, scale = 1) {
    this.scale = scale;
    const P = resolveParts(loadout);
    const W = resolveWeapons(loadout);
    this.weaponDefs = W;
    const primary = armourPaint(loadout.paint.primary, 'armour');
    const secondary = armourPaint(loadout.paint.secondary, 'trim');
    // emissives stay restrained: sensors, indicators and energy systems only
    const glow = glowMaterial(loadout.paint.glow, 2.2);
    this.root.userData.secondary = secondary;
    this.root.userData.glow = glow;
    this.nozzleGlow = new THREE.MeshStandardMaterial({ color: '#111', emissive: loadout.paint.glow, emissiveIntensity: 0.6 });
    this.plumeMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uBoost: { value: 0 }, uColor: { value: new THREE.Color(loadout.paint.glow) } },
      vertexShader: PLUME_VERT, fragmentShader: PLUME_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });

    /* legs */
    const legStyle = (P.legs.stats.legStyle ?? 'biped') as keyof typeof LEG_DIMS;
    const LD = LEG_DIMS[legStyle];
    this.heavyFrame = legStyle === 'heavy';
    this.footH = LD.footH;
    this.legLength = LD.L1 + LD.L2;
    this.pelvisBaseY = (LD.L1 + LD.L2) * 0.86 + LD.footH;
    this.hipHeight = this.pelvisBaseY;

    this.pelvis = group(0, this.pelvisBaseY, 0, 'pelvis');
    this.root.add(this.pelvis);
    this.buildPelvis(LD, legStyle, primary, secondary, glow);
    this.pelvis.userData.slot = 'legs';
    for (const side of [1, -1] as const) this.legs.push(this.buildLeg(side, LD, legStyle, P.feet, primary, secondary, glow));

    /* torso */
    const TD = TORSO_DIMS[P.torso.style] ?? TORSO_DIMS.standard;
    this.torsoStyle = P.torso.style;
    this.torso = group(0, 0.35, 0, 'torso');
    this.pelvis.add(this.torso);
    const core = this.buildTorso(P.torso.style, TD, primary, secondary, glow, P.armor, P.power);
    this.torso.add(core);
    core.userData.slot = 'torso';
    this.addTorsoDetails(core, TD, primary, glow, loadout);
    this.debrisParts.push(core);

    /* head */
    // heavy torsos carry a raised armour collar: lift the head so it sits on top instead of inside it
    const headLift = P.torso.style === 'heavy' ? 0.4 : P.torso.style === 'standard' || P.torso.style === 'angular' ? 0.14 : P.torso.style === 'light' ? 0.1 : P.torso.style === 'orb' ? 0.3 : P.torso.style === 'hex' ? 0.32 : P.torso.style === 'wedge' ? 0.12 : P.torso.style === 'prism' ? 0.5 : P.torso.style === 'mimic' ? 0.12 : P.torso.style === 'breaker' ? 0.34 : 0;
    this.head = group(0, TD.H + 0.45 + headLift, TD.D * 0.12, 'head');
    this.torso.add(this.head);
    this.buildHead(P.head.style, primary, secondary, glow);
    this.head.userData.slot = 'head';
    this.debrisParts.push(this.head);

    /* engine backpack */
    const engine = this.buildEngine(P.engine.style, TD, primary, secondary);
    this.torso.add(engine);
    engine.userData.slot = 'engine';
    this.debrisParts.push(engine);

    /* utility */
    const before = [this.torso, this.head, this.pelvis].map((o) => o.children.length);
    this.buildUtility(P.utility.style, TD, secondary, glow);
    [this.torso, this.head, this.pelvis].forEach((o, i) => o.children.slice(before[i]).forEach((c) => (c.userData.slot = 'utility')));

    /* arms + shoulders: an arm keeps its hand unless its weapon is built into the forearm */
    const handOn = (slot: 'armL' | 'armR') => { const wd = W[slot]; return !wd || !!wd.held; };
    this.arms = {
      L: this.buildArm(1, P.armL, TD, primary, secondary, handOn('armL')),
      R: this.buildArm(-1, P.armR, TD, primary, secondary, handOn('armR')),
    };
    this.buildShoulder(1, P.shoulderL, TD, primary, secondary);
    this.buildShoulder(-1, P.shoulderR, TD, primary, secondary);

    /* weapons */
    for (const slot of WEAPON_SLOTS) {
      const wd = W[slot];
      if (!wd) continue;
      const armRig = slot === 'armL' ? this.arms.L : slot === 'armR' ? this.arms.R : null;
      const hand = armRig?.hand ?? null;
      const wm = buildWeaponModel(wd, primary, loadout.tuning?.[slot], hand && wd.held ? hand.height : undefined);
      this.weapons[slot] = wm;
      wm.group.userData.slot = `w:${slot}`;
      if (armRig) {
        if (wm.hold && hand) {
          // held: the fist closes round its grip or hilt
          (wm.hold === 'reverse' ? hand.gripLow : hand.grip).add(wm.group);
          if (wm.hold === 'gun') wm.group.rotation.x = -GUN_RAKE;
          armRig.mode = wd.category === 'melee' ? 'blade' : 'gun';
          armRig.moves = wd.category === 'melee' ? moveSetFor(wd.blade) : null;
          if (armRig.mode === 'blade' && !armRig.moves) armRig.mode = 'built';
          hand.setGrip(wm.hold === 'gun' ? 'gun' : 'fist', true);
        } else armRig.mount.add(wm.group);
      } else {
        const mount = this.shoulderMounts[slot === 'shoulderL' ? 'L' : 'R'];
        mount?.add(wm.group);
      }
    }

    // a two-handed weapon: the free arm grips it below the weapon hand
    for (const [main, off] of [['L', 'R'], ['R', 'L']] as const) {
      const md = W[main === 'L' ? 'armL' : 'armR'];
      const offArm = this.arms[off];
      if (md?.twoHanded && this.arms[main].mode === 'blade' && !W[off === 'L' ? 'armL' : 'armR'] && offArm.hand) {
        offArm.mode = 'offhand';
        offArm.hand.setGrip('fist', true);
        this.twoHand = { main, off };
      }
    }

    for (const key of ['L', 'R'] as const) {
      const wm = this.weapons[key === 'L' ? 'armL' : 'armR'];
      const wd = W[key === 'L' ? 'armL' : 'armR'];
      if (wm?.blade && wd) {
        const trail = new BladeTrail(wd.color);
        this.root.add(trail.mesh);
        this.arms[key].trail = trail;
      }
    }

    const smokeA = new THREE.Object3D();
    smokeA.position.set(0.4, TD.H * 0.8, -TD.D * 0.2);
    const smokeB = new THREE.Object3D();
    smokeB.position.set(-0.5, TD.H * 0.4, TD.D * 0.3);
    this.torso.add(smokeA, smokeB);
    this.smokePoints.push(smokeA, smokeB);

    this.height = this.pelvisBaseY + 0.35 + TD.H + 1.0;
    this.radius = Math.max(TD.W, LD.hipW + 0.6) * 0.5 + 0.25;

    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = m.castShadow ?? true;
        m.receiveShadow = true;
      }
    });
    this.mergeRigid();
    this.contact = new ContactShadow(Math.max(TD.W, LD.hipW + 0.6) * 0.62, Math.max(TD.W, LD.hipW + 0.6) * 0.5, 0.55, LD.footH, contactShadowStrength());
    this.root.add(this.contact.mesh);
    this.update(0, { localVel: new THREE.Vector3(), grounded: true, boost: 0, twist: 0, aimPitch: 0, aimDistance: 60 });
    if (scale !== 1) {
      this.root.scale.setScalar(scale);
      (this as { height: number }).height *= scale;
      (this as { radius: number }).radius *= scale;
    }
  }

  private mergedGeos: THREE.BufferGeometry[] = [];
  private contact?: ContactShadow;
  private footList: THREE.Object3D[] = [];

  /**
   * Performance: a frame is built from ~400 small meshes. Meshes that sit on the same bone, share a
   * material and a part tag never move relative to each other, so each such set becomes one mesh.
   * This cuts a mech's draw calls (and shadow draw calls) several times over without changing its look.
   */
  private mergeRigid(): void {
    const groups: THREE.Object3D[] = [];
    this.root.traverse((o) => { if (!(o as THREE.Mesh).isMesh && !o.userData.noMerge) groups.push(o); });
    for (const parent of groups) {
      const buckets = new Map<string, THREE.Mesh[]>();
      for (const c of parent.children) {
        const m = c as THREE.Mesh;
        if (!m.isMesh || m.userData.noMerge || m.children.length || Array.isArray(m.material) || !m.visible) continue;
        // shadow casting is not part of the key: small trim that skipped shadows joins its bone's mesh (one draw call, not two)
        const key = `${(m.material as THREE.Material).uuid}|${m.userData.slot ?? ''}`;
        let b = buckets.get(key);
        if (!b) buckets.set(key, (b = []));
        b.push(m);
      }
      for (const list of buckets.values()) {
        if (list.length < 2) continue;
        const geos = list.map((m) => {
          m.updateMatrix();
          const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', src.attributes.position);
          g.setAttribute('normal', src.attributes.normal ?? (src.computeVertexNormals(), src.attributes.normal));
          g.setAttribute('uv', src.attributes.uv ?? new THREE.BufferAttribute(new Float32Array(src.attributes.position.count * 2), 2));
          g.applyMatrix4(m.matrix);
          return g;
        });
        const merged = mergeGeometries(geos, false);
        geos.forEach((g) => g.dispose());
        if (!merged) continue;
        merged.computeBoundingSphere();
        const first = list[0];
        const mm = new THREE.Mesh(merged, first.material);
        mm.castShadow = list.some((m) => m.castShadow);
        mm.receiveShadow = true;
        if (first.userData.slot) mm.userData.slot = first.userData.slot;
        parent.add(mm);
        this.mergedGeos.push(merged);
        for (const m of list) m.removeFromParent();
      }
    }
  }

  /* ───────────── construction helpers ───────────── */

  /** Pelvis: a cast frame block on the hip cross-axle, a waist slewing ring, layered groin armour, rear skirt and tassets. */
  private buildPelvis(LD: (typeof LEG_DIMS)[keyof typeof LEG_DIMS], style: string, primary: THREE.Material, secondary: THREE.Material, glow: THREE.Material): void {
    const K = mechMats();
    const p = this.pelvis;
    const hw = LD.hipW, t = LD.t;
    const heavy = style === 'heavy' || style === 'pillar';
    // cast pelvic block on the hip cross-axle
    p.add(mesh(rbox(hw * 0.92, 0.6, 1.0, 0.1), K.frame, 0, -0.04, 0));
    p.add(mesh(xcyl(0.26, hw * 1.2, 16), K.gunmetal, 0, -0.1, 0));
    // waist slewing ring: the torso turns on this bearing
    p.add(mesh(ycyl(hw * 0.34, hw * 0.4, 0.16, 24), K.gunmetal, 0, 0.3, 0));
    const ring = mesh(torusZ(hw * 0.37, 0.035), K.steel, 0, 0.38, 0, false);
    ring.rotation.x = Math.PI / 2;
    p.add(ring);
    // belt line and layered groin armour
    p.add(mesh(rbox(hw * 0.98, 0.16, 0.22, 0.05), secondary, 0, 0.16, 0.5));
    const f1 = mesh(plate(hw * 0.82, 0.44, 0.2, 0.12, 0.28), primary, 0, -0.1, 0.56);
    f1.rotation.set(0.12, 0, Math.PI);
    p.add(f1);
    const f2 = mesh(plate(hw * 0.46, 0.4, 0.18, 0.1, 0.4), primary, 0, -0.42, 0.5);
    f2.rotation.set(0.3, 0, Math.PI);
    p.add(f2);
    p.add(mesh(rbox(hw * 0.3, 0.05, 0.05), glow, 0, 0.16, 0.62, false));
    // rear skirt
    const rs = mesh(plate(hw * 0.9, 0.5, 0.16, 0.12, 0.15), secondary, 0, -0.22, -0.56);
    rs.rotation.set(-0.22, 0, Math.PI);
    p.add(rs);
    // side tassets hanging over the hip bearings, flared out so the thighs swing beneath them
    for (const s of [-1, 1] as const) {
      const x = s * (hw / 2 + 0.25 + t * 0.62 + 0.06);
      const ts = mesh(plate(0.72, heavy ? 0.7 : 0.56, 0.14, 0.1, 0.2), primary, x, -0.02, 0.02);
      ts.rotation.set(Math.PI, s * Math.PI / 2, s * 0.2);
      p.add(ts);
      p.add(mesh(rbox(0.16, 0.2, 0.5, 0.04), K.frame, x - s * 0.08, 0.32, 0.02));
      boltRow(p, V(x + s * 0.09, 0.18, -0.22), V(x + s * 0.09, 0.18, 0.26), 3, 0.028, 'x', s === 1 ? 1 : -1);
    }
    boltRow(p, V(-hw * 0.35, 0.16, 0.62), V(hw * 0.35, 0.16, 0.62), 5, 0.03);
    if (heavy) p.add(mesh(rbox(hw * 0.6, 0.2, 0.18, 0.05), K.hazard, 0, -0.32, -0.62));
  }

  private buildLeg(
    side: 1 | -1,
    LD: (typeof LEG_DIMS)[keyof typeof LEG_DIMS],
    style: string,
    feet: PartDef,
    primary: THREE.Material,
    secondary: THREE.Material,
    glow: THREE.Material,
  ): LegRig {
    const { L1, L2, t } = LD;
    const reverse = style === 'reverse' || style === 'stalker';
    const shaped = style === 'stalker' || style === 'pillar' || style === 'tri' || style === 'mimic';
    const hip = group((side * LD.hipW) / 2 + side * 0.25, -0.1, 0, 'hip');
    hip.userData.slot = 'legs';
    this.pelvis.add(hip);
    jointHub(hip, 0, 0, 0, t * 0.55, 0.5, side);

    const thigh = group(0, 0, 0, 'thigh');
    hip.add(thigh);
    if (shaped) this.buildShapedThigh(thigh, style, side, L1, t, primary, secondary, glow);
    else this.buildStdThigh(thigh, style, side, L1, t, primary, secondary);

    const knee = group(0, -L1, 0, 'knee');
    thigh.add(knee);
    if (shaped) {
      jointHub(knee, 0, 0, 0, t * 0.42, t * 1.0, side);
      this.buildShapedShin(knee, style, side, L2, t, primary, secondary, glow);
      // ankle actuators either side of the shin and a hose bundle down the thigh, as on the plated legs
      const kz = reverse ? -1 : 1;
      const ax = style === 'pillar' ? 0.66 : style === 'mimic' ? 0.46 : style === 'tri' ? 0.52 : 0.36;
      for (const s of [-1, 1] as const) actuator(knee, V(s * t * ax, -L2 * 0.4, -kz * t * 0.2), V(s * t * (ax - 0.06), -L2 * 0.93, -kz * t * 0.02), t * 0.065);
      cable(thigh, `ths${style}${t}${L1}`, [V(side * t * 0.24, -t * 0.2, -kz * t * 0.4), V(side * t * 0.34, -L1 * 0.5, -kz * t * 0.46), V(side * t * 0.24, -L1 * 0.94, -kz * t * 0.28)], t * 0.05);
    } else this.buildStdShin(knee, style, side, L2, t, primary, secondary, glow);

    const ankle = group(0, -L2, 0, 'ankle');
    knee.add(ankle);
    {
      // ankle: a universal-joint block between two yoke cheeks
      const K = mechMats();
      ankle.add(mesh(sphere(t * 0.3, 12), K.gunmetal, 0, 0, 0));
      jointHub(ankle, 0, 0, 0, t * 0.26, t * 0.86, side);
    }
    const foot = group(0, 0, 0, 'foot');
    foot.userData.slot = 'feet';
    ankle.add(foot);
    this.buildFoot(foot, feet.style, LD.footH, t, primary, secondary);

    // hydraulic piston from thigh rear to shin rear
    const zA = reverse ? t * 0.45 : -t * 0.45;
    const piston = new Piston(new THREE.Vector3(side * -t * 0.05, -L1 * 0.22, zA), t * 0.14);
    thigh.add(piston.group);
    const pistonB = new THREE.Vector3(side * -t * 0.05, -L2 * 0.32, zA * 0.9);

    this.debrisParts.push(thigh);
    return { side, hip, thigh, knee, ankle, foot, L1, L2, reverse, offset: side === 1 ? 0 : 0.5, lastQ: 0, piston, pistonB };
  }

  /**
   * Thigh for the jointed leg styles (biped, reverse, heavy): an exposed femur beam under a broad front
   * shell, a layered lower plate, outer side armour with a vent, and hoses down the back.
   * kz is the side the knee cap faces (+1 forward, -1 for reverse-jointed legs).
   */
  private buildStdThigh(thigh: THREE.Group, style: string, side: 1 | -1, L1: number, t: number, primary: THREE.Material, secondary: THREE.Material): void {
    const K = mechMats();
    const kz = style === 'reverse' ? -1 : 1;
    const heavy = style === 'heavy';
    const light = style === 'reverse';
    // femur beam and the root casting round the hip bearing
    thigh.add(mesh(rbox(t * 0.46, L1 * 0.9, t * 0.46, 0.05), K.frame, 0, -L1 * 0.5, -kz * t * 0.05));
    // rounded hip ball casting (was a box) that the thigh shell grows out of
    { const ball = mesh(sphere(t * 0.47, 18), secondary, 0, -t * 0.22, 0); ball.scale.set(1, 0.92, 1); thigh.add(ball); }
    // main shell: wide at the hip, narrowing towards the knee
    const shell = mesh(plate(t * (heavy ? 1.16 : light ? 0.9 : 1.06), L1 * 0.56, t * 0.42, 0.16, 0.24), primary, 0, -L1 * 0.36, kz * t * 0.25);
    shell.rotation.x = Math.PI + kz * 0.05;
    thigh.add(shell);
    // lower plate overlapping beneath it
    const low = mesh(plate(t * (heavy ? 1.0 : 0.82), L1 * 0.26, t * 0.36, 0.1, 0.12), secondary, 0, -L1 * 0.7, kz * t * 0.2);
    low.rotation.x = Math.PI - kz * 0.08;
    thigh.add(low);
    // outer side armour, inner frame rail
    const outer = mesh(plate(t * 0.86, L1 * 0.48, 0.15, 0.12, 0.22), primary, side * t * 0.47, -L1 * 0.4, 0);
    outer.rotation.set(Math.PI, side * Math.PI / 2, 0);
    thigh.add(outer);
    vent(thigh, side * t * 0.56, -L1 * 0.4, 0, t * 0.42, L1 * 0.16, 4, side * Math.PI / 2);
    thigh.add(mesh(rbox(0.08, L1 * 0.6, t * 0.3, 0.03), K.gunmetal, -side * t * 0.3, -L1 * 0.5, 0));
    // piston mount lug behind the femur
    thigh.add(mesh(rbox(t * 0.3, t * 0.34, t * 0.3, 0.04), K.gunmetal, -side * t * 0.05, -L1 * 0.22, -kz * t * 0.36));
    // hoses: hip down the back of the thigh into the knee
    cable(thigh, `th${t}${L1}${kz}`, [V(side * t * 0.2, -t * 0.2, -kz * t * 0.36), V(side * t * 0.28, -L1 * 0.5, -kz * t * 0.4), V(side * t * 0.22, -L1 * 0.94, -kz * t * 0.24)], t * 0.05);
    if (heavy) {
      // extra cuisse layer on the upper thigh
      const cuisse = mesh(plate(t * 1.24, L1 * 0.24, t * 0.3, 0.12, 0.1), secondary, 0, -L1 * 0.12, kz * t * 0.34);
      cuisse.rotation.x = Math.PI + kz * 0.12;
      thigh.add(cuisse);
    }
    boltRow(thigh, V(-t * 0.36, -L1 * 0.12, kz * t * 0.47), V(t * 0.36, -L1 * 0.12, kz * t * 0.47), 4, 0.03, 'z', kz as 1 | -1);
    hatch(thigh, side * t * 0.56, -L1 * 0.66, 0, t * 0.32, L1 * 0.12, secondary, side * Math.PI / 2);
  }

  /** Knee and shin for the jointed leg styles: a layered knee cap, shin greaves, a calf actuator housing and ankle actuators. */
  private buildStdShin(knee: THREE.Group, style: string, side: 1 | -1, L2: number, t: number, primary: THREE.Material, secondary: THREE.Material, glow: THREE.Material): void {
    const K = mechMats();
    const kz = style === 'reverse' ? -1 : 1;
    const heavy = style === 'heavy';
    const light = style === 'reverse';
    jointHub(knee, 0, 0, 0, t * 0.42, t * 1.02, side);
    // knee cap: main cap and a short upper guard over it
    const cap = mesh(plate(t * (heavy ? 1.0 : 0.84), t * 0.95, 0.26, 0.16, 0.3), primary, 0, -0.02, kz * t * 0.5);
    cap.rotation.set(0.1, kz < 0 ? Math.PI : 0, 0);
    knee.add(cap);
    const guard = mesh(plate(t * 0.62, t * 0.36, 0.18, 0.08, 0.2), secondary, 0, t * 0.42, kz * t * 0.46);
    guard.rotation.set(kz * 0.5, kz < 0 ? Math.PI : 0, 0);
    knee.add(guard);
    // tibia frame
    knee.add(mesh(rbox(t * 0.44, L2 * 0.86, t * 0.44, 0.05), K.frame, 0, -L2 * 0.5, 0));
    // calf: the actuator housing behind the shin
    const calfW = heavy ? 0.95 : light ? 0.62 : 0.78;
    knee.add(mesh(rbox(t * calfW, L2 * 0.46, t * 0.54, 0.1), secondary, 0, -L2 * 0.34, -kz * t * 0.24));
    vent(knee, 0, -L2 * 0.34, -kz * t * 0.52, t * calfW * 0.66, L2 * 0.2, 5, kz > 0 ? Math.PI : 0);
    // shin greaves, upper and lower, overlapping
    const g1 = mesh(plate(t * (heavy ? 1.08 : 0.94), L2 * 0.48, t * 0.4, 0.14, 0.2), primary, 0, -L2 * 0.32, kz * t * 0.25);
    g1.rotation.set(Math.PI - kz * 0.03, 0, 0);
    knee.add(g1);
    const g2 = mesh(plate(t * (heavy ? 1.0 : 0.84), L2 * 0.3, t * 0.34, 0.12, 0.12), primary, 0, -L2 * 0.68, kz * t * 0.22);
    g2.rotation.set(Math.PI + kz * 0.06, 0, 0);
    knee.add(g2);
    // outer side plate and indicator
    const sp = mesh(plate(t * 0.7, L2 * 0.5, 0.12, 0.1, 0.15), secondary, side * t * 0.42, -L2 * 0.48, 0);
    sp.rotation.set(Math.PI, side * Math.PI / 2, 0);
    knee.add(sp);
    knee.add(mesh(rbox(0.04, L2 * 0.16, 0.04), glow, side * t * 0.5, -L2 * 0.4, kz * t * 0.12, false));
    // flared ankle guard
    const ag = mesh(plate(t * (heavy ? 1.12 : 0.96), L2 * 0.14, 0.18, 0.08, 0.25), secondary, 0, -L2 * 0.88, kz * t * 0.34);
    ag.rotation.set(-kz * 0.25, kz < 0 ? Math.PI : 0, 0);
    knee.add(ag);
    // rubber ankle boot between the shin and the ankle joint
    bellows(knee, 0, -L2 * 1.0, -L2 * 0.84, 0, t * 0.33, 3);
    // ankle actuators down both sides of the calf
    for (const s of [-1, 1] as const) {
      actuator(knee, V(s * t * 0.36, -L2 * 0.42, -kz * t * 0.24), V(s * t * 0.36, -L2 * 0.92, -kz * t * 0.04), t * 0.07);
    }
    knee.add(mesh(rbox(t * 0.6, 0.06, 0.06), K.hazard, 0, -L2 * 0.1, kz * t * 0.42, false));
    boltRow(knee, V(-t * 0.3, -L2 * 0.1, kz * t * 0.46), V(t * 0.3, -L2 * 0.1, kz * t * 0.46), 3, 0.028, 'z', kz as 1 | -1);
    if (heavy) knee.add(mesh(rbox(t * 1.14, L2 * 0.14, t * 1.0, 0.08), K.frame, 0, -L2 * 0.8, 0));
  }

  /** Thigh for the round leg styles: 'stalker' (thin tube with spring damper) and 'pillar' (armoured column). */
  private buildShapedThigh(thigh: THREE.Group, style: string, side: 1 | -1, L1: number, t: number, primary: THREE.Material, secondary: THREE.Material, glow: THREE.Material): void {
    const M = mats();
    if (style === 'mimic') {
      // human thigh: a tapered muscle column, a quad plate on the front and an outer hip guard
      thigh.add(mesh(ycyl(t * 0.52, t * 0.36, L1 * 0.94, 16), secondary, 0, -L1 * 0.48, 0));
      const quad = mesh(plate(t * 0.95, L1 * 0.66, t * 0.34, 0.12, 0.35), primary, 0, -L1 * 0.44, t * 0.3);
      quad.rotation.x = Math.PI;
      thigh.add(quad);
      const guard = mesh(plate(0.12, L1 * 0.5, t * 1.15, 0.05, 0.25), primary, side * t * 0.52, -L1 * 0.24, 0);
      guard.rotation.z = side * 0.12;
      thigh.add(guard);
      thigh.add(mesh(ycyl(t * 0.4, t * 0.4, L1 * 0.06, 16), M.frame, 0, -L1 * 0.86, 0));
      thigh.add(mesh(rbox(0.05, L1 * 0.4, 0.05), glow, side * t * 0.45, -L1 * 0.5, t * 0.15, false));
      return;
    }
    if (style === 'tri') {
      // Vertex thigh: a dark frame spar under two armour plates that meet in a forward knife edge (a V in
      // section), a rear plate and a machined hip block. Wide at the hip, narrowing to the knee.
      const K = mechMats();
      thigh.add(mesh(rbox(t * 0.5, L1 * 0.86, t * 0.5, 0.05), K.frame, 0, -L1 * 0.48, 0));
      thigh.add(mesh(rbox(t * 0.92, L1 * 0.12, t * 0.82, 0.05), K.gunmetal, 0, -L1 * 0.08, 0));
      for (const s of [-1, 1] as const) {
        const p = mesh(plate(t * 0.62, L1 * 0.72, 0.12, 0.08, 0.3), primary, s * t * 0.2, -L1 * 0.47, t * 0.26);
        p.rotation.set(0, s * 0.55, Math.PI);
        thigh.add(p);
      }
      const rear = mesh(plate(t * 0.72, L1 * 0.5, 0.1, 0.08, 0.25), secondary, 0, -L1 * 0.42, -t * 0.3);
      rear.rotation.set(0, Math.PI, Math.PI);
      thigh.add(rear);
      thigh.add(mesh(rbox(t * 0.62, L1 * 0.07, t * 0.6, 0.03), K.gunmetal, 0, -L1 * 0.88, 0));
      thigh.add(mesh(rbox(0.05, 0.16, 0.05), glow, side * t * 0.36, -L1 * 0.2, t * 0.1, false));
      return;
    }
    if (style === 'stalker') {
      thigh.add(mesh(ycyl(t * 0.3, t * 0.24, L1 * 0.95, 14), secondary, 0, -L1 / 2, 0));
      for (const f of [0.18, 0.82]) thigh.add(mesh(ycyl(t * 0.4, t * 0.4, L1 * 0.1, 14), M.frame, 0, -L1 * f, 0));
      // armoured sleeve on the front of the thigh
      const sleeve = mesh(plate(t * 0.8, L1 * 0.55, t * 0.3, 0.1, 0.35), primary, 0, -L1 * 0.45, -t * 0.32);
      sleeve.rotation.x = Math.PI;
      thigh.add(sleeve);
      // spring damper alongside: rod with coil rings
      thigh.add(mesh(ycyl(t * 0.07, t * 0.07, L1 * 0.7, 6), M.chrome, side * t * 0.42, -L1 * 0.5, t * 0.1));
      for (let i = 0; i < 6; i++) thigh.add(mesh(ycyl(t * 0.15, t * 0.15, 0.05, 10), M.hazard, side * t * 0.42, -L1 * (0.3 + i * 0.07), t * 0.1, false));
      thigh.add(mesh(rbox(0.05, L1 * 0.3, 0.05), glow, -side * t * 0.3, -L1 * 0.5, 0, false));
    } else {
      thigh.add(mesh(ycyl(t * 0.48, t * 0.4, L1 * 0.86, 18), primary, 0, -L1 * 0.47, 0));
      const hipCap = new THREE.Mesh(cachedGeo('pillarHip', () => new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2)), secondary);
      hipCap.scale.set(t * 0.5, t * 0.3, t * 0.5);
      hipCap.position.set(0, -L1 * 0.05, 0);
      hipCap.castShadow = true;
      thigh.add(hipCap);
      for (const f of [0.12, 0.52]) thigh.add(mesh(ycyl(t * 0.52, t * 0.52, L1 * 0.08, 18), M.frame, 0, -L1 * f, 0));
      // raised armour ribs around the column
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
        thigh.add(mesh(rbox(t * 0.14, L1 * 0.55, t * 0.14), secondary, Math.cos(a) * t * 0.46, -L1 * 0.5, Math.sin(a) * t * 0.46));
      }
      thigh.add(mesh(rbox(t * 0.5, 0.06, 0.05), glow, 0, -L1 * 0.3, t * 0.5, false));
    }
  }

  /** Knee cap and shin for the round leg styles. */
  private buildShapedShin(knee: THREE.Group, style: string, side: 1 | -1, L2: number, t: number, primary: THREE.Material, secondary: THREE.Material, glow: THREE.Material): void {
    const M = mats();
    if (style === 'mimic') {
      // rounded knee cap, a calf that swells under the knee and narrows to the ankle, and a shin greave
      const cap = new THREE.Mesh(cachedGeo('mimicKnee', () => new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2)), primary);
      cap.scale.set(t * 0.5, t * 0.42, t * 0.5);
      cap.rotation.x = Math.PI / 2;
      cap.position.set(0, 0.02, t * 0.32);
      cap.castShadow = true;
      knee.add(cap);
      knee.add(mesh(ycyl(t * 0.44, t * 0.26, L2 * 0.9, 16), secondary, 0, -L2 * 0.47, -t * 0.04));
      const greave = mesh(plate(t * 0.72, L2 * 0.7, t * 0.24, 0.1, 0.3), primary, 0, -L2 * 0.44, t * 0.26);
      greave.rotation.x = Math.PI - 0.04;
      knee.add(greave);
      knee.add(mesh(ycyl(t * 0.3, t * 0.3, L2 * 0.06, 14), M.frame, 0, -L2 * 0.9, 0));
      knee.add(mesh(rbox(0.05, L2 * 0.3, 0.05), glow, -side * t * 0.34, -L2 * 0.4, 0, false));
      return;
    }
    if (style === 'tri') {
      // Vertex shin: a raked knee plate, a frame spar with a V greave that narrows to the ankle, a calf plate
      // and a machined ankle collar
      const K = mechMats();
      const cap = mesh(plate(t * 0.85, t * 0.8, 0.16, 0.12, 0.35), primary, 0, 0.02, t * 0.44);
      cap.rotation.x = -0.25;
      knee.add(cap);
      knee.add(mesh(rbox(t * 0.46, L2 * 0.84, t * 0.46, 0.05), K.frame, 0, -L2 * 0.45, 0));
      for (const s of [-1, 1] as const) {
        const g = mesh(plate(t * 0.6, L2 * 0.62, 0.12, 0.08, 0.45), primary, s * t * 0.18, -L2 * 0.4, t * 0.26);
        g.rotation.set(0, s * 0.55, Math.PI);
        knee.add(g);
      }
      const calf = mesh(plate(t * 0.66, L2 * 0.5, 0.14, 0.08, 0.3), secondary, 0, -L2 * 0.32, -t * 0.3);
      calf.rotation.y = Math.PI;
      knee.add(calf);
      knee.add(mesh(rbox(t * 0.7, L2 * 0.1, t * 0.66, 0.04), K.gunmetal, 0, -L2 * 0.88, 0));
      return;
    }
    if (style === 'stalker') {
      // reverse knee: a swept spur points backwards
      const spur = mesh(plate(t * 0.2, t * 1.4, t * 0.9, 0.04, 0.7), primary, 0, t * 0.35, t * 0.45);
      spur.rotation.x = -0.6;
      knee.add(spur);
      knee.add(mesh(ycyl(t * 0.26, t * 0.2, L2 * 0.92, 14), secondary, 0, -L2 / 2, 0));
      for (const f of [0.15, 0.6]) knee.add(mesh(ycyl(t * 0.34, t * 0.34, L2 * 0.07, 14), M.frame, 0, -L2 * f, 0));
      // blade-like greave down the shin
      const greave = mesh(plate(t * 0.6, L2 * 0.7, t * 0.22, 0.08, 0.45), primary, 0, -L2 * 0.42, -t * 0.28);
      greave.rotation.x = Math.PI;
      knee.add(greave);
      knee.add(mesh(rbox(0.05, L2 * 0.4, 0.05), glow, side * t * 0.28, -L2 * 0.4, 0, false));
    } else {
      // armoured knee: a thick cap plate over a short upper guard, both bolted to the knee hub
      const cap = mesh(plate(t * 0.96, t * 0.92, 0.3, 0.18, 0.28), primary, 0, -0.04, t * 0.5);
      cap.rotation.x = 0.1;
      knee.add(cap);
      const kg = mesh(plate(t * 0.7, t * 0.34, 0.2, 0.08, 0.2), secondary, 0, t * 0.44, t * 0.44);
      kg.rotation.x = 0.5;
      knee.add(kg);
      knee.add(mesh(ycyl(t * 0.34, t * 0.34, L2 * 0.3, 16), secondary, 0, -L2 * 0.15, 0));
      // flared greave: wider at the ankle, like a column base
      knee.add(mesh(ycyl(t * 0.42, t * 0.6, L2 * 0.68, 18), primary, 0, -L2 * 0.62, 0));
      knee.add(mesh(ycyl(t * 0.63, t * 0.63, L2 * 0.06, 18), M.frame, 0, -L2 * 0.95, 0));
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        // ribs follow the flare: top leans in, bottom out, so they sit flush on the greave
        const rib = mesh(rbox(t * 0.12, L2 * 0.56, t * 0.08), M.darkMetal, Math.cos(a) * t * 0.52, -L2 * 0.63, Math.sin(a) * t * 0.52);
        rib.rotation.set(-Math.sin(a) * 0.1, 0, Math.cos(a) * 0.1);
        knee.add(rib);
      }
      knee.add(mesh(rbox(t * 0.4, 0.06, 0.05), glow, 0, -L2 * 0.35, t * 0.36, false));
    }
  }

  private buildFoot(foot: THREE.Group, style: string, h: number, t: number, primary: THREE.Material, secondary: THREE.Material): void {
    const M = mats();
    const y = -h * 0.55;
    if (style === 'boot') {
      // armoured boot: sole, toe cap, ankle cuff and heel spur
      foot.add(mesh(rbox(t * 1.15, h * 0.5, 1.75, 0.08), secondary, 0, y - 0.08, 0.28));
      const toe = mesh(plate(t * 1.1, 0.3, 0.75, 0.1, 0.3), primary, 0, y + 0.08, 0.82);
      toe.rotation.x = 0.35;
      foot.add(toe);
      foot.add(mesh(ycyl(t * 0.5, t * 0.58, h * 0.8, 14), primary, 0, y + 0.18, 0));
      foot.add(mesh(rbox(t * 0.5, h * 0.4, 0.5, 0.06), M.frame, 0, y - 0.05, -0.55));
      foot.add(mesh(rbox(t * 1.2, 0.08, 1.85, 0.03), M.rubber, 0, y - 0.3, 0.28));
    } else if (style === 'talon') {
      // three jointed toes on knuckle hubs, and a heel spur
      const K = mechMats();
      foot.add(mesh(rbox(t * 0.9, h * 0.7, t * 1.1, 0.08), K.frame, 0, y + 0.05, 0));
      const top = mesh(plate(t * 0.86, t * 0.9, 0.16, 0.1, 0.3), primary, 0, y + h * 0.42, 0.04);
      top.rotation.x = -Math.PI / 2 + 0.25;
      foot.add(top);
      for (const a of [-0.42, 0, 0.42]) {
        const bx = Math.sin(a) * 0.3, bz = 0.3 + Math.cos(a) * 0.05;
        const toe = new THREE.Group();
        toe.position.set(bx, y - 0.04, bz);
        toe.rotation.y = a;
        toe.add(mesh(xcyl(0.11, 0.24, 12), K.gunmetal, 0, 0, 0));
        toe.add(mesh(rbox(0.2, 0.16, 0.6, 0.04), K.frame, 0, -0.02, 0.32));
        const claw = mesh(plate(0.24, 0.62, 0.14, 0.06, 0.55), primary, 0, 0.04, 0.42);
        claw.rotation.x = -Math.PI / 2 + 0.12;
        toe.add(claw);
        toe.add(mesh(rbox(0.22, 0.06, 0.5, 0.02), K.rubber, 0, -0.12, 0.38));
        toe.updateMatrix();
        for (const c of [...toe.children]) { c.applyMatrix4(toe.matrix); foot.add(c); }
      }
      const heel = mesh(plate(0.24, 0.6, 0.14, 0.06, 0.5), secondary, 0, y - 0.04, -0.5);
      heel.rotation.x = Math.PI / 2 - 0.15;
      foot.add(heel);
      foot.add(mesh(rbox(0.2, 0.06, 0.5, 0.02), K.rubber, 0, y - 0.16, -0.5));
    } else if (style === 'tri') {
      // tripod: a faceted hub on three pyramid toes (two forward, one back)
      foot.add(mesh(diamond(t * 0.9, h * 0.9, t * 0.9), secondary, 0, y + 0.05, 0.05));
      for (const a of [-0.55, 0.55, Math.PI]) {
        const toe = mesh(triZ(0.26, 0.05, 1.0), primary, Math.sin(a) * 0.5, y - 0.12, Math.cos(a) * 0.5 + 0.1);
        toe.rotation.y = a;
        foot.add(toe);
      }
      foot.add(mesh(ycyl(0.42, 0.5, 0.1, 3), M.rubber, 0, y - 0.3, 0.1));
    } else if (style === 'skid') {
      // sled: long low skid with an upturned bow and two shock struts
      foot.add(mesh(rbox(t * 1.15, h * 0.35, 2.3, 0.06), secondary, 0, y - 0.12, 0.15));
      const bow = mesh(plate(t * 1.1, 0.5, 0.14, 0.06, 0.2), primary, 0, y + 0.02, 1.32);
      bow.rotation.x = -0.9;
      foot.add(bow);
      foot.add(mesh(plate(t * 0.9, 0.22, 1.1, 0.06, 0.1), primary, 0, y + 0.12, 0.25));
      for (const z of [-0.45, 0.65]) foot.add(mesh(ycyl(0.06, 0.06, h * 0.7, 8), M.chrome, 0, y + 0.2, z));
      foot.add(mesh(rbox(t * 1.2, 0.08, 2.35, 0.03), M.rubber, 0, y - 0.3, 0.15));
    } else if (style === 'facet') {
      // Vertex foot: a frame sole with a pointed prow of two armour plates, a raked instep plate and a heel guard
      const K = mechMats();
      foot.add(mesh(rbox(t * 1.5, 0.1, 1.9, 0.03), K.rubber, 0, y - 0.3, 0.2));
      foot.add(mesh(rbox(t * 1.3, h * 0.4, 1.6, 0.06), K.frame, 0, y - 0.14, 0.15));
      for (const s of [-1, 1] as const) {
        const toe = mesh(plate(t * 0.8, 0.95, 0.14, 0.1, 0.45), primary, s * t * 0.3, y + 0.02, 0.62);
        toe.rotation.set(-Math.PI / 2 + 0.22, s * -0.32, Math.PI, 'YXZ');
        foot.add(toe);
      }
      const instep = mesh(plate(t * 0.9, 0.7, 0.16, 0.1, 0.3), primary, 0, y + 0.22, 0.18);
      instep.rotation.x = -1.0;
      foot.add(instep);
      const heel = mesh(plate(t * 1.0, 0.5, 0.14, 0.08, 0.3), secondary, 0, y - 0.02, -0.6);
      heel.rotation.x = Math.PI / 2 - 0.2;
      foot.add(heel);
    } else if (style === 'wide') {
      // anchor foot: broad split toes, a heavy heel outrigger and side stabiliser plates
      const K = mechMats();
      foot.add(mesh(rbox(t * 1.9, 0.12, 2.15, 0.04), K.rubber, 0, y - h * 0.36, 0.15));
      foot.add(mesh(rbox(t * 1.7, h * 0.5, 1.9, 0.08), K.frame, 0, y - 0.06, 0.12));
      foot.add(mesh(ycyl(t * 0.52, t * 0.62, h * 0.7, 18), secondary, 0, y + 0.16, 0));
      for (const s of [-1, 1] as const) {
        const toe = mesh(plate(t * 0.84, 0.8, 0.2, 0.12, 0.3), primary, s * t * 0.44, y + 0.06, 0.78);
        toe.rotation.x = -Math.PI / 2 + 0.32;
        foot.add(toe);
        const sp = mesh(plate(1.3, h * 0.8, 0.14, 0.08, 0.15), secondary, s * t * 0.92, y + 0.02, 0.05);
        sp.rotation.set(0, s * Math.PI / 2, s * -0.12);
        foot.add(sp);
      }
      foot.add(mesh(rbox(0.06, 0.12, 0.8, 0.02), K.void, 0, y + 0.08, 0.8, false));
      const heel = mesh(plate(t * 1.4, 0.62, 0.2, 0.12, 0.25), primary, 0, y + 0.02, -0.66);
      heel.rotation.x = Math.PI / 2 - 0.4;
      foot.add(heel);
      jointHub(foot, 0, y + 0.0, 0.36, 0.1, t * 1.5);
    } else {
      // standard pad: steel sole on a rubber tread, a hinged two-plate toe, heel block and ankle cuff
      const K = mechMats();
      foot.add(mesh(rbox(t * 1.38, 0.12, 1.86, 0.04), K.rubber, 0, y - h * 0.34, 0.2));
      foot.add(mesh(rbox(t * 1.28, h * 0.46, 1.72, 0.08), K.frame, 0, y - 0.06, 0.2));
      foot.add(mesh(ycyl(t * 0.46, t * 0.56, h * 0.7, 18), secondary, 0, y + 0.14, -0.02));
      const instep = mesh(plate(t * 1.08, 0.62, 0.2, 0.12, 0.32), primary, 0, y + 0.14, 0.42);
      instep.rotation.x = -Math.PI / 2 + 0.42;
      foot.add(instep);
      jointHub(foot, 0, y + 0.02, 0.72, 0.09, t * 1.3);
      const toe = mesh(plate(t * 1.2, 0.5, 0.2, 0.12, 0.2), primary, 0, y + 0.0, 0.98);
      toe.rotation.x = -Math.PI / 2 + 0.3;
      foot.add(toe);
      const heel = mesh(plate(t * 1.1, 0.46, 0.2, 0.1, 0.2), secondary, 0, y + 0.02, -0.52);
      heel.rotation.x = Math.PI / 2 - 0.35;
      foot.add(heel);
      for (const s of [-1, 1] as const) foot.add(mesh(rbox(0.06, h * 0.36, 1.1, 0.02), K.gunmetal, s * t * 0.66, y - 0.06, 0.24));
    }
  }

  /**
   * Waist assembly shared by every torso: a turntable on the pelvis ring, an exposed spine column, layered
   * abdominal plates narrowing towards the hips, oblique guards and two lumbar actuators.
   */
  private buildWaist(g: THREE.Group, TD: { W: number; H: number; D: number }, style: string, primary: THREE.Material, secondary: THREE.Material): void {
    const K = mechMats();
    const { W, D } = TD;
    g.add(mesh(ycyl(W * 0.21, W * 0.24, 0.12, 24), K.gunmetal, 0, 0.06, 0));
    if (style === 'mimic') {
      // the Mimic chest carries its own segmented abdomen over this spine
      g.add(mesh(ycyl(W * 0.12, W * 0.15, 0.6, 14), K.frame, 0, 0.32, -D * 0.04));
      g.add(mesh(rbox(W * 0.36, 0.42, D * 0.42, 0.06), K.frame, 0, 0.3, -D * 0.06));
      return;
    }
    // armoured abdomen: three telescoping bands over a rubber core, from the slewing ring up into the chest,
    // so the torso flows into the hips instead of standing on a post (2026-12-13)
    abdomen(g, 0.1, 0.7, W * 0.33, D * 0.34, [secondary, primary, secondary], -D * 0.02);
    for (const s of [-1, 1] as const) actuator(g, V(s * W * 0.2, 0.06, -D * 0.3), V(s * W * 0.26, 0.66, -D * 0.33), 0.055);
  }

  /**
   * The plated torsos (standard, light, heavy, angular): a dark ribcage frame under separate armour
   * plates with real gaps between them, so seams and structure show. Returns the main chest plate.
   */
  private buildBoxTorso(g: THREE.Group, style: string, TD: { W: number; H: number; D: number }, cy: number, primary: THREE.Material, secondary: THREE.Material, glow: THREE.Material, power: PartDef, armor: PartDef): THREE.Mesh {
    const K = mechMats();
    const { W, H, D } = TD;
    const heavy = style === 'heavy', light = style === 'light', angular = style === 'angular';
    const coreCol = power.style === 'fusion' ? '#ffb347' : power.style === 'capacitor' ? '#66e0ff' : null;
    const ventMat = coreCol ? glowMaterial(coreCol, 2.2) : glow;
    // ribcage frame
    g.add(mesh(rbox(W * 0.74, H * 0.84, D * 0.76, 0.1), K.frame, 0, cy, 0));
    const pecs: THREE.Mesh[] = [];
    let chest: THREE.Mesh;
    if (light) {
      // one raked glacis plate over a lightweight open frame
      chest = mesh(plate(W * 0.84, H * 0.6, 0.32, 0.22, 0.3), primary, 0, cy + H * 0.12, D * 0.36);
      chest.rotation.x = -0.34;
      g.add(chest);
      pecs.push(chest);
      g.add(mesh(rbox(W * 0.12, H * 0.2, D * 0.9, 0.04), K.gunmetal, 0, cy + H * 0.48, -D * 0.02));
    } else {
      // twin pectoral plates angled outwards either side of a steel keel
      const yaw = angular ? 0.42 : heavy ? 0.1 : 0.17;
      const rake = angular ? -0.22 : heavy ? -0.06 : -0.12;
      const pw = W * (heavy ? 0.49 : 0.46);
      for (const s of [1, -1] as const) {
        const pec = mesh(plate(pw, H * (heavy ? 0.56 : 0.5), 0.36, 0.18, angular ? 0.26 : 0.12), primary, s * (pw / 2 + 0.03), cy + H * 0.15, D * (angular ? 0.34 : 0.38));
        pec.rotation.set(rake, s * yaw, 0, 'YXZ');
        g.add(pec);
        pecs.push(pec);
      }
      chest = pecs[0];
      g.add(mesh(rbox(W * 0.09, H * 0.5, 0.34, 0.03), K.gunmetal, 0, cy + H * 0.15, D * 0.38));
    }
    // lower chest plate with the power vents set into it
    const dia = mesh(plate(W * 0.62, H * 0.26, 0.3, 0.1, 0.22), secondary, 0, cy - H * 0.25, D * 0.35);
    dia.rotation.set(0.2, 0, Math.PI);
    g.add(dia);
    for (const s of [-1, 1] as const) vent(g, s * W * 0.15, cy - H * 0.25, D * 0.5, W * 0.16, H * 0.12, 3, 0, ventMat);
    for (const c of g.children) if ((c as THREE.Mesh).material === ventMat) c.userData.slot = 'power';
    // flank armour with louvred cooling vents
    for (const s of [-1, 1] as const) {
      if (light) {
        for (let i = 0; i < 3; i++) g.add(mesh(rbox(0.08, 0.1, D * 0.7, 0.02), K.gunmetal, s * W * 0.39, cy - H * 0.2 + i * H * 0.2, 0));
        const sp = mesh(plate(D * 0.5, H * 0.34, 0.16, 0.1, 0.2), secondary, s * W * 0.38, cy + H * 0.24, -D * 0.06);
        sp.rotation.set(0, s * Math.PI / 2, 0);
        g.add(sp);
      } else {
        const fl = mesh(plate(D * 0.72, H * 0.62, 0.24, 0.14, 0.12), primary, s * W * 0.41, cy + H * 0.02, -D * 0.04);
        fl.rotation.set(0, s * Math.PI / 2, 0);
        g.add(fl);
        vent(g, s * (W * 0.41 + 0.13), cy - H * 0.04, -D * 0.12, D * 0.26, H * 0.26, 5, s * Math.PI / 2);
        hatch(g, s * (W * 0.41 + 0.13), cy + H * 0.18, D * 0.14, D * 0.16, H * 0.14, secondary, s * Math.PI / 2);
      }
      // shoulder bearing housing the arm hangs from
      g.add(mesh(rbox(0.46, H * 0.36, D * 0.5, 0.08), secondary, s * W * 0.44, 0.5 + H * 0.72, 0.05));
      g.add(mesh(xcyl(H * 0.17, 0.1, 18), K.gunmetal, s * (W * 0.44 + 0.24), 0.5 + H * 0.72, 0.05));
    }
    // yoke deck, neck socket and the back collar that guards it
    g.add(mesh(rbox(W * 0.66, 0.2, D * 0.64, 0.06), K.frame, 0, cy + H * 0.46, -D * 0.02));
    g.add(mesh(ycyl(0.3, 0.38, 0.2, 18), K.gunmetal, 0, cy + H * 0.54, D * 0.1));
    // gorget: a flared collar round the neck socket so the head seats into the chest (2026-12-13)
    gorget(g, 0, cy + H * 0.5, D * 0.1, 0.4, 0.24, secondary, heavy ? 1.3 : 1.15, 1);
    const collar = mesh(plate(W * (heavy ? 0.56 : 0.44), H * (heavy ? 0.32 : 0.22), 0.2, 0.1, 0.2), primary, 0, cy + H * 0.58, -D * 0.2);
    collar.rotation.x = -0.32;
    g.add(collar);
    // back plate
    g.add(mesh(plate(W * 0.66, H * 0.6, 0.2, 0.14, 0.1), secondary, 0, cy, -D * 0.4).rotateY(Math.PI));
    if (heavy) {
      // upper breastplate band and raised collar walls either side of the head
      const band = mesh(plate(W * 0.9, H * 0.22, 0.26, 0.12, 0.08), secondary, 0, cy + H * 0.4, D * 0.43);
      band.rotation.x = -0.3;
      g.add(band);
      for (const s of [-1, 1] as const) {
        const wall = mesh(plate(D * 0.5, H * 0.34, 0.18, 0.1, 0.3), primary, s * W * 0.24, cy + H * 0.62, -D * 0.02);
        wall.rotation.set(0, s * Math.PI / 2, s * -0.15);
        g.add(wall);
        g.add(mesh(rbox(0.12, H * 0.42, 0.12), K.hazard, s * W * 0.48, cy - H * 0.06, D * 0.3));
      }
    }
    if (angular) {
      // chevron prow: an inverted-triangle keel plate down the centre, and swept fins behind the head
      const prow = mesh(triPlate(W * 0.36, H * 0.6, 0.3), secondary, 0, cy + H * 0.08, D * 0.5);
      prow.rotation.x = -0.18;
      g.add(prow);
      for (const s of [-1, 1] as const) {
        const fin = mesh(plate(0.12, H * 0.8, D * 0.6, 0.06, 0.45), primary, s * W * 0.33, cy + H * 0.58, -D * 0.16);
        fin.rotation.z = s * -0.36;
        g.add(fin);
      }
    }
    // armour package: what the plates carry shows the armour fitted
    for (const pec of pecs) {
      const f = new THREE.Group();
      f.position.copy(pec.position);
      f.rotation.copy(pec.rotation);
      f.userData.slot = 'armor';
      const geo = pec.geometry as THREE.BufferGeometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const pw = geo.boundingBox!.max.x - geo.boundingBox!.min.x, ph = geo.boundingBox!.max.y - geo.boundingBox!.min.y;
      const face = 0.17;
      if (armor.style === 'reactive') {
        // explosive-reactive bricks bolted in a grid
        const nx = pecs.length === 1 ? 3 : 2;
        for (let ix = 0; ix < nx; ix++) for (let iy = 0; iy < 2; iy++) {
          const x = (ix - (nx - 1) / 2) * pw * 0.38, y = (iy - 0.5) * ph * 0.4 - ph * 0.04;
          f.add(mesh(rbox(pw * 0.34, ph * 0.34, 0.14, 0.03), primary, x, y, face + 0.08));
        }
      } else if (armor.style === 'composite') {
        // an appliqué plate bolted over the chest plate
        f.add(mesh(plate(pw * 0.74, ph * 0.56, 0.12, 0.1, 0.12), primary, 0, ph * 0.06, face + 0.07));
      } else if (armor.style === 'ablative') {
        for (let i = 0; i < 3; i++) f.add(mesh(rbox(pw * 0.7, 0.03, 0.04), glowMaterial('#9be7ff', 1.4), 0, -ph * 0.22 + i * ph * 0.2, face + 0.03, false));
      }
      boltRow(f, V(-pw * 0.36, ph * 0.38, face + 0.03), V(pw * 0.36, ph * 0.38, face + 0.03), 4, 0.03);
      if (f.children.length) g.add(f);
    }
    return chest;
  }

  private buildTorso(style: string, TD: { W: number; H: number; D: number }, primary: THREE.Material, secondary: THREE.Material, glow: THREE.Material, armor: PartDef, power: PartDef): THREE.Group {
    const { H } = TD;
    const g = group(0, 0, 0, 'torsoCore');
    this.buildWaist(g, TD, style, primary, secondary);
    const cy = 0.5 + H / 2;
    let chest: THREE.Mesh;
    const shaped = style === 'orb' || style === 'hex' || style === 'wedge' || style === 'prism' || style === 'mimic' || style === 'breaker';
    if (shaped) chest = this.buildShapedTorso(g, style, TD, cy, primary, secondary, glow, power);
    else chest = this.buildBoxTorso(g, style, TD, cy, primary, secondary, glow, power, armor);

    // armour package (visual thickness reflects armour rating). Built in the chest plate's own frame
    // so it lies on the (tilted) chest surface for every torso instead of floating in front of it.
    const armorFrame = new THREE.Group();
    armorFrame.position.copy(chest.position);
    armorFrame.rotation.copy(chest.rotation);
    armorFrame.userData.slot = 'armor';
    const face = 0.19 - 0.03; // chest plate front surface, sunk slightly so plates sit on it
    if (shaped) {
      // fit the package to the shaped torso's smaller chest plate
      const geo = chest.geometry as THREE.BufferGeometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const cw = geo.boundingBox!.max.x - geo.boundingBox!.min.x, ch = geo.boundingBox!.max.y - geo.boundingBox!.min.y;
      if (armor.style === 'reactive') {
        for (let ix = -1; ix <= 1; ix++) for (const iy of [-1, 1]) armorFrame.add(mesh(rbox(cw * 0.29, ch * 0.4, 0.16, 0.03), primary, ix * cw * 0.31, iy * ch * 0.22, face + 0.08));
      } else if (armor.style === 'composite') {
        armorFrame.add(mesh(plate(cw * 0.75, ch * 0.5, 0.16, 0.1, 0.1), secondary, 0, ch * 0.12, face + 0.08));
      } else if (armor.style === 'ablative') {
        for (let i = 0; i < 4; i++) armorFrame.add(mesh(rbox(cw * 0.85, 0.03, 0.04), glowMaterial('#9be7ff', 2), 0, -ch * 0.33 + i * ch * 0.22, face + 0.04, false));
      }
    }
    if (armorFrame.children.length) g.add(armorFrame);
    g.userData.chest = chest;
    g.userData.shaped = shaped;
    return g;
  }

  /**
   * Non-box torso shapes: 'orb' (rounded pressure hull), 'hex' (hexagonal keep), 'wedge' (arrowhead).
   * Each keeps the same W/H/D envelope so arms, shoulders, head and engine attach the same way.
   * Returns the chest plate (0.38 deep) that the armour package sits on.
   */
  private buildShapedTorso(g: THREE.Group, style: string, TD: { W: number; H: number; D: number }, cy: number, primary: THREE.Material, secondary: THREE.Material, glow: THREE.Material, power: PartDef): THREE.Mesh {
    const M = mats();
    const { W, H, D } = TD;
    const coreCol = power.style === 'fusion' ? '#ffb347' : power.style === 'capacitor' ? '#66e0ff' : null;
    const ventMat = coreCol ? glowMaterial(coreCol, 4) : glow;
    const tagPower = (m: THREE.Mesh) => { m.userData.slot = 'power'; return m; };
    let chest: THREE.Mesh;
    if (style === 'orb') {
      const hull = new THREE.Mesh(cachedGeo('orbHull', () => new THREE.SphereGeometry(1, 28, 18)), secondary);
      hull.scale.set(W * 0.46, H * 0.56, D * 0.5);
      hull.position.set(0, cy, 0);
      hull.castShadow = true;
      g.add(hull);
      // armoured upper shell, equator ring and shoulder hubs
      const shell = new THREE.Mesh(cachedGeo('orbShell', () => new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, 0, Math.PI * 0.42)), primary);
      shell.scale.set(W * 0.48, H * 0.58, D * 0.52);
      shell.position.set(0, cy, 0);
      shell.castShadow = true;
      g.add(shell);
      const ring = mesh(torusZ(1, 0.06), M.frame, 0, cy - H * 0.05, 0);
      ring.rotation.x = Math.PI / 2;
      ring.scale.set(W * 0.47, D * 0.51, 1);
      g.add(ring);
      for (const s of [-1, 1]) {
        g.add(mesh(xcyl(0.42, W * 0.16, 18), M.darkMetal, s * W * 0.47, 0.5 + H * 0.72, 0.05));
        g.add(mesh(xcyl(0.3, W * 0.2, 18), M.frame, s * W * 0.5, 0.5 + H * 0.72, 0.05));
      }
      // rounded front cap carrying the armour and a glowing core lens
      chest = mesh(plate(W * 0.5, H * 0.42, 0.38, 0.2, 0.15), primary, 0, cy + 0.1, D * 0.5 - 0.2);
      chest.rotation.x = -0.25;
      g.add(chest);
      g.add(tagPower(mesh(zcyl(0.22, 0.22, 0.1, 18), ventMat, 0, cy - H * 0.28, D * 0.47, false)));
      g.add(mesh(torusZ(0.24, 0.04), M.chrome, 0, cy - H * 0.28, D * 0.5));
      // collar the head sits on
      g.add(mesh(ycyl(W * 0.2, W * 0.24, 0.3, 18), M.darkMetal, 0, cy + H * 0.52, D * 0.08));
    } else if (style === 'hex') {
      const prism = new THREE.Mesh(cachedGeo('hexPrism', () => { const c = new THREE.CylinderGeometry(1, 0.86, 1, 6); c.rotateY(Math.PI / 6); return c; }), secondary);
      prism.scale.set(W * 0.47, H * 0.86, D * 0.5);
      prism.position.set(0, cy, 0);
      prism.castShadow = true;
      g.add(prism);
      // faceted armour skin: a slightly larger upper hex band and a hex cap
      const band = new THREE.Mesh(cachedGeo('hexBand', () => { const c = new THREE.CylinderGeometry(1, 1, 1, 6); c.rotateY(Math.PI / 6); return c; }), primary);
      band.scale.set(W * 0.5, H * 0.36, D * 0.53);
      band.position.set(0, cy + H * 0.2, 0);
      band.castShadow = true;
      g.add(band);
      const cap = new THREE.Mesh(cachedGeo('hexCap', () => { const c = new THREE.CylinderGeometry(0.7, 1, 1, 6); c.rotateY(Math.PI / 6); return c; }), primary);
      cap.scale.set(W * 0.42, 0.35, D * 0.45);
      cap.position.set(0, cy + H * 0.43 + 0.17, 0);
      cap.castShadow = true;
      g.add(cap);
      for (const s of [-1, 1]) {
        // side armour slabs on the angled faces, with hazard edge
        const slab = mesh(plate(D * 0.5, H * 0.6, 0.25, 0.1, 0.1), primary, s * W * 0.4, cy - H * 0.05, D * 0.24);
        slab.rotation.y = s * (Math.PI / 2 - Math.PI / 6);
        g.add(slab);
        g.add(mesh(rbox(0.16, H * 0.5, 0.16), M.hazard, s * W * 0.47, cy - H * 0.05, -D * 0.05));
        g.add(tagPower(mesh(rbox(W * 0.18, 0.06, 0.05), ventMat, s * W * 0.17, cy - H * 0.32, D * 0.47, false)));
      }
      chest = mesh(plate(W * 0.46, H * 0.5, 0.38, 0.12, 0.12), primary, 0, cy + 0.05, D * 0.5 - 0.17);
      chest.rotation.x = -0.08;
      g.add(chest);
      g.add(mesh(rbox(W * 0.5, 0.22, 0.3), M.darkMetal, 0, cy - H * 0.38, D * 0.42));
    } else if (style === 'mimic') {
      // humanoid chest: broad V-shaped pectoral shell over a narrow segmented abdomen, collarbones and a spine
      const ribs = new THREE.Mesh(cachedGeo('mimicRibs', () => new THREE.SphereGeometry(1, 22, 14)), secondary);
      ribs.scale.set(W * 0.4, H * 0.48, D * 0.46);
      ribs.position.set(0, cy + H * 0.06, 0);
      ribs.castShadow = true;
      g.add(ribs);
      for (const s of [-1, 1]) {
        // pectoral plates: wide at the shoulder, tapering to the sternum
        const pec = mesh(plate(W * 0.44, H * 0.5, 0.3, 0.12, 0.42), primary, s * W * 0.2, cy + H * 0.16, D * 0.3);
        pec.rotation.set(Math.PI - 0.12, s * 0.32, 0);
        g.add(pec);
        // collarbone strut to the shoulder joint
        const clav = mesh(rbox(W * 0.3, 0.16, 0.2, 0.05), M.frame, s * W * 0.3, cy + H * 0.43, D * 0.12);
        clav.rotation.z = s * -0.18;
        g.add(clav);
        g.add(mesh(xcyl(0.34, W * 0.14, 14), M.darkMetal, s * W * 0.45, 0.5 + H * 0.72, 0.05));
        // flank plates down the ribs
        const flank = mesh(plate(D * 0.6, H * 0.5, 0.16, 0.08, 0.25), primary, s * W * 0.38, cy - H * 0.05, -0.05);
        flank.rotation.set(Math.PI, (s * Math.PI) / 2, 0);
        g.add(flank);
      }
      // segmented abdomen
      for (let i = 0; i < 3; i++) g.add(mesh(rbox(W * (0.36 - i * 0.03), H * 0.11, D * 0.34, 0.05), i === 1 ? primary : M.frame, 0, cy - H * (0.3 + i * 0.12), D * 0.12));
      g.add(tagPower(mesh(rbox(W * 0.16, 0.06, 0.05), ventMat, 0, cy - H * 0.3, D * 0.31, false)));
      // spine and back plate
      g.add(mesh(rbox(W * 0.14, H * 0.8, 0.24, 0.05), M.darkMetal, 0, cy, -D * 0.42));
      g.add(mesh(plate(W * 0.6, H * 0.55, 0.2, 0.12, 0.3), primary, 0, cy + H * 0.12, -D * 0.38));
      // sternum plate carrying the armour package, with a reactor slit
      chest = mesh(plate(W * 0.34, H * 0.42, 0.38, 0.1, 0.3), primary, 0, cy + H * 0.1, D * 0.5 - 0.14);
      chest.rotation.x = Math.PI - 0.1;
      g.add(chest);
      g.add(mesh(rbox(W * 0.12, 0.05, 0.05), glow, 0, cy + H * 0.25, D * 0.5 + 0.08, false));
    } else if (style === 'breaker') {
      // barrel chest: a wide drum lying across the body, wrapped in armour, around a spinning reactor turbine
      const barrel = new THREE.Mesh(cachedGeo('brkBarrel', () => new THREE.CylinderGeometry(1, 1, 1, 26, 1)), secondary);
      barrel.rotation.z = Math.PI / 2;
      barrel.scale.set(H * 0.38, W * 0.66, D * 0.42);
      barrel.position.set(0, cy + H * 0.06, 0);
      barrel.castShadow = true;
      g.add(barrel);
      for (const s of [-1, 1]) {
        // drum end caps and side vent slats
        g.add(mesh(xcyl(H * 0.33, 0.1, 22), M.frame, s * W * 0.33, cy + H * 0.06, 0));
        for (let i = 0; i < 4; i++) g.add(mesh(rbox(0.06, 0.05, D * 0.4), M.darkMetal, s * (W * 0.34 + 0.04), cy - H * 0.06 + i * 0.12, -D * 0.05, false));
        // lower pectoral slabs framing the reactor, angled to wrap the drum
        const pec = mesh(plate(W * 0.2, H * 0.36, 0.24, 0.1, 0.22), primary, s * W * 0.21, cy - H * 0.08, D * 0.38);
        pec.rotation.y = s * 0.38;
        g.add(pec);
        // flank armour and the high shoulder yoke walls the head sits between
        const flank = mesh(plate(D * 0.5, H * 0.4, 0.12, 0.08, 0.2), primary, s * W * 0.34, cy + H * 0.04, -D * 0.04);
        flank.rotation.y = (s * Math.PI) / 2;
        g.add(flank);
        const wall = mesh(plate(0.4, 0.5, D * 0.55, 0.1, 0.35), primary, s * W * 0.3, cy + H * 0.58, -D * 0.06);
        wall.rotation.z = s * -0.22;
        g.add(wall);
        g.add(mesh(xcyl(0.48, W * 0.16, 18), M.darkMetal, s * W * 0.47, 0.5 + H * 0.72, 0.05));
        // rear exhaust drums
        g.add(mesh(ycyl(0.15, 0.19, H * 0.6, 12), M.gunmetal, s * W * 0.2, cy + H * 0.22, -D * 0.44));
        g.add(mesh(ycyl(0.11, 0.11, 0.03, 12), M.rubber, s * W * 0.2, cy + H * 0.52 + 0.01, -D * 0.44, false));
        g.add(tagPower(mesh(rbox(W * 0.14, 0.05, 0.05), ventMat, s * W * 0.15, cy - H * 0.42, D * 0.33, false)));
      }
      // shoulder yoke deck and the back collar behind the head
      g.add(mesh(rbox(W * 0.9, 0.18, D * 0.6, 0.05), primary, 0, cy + H * 0.48, -D * 0.04));
      g.add(mesh(rbox(W * 0.36, 0.3, 0.34, 0.08), M.darkMetal, 0, cy + H * 0.56, -D * 0.34));
      // V-tapered abdomen
      for (let i = 0; i < 2; i++) g.add(mesh(rbox(W * (0.36 - i * 0.06), H * 0.13, D * 0.42, 0.05), i === 0 ? M.frame : M.darkMetal, 0, cy - H * (0.4 + i * 0.13), D * 0.04));
      // reactor: armoured housing, chrome ring, glowing core and a turbine that spins with the engine fans
      const rz = D * 0.5, ry = cy - H * 0.06;
      g.add(mesh(zcyl(0.54, 0.58, 0.3, 28), M.darkMetal, 0, ry, rz - 0.12));
      g.add(mesh(torusZ(0.52, 0.06), M.chrome, 0, ry, rz + 0.04));
      g.add(tagPower(mesh(zcyl(0.42, 0.42, 0.04, 28), glowMaterial((coreCol ?? '#56d4ff'), 5), 0, ry, rz + 0.02, false)));
      // turbine over the core: a stator ring the glow shines through and a swept rotor on a spinner hub
      g.add(mesh(statorRing(12, 0.09, 0.43, 0.045, 0.5), M.darkMetal, 0, ry, rz + 0.05, false));
      const fan = group(0, ry, rz + 0.085);
      fan.add(mesh(bladedRotor({ blades: 9, rIn: 0.08, rOut: 0.42, chord: 0.15, taper: 0.6, thick: 0.018, pitchRoot: 0.95, pitchTip: 0.4, sweep: 0.08, camber: 0.12 }), M.gunmetal, 0, 0, 0, false));
      fan.add(mesh(hub(0.09, 0.06), M.darkMetal, 0, 0, 0, false));
      fan.add(mesh(spinner(0.09, 0.12), M.chrome, 0, 0, 0.03, false));
      g.add(fan);
      this.addRotor(fan, 'z', 1, 3, 24, 9);
      const blur = this.blurDisc(0.09, 0.42, 0);
      blur.position.set(0, ry, rz + 0.11);
      g.add(blur);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
        g.add(mesh(sphere(0.045, 6), M.chrome, Math.cos(a) * 0.57, ry + Math.sin(a) * 0.57, rz + 0.04, false));
      }
      // wide upper chest plate over the reactor carries the armour package
      chest = mesh(plate(W * 0.66, H * 0.28, 0.3, 0.12, 0.22), primary, 0, cy + H * 0.3, D * 0.36);
      chest.rotation.x = -0.18;
      g.add(chest);
      g.add(mesh(rbox(W * 0.4, 0.05, 0.05), glow, 0, cy + H * 0.15, D * 0.46, false));
    } else if (style === 'prism') {
      // Vertex Dynamics delta hull: a dark frame core wrapped in thick faceted plates. The chest is a prow of two
      // swept plates either side of a narrow keel, over an inverted-trapezoid belly, with raked flank plates.
      const K = mechMats();
      g.add(mesh(rbox(W * 0.72, H * 0.86, D * 0.78, 0.1), K.frame, 0, cy, -D * 0.04));
      for (const s of [-1, 1] as const) {
        const pec = mesh(plate(W * 0.5, H * 0.48, 0.26, 0.16, 0.3), primary, s * W * 0.22, cy + H * 0.2, D * 0.38);
        pec.rotation.set(-0.22, s * 0.5, s * 0.06);
        g.add(pec);
        const flank = mesh(plate(D * 0.66, H * 0.56, 0.2, 0.14, 0.28), secondary, s * W * 0.41, cy + H * 0.04, -D * 0.04);
        flank.rotation.set(0, s * (Math.PI / 2 - 0.22), s * 0.1, 'ZYX');
        g.add(flank);
        // swept fins over the shoulder line, raked out
        const fin = mesh(plate(0.62, H * 0.36, 0.1, 0.1, 0.6), primary, s * W * 0.34, cy + H * 0.6, -D * 0.22);
        fin.rotation.set(0, Math.PI / 2, s * -0.32, 'ZYX');
        g.add(fin);
        g.add(mesh(xcyl(0.38, W * 0.16, 12), M.darkMetal, s * W * 0.46, 0.5 + H * 0.72, 0.05));
        g.add(mesh(xcyl(0.3, W * 0.18, 12), K.gunmetal, s * W * 0.46, 0.5 + H * 0.72, 0.05));
        // structural ribs visible between the prow and the flanks
        g.add(mesh(rbox(0.1, H * 0.5, 0.12, 0.03), K.gunmetal, s * W * 0.34, cy + H * 0.08, D * 0.3));
      }
      // shoulder yoke: one wide plate across the top
      const yoke = mesh(plate(W * 0.84, D * 0.66, 0.16, 0.2, 0.3), secondary, 0, 0.5 + H * 0.93, -D * 0.04);
      yoke.rotation.x = -Math.PI / 2;
      g.add(yoke);
      // belly: inverted trapezoid, tucked in at the bottom
      const belly = mesh(plate(W * 0.48, H * 0.28, 0.2, 0.1, -0.32), secondary, 0, cy - H * 0.32, D * 0.36);
      belly.rotation.x = 0.22;
      g.add(belly);
      // reactor window under the keel: a recessed delta of light in a frame
      g.add(mesh(rbox(0.6, 0.34, 0.12, 0.03), K.void, 0, cy - H * 0.1, D * 0.45, false));
      const core = mesh(triPlate(0.46, 0.3, 0.05), ventMat, 0, cy - H * 0.1, D * 0.5, false);
      g.add(tagPower(core));
      // the keel carries the armour package
      chest = mesh(plate(W * 0.26, H * 0.56, 0.34, 0.1, 0.5), primary, 0, cy + H * 0.16, D * 0.52);
      chest.rotation.set(-0.2, 0, Math.PI);
      g.add(chest);
      g.add(mesh(rbox(0.06, H * 0.36, 0.06), glow, 0, cy + H * 0.2, D * 0.69, false));
      // rear power module
      g.add(mesh(rbox(W * 0.4, H * 0.34, 0.4, 0.08), secondary, 0, cy + H * 0.28, -D * 0.46));
      g.add(mesh(ycyl(W * 0.18, W * 0.22, 0.3, 6), M.darkMetal, 0, cy + H * 0.72, D * 0.02));
    } else {
      // wedge: arrowhead hull seen from above, extruded vertically
      const hull = new THREE.Mesh(cachedGeo('wedgeHull', () => {
        const sh = new THREE.Shape();
        sh.moveTo(-0.5, -0.45); sh.lineTo(0.5, -0.45); sh.lineTo(0.5, 0.12); sh.lineTo(0.0, 0.55); sh.lineTo(-0.5, 0.12); sh.closePath();
        const e = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelSegments: 1 });
        e.translate(0, 0, -0.5);
        e.rotateX(Math.PI / 2); // shape y -> -z, extrusion -> y
        e.scale(1, 1, -1); // nose forward (+z)
        e.computeVertexNormals();
        return e;
      }), primary);
      hull.scale.set(W * 0.84, H * 0.84, D * 0.9);
      hull.position.set(0, cy, 0);
      hull.castShadow = true;
      g.add(hull);
      // two swept chest plates forming the V, and a raised spine
      for (const s of [-1, 1]) {
        const p = mesh(plate(W * 0.5, H * 0.62, 0.22, 0.14, 0.25), secondary, s * W * 0.2, cy + 0.08, D * 0.33);
        p.rotation.set(-0.12, s * 0.72, 0);
        g.add(p);
        g.add(tagPower(mesh(rbox(W * 0.2, 0.05, 0.05), ventMat, s * W * 0.2, cy - H * 0.3, D * 0.35, false)));
        const fin = mesh(plate(0.1, H * 0.5, D * 0.55, 0.05, 0.5), primary, s * W * 0.36, cy + H * 0.48, -D * 0.18);
        fin.rotation.z = s * -0.35;
        g.add(fin);
      }
      g.add(mesh(rbox(W * 0.16, 0.3, D * 0.8, 0.06), M.darkMetal, 0, cy + H * 0.45, -D * 0.05));
      for (const s of [-1, 1]) g.add(mesh(xcyl(0.36, W * 0.16, 16), M.darkMetal, s * W * 0.45, 0.5 + H * 0.72, 0.05));
      // nose plate carrying the armour package
      chest = mesh(plate(W * 0.3, H * 0.5, 0.38, 0.1, 0.2), primary, 0, cy + 0.05, D * 0.5 - 0.05);
      chest.rotation.x = -0.18;
      g.add(chest);
      g.add(mesh(rbox(W * 0.26, 0.05, 0.05), glow, 0, cy + H * 0.25, D * 0.5 + 0.15, false));
    }
    return chest;
  }

  /** Details for the rounded / hex / wedge torsos: stencil and emblem on the chest plate, cables, antenna, exhausts. */
  private addShapedDetails(g: THREE.Group, TD: { W: number; H: number; D: number }, glow: THREE.Material, loadout: Loadout): void {
    const M = mats();
    const { W, H, D } = TD;
    const cy = 0.5 + H / 2;
    const chest = g.userData.chest as THREE.Mesh;
    for (const s of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * W * 0.25, cy + H * 0.2, -D * 0.4),
        new THREE.Vector3(s * W * 0.45, cy + H * 0.05, -D * 0.42),
        new THREE.Vector3(s * (W * 0.5 + 0.2), cy + H * 0.16, -D * 0.15),
      ]);
      const tube = new THREE.Mesh(cachedGeo(`cableS:${W}:${H}:${D}:${s}`, () => new THREE.TubeGeometry(curve, 12, 0.06, 6)), M.rubber);
      tube.castShadow = true;
      g.add(tube);
      g.add(mesh(ycyl(0.11, 0.13, H * 0.5, 12), M.gunmetal, s * W * 0.25, cy + H * 0.45, -D * 0.36));
      g.add(mesh(ycyl(0.08, 0.08, 0.03, 12), M.rubber, s * W * 0.25, cy + H * 0.7 + 0.01, -D * 0.36, false));
      cable(g, `tcs2${W}${H}${D}${s}`, [V(s * W * 0.18, cy + H * 0.28, -D * 0.44), V(s * W * 0.4, cy + H * 0.08, -D * 0.5), V(s * (W * 0.48 + 0.1), 0.5 + H * 0.64, -D * 0.18)], 0.04, M.gunmetal);
    }
    // per-shape engineering: straps, vents and fasteners that suit each hull
    const st = this.torsoStyle;
    const hubEnd: Record<string, number> = { orb: 0.55, prism: 0.54, wedge: 0.53, breaker: 0.55, mimic: 0.52 };
    if (hubEnd[st]) for (const s of [-1, 1] as const) boltCircle(g, V(s * (W * hubEnd[st] + 0.01), 0.5 + H * 0.72, 0.05), 0.24, 6, 'x', 0.03);
    if (st === 'orb') {
      // steel reinforcing straps over the pressure hull
      for (const s of [-1, 1] as const) {
        const strap = mesh(torusZ(1, 0.045), M.steel, s * W * 0.2, cy, 0);
        strap.rotation.y = Math.PI / 2;
        strap.scale.set(D * 0.52 * 0.9 + 0.03, H * 0.58 * 0.9 + 0.03, 1);
        g.add(strap);
      }
      for (const s of [-1, 1] as const) vent(g, s * W * 0.36, cy - H * 0.12, D * 0.3, W * 0.14, H * 0.16, 3, s * 0.75);
    } else if (st === 'hex') {
      for (const s of [-1, 1] as const) vent(g, s * W * 0.44, cy - H * 0.05, D * 0.3, D * 0.2, H * 0.24, 5, s * (Math.PI / 2 - Math.PI / 6));
      boltRow(g, V(-W * 0.3, cy + H * 0.3, D * 0.55), V(W * 0.3, cy + H * 0.3, D * 0.55), 6, 0.03);
    } else if (st === 'wedge') {
      for (const s of [-1, 1] as const) vent(g, s * (W * 0.42 + 0.04), cy - H * 0.05, -D * 0.2, D * 0.32, H * 0.3, 5, s * Math.PI / 2);
    } else if (st === 'prism') {
      for (const s of [-1, 1] as const) {
        vent(g, s * (W * 0.36 + 0.05), cy - H * 0.36, D * 0.05, D * 0.3, H * 0.14, 3, s * Math.PI / 2);
        vent(g, s * W * 0.12, cy + H * 0.28, -D * 0.46 - 0.21, W * 0.12, H * 0.2, 4, Math.PI);
      }
      boltRow(g, V(-W * 0.3, 0.5 + H * 0.93 + 0.09, D * 0.22), V(W * 0.3, 0.5 + H * 0.93 + 0.09, D * 0.22), 7, 0.03, 'y');
    }
    hatch(g, 0, cy - H * 0.05, -D * 0.47, W * 0.26, H * 0.2, M.frame, Math.PI);
    g.add(mesh(ycyl(0.02, 0.035, 1.6, 6), M.frame, -W * 0.25, cy + H * 0.5 + 0.8, -D * 0.3));
    g.add(mesh(sphere(0.06, 6), glow, -W * 0.25, cy + H * 0.5 + 1.6, -D * 0.3, false));
    // markings ride on the chest plate (its front face is at local z = 0.19)
    const frame = new THREE.Group();
    frame.position.copy(chest.position);
    frame.rotation.copy(chest.rotation);
    g.add(frame);
    const params = (chest.geometry as THREE.BufferGeometry).boundingBox ?? ((chest.geometry as THREE.BufferGeometry).computeBoundingBox(), (chest.geometry as THREE.BufferGeometry).boundingBox!);
    const cw = params.max.x - params.min.x;
    const dec = loadout.decal ?? DEFAULT_DECAL;
    const at = new THREE.Vector3();
    if (dec.emblem !== 'none') {
      const em = new THREE.Mesh(cachedGeo('emblemPlane', () => new THREE.PlaneGeometry(0.62, 0.62)), emblemMaterial(dec.emblem, '#f1ece0'));
      frame.updateMatrix();
      at.set(0, params.max.y * 0.35, 0).applyMatrix4(frame.matrix);
      stickDecal(g, em, at.x, at.y, new THREE.Vector3(0, 0, 1), Math.min(0.8, (cw * 0.6) / 0.62));
    }
    if (dec.unit) {
      const decal = new THREE.Mesh(cachedGeo('decalPlane', () => new THREE.PlaneGeometry(0.9, 0.36)), stencilMaterial(dec.unit));
      frame.updateMatrix();
      at.set(0, params.min.y * 0.55, 0).applyMatrix4(frame.matrix);
      stickDecal(g, decal, at.x, at.y, new THREE.Vector3(0, 0, 1), Math.min(1, (cw * 0.85) / 0.9), 0.5);
    }
  }

  /** Greebles: vent grilles, bolts, hatch handles, cables, antenna, nav lights and a unit stencil. */
  private addTorsoDetails(g: THREE.Group, TD: { W: number; H: number; D: number }, primary: THREE.Material, glow: THREE.Material, loadout: Loadout): void {
    const { W, H, D } = TD;
    const cy = 0.5 + H / 2;
    const shaped = !!g.userData.shaped;
    if (shaped) { this.addShapedDetails(g, TD, glow, loadout); return; }
    const K = mechMats();
    for (const s of [-1, 1]) {
      // nav light: red port / green starboard, kept dim
      g.add(mesh(sphere(0.06, 8), glowMaterial(s === 1 ? '#ff3020' : '#30ff60', 1.6), s * W * 0.45, cy + H * 0.36, D * 0.3, false));
      // power and coolant lines from the torso back into the shoulder bearings
      cable(g, `tc${W}${H}${D}${s}`, [V(s * W * 0.22, cy + H * 0.3, -D * 0.44), V(s * W * 0.44, cy + H * 0.2, -D * 0.46), V(s * (W * 0.48 + 0.12), 0.5 + H * 0.72, -D * 0.2)], 0.06);
      cable(g, `tc2${W}${H}${D}${s}`, [V(s * W * 0.16, cy + H * 0.3, -D * 0.44), V(s * W * 0.4, cy + H * 0.1, -D * 0.5), V(s * (W * 0.46 + 0.1), 0.5 + H * 0.62, -D * 0.18)], 0.04, K.gunmetal);
      // rear exhaust stacks
      g.add(mesh(ycyl(0.11, 0.13, H * 0.44, 12), K.gunmetal, s * W * 0.3, cy + H * 0.5, -D * 0.36));
      g.add(mesh(ycyl(0.08, 0.08, 0.03, 12), K.void, s * W * 0.3, cy + H * 0.72 + 0.01, -D * 0.36, false));
    }
    // whip antenna on a base block
    g.add(mesh(rbox(0.16, 0.12, 0.16, 0.03), K.gunmetal, -W * 0.3, cy + H * 0.56, -D * 0.34));
    g.add(mesh(ycyl(0.015, 0.03, 1.5, 6), K.frame, -W * 0.3, cy + H * 0.5 + 0.8, -D * 0.34));
    g.add(mesh(sphere(0.045, 6), glow, -W * 0.3, cy + H * 0.5 + 1.55, -D * 0.34, false));
    // unit stencil on the chest
    const dec = loadout.decal ?? DEFAULT_DECAL;
    if (dec.unit) {
      const decal = new THREE.Mesh(cachedGeo('decalPlane', () => new THREE.PlaneGeometry(0.9, 0.36)), stencilMaterial(dec.unit));
      stickDecal(g, decal, W * 0.24, cy - H * 0.02, new THREE.Vector3(0, 0, 1), 0.85);
    }
    if (dec.emblem !== 'none') {
      // emblem on the chest (opposite the stencil) and on both torso flanks
      const em = emblemMaterial(dec.emblem, '#f1ece0');
      const plane = cachedGeo('emblemPlane', () => new THREE.PlaneGeometry(0.62, 0.62));
      stickDecal(g, new THREE.Mesh(plane, em), -W * 0.24, cy + H * 0.08, new THREE.Vector3(0, 0, 1), 0.9);
      for (const s of [-1, 1]) stickDecal(g, new THREE.Mesh(plane, em), D * 0.12, cy + H * 0.1, new THREE.Vector3(s, 0, 0), 0.8);
    }
    void primary;
  }

  private buildHead(style: string, primary: THREE.Material, secondary: THREE.Material, glow: THREE.Material): void {
    const M = mats();
    const h = this.head;
    const K = mechMats();
    // neck: a segmented column with cable runs either side
    h.add(mesh(ycyl(0.2, 0.26, 0.46, 14), K.frame, 0, -0.26, 0));
    for (let i = 0; i < 3; i++) h.add(mesh(ycyl(0.27, 0.27, 0.05, 16), K.gunmetal, 0, -0.42 + i * 0.12, 0, false));
    for (const s of [-1, 1]) h.add(mesh(ycyl(0.035, 0.035, 0.5, 6), K.rubber, s * 0.2, -0.3, -0.12));
    const newHead = style === 'visor' || style === 'mono' || style === 'crest' || style === 'dome';
    if (isUltra() && !newHead && style !== 'facet' && style !== 'slit' && style !== 'array') {
      for (const s of [-1, 1]) {
        h.add(mesh(zcyl(0.06, 0.07, 0.14, 10), M.gunmetal, s * 0.36, -0.08, 0.42));
        h.add(mesh(zcyl(0.04, 0.04, 0.02, 10), glow, s * 0.36, -0.08, 0.5, false));
      }
    }
    if (newHead) { this.buildMilHead(style, primary, secondary, glow); return; }
    switch (style) {
      case 'mono': {
        h.add(mesh(rbox(0.85, 0.72, 0.9, 0.28), primary, 0, 0.1, 0));
        h.add(mesh(zcyl(0.24, 0.26, 0.2, 18), M.darkMetal, 0, 0.12, 0.47));
        h.add(mesh(zcyl(0.16, 0.16, 0.05, 18), glow, 0, 0.12, 0.58, false));
        h.add(mesh(torusZ(0.25, 0.03), M.chrome, 0, 0.12, 0.56));
        h.add(mesh(rbox(0.1, 0.5, 0.1), secondary, 0.44, 0.25, -0.2));
        break;
      }
      case 'dome': {
        const dome = new THREE.Mesh(cachedGeo('headDome', () => new THREE.SphereGeometry(0.62, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2)), primary);
        dome.castShadow = true;
        dome.position.y = 0.0;
        h.add(dome);
        h.add(mesh(ycyl(0.64, 0.6, 0.22, 20), secondary, 0, -0.05, 0));
        h.add(mesh(rbox(0.8, 0.07, 0.05), glow, 0, 0.06, 0.58, false));
        const radar = group(0, 0.62, -0.05);
        radar.add(mesh(ycyl(0.05, 0.05, 0.3, 6), M.frame, 0, 0, 0));
        const dish = mesh(rbox(0.9, 0.25, 0.06, 0.03), M.gunmetal, 0, 0.2, 0);
        radar.add(dish);
        h.add(radar);
        this.radar = radar;
        break;
      }
      case 'crest': {
        h.add(mesh(plate(1.0, 0.6, 1.0, 0.18, 0.2), primary, 0, 0.1, 0));
        h.add(mesh(rbox(0.75, 0.07, 0.05), glow, 0, 0.12, 0.52, false));
        const crest = mesh(plate(0.12, 0.6, 1.0, 0.05, 0.5), secondary, 0, 0.5, -0.1);
        h.add(crest);
        for (const s of [-1, 1]) h.add(mesh(rbox(0.2, 0.4, 0.7), secondary, s * 0.55, 0.05, 0));
        break;
      }
      case 'slit': {
        // swept hunter helm: a long, low armoured wedge over a dark core. The top plate tapers to a point at the
        // front, the sensor band is a narrow chevron slit recessed under it, and two sensor vanes sweep back.
        const K = mechMats();
        h.add(mesh(rbox(0.6, 0.4, 0.9, 0.08), secondary, 0, 0.06, -0.04));
        h.add(mesh(ycyl(0.28, 0.32, 0.14, 6), K.frame, 0, -0.18, -0.02));
        const top = mesh(plate(0.78, 1.22, 0.12, 0.16, 0.55), primary, 0, 0.32, 0.06);
        top.rotation.x = -Math.PI / 2 + 0.12;
        h.add(top);
        for (const s of [-1, 1] as const) {
          const side = mesh(plate(1.0, 0.36, 0.1, 0.12, 0.45), primary, s * 0.35, 0.06, 0.04);
          side.rotation.set(0, s * (Math.PI / 2 - 0.2), s * 0.12, 'ZYX');
          h.add(side);
          const rec = mesh(rbox(0.3, 0.09, 0.08, 0.02), K.void, s * 0.14, 0.14, 0.5, false);
          rec.rotation.set(0, s * -0.35, s * 0.22);
          h.add(rec);
          const slit = mesh(rbox(0.26, 0.03, 0.05), glow, s * 0.14, 0.14, 0.53, false);
          slit.rotation.set(0, s * -0.35, s * 0.22);
          h.add(slit);
          // sensor vanes on hinged roots
          h.add(mesh(rbox(0.12, 0.14, 0.2, 0.03), K.gunmetal, s * 0.26, 0.36, -0.34));
          const vane = mesh(plate(0.07, 0.2, 0.8, 0.03, 0.55), secondary, s * 0.3, 0.46, -0.6);
          vane.rotation.set(0.32, 0, s * -0.32);
          h.add(vane);
          vent(h, s * 0.4, 0.0, -0.26, 0.2, 0.12, 2, s * Math.PI / 2);
        }
        const chin = mesh(plate(0.46, 0.2, 0.14, 0.06, 0.4), primary, 0, -0.04, 0.42);
        chin.rotation.set(-0.55, 0, Math.PI);
        h.add(chin);
        h.add(mesh(rbox(0.36, 0.22, 0.2, 0.04), K.gunmetal, 0, 0.04, -0.52));
        break;
      }
      case 'array': {
        // rotary drum lying sideways with four optics in a diamond
        h.add(mesh(xcyl(0.42, 0.95, 20), primary, 0, 0.1, 0));
        for (const s of [-1, 1]) h.add(mesh(xcyl(0.46, 0.1, 20), M.frame, s * 0.45, 0.1, 0));
        h.add(mesh(rbox(0.7, 0.5, 0.18, 0.05), M.darkMetal, 0, 0.1, 0.38));
        for (const [x, y] of [[0, 0.27], [-0.17, 0.1], [0.17, 0.1], [0, -0.07]] as const) lens(h, x, y, 0.5, 0.055, glow, 0.1);
        for (const s of [-1, 1]) h.add(mesh(ycyl(0.025, 0.04, 0.6, 6), M.frame, s * 0.52, 0.5, -0.1));
        break;
      }
      case 'mimic': {
        // humanoid helm: rounded skull, a faceplate with a T-shaped visor, jaw guard and swept crest
        const skull = new THREE.Mesh(cachedGeo('mimicSkull', () => new THREE.SphereGeometry(1, 20, 14)), primary);
        skull.scale.set(0.46, 0.5, 0.52);
        skull.position.set(0, 0.16, -0.02);
        skull.castShadow = true;
        h.add(skull);
        h.add(mesh(plate(0.66, 0.62, 0.22, 0.1, 0.35), secondary, 0, 0.08, 0.38));
        h.add(mesh(rbox(0.56, 0.07, 0.05), glow, 0, 0.2, 0.5, false));
        h.add(mesh(rbox(0.07, 0.26, 0.05), glow, 0, 0.06, 0.5, false));
        const jaw = mesh(plate(0.5, 0.2, 0.3, 0.06, 0.4), primary, 0, -0.16, 0.3);
        jaw.rotation.x = Math.PI;
        h.add(jaw);
        for (const s of [-1, 1]) h.add(mesh(zcyl(0.1, 0.12, 0.12, 12), M.darkMetal, s * 0.44, 0.12, 0.02));
        const crest = mesh(plate(0.08, 0.3, 0.8, 0.03, 0.4), secondary, 0, 0.62, -0.12);
        crest.rotation.x = -0.3;
        h.add(crest);
        break;
      }
      case 'breaker': {
        // tall humanoid helm: an upright egg-shaped skull, a faceplate with one wide visor, brow, cheek guards, a jaw and a short crest
        const skull = new THREE.Mesh(cachedGeo('brkSkull', () => new THREE.SphereGeometry(1, 22, 16)), primary);
        skull.scale.set(0.4, 0.56, 0.46);
        skull.position.set(0, 0.3, -0.02);
        skull.castShadow = true;
        h.add(skull);
        h.add(mesh(rbox(0.66, 0.22, 0.72, 0.08), secondary, 0, -0.08, -0.02));
        h.add(mesh(rbox(0.6, 0.5, 0.14, 0.05), M.darkMetal, 0, 0.18, 0.36));
        h.add(mesh(rbox(0.56, 0.12, 0.04), M.glass, 0, 0.3, 0.44));
        h.add(mesh(rbox(0.5, 0.055, 0.05), glow, 0, 0.3, 0.46, false));
        const brow = mesh(plate(0.74, 0.14, 0.34, 0.05, 0.2), secondary, 0, 0.44, 0.3);
        brow.rotation.x = 0.3;
        h.add(brow);
        const jaw = mesh(plate(0.5, 0.26, 0.26, 0.05, 0.4), primary, 0, 0.0, 0.34);
        jaw.rotation.x = Math.PI;
        h.add(jaw);
        h.add(mesh(rbox(0.04, 0.16, 0.04), M.frame, 0, 0.08, 0.47, false));
        for (const s of [-1, 1]) {
          const cheek = mesh(plate(0.12, 0.5, 0.5, 0.04, 0.25), secondary, s * 0.36, 0.14, 0.12);
          cheek.rotation.y = s * 0.2;
          h.add(cheek);
          h.add(mesh(xcyl(0.11, 0.1, 12), M.darkMetal, s * 0.4, 0.3, -0.1));
        }
        const crest = mesh(plate(0.09, 0.16, 0.66, 0.03, 0.3), secondary, 0, 0.84, -0.06);
        crest.rotation.x = -0.15;
        h.add(crest);
        break;
      }
      case 'facet': {
        // Vertex Dynamics sensor helm: a low wedge. A ridged two-plate roof sweeps back from a sharp brow, the
        // sides are flat raked plates tight to the core, and one wide sensor slot runs across the front with
        // an offset optics cluster (main lens plus a rangefinder pair) instead of anything like eyes.
        const optic = glowMaterial((glow as THREE.MeshStandardMaterial).emissive.getStyle(), 3);
        h.add(mesh(rbox(0.66, 0.46, 0.84, 0.08), secondary, 0, 0.08, -0.04));
        h.add(mesh(ycyl(0.3, 0.34, 0.16, 6), K.frame, 0, -0.2, -0.02));
        for (const s of [-1, 1] as const) {
          const roof = mesh(plate(0.44, 0.98, 0.12, 0.1, 0.4), primary, s * 0.19, 0.37, -0.02);
          roof.rotation.set(-Math.PI / 2 + 0.14, 0, s * -0.26, 'ZYX');
          h.add(roof);
          const side = mesh(plate(0.86, 0.4, 0.1, 0.12, 0.35), primary, s * 0.37, 0.08, -0.04);
          side.rotation.set(0, s * (Math.PI / 2 - 0.06), s * 0.1, 'ZYX');
          h.add(side);
          vent(h, s * 0.43, -0.04, -0.26, 0.22, 0.14, 3, s * Math.PI / 2);
        }
        h.add(mesh(rbox(0.05, 0.05, 0.9, 0.02), K.steel, 0, 0.47, -0.04));
        // sharp brow over one wide sensor slot
        const brow = mesh(plate(0.74, 0.14, 0.16, 0.05, 0.1), primary, 0, 0.29, 0.4);
        brow.rotation.x = 0.35;
        h.add(brow);
        h.add(mesh(rbox(0.66, 0.15, 0.1, 0.03), K.void, 0, 0.15, 0.38, false));
        h.add(mesh(rbox(0.62, 0.09, 0.03), K.glass, 0, 0.15, 0.42, false));
        lens(h, 0.15, 0.15, 0.41, 0.055, optic, 0.1);
        h.add(mesh(rbox(0.3, 0.03, 0.02), optic, -0.12, 0.15, 0.44, false));
        for (const dx of [-0.2, -0.06]) h.add(mesh(zcyl(0.022, 0.022, 0.04, 8), K.steel, dx, 0.2, 0.43, false));
        // raked chin plate with an intake under it
        const chin = mesh(plate(0.6, 0.22, 0.14, 0.07, 0.35), primary, 0, -0.02, 0.38);
        chin.rotation.set(-0.5, 0, Math.PI);
        h.add(chin);
        vent(h, 0, -0.12, 0.3, 0.32, 0.08, 2);
        // rear sensor block, swept fin and a whip antenna
        h.add(mesh(rbox(0.4, 0.26, 0.22, 0.04), K.gunmetal, 0, 0.1, -0.5));
        const fin = mesh(plate(0.46, 0.16, 0.05, 0.06, 0.55), secondary, 0.0, 0.5, -0.3);
        fin.rotation.set(0, Math.PI / 2, 0);
        h.add(fin);
        h.add(mesh(ycyl(0.012, 0.022, 0.55, 6), K.frame, 0.24, 0.58, -0.4));
        break;
      }
      default: {
        // visor
        const shell = mesh(plate(0.95, 0.6, 1.0, 0.16, 0.25), primary, 0, 0.1, 0);
        h.add(shell);
        h.add(mesh(rbox(0.72, 0.12, 0.08), M.glass, 0, 0.12, 0.5));
        h.add(mesh(rbox(0.66, 0.05, 0.05), glow, 0, 0.12, 0.54, false));
        h.add(mesh(rbox(0.05, 0.7, 0.05), M.frame, -0.45, 0.45, -0.25));
        h.add(mesh(rbox(0.6, 0.2, 0.5), secondary, 0, -0.12, -0.15));
      }
    }
  }

  /**
   * Compact armoured sensor heads. Each has its own silhouette and sensor layout:
   * visor (low brow, recessed visor band with twin optics, cheek guards), mono (one large optic in an
   * armoured socket), crest (heavy helm with a narrow slit under a projecting brow and a crest ridge),
   * dome (sensor turret with a rotating radar and a lens trio).
   */
  private buildMilHead(style: string, primary: THREE.Material, secondary: THREE.Material, glow: THREE.Material): void {
    const K = mechMats();
    const h = this.head;
    const optic = glowMaterial((glow as THREE.MeshStandardMaterial).emissive.getStyle(), 3);
    if (style === 'visor') {
      h.add(mesh(rbox(0.78, 0.5, 0.82, 0.12), secondary, 0, 0.1, -0.02));
      const cap = mesh(plate(0.9, 0.96, 0.2, 0.16, 0.22), primary, 0, 0.38, 0.02);
      cap.rotation.x = -Math.PI / 2 - 0.12;
      h.add(cap);
      // brow lip over a recessed visor band with two optics
      h.add(mesh(rbox(0.86, 0.1, 0.18, 0.04), primary, 0, 0.3, 0.42));
      h.add(mesh(rbox(0.68, 0.17, 0.1, 0.03), K.void, 0, 0.17, 0.4, false));
      h.add(mesh(rbox(0.64, 0.12, 0.04), K.glass, 0, 0.17, 0.44, false));
      for (const s of [-1, 1]) lens(h, s * 0.16, 0.17, 0.42, 0.05, optic, 0.08);
      const chin = mesh(plate(0.56, 0.24, 0.2, 0.08, 0.3), primary, 0, -0.03, 0.38);
      chin.rotation.set(-0.25, 0, Math.PI);
      h.add(chin);
      for (const s of [-1, 1] as const) {
        const ck = mesh(plate(0.7, 0.42, 0.12, 0.1, 0.2), primary, s * 0.44, 0.08, 0.0);
        ck.rotation.set(0, s * Math.PI / 2 - s * 0.12, 0);
        h.add(ck);
        vent(h, s * 0.51, 0.05, -0.1, 0.26, 0.18, 3, s * Math.PI / 2);
      }
      h.add(mesh(ycyl(0.015, 0.025, 0.6, 6), K.frame, -0.3, 0.62, -0.3));
    } else if (style === 'mono') {
      h.add(mesh(rbox(0.84, 0.7, 0.86, 0.24), primary, 0, 0.12, -0.04));
      // armoured socket and a single large optic
      h.add(mesh(rbox(0.56, 0.5, 0.2, 0.08), K.frame, 0, 0.1, 0.36));
      lens(h, 0, 0.1, 0.46, 0.17, optic, 0.14);
      h.add(mesh(torusZ(0.235, 0.025), K.steel, 0, 0.1, 0.53, false));
      const brow = mesh(plate(0.8, 0.2, 0.18, 0.06, 0.2), secondary, 0, 0.42, 0.38);
      brow.rotation.x = 0.35;
      h.add(brow);
      for (const s of [-1, 1] as const) {
        h.add(mesh(rbox(0.16, 0.42, 0.5, 0.05), secondary, s * 0.48, 0.1, -0.04));
        lens(h, s * 0.5, 0.18, 0.22, 0.035, optic, 0.06);
      }
      h.add(mesh(rbox(0.12, 0.1, 0.6, 0.03), K.gunmetal, 0, 0.5, -0.06));
    } else if (style === 'crest') {
      h.add(mesh(rbox(0.9, 0.58, 0.92, 0.1), secondary, 0, 0.1, -0.04));
      // projecting brow and a narrow vision slit beneath it
      const brow = mesh(plate(1.0, 0.36, 0.26, 0.1, 0.15), primary, 0, 0.36, 0.34);
      brow.rotation.x = 0.4;
      h.add(brow);
      h.add(mesh(rbox(0.66, 0.08, 0.06, 0.02), K.void, 0, 0.16, 0.47, false));
      h.add(mesh(rbox(0.6, 0.035, 0.04), optic, 0, 0.16, 0.49, false));
      const jaw = mesh(plate(0.78, 0.34, 0.24, 0.1, 0.3), primary, 0, -0.04, 0.36);
      jaw.rotation.set(-0.2, 0, Math.PI);
      h.add(jaw);
      for (const s of [-1, 1] as const) {
        const side = mesh(plate(0.86, 0.5, 0.16, 0.1, 0.15), primary, s * 0.5, 0.1, -0.04);
        side.rotation.set(0, s * Math.PI / 2, 0);
        h.add(side);
      }
      const crest = mesh(plate(0.12, 0.34, 1.0, 0.04, 0.3), primary, 0, 0.52, -0.08);
      h.add(crest);
      boltRow(h, V(-0.3, 0.3, 0.48), V(0.3, 0.3, 0.48), 4, 0.022);
    } else {
      // dome: sensor turret with a lens trio and a rotating radar
      const dome = new THREE.Mesh(cachedGeo('headDome2', () => new THREE.SphereGeometry(0.56, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)), primary);
      dome.castShadow = true;
      dome.position.y = 0.06;
      h.add(dome);
      h.add(mesh(ycyl(0.6, 0.56, 0.22, 24), secondary, 0, -0.03, 0));
      h.add(mesh(rbox(0.7, 0.2, 0.2, 0.05), K.frame, 0, 0.1, 0.48));
      for (const x of [-0.2, 0, 0.2]) lens(h, x, 0.1, 0.56, x === 0 ? 0.065 : 0.045, optic, 0.08);
      const radar = group(0, 0.6, -0.05);
      radar.add(mesh(ycyl(0.05, 0.06, 0.3, 8), K.gunmetal, 0, 0, 0));
      radar.add(mesh(rbox(0.86, 0.24, 0.05, 0.03), K.gunmetal, 0, 0.2, 0));
      radar.add(mesh(rbox(0.8, 0.03, 0.04), optic, 0, 0.2, 0.03, false));
      h.add(radar);
      this.radar = radar;
    }
  }

  private addRotor(obj: THREE.Object3D, axis: 'y' | 'z', dir: number, idle: number, boost: number, blades: number): void {
    obj.userData.noMerge = true;
    this.rotors.push({ obj, axis, dir, idle, boost, maxStep: ((Math.PI * 2) / blades) * 0.4 });
  }

  /** Translucent disc over a fast fan that fades in as the engine spools up (the eye's motion blur). */
  private blurDisc(rIn: number, rOut: number, z: number): THREE.Mesh {
    this.blurMat ??= new THREE.MeshStandardMaterial({ color: '#8a939b', metalness: 0.7, roughness: 0.45, transparent: true, opacity: 0, depthWrite: false, alphaMap: blurAlpha(), visible: false });
    const m = mesh(blurDisc(rIn, rOut), this.blurMat, 0, 0, z, false);
    m.userData.noMerge = true;
    m.receiveShadow = false;
    return m;
  }

  private buildEngine(style: string, TD: { W: number; H: number; D: number }, primary: THREE.Material, secondary: THREE.Material): THREE.Group {
    const M = mats();
    // sit flush against the torso's back plate (core box back face is at -0.41·D), not hovering behind it
    const front = style === 'twin' ? 0.3 : style === 'reactor' ? 0.5 : 0.375;
    const g = group(0, 0.5 + TD.H * 0.5, -TD.D * 0.41 - front + 0.06, 'engine');
    const nozzles: [number, number][] = [];
    const H = TD.H;
    // the engine's own glowing core: pulses at idle, flares when boosting (one material per frame, so it can animate)
    const core = new THREE.MeshStandardMaterial({ color: '#111', emissive: style === 'twin' ? '#58d6ff' : style === 'reactor' ? '#ff7b2a' : '#ffb04a', emissiveIntensity: 2.4, roughness: 0.3 });
    this.coreGlow = core;
    this.coreBase = 2.4;
    if (style === 'twin') {
      // EX-6 Ion Burner: two ion pods, each with an open compressor bay showing three counter-rotating
      // axial stages on a glowing drum (no stators: the stages straighten each other's swirl)
      const ph = H * 0.95, yb = -ph / 2;
      const bladeMat = coreLitMetal('#a3abb3', '#58d6ff', 0.1, 0.3);
      const winLo = yb + ph * 0.42, winHi = yb + ph * 0.75;
      for (const s of [-1, 1]) {
        const x = s * 0.55, z = -0.1;
        // lower housing with field coils, a machined flange under the bay
        g.add(mesh(ycyl(0.4, 0.43, winLo - yb, 18), secondary, x, (yb + winLo) / 2, z));
        for (const f of [0.25, 0.6]) g.add(mesh(torusZ(0.44, 0.032), core, x, yb + (winLo - yb) * f, z, false).rotateX(Math.PI / 2));
        g.add(mesh(ycyl(0.43, 0.43, 0.05, 18), M.gunmetal, x, winLo, z));
        // upper housing, collar and domed emitter
        const topHi = yb + ph * 0.87;
        g.add(mesh(ycyl(0.4, 0.4, topHi - winHi, 18), secondary, x, (winHi + topHi) / 2, z));
        g.add(mesh(ycyl(0.43, 0.43, 0.05, 18), M.gunmetal, x, winHi, z));
        g.add(mesh(torusZ(0.41, 0.05), M.chrome, x, topHi, z).rotateX(Math.PI / 2));
        const dome = mesh(sphere(0.37, 14), primary, x, topHi + 0.04, z);
        dome.scale.y = 0.55;
        g.add(dome);
        g.add(mesh(ycyl(0.03, 0.05, 0.45, 8), M.chrome, x, topHi + 0.34, z));
        g.add(mesh(sphere(0.06, 8), core, x, topHi + 0.58, z, false));
        // compressor bay: four cage posts around a drum with glowing field bands between the stages
        const bay = winHi - winLo;
        for (let i = 0; i < 4; i++) {
          const a = Math.PI / 4 + (i * Math.PI) / 2;
          g.add(mesh(rbox(0.06, bay, 0.07, 0.02), M.frame, x + Math.sin(a) * 0.4, (winLo + winHi) / 2, z + Math.cos(a) * 0.4));
        }
        g.add(mesh(ycyl(0.15, 0.15, bay, 14), M.gunmetal, x, (winLo + winHi) / 2, z));
        for (const f of [0.33, 0.66]) g.add(mesh(torusZ(0.155, 0.012), core, x, winLo + bay * f, z, false).rotateX(Math.PI / 2));
        // the bay is open to the back and outboard side only: a casing shroud closes the side facing the spine
        const shroudSpan = 3.4, shroudMid = Math.atan2(-s * 0.7, 1);
        g.add(mesh(wallRing(0.385, 0.41, bay, shroudMid - shroudSpan / 2, shroudSpan), M.darkMetal, x, (winLo + winHi) / 2, z));
        for (let k = 0; k < 4; k++) {
          const holder = group(x, winLo + bay * (0.14 + k * 0.24), z);
          holder.rotation.x = -Math.PI / 2; // rotor axis +Z -> pod axis +Y
          const st = group();
          st.add(mesh(compressorStage(21, 0.15, 0.375, 0.1, 0.85), bladeMat, 0, 0, 0, false));
          st.add(mesh(hub(0.17, 0.05), M.gunmetal, 0, 0, 0, false));
          holder.add(st);
          g.add(holder);
          this.addRotor(st, 'z', (k % 2 ? -1 : 1) * s, 3.2, 26, 21);
        }
      }
      g.add(mesh(plate(TD.W * 0.6, H * 0.7, 0.3, 0.1), primary, 0, 0.05, 0.15));
      g.add(mesh(xcyl(0.07, 1.1, 10), M.chrome, 0, yb + ph * 0.81, -0.1));
      g.add(mesh(xcyl(0.07, 1.1, 10), M.chrome, 0, -H * 0.2, -0.1));
      g.add(mesh(rbox(0.3, H * 0.5, 0.12, 0.03), M.gunmetal, 0, 0, -0.08));
      g.add(mesh(rbox(0.16, 0.05, 0.03), core, 0, H * 0.12, -0.15, false));
      nozzles.push([-0.55, -0.1], [0.55, -0.1]);
    } else if (style === 'reactor') {
      // RX-12 Leviathan: an armoured drum with a slotted inspection window onto the glowing core column and
      // its three counter-rotating magnetic containment rings; a coolant impeller turns under the top grille
      const cz = -0.25, dh = H * 0.9, gap = 1.25; // window width (rad) facing back (-Z)
      g.add(mesh(wallRing(0.6, 0.75, dh, Math.PI + gap / 2, Math.PI * 2 - gap), secondary, 0, 0, cz));
      for (const s of [-1, 1]) {
        const a = Math.PI + (s * gap) / 2;
        const jamb = mesh(rbox(0.08, dh, 0.22, 0.02), M.gunmetal, Math.sin(a) * 0.68, 0, cz + Math.cos(a) * 0.68);
        jamb.rotation.y = a;
        g.add(jamb);
      }
      // glowing rings around the drum stop at the window jambs
      const ringGeo = cachedGeo(`reactorBand:${gap}:${isUltra() ? 1 : 0}`, () => {
        const t = new THREE.TorusGeometry(0.77, 0.045, isUltra() ? 10 : 6, isUltra() ? 40 : 24, Math.PI * 2 - gap);
        t.rotateZ(gap / 2 - Math.PI / 2);
        t.rotateX(Math.PI / 2);
        return t;
      });
      for (let i = 0; i < 3; i++) g.add(mesh(ringGeo, core, 0, -H * 0.3 + i * H * 0.3, cz, false));
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        if (Math.abs(Math.sin(a)) > 0.85 && Math.cos(a) > -0.2) continue; // leave the sides for the radiators
        if (Math.cos(a) > 0.9) continue; // keep the inspection window clear
        g.add(mesh(rbox(0.07, H * 0.92, 0.07, 0.02), M.frame, Math.sin(a) * 0.82, 0, cz - Math.cos(a) * 0.82));
      }
      // inside: floor, core column with end caps, and the containment rings
      g.add(mesh(ycyl(0.62, 0.62, 0.05, 20), M.frame, 0, -dh / 2 + 0.03, cz));
      g.add(mesh(ycyl(0.17, 0.17, dh * 0.82, 16), core, 0, 0, cz, false));
      // clamp collars break the core column into cells
      for (let i = 0; i < 4; i++) g.add(mesh(ycyl(0.2, 0.2, 0.035, 16), M.frame, 0, (i - 1.5) * dh * 0.27, cz));
      for (const s of [-1, 1]) {
        g.add(mesh(ycyl(0.24, 0.26, 0.1, 16), M.gunmetal, 0, s * dh * 0.43, cz));
        g.add(mesh(torusZ(0.2, 0.025), M.chrome, 0, s * dh * 0.37, cz).rotateX(Math.PI / 2));
      }
      for (let k = 0; k < 3; k++) {
        const ring = mesh(containmentRing(0.42, 0.17, 8), coreLitMetal('#8f7c68', '#ff7b2a', 0.1, 0.32), 0, (k - 1) * dh * 0.27, cz, false);
        g.add(ring);
        this.addRotor(ring, 'y', k % 2 ? -1 : 1, 0.55, 2.4, 8);
      }
      // top: deck, coolant impeller under a guard grille in an open lid ring
      const top = dh / 2;
      g.add(mesh(ycyl(0.6, 0.6, 0.04, 20), M.frame, 0, top + 0.01, cz));
      g.add(mesh(wallRing(0.44, 0.78, 0.22), primary, 0, top + 0.11, cz));
      const imp = mesh(impeller(10, 0.1, 0.42, 0.12, 0.02), M.steel, 0, top + 0.05, cz, false);
      g.add(imp);
      this.addRotor(imp, 'y', 1, 4, 22, 10);
      g.add(mesh(fingerGuard(0.44, 3, 8, 0.012), M.frame, 0, top + 0.21, cz).rotateX(Math.PI / 2));
      for (const s of [-1, 1]) {
        // vent stacks on the lid ring, front quarter
        const vx = s * 0.46, vz = cz + 0.39;
        g.add(mesh(ycyl(0.11, 0.13, 0.55, 12), M.gunmetal, vx, top + 0.45, vz));
        g.add(mesh(torusZ(0.11, 0.028), core, vx, top + 0.73, vz, false).rotateX(Math.PI / 2));
        g.add(mesh(rbox(0.4, H * 0.8, 0.6), primary, s * 0.95, 0, -0.1));
        for (let i = 0; i < 6; i++) g.add(mesh(rbox(0.28, 0.04, 0.5, 0.01), M.gunmetal, s * 1.25, -H * 0.3 + i * H * 0.12, -0.1));
        g.add(mesh(xcyl(0.06, 0.5, 8), M.chrome, s * 0.62, H * 0.25, 0.05));
      }
      g.add(mesh(ycyl(0.78, 0.78, 0.1, 20), M.hazard, 0, -H * 0.42, cz));
      nozzles.push([-0.5, -0.4], [0.5, -0.4], [-0.95, -0.1], [0.95, -0.1]);
    } else {
      // E-400 Drumfire: armoured pack with a ducted intake fan (swept, twisted blades on a spinner hub,
      // a stator ring and a finger guard), heat-sink fins and side vents
      const W = TD.W * 0.7;
      g.add(mesh(rbox(W, H * 0.85, 0.75, 0.1), secondary, 0, 0, 0));
      g.add(mesh(plate(TD.W * 0.6, H * 0.6, 0.2, 0.1), primary, 0, 0.05, -0.42));
      const r = Math.min(TD.W * 0.22, H * 0.22);
      const fy = 0.08, dd = 0.2;
      // the nacelle is modelled facing +Z and turned to face backwards; its base sits on the back plate
      const fa = group(0, fy, -0.52, 'intake');
      fa.rotation.y = Math.PI;
      fa.add(mesh(ductLip(r, r * 1.2, dd), M.gunmetal, 0, 0, dd));
      fa.add(mesh(zcyl(r * 1.02, r * 1.02, 0.012, 24), M.rubber, 0, 0, 0.006, false));
      fa.add(mesh(torusZ(r * 0.6, 0.014), core, 0, 0, 0.02, false));
      fa.add(mesh(statorRing(13, r * 0.26, r * 1.0, 0.06, 0.45), M.frame, 0, 0, 0.05, false));
      fa.add(mesh(zcyl(r * 0.27, r * 0.3, 0.07, 14), M.gunmetal, 0, 0, 0.045));
      // mounting flange on the back plate, bolted round
      fa.add(mesh(zcyl(r * 1.34, r * 1.38, 0.035, 24), primary, 0, 0, 0.017));
      boltCircle(fa, V(0, 0, 0.04), r * 1.28, 10, 'z', 0.022);
      const rot = group(0, 0, 0.13);
      rot.add(mesh(bladedRotor({ blades: 11, rIn: r * 0.27, rOut: r * 0.95, chord: r * 0.46, taper: 0.62, thick: 0.022, pitchRoot: 1.0, pitchTip: 0.42, sweep: r * 0.2, camber: 0.12 }), M.steel, 0, 0, 0, false));
      rot.add(mesh(hub(r * 0.28, 0.1), M.gunmetal, 0, 0, 0, false));
      rot.add(mesh(spinner(r * 0.28, r * 0.42), M.chrome, 0, 0, 0.05, false));
      fa.add(rot);
      this.addRotor(rot, 'z', 1, 5, 38, 11);
      fa.add(this.blurDisc(r * 0.3, r * 0.95, 0.15));
      fa.add(mesh(fingerGuard(r * 1.0, 3, 6, 0.007), M.frame, 0, 0, dd + 0.02, false));
      g.add(fa);
      for (let i = 0; i < 6; i++) g.add(mesh(rbox(0.04, 0.18, 0.62, 0.01), M.gunmetal, -W * 0.35 + i * W * 0.14, H * 0.43 + 0.08, 0));
      for (const s of [-1, 1]) {
        g.add(mesh(rbox(0.12, H * 0.7, 0.6, 0.04), primary, s * (W / 2 + 0.05), 0, -0.02));
        for (let i = 0; i < 4; i++) g.add(mesh(rbox(0.03, 0.05, 0.46, 0.01), M.frame, s * (W / 2 + 0.12), -H * 0.2 + i * H * 0.13, -0.02));
        g.add(mesh(ycyl(0.05, 0.05, H * 0.75, 8), M.chrome, s * (W / 2 - 0.12), 0, -0.4));
      }
      g.add(mesh(rbox(TD.W * 0.6, 0.08, 0.04), M.hazard, 0, -H * 0.27, -0.53));
      g.add(mesh(rbox(0.07, 0.07, 0.03), core, W * 0.3, H * 0.3, -0.53, false));
      nozzles.push([-0.45, -0.1], [0.45, -0.1]);
    }
    const ny = -TD.H * 0.48;
    for (const [x, z] of nozzles) {
      const noz = mesh(ycyl(0.18, 0.26, 0.35, 12), M.gunmetal, x, ny, z);
      g.add(noz);
      g.add(mesh(ycyl(0.15, 0.15, 0.02, 12), this.nozzleGlow, x, ny - 0.18, z, false));
      // exhaust plume: a soft outer flame in the paint's glow colour around a narrow white-hot core
      for (const [geoKey, rTop, rTip, len] of [['plumeOuter', 0.2, 0.34, 2.4], ['plumeCore', 0.11, 0.03, 1.1]] as const) {
        const flame = new THREE.Mesh(
          cachedGeo(geoKey, () => {
            const c = new THREE.CylinderGeometry(rTop, rTip, len, 16, 10, true);
            c.translate(0, -len / 2, 0);
            return c;
          }),
          this.plumeMat,
        );
        flame.position.set(x, ny - 0.17, z);
        flame.visible = false;
        flame.userData.noMerge = true;
        flame.userData.plumeLen = len;
        flame.renderOrder = 5;
        g.add(flame);
        this.flames.push(flame);
      }
      const tp = new THREE.Object3D();
      tp.position.set(x, ny - 0.4, z);
      g.add(tp);
      this.thrusterPoints.push(tp);
    }
    return g;
  }

  private buildUtility(style: string, TD: { W: number; H: number; D: number }, secondary: THREE.Material, glow: THREE.Material): void {
    const M = mats();
    // rounded and hex hulls rise above the box torsos' top plate
    const top = 0.5 + TD.H + (this.torsoStyle === 'orb' ? 0.18 : this.torsoStyle === 'hex' ? 0.22 : this.torsoStyle === 'prism' ? 0.25 : this.torsoStyle === 'breaker' ? 0.3 : 0);
    switch (style) {
      case 'coolant':
        for (let i = 0; i < 5; i++) this.torso.add(mesh(rbox(0.05, 0.6, 0.7), M.chrome, -TD.W * 0.2 + i * 0.12, top + 0.25, -TD.D * 0.25));
        break;
      case 'repair':
        this.torso.add(mesh(rbox(0.5, 0.4, 0.5, 0.1), secondary, TD.W * 0.25, top + 0.2, -TD.D * 0.3));
        this.torso.add(mesh(rbox(0.3, 0.08, 0.08), glowMaterial('#5cff8a', 3), TD.W * 0.25, top + 0.42, -TD.D * 0.3, false));
        this.torso.add(mesh(rbox(0.08, 0.08, 0.3), glowMaterial('#5cff8a', 3), TD.W * 0.25, top + 0.42, -TD.D * 0.3, false));
        break;
      case 'shield': {
        const ring = mesh(torusZ(0.4, 0.05), glowMaterial('#66ccff', 3), -TD.W * 0.25, top + 0.35, -TD.D * 0.3, false);
        ring.rotation.x = Math.PI / 2;
        this.torso.add(ring);
        this.torso.add(mesh(ycyl(0.15, 0.25, 0.4, 10), M.gunmetal, -TD.W * 0.25, top + 0.15, -TD.D * 0.3));
        break;
      }
      case 'targeting':
        for (const s of [-1, 1]) this.head.add(mesh(rbox(0.04, 0.9, 0.04), M.frame, s * 0.4, 0.6, -0.3));
        this.head.add(mesh(sphere(0.06, 8), glow, 0.4, 1.05, -0.3, false));
        break;
      case 'jammer': {
        // ECM mast pair with glowing emitters and a small dish on the upper back
        for (const s of [-1, 1]) {
          this.torso.add(mesh(ycyl(0.05, 0.07, 1.1, 6), M.frame, s * TD.W * 0.22, top + 0.5, -TD.D * 0.32));
          this.torso.add(mesh(sphere(0.09, 8), glowMaterial('#8fd8ff', 3), s * TD.W * 0.22, top + 1.08, -TD.D * 0.32, false));
        }
        this.torso.add(mesh(rbox(0.7, 0.22, 0.45, 0.06), secondary, 0, top + 0.08, -TD.D * 0.32));
        const dish = mesh(ycyl(0.32, 0.12, 0.12, 14), M.gunmetal, 0, top + 0.3, -TD.D * 0.32);
        dish.rotation.x = -0.5;
        this.torso.add(dish);
        break;
      }
      case 'ammo':
        this.pelvis.add(mesh(xcyl(0.35, 0.5), secondary, 0, -0.1, -0.85));
        this.pelvis.add(mesh(rbox(0.6, 0.12, 0.4), M.hazard, 0, 0.3, -0.85));
        break;
    }
  }

  private buildArm(side: 1 | -1, part: PartDef, TD: { W: number; H: number; D: number }, primary: THREE.Material, secondary: THREE.Material, withHand: boolean): ArmRig {
    const M = mats();
    const AD = ARM_DIMS[part.style] ?? ARM_DIMS.standard;
    const { U, F, t } = AD;
    const joint = group(side * (TD.W / 2 + t * 0.55 + 0.1), 0.5 + TD.H * 0.72, 0.05, `arm${side}`);
    joint.userData.slot = side === 1 ? 'armL' : 'armR';
    joint.rotation.order = 'YXZ';
    this.torso.add(joint);
    const std = part.style === 'standard' || part.style === 'light' || part.style === 'heavy';
    if (std) {
      joint.add(mesh(sphere(t * 0.5, 14), mechMats().gunmetal, 0, 0, 0));
      jointHub(joint, -side * t * 0.42, 0, 0, t * 0.4, t * 0.7, side);
    } else {
      joint.add(mesh(sphere(t * 0.52, 14), mechMats().gunmetal, 0, 0, 0));
      jointHub(joint, -side * t * 0.44, 0, 0, t * 0.38, t * 0.66, side);
    }

    const restUpper = -0.32;
    const upper = group(0, 0, 0, 'upperArm');
    upper.rotation.x = restUpper;
    joint.add(upper);
    // deltoid cap over the shoulder ball, riding with the arm, so the arm grows out of the shoulder (2026-12-13)
    if (std) dome(upper, side * t * 0.06, t * 0.02, 0, t * 0.7, t * 0.62, t * 0.7, primary, 0.56);
    const tube = part.style === 'tube';
    const prism = part.style === 'prism';
    const human = part.style === 'mimic';
    const brk = part.style === 'breaker';
    if (brk) {
      // massive upper arm: armoured bicep block with an outer plate and a front guard
      upper.add(mesh(rbox(t * 0.72, U, t * 0.72, 0.06), secondary, 0, -U / 2, 0));
      upper.add(mesh(plate(t * 0.34, U * 0.72, t * 1.02, 0.08, 0.12), primary, side * t * 0.44, -U * 0.46, 0));
      upper.add(mesh(rbox(t * 0.84, U * 0.34, t * 0.22, 0.05), primary, 0, -U * 0.36, t * 0.4));
      upper.add(mesh(rbox(t * 0.9, U * 0.1, t * 0.9, 0.04), M.frame, 0, -U * 0.08, 0));
    } else if (human) {
      // bicep: a tapered column with a deltoid cap and an armoured outer plate
      upper.add(mesh(ycyl(t * 0.44, t * 0.34, U * 0.92, 14), secondary, 0, -U * 0.48, 0));
      const delt = new THREE.Mesh(cachedGeo('mimicDelt', () => new THREE.SphereGeometry(1, 14, 10)), primary);
      delt.scale.set(t * 0.62, t * 0.55, t * 0.62);
      delt.position.set(side * t * 0.08, -U * 0.08, 0);
      delt.castShadow = true;
      upper.add(delt);
      upper.add(mesh(plate(t * 0.22, U * 0.55, t * 0.72, 0.05, 0.3), primary, side * t * 0.36, -U * 0.5, 0));
    } else if (prism) {
      // triangular-section arm with faceted collars
      upper.add(mesh(triY(t * 0.48, t * 0.42, U * 0.95), secondary, 0, -U / 2, 0));
      for (const f of [0.25, 0.7]) upper.add(mesh(triY(t * 0.6, t * 0.6, U * 0.14), primary, 0, -U * f, 0));
      upper.add(mesh(pyramid(t * 0.9, t * 0.55, t * 0.9), primary, 0, t * 0.15, 0));
    } else if (tube) {
      // segmented cylinder: core tube with armoured collars
      upper.add(mesh(ycyl(t * 0.36, t * 0.3, U, 16), secondary, 0, -U / 2, 0));
      for (let i = 0; i < 3; i++) upper.add(mesh(ycyl(t * 0.44, t * 0.44, U * 0.16, 16), i === 1 ? primary : M.frame, 0, -U * (0.22 + i * 0.26), 0));
    } else this.buildStdUpperArm(upper, part.style, side, U, t, primary, secondary);

    const elbow = group(0, -U, 0, 'elbow');
    elbow.rotation.x = -restUpper;
    upper.add(elbow);
    if (!std) jointHub(elbow, 0, 0, 0, t * 0.4, t * 0.92, side);
    // forearm extends forward (+Z)
    if (brk) {
      const glow = (this.root.userData.glow as THREE.Material | undefined) ?? glowMaterial('#56d4ff', 4);
      // forearm: armoured block with a top shell and a charge-coil housing ending in a glowing emitter
      elbow.add(mesh(rbox(t * 0.9, t * 0.9, F, 0.08), secondary, 0, 0, F / 2 - 0.1));
      elbow.add(mesh(plate(t * 1.12, t * 0.6, F * 0.8, 0.12, 0.1), primary, 0, t * 0.36, F * 0.4));
      for (let i = 0; i < 3; i++) elbow.add(mesh(torusZ(t * 0.68, 0.075), i === 1 ? glow : M.frame, 0, 0, F * (0.56 + i * 0.12), i !== 1));
      elbow.add(mesh(zcyl(t * 0.5, t * 0.58, F * 0.12, 18), M.darkMetal, 0, 0, F * 0.94));
      if (!withHand) elbow.add(mesh(zcyl(t * 0.32, t * 0.32, 0.03, 18), glow, 0, 0, F * 1.0 + 0.01, false));
      const guard = mesh(plate(t * 0.9, t * 0.7, 0.16, 0.1, 0.2), primary, 0, 0.05, -t * 0.42);
      guard.rotation.x = Math.PI * 0.55;
      elbow.add(guard);
    } else if (human) {
      // forearm swelling below the elbow, a vambrace, and an articulated hand closed round the grip
      elbow.add(mesh(zcyl(t * 0.3, t * 0.42, F * 0.9, 14), secondary, 0, 0, F * 0.4));
      const vam = mesh(plate(t * 0.85, F * 0.62, t * 0.22, 0.08, 0.25), primary, 0, t * 0.3, F * 0.42);
      vam.rotation.x = Math.PI / 2;
      elbow.add(vam);
      elbow.add(mesh(zcyl(t * 0.36, t * 0.36, F * 0.07, 14), M.frame, 0, 0, F * 0.84));
    } else if (prism) {
      elbow.add(mesh(triZ(t * 0.55, t * 0.45, F), secondary, 0, 0, F / 2 - 0.1));
      elbow.add(mesh(triZ(t * 0.66, t * 0.62, F * 0.16), primary, 0, 0, F * 0.15));
      elbow.add(mesh(triZ(t * 0.66, t * 0.6, F * 0.16), M.frame, 0, 0, F * 0.78));
      const blade = mesh(triY(t * 0.2, 0.02, F * 0.75), primary, 0, t * 0.38, F * 0.45);
      blade.rotation.x = Math.PI / 2;
      elbow.add(blade);
      const guard = mesh(pyramid(t * 0.75, t * 0.5, t * 0.75), primary, 0, 0, -t * 0.35);
      guard.rotation.x = -Math.PI / 2;
      elbow.add(guard);
    } else if (tube) {
      elbow.add(mesh(zcyl(t * 0.4, t * 0.46, F, 18), secondary, 0, 0, F / 2 - 0.1));
      for (let i = 0; i < 3; i++) elbow.add(mesh(zcyl(t * 0.52, t * 0.52, F * 0.14, 18), i === 2 ? primary : M.frame, 0, 0, F * (0.12 + i * 0.3)));
      const fin = mesh(plate(t * 0.12, t * 0.5, F * 0.7, 0.04, 0.3), primary, 0, t * 0.5, F * 0.42);
      elbow.add(fin);
    } else this.buildStdForearm(elbow, part.style, side, F, t, primary, secondary, withHand);
    if (!std) {
      // the same engineered hardware as the plated arms: elbow guard, wrist actuator, weapon cradle and feed line
      const K = mechMats();
      const cw = part.style === 'mimic' ? 0.8 : 0.92;
      if (!brk) {
        const guard = mesh(plate(t * 0.8, t * 0.6, 0.14, 0.1, 0.2), primary, 0, 0.05, -t * 0.42);
        guard.rotation.x = Math.PI * 0.55;
        elbow.add(guard);
      }
      if (!human) actuator(elbow, V(-side * t * (cw * 0.5 + 0.06), t * 0.12, F * 0.12), V(-side * t * (cw * 0.5 + 0.06), t * 0.06, F * 0.8), t * 0.075);
      if (!withHand) {
        for (const s of [-1, 1] as const) elbow.add(mesh(rbox(0.07, t * 0.62, F * 0.3, 0.02), K.frame, s * t * (cw * 0.5 + 0.08), -t * 0.32, F * 0.7));
        cable(elbow, `ffs${part.style}${t}${F}`, [V(0, -t * 0.34, F * 0.18), V(0, -t * 0.64, F * 0.42), V(0, -t * 0.4, F * 0.64)], t * 0.07);
      }
      vent(elbow, -side * t * (cw * 0.5 + 0.02), 0, F * 0.42, F * 0.3, t * 0.4, 4, -side * Math.PI / 2);
    }
    const mount = group(0, -t * 0.2, F * 0.75, 'mount');
    elbow.add(mount);

    // wrist and hand: a socket at the end of the forearm, the hand turning on a ball joint inside it
    let wrist: THREE.Group | null = null;
    let hand: Hand | null = null;
    const wz = part.style === 'tube' ? F * 0.95 : part.style === 'prism' ? F * 0.93 : brk ? F * 1.0 : human ? F * 0.88 : F * 0.92;
    const wy = human ? -t * 0.04 : 0;
    if (withHand) {
      wrist = group(0, wy, wz, 'wrist');
      wrist.rotation.order = 'ZXY';
      elbow.add(wrist);
      hand = new Hand(handStyleFor(part.style), t, side, primary, secondary);
      wrist.add(hand.root);
      const K = mechMats();
      elbow.add(mesh(zcyl(t * 0.25, t * 0.31, F * 0.09, 16), K.gunmetal, 0, wy, wz - F * 0.05));
      elbow.add(mesh(torusZ(t * 0.27, t * 0.035), K.frame, 0, wy, wz - F * 0.01, false));
    }

    // bicep/elbow piston (shoulder -> forearm)
    const piston = new Piston(new THREE.Vector3(-side * t * 0.1, -U * 0.25, -t * 0.4), t * 0.12);
    upper.add(piston.group);
    const pistonB = new THREE.Vector3(-side * t * 0.1, -t * 0.35, F * 0.25);

    this.debrisParts.push(joint);
    return {
      side, joint, upper, elbow, mount, swing: 0, swingDir: 1, trail: null, restUpper, piston, pistonB,
      hand, wrist, chain: { U, rest: restUpper, wy, wz }, jointBase: joint.position.clone(), mode: withHand ? 'empty' : 'built',
      moves: null, move: null, moveT: 0, moveDur: 1, pose: { p: new THREE.Vector3(), q: new THREE.Quaternion(), tw: 0, ln: 0, dip: 0 },
      reloadT: 0, reloadDur: 1, pumpT: 0, trig: 0,
      from: { p: new THREE.Vector3(), q: new THREE.Quaternion(), tw: 0, ln: 0, dip: 0 }, blend: 1,
    };
  }

  /** Upper arm for the plated arm styles: an exposed frame beam under a layered bicep shell and outer plate. */
  private buildStdUpperArm(upper: THREE.Group, style: string, side: 1 | -1, U: number, t: number, primary: THREE.Material, secondary: THREE.Material): void {
    const K = mechMats();
    const heavy = style === 'heavy', light = style === 'light';
    upper.add(mesh(ycyl(t * 0.5, t * 0.46, U * 0.14, 18), K.gunmetal, 0, -U * 0.06, 0));
    upper.add(mesh(rbox(t * 0.48, U * 0.9, t * 0.48, 0.05), K.frame, 0, -U * 0.52, 0));
    const front = mesh(plate(t * (heavy ? 1.0 : light ? 0.7 : 0.86), U * 0.6, t * 0.3, 0.12, 0.16), primary, 0, -U * 0.46, t * 0.28);
    front.rotation.x = Math.PI;
    upper.add(front);
    if (!light) {
      const outer = mesh(plate(t * 0.92, U * 0.66, 0.15, 0.12, 0.2), secondary, side * t * 0.38, -U * 0.48, 0);
      outer.rotation.set(Math.PI, side * Math.PI / 2, 0);
      upper.add(outer);
    }
    if (heavy) {
      const band = mesh(plate(t * 1.1, U * 0.24, t * 0.3, 0.1, 0.1), primary, 0, -U * 0.2, t * 0.34);
      band.rotation.x = Math.PI + 0.1;
      upper.add(band);
    }
    cable(upper, `ua${t}${U}${side}`, [V(-side * t * 0.18, -U * 0.08, -t * 0.3), V(-side * t * 0.26, -U * 0.5, -t * 0.36), V(-side * t * 0.16, -U * 0.92, -t * 0.26)], t * 0.06);
    boltRow(upper, V(-t * 0.3, -U * 0.2, t * 0.45), V(t * 0.3, -U * 0.2, t * 0.45), 3, 0.026);
  }

  /**
   * Forearm for the plated arm styles: an elbow hub with a guard, a casing under two overlapping top
   * plates, an exposed wrist actuator on the inner side, and the weapon cradle: clamp jaws either side of
   * the hardpoint and a feed line running into the weapon.
   */
  private buildStdForearm(elbow: THREE.Group, style: string, side: 1 | -1, F: number, t: number, primary: THREE.Material, secondary: THREE.Material, withHand: boolean): void {
    const K = mechMats();
    const heavy = style === 'heavy', light = style === 'light';
    jointHub(elbow, 0, 0, 0, t * 0.42, t * 0.98, side);
    const guard = mesh(plate(t * 0.84, t * 0.62, 0.16, 0.1, 0.24), primary, 0, 0.05, -t * 0.42);
    guard.rotation.x = Math.PI * 0.55;
    elbow.add(guard);
    const cw = heavy ? 0.96 : light ? 0.66 : 0.8;
    elbow.add(mesh(rbox(t * cw, t * cw * 0.92, F * 0.82, 0.08), secondary, 0, -t * 0.02, F * 0.45));
    // top plates, rear one overlapping the front one
    const p2 = mesh(plate(t * (cw + 0.12), F * 0.44, 0.18, 0.1, 0.12), primary, 0, t * cw * 0.5, F * 0.7);
    p2.rotation.x = -Math.PI / 2 + 0.06;
    elbow.add(p2);
    const p1 = mesh(plate(t * (cw + 0.2), F * 0.5, 0.2, 0.12, 0.16), primary, 0, t * cw * 0.54 + 0.04, F * 0.3);
    p1.rotation.x = -Math.PI / 2 - 0.05;
    elbow.add(p1);
    if (!light) {
      const sp = mesh(plate(F * 0.66, t * cw * 0.84, 0.14, 0.1, 0.1), primary, side * t * cw * 0.55, 0, F * 0.46);
      sp.rotation.y = side * Math.PI / 2;
      elbow.add(sp);
    }
    // wrist actuator along the inner side, wrist collar
    actuator(elbow, V(-side * t * cw * 0.56, t * 0.1, F * 0.1), V(-side * t * cw * 0.56, t * 0.06, F * 0.82), t * 0.08);
    elbow.add(mesh(rbox(t * (cw + 0.1), t * cw, 0.14, 0.04), K.gunmetal, 0, -0.02, F * 0.86));
    // weapon cradle: clamp jaws and a feed line (a hand-held weapon needs neither)
    if (!withHand) {
      for (const s of [-1, 1] as const) elbow.add(mesh(rbox(0.07, t * 0.62, F * 0.3, 0.02), K.frame, s * t * (cw * 0.5 + 0.06), -t * 0.32, F * 0.7));
      cable(elbow, `ff${t}${F}`, [V(0, -t * 0.34, F * 0.18), V(0, -t * 0.62, F * 0.42), V(0, -t * 0.4, F * 0.64)], t * 0.07);
    }
    if (heavy && !withHand) {
      // knuckle guard over the wrist
      const kg = mesh(plate(t * 1.2, t * 0.7, 0.24, 0.12, 0.2), secondary, 0, t * 0.08, F * 0.98);
      kg.rotation.x = 0.2;
      elbow.add(kg);
    }
    boltRow(elbow, V(-t * cw * 0.4, t * cw * 0.6, F * 0.08), V(t * cw * 0.4, t * cw * 0.6, F * 0.08), 3, 0.026, 'y');
  }

  private buildShoulder(side: 1 | -1, part: PartDef, TD: { W: number; H: number; D: number }, primary: THREE.Material, secondary: THREE.Material): void {
    const M = mats();
    const x = side * (TD.W / 2 + 0.25);
    const y = 0.5 + TD.H * 0.98;
    const g = group(x, y, 0, `shoulder${side}`);
    g.userData.slot = side === 1 ? 'shoulderL' : 'shoulderR';
    this.torso.add(g);
    const K = mechMats();
    if (part.style === 'heavy' || part.style === 'plate') {
      // layered pauldron: a broad top plate rolled down over the arm, stepped lames on the outside
      const hv = part.style === 'heavy';
      const top = mesh(plate(hv ? 1.3 : 1.12, hv ? 1.7 : 1.48, hv ? 0.4 : 0.34, 0.26, 0.12), primary, side * 0.26, hv ? -0.06 : -0.1, 0);
      top.rotation.set(-Math.PI / 2, 0, side * -0.38, 'ZYX');
      g.add(top);
      const n = hv ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const lame = mesh(plate((hv ? 1.56 : 1.36) - i * 0.12, 0.44, 0.16, 0.1, 0.08), i % 2 ? primary : secondary, side * (0.7 + i * 0.07 + (hv ? 0.08 : 0)), -0.4 - i * 0.27, 0);
        lame.rotation.set(0, side * Math.PI / 2, side * (0.22 + i * 0.05), 'ZYX');
        g.add(lame);
      }
      // front and rear faces close the shell round the shoulder joint
      for (const fz of [1, -1] as const) {
        const face = mesh(plate(hv ? 1.12 : 0.98, hv ? 0.74 : 0.62, 0.16, 0.12, 0.18), fz > 0 ? primary : secondary, side * 0.38, -0.34, fz * (hv ? 0.8 : 0.68));
        face.rotation.set(0, fz > 0 ? 0 : Math.PI, side * -0.12 * fz, 'ZYX');
        face.rotation.z = side * -0.14;
        face.rotation.x = Math.PI;
        g.add(face);
      }
      // front edge trim, the bracket into the torso, bolts
      g.add(mesh(rbox(0.8, 0.07, 0.07, 0.02), K.steel, side * 0.3, -0.02, (hv ? 0.86 : 0.75)).rotateZ(side * -0.38));
      g.add(mesh(rbox(0.55, 0.42, 0.85, 0.06), K.frame, -side * 0.12, -0.16, 0));
      boltRow(g, V(side * 0.12, 0.12 + (hv ? 0.04 : 0), -0.55), V(side * 0.12, 0.12 + (hv ? 0.04 : 0), 0.55), 4, 0.03, 'y');
      if (hv) {
        // raised ridge on the outer edge and a hazard band on the front
        const ridge = mesh(plate(1.5, 0.36, 0.14, 0.08, 0.3), secondary, side * 0.5, 0.12, 0);
        ridge.rotation.set(0, side * Math.PI / 2, side * -0.1, 'ZYX');
        g.add(ridge);
        g.add(mesh(rbox(0.9, 0.08, 0.12), K.hazard, side * 0.4, -0.12, 0.9));
      }
    } else if (part.style === 'rail') {
      // light rail mount: an open strut frame and a small angled guard, little armour
      g.add(mesh(rbox(0.3, 0.5, 0.9, 0.05), K.frame, 0, 0.1, 0));
      g.add(mesh(rbox(0.5, 0.26, 0.6, 0.05), K.gunmetal, -side * 0.3, -0.15, 0));
      for (const z of [-0.3, 0.3]) actuator(g, V(-side * 0.25, -0.28, z), V(side * 0.15, 0.3, z), 0.05);
      const gd = mesh(plate(0.9, 0.8, 0.14, 0.1, 0.2), primary, side * 0.38, -0.16, 0);
      gd.rotation.set(0, side * Math.PI / 2, side * 0.45, 'ZYX');
      g.add(gd);
    } else if (part.style === 'breaker') {
      // tiered harbour-wall pauldron: broad curved cap over stepped lames, a rear fin and a running light
      const cap = mesh(plate(1.15, 0.48, 1.45, 0.18, 0.2), primary, side * 0.28, -0.1, 0);
      cap.rotation.z = side * -0.28;
      g.add(cap);
      for (let i = 0; i < 2; i++) {
        const lame = mesh(plate(0.92 - i * 0.14, 0.18, 1.3 - i * 0.14, 0.05, 0.15), i === 0 ? secondary : primary, side * (0.58 + i * 0.08), -0.42 - i * 0.17, 0);
        lame.rotation.z = side * -(0.62 + i * 0.15);
        g.add(lame);
      }
      g.add(mesh(plate(0.12, 0.4, 0.7, 0.04, 0.4), secondary, side * 0.2, 0.3, -0.6));
      g.add(mesh(rbox(0.05, 0.05, 1.05), glowMaterial('#56d4ff', 3), side * 0.76, -0.3, 0, false));
      g.add(mesh(rbox(0.6, 0.4, 0.9), M.darkMetal, 0, 0.3, 0));
    } else if (part.style === 'mimic') {
      // layered knightly pauldron: three overlapping curved lames over a round shoulder cap
      const cap = new THREE.Mesh(cachedGeo('mimicPaul', () => new THREE.SphereGeometry(0.62, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2)), primary);
      cap.scale.set(1, 0.7, 1.1);
      cap.position.set(side * 0.22, -0.18, 0);
      cap.rotation.z = side * -0.35;
      cap.castShadow = true;
      g.add(cap);
      for (let i = 0; i < 3; i++) {
        const lame = mesh(plate(0.95 - i * 0.12, 0.22, 1.25 - i * 0.12, 0.06, 0.1), i === 1 ? secondary : primary, side * (0.42 + i * 0.1), -0.32 - i * 0.18, 0);
        lame.rotation.z = side * -(0.55 + i * 0.12);
        g.add(lame);
      }
      g.add(mesh(ycyl(0.26, 0.32, 0.45, 12), M.darkMetal, 0, 0.25, 0));
    } else if (part.style === 'dome') {
      const dome = new THREE.Mesh(cachedGeo('shDome', () => new THREE.SphereGeometry(0.75, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2)), primary);
      dome.scale.set(1, 0.75, 1.1);
      dome.position.set(side * 0.2, -0.25, 0);
      dome.rotation.z = side * -0.25;
      dome.castShadow = true;
      g.add(dome);
      const ring = mesh(torusZ(0.76, 0.06), M.frame, side * 0.2, -0.25, 0);
      ring.rotation.set(Math.PI / 2, 0, side * -0.25);
      ring.scale.set(1, 1.1, 1);
      g.add(ring);
      g.add(mesh(ycyl(0.3, 0.38, 0.5, 14), secondary, 0, 0.28, 0));
    } else if (part.style === 'rail') {
      g.add(mesh(rbox(0.3, 0.5, 0.9), M.frame, 0, 0.1, 0));
      // bracket bolting the rail to the torso's shoulder line
      g.add(mesh(rbox(0.5, 0.3, 0.7), M.darkMetal, -side * 0.3, -0.15, 0));
      g.add(mesh(plate(0.8, 0.35, 1.1, 0.08), primary, side * 0.25, -0.2, 0));
    } else {
      const pad = mesh(plate(1.1, 0.6, 1.4, 0.18, 0.15), primary, side * 0.3, -0.2, 0);
      pad.rotation.z = side * -0.3;
      g.add(pad);
      g.add(mesh(rbox(0.45, 0.35, 0.7), secondary, 0, 0.25, 0));
    }
    // marker light and the hardpoint pylon a shoulder weapon locks onto
    g.add(mesh(sphere(0.045, 8), glowMaterial('#ffb340', 1.6), side * 0.62, -0.12, 0.72, false));
    g.add(mesh(rbox(0.5, 0.34, 0.6, 0.05), K.frame, side * 0.15, 0.3, 0.1));
    g.add(mesh(ycyl(0.28, 0.3, 0.1, 18), K.gunmetal, side * 0.15, 0.5, 0.1));
    if (this.torsoStyle === 'hex' || this.torsoStyle === 'wedge' || this.torsoStyle === 'orb' || this.torsoStyle === 'prism' || this.torsoStyle === 'mimic' || this.torsoStyle === 'breaker') g.add(mesh(rbox(0.55, 0.32, 0.7), M.darkMetal, -side * 0.32, -0.12, 0));
    const mount = group(side * 0.15, 0.55, 0.1, 'shoulderMount');
    mount.rotation.order = 'YXZ';
    g.add(mount);
    this.shoulderMounts[side === 1 ? 'L' : 'R'] = mount;
    this.debrisParts.push(g);
  }

  /* ───────────── runtime API ───────────── */

  getMuzzleWorld(slot: WeaponSlot, out: THREE.Vector3): THREE.Vector3 {
    const w = this.weapons[slot];
    if (!w) return this.head.getWorldPosition(out);
    return w.muzzle.getWorldPosition(out);
  }

  addRecoil(slot: WeaponSlot, amount: number): void {
    this.recoil[slot] = Math.min(1.5, this.recoil[slot] + amount);
    this.spin[slot] = 1;
    const arm = this.armOf(slot);
    if (arm?.mode === 'gun') {
      arm.trig = 1;
      // a pump gun is racked after every shot
      if (this.weapons[slot]?.pump && arm.pumpT === 0) arm.pumpT = 1e-4;
    }
  }

  private armOf(slot: WeaponSlot): ArmRig | null {
    return slot === 'armL' ? this.arms.L : slot === 'armR' ? this.arms.R : null;
  }

  /** The move set of a hand-held blade in this slot; null for guns and for blades built into the forearm. */
  moveSet(slot: WeaponSlot): MoveSet | null {
    const arm = this.armOf(slot);
    return arm?.mode === 'blade' ? arm.moves : null;
  }

  /**
   * Starts melee move `idx` (wrapping) of the hand-held blade in `slot`, `scale` times its nominal length. A move
   * started during another eases in from the pose it interrupts. Returns the move, or null if the slot has none.
   */
  triggerMove(slot: WeaponSlot, idx: number, scale: number): Move | null {
    const arm = this.armOf(slot);
    if (!arm || arm.mode !== 'blade' || !arm.moves) return null;
    const list = arm.moves.moves;
    const m = list[((idx % list.length) + list.length) % list.length];
    copyPose(arm.from, arm.pose);
    arm.blend = 0;
    arm.move = m;
    arm.moveT = 0;
    arm.moveDur = m.dur * scale;
    return m;
  }

  /** Reload animation for a hand-held gun: lower it, swap the magazine (or feed shells), rack it, raise it. */
  startReload(slot: WeaponSlot, duration: number): void {
    const arm = this.armOf(slot);
    if (!arm || arm.mode !== 'gun') return;
    arm.reloadT = 1e-4;
    arm.reloadDur = Math.max(0.4, duration);
  }

  /**
   * A blow pushing the frame along local (x, z) (unit vector, from the hit point through the frame) with strength 0..1:
   * the torso rocks away from it and springs back.
   */
  hitReact(x: number, z: number, strength: number): void {
    if (strength <= 0.001) return;
    const k = 2.4 * strength;
    this.flinchPV += z * k;
    this.flinchRV -= x * k;
    // a hit straight from the side or behind still jolts the frame a little in pitch
    this.flinchPV -= Math.abs(x) * k * 0.25;
  }

  /** Landing impact 0..1: the legs take the weight and the pelvis dips, then recovers. */
  land(strength: number): void {
    this.landYV -= (1 + strength * 3) * (this.legLength / 4.3);
    this.flinchPV += strength * 0.8;
  }

  /** Boosters lighting: a short flare of the jets. */
  ignite(): void {
    this.igniteT = 1;
  }

  triggerSwing(slot: WeaponSlot): void {
    const arm = slot === 'armL' ? this.arms.L : slot === 'armR' ? this.arms.R : null;
    if (!arm) return;
    // a swing started during the follow-through chains into the opposite-direction slash
    arm.swingDir = arm.swing > 0.5 || arm.swing === 0 ? (arm.swingDir === 1 ? -1 : 1) : arm.swingDir;
    arm.swing = 0.0001;
  }

  /**
   * Melee pose offsets at swing progress t (0..1, hit lands at SWING_HIT).
   * Slash: wind up high and wide, whip across the body, follow through. Thrust: pull back, then lunge-stab.
   */
  private swingPose(arm: ArmRig, t: number, thrust: boolean): { px: number; py: number; elbow: number; twist: number; lean: number; reach: number } {
    const ease = (x: number) => x * x * (3 - 2 * x);
    const s = arm.side, d = arm.swingDir;
    // key poses: [windup, strike end]
    let wind, hit;
    if (thrust) {
      wind = { px: 0.35, py: s * 0.25, elbow: -0.9, twist: s * 0.35, lean: -0.05, reach: -0.25 };
      hit = { px: -0.25, py: -s * 0.12, elbow: 0.32, twist: -s * 0.3, lean: 0.14, reach: 0.55 };
    } else if (d === 1) {
      wind = { px: -1.55, py: s * 0.95, elbow: -0.55, twist: s * 0.42, lean: -0.06, reach: 0 };
      hit = { px: 0.15, py: -s * 0.75, elbow: 0.15, twist: -s * 0.38, lean: 0.12, reach: 0.25 };
    } else {
      wind = { px: -0.55, py: -s * 0.7, elbow: -0.75, twist: -s * 0.35, lean: 0.02, reach: 0 };
      hit = { px: -1.1, py: s * 0.85, elbow: 0.1, twist: s * 0.4, lean: 0.1, reach: 0.2 };
    }
    const lerp = (a: typeof wind, b: typeof wind, k: number) => ({
      px: a.px + (b.px - a.px) * k, py: a.py + (b.py - a.py) * k, elbow: a.elbow + (b.elbow - a.elbow) * k,
      twist: a.twist + (b.twist - a.twist) * k, lean: a.lean + (b.lean - a.lean) * k, reach: a.reach + (b.reach - a.reach) * k,
    });
    const zero = { px: 0, py: 0, elbow: 0, twist: 0, lean: 0, reach: 0 };
    const W1 = 0.3, H1 = SWING_HIT + 0.08;
    if (t < W1) return lerp(zero, wind, 1 - (1 - t / W1) ** 2); // fast anticipation, settles at the top
    if (t < H1) { const k = (t - W1) / (H1 - W1); return lerp(wind, hit, k * k * (3 - 2 * k) * 0.3 + k * k * 0.7); } // whip
    return lerp(hit, zero, ease((t - H1) / (1 - H1))); // follow-through and recover
  }

  /** Advance procedural animation: gait IK, torso twist, aiming, recoil and thrusters. */
  update(dt: number, a: MechAnimInput): void {
    // a scaled frame takes proportionally longer strides
    if (this.scale !== 1) a = { ...a, localVel: this._lv.copy(a.localVel).divideScalar(this.scale), aimDistance: a.aimDistance / this.scale };
    this.time += dt;
    const speed = Math.hypot(a.localVel.x, a.localVel.z);
    const legLen = this.legLength;

    // gait (turning on the spot steps the feet round instead of sliding them)
    const turnStep = a.grounded ? Math.min(1, Math.abs(a.yawRate ?? 0) / 1.1) * Math.max(0, 1 - speed / 2.5) : 0;
    const targetWalk = a.grounded ? Math.max(Math.min(1, speed / 1.2), turnStep * 0.75) : 0;
    this.walkBlend += (targetWalk - this.walkBlend) * Math.min(1, dt * 8);
    this.airBlend += ((a.grounded ? 0 : 1) - this.airBlend) * Math.min(1, dt * 6);
    if (speed > 0.3) {
      const tx = a.localVel.x / speed, tz = a.localVel.z / speed;
      this.moveDir.x += (tx - this.moveDir.x) * Math.min(1, dt * 10);
      this.moveDir.y += (tz - this.moveDir.y) * Math.min(1, dt * 10);
      this.moveDir.normalize();
    }
    const strideLen = legLen * (0.42 + 0.3 * Math.min(1, speed / 12));
    if (a.grounded) this.gaitPhase += (speed * dt) / (2 * strideLen) + turnStep * dt * 0.85;
    const strideAmp = Math.max(Math.min(1, speed / 1.2), 0.2);

    // footfalls: the frame drops sharply as each foot plants and rises slowly through the stride (weight, not a sine bob)
    const ph = (this.gaitPhase * 2) % 1;
    const impact = Math.exp(-ph * 9) * 0.6 + Math.cos(ph * Math.PI * 2) * 0.4;
    const bob = -impact * 0.1 * this.walkBlend * (legLen / 4.3);
    // idle: slow hydraulic settling, so a standing mech is never frozen
    const idle = 1 - this.walkBlend;
    const breathe = Math.sin(this.time * 1.4) * 0.025 * idle * (1 - this.airBlend);
    // springs: landing compression and hit flinch (stiff enough to read as mass, damped so they settle in ~0.4 s)
    if (dt > 0) {
      const sdt = Math.min(dt, 1 / 30);
      this.landYV += (-110 * this.landY - 2 * 0.55 * 10.5 * this.landYV) * sdt;
      this.landY = THREE.MathUtils.clamp(this.landY + this.landYV * sdt, -0.45 * (legLen / 4.3), 0.1);
      this.flinchPV += (-200 * this.flinchP - 2 * 0.42 * 14 * this.flinchPV) * sdt;
      this.flinchP = THREE.MathUtils.clamp(this.flinchP + this.flinchPV * sdt, -0.22, 0.22);
      this.flinchRV += (-200 * this.flinchR - 2 * 0.42 * 14 * this.flinchRV) * sdt;
      this.flinchR = THREE.MathUtils.clamp(this.flinchR + this.flinchRV * sdt, -0.18, 0.18);
      this.igniteT = Math.max(0, this.igniteT - dt * 4);
      this.staggerBlend += ((a.stagger ?? 0) > 0 ? 1 - this.staggerBlend : -this.staggerBlend) * Math.min(1, dt * 10);
    }
    const pelvisY = this.pelvisBaseY - 0.08 * this.walkBlend + bob + breathe - this.airBlend * 0.15 + this.landY - this.staggerBlend * 0.12 * (legLen / 4.3);
    this.pelvis.position.y = pelvisY;
    const fwd = a.localVel.z / 12, lat = a.localVel.x / 12;
    // acceleration drives a damped spring: lean into a start, pitch back and rock when stopping
    if (dt > 0) {
      const accF = THREE.MathUtils.clamp((fwd - this.lastFwd) / dt, -6, 6), accL = THREE.MathUtils.clamp((lat - this.lastLat) / dt, -6, 6);
      this.surgeVel += (accF * 0.02 - this.surge * 60 - this.surgeVel * 9) * dt;
      this.surge = THREE.MathUtils.clamp(this.surge + this.surgeVel * dt, -0.09, 0.09);
      this.swayVel += (-accL * 0.015 - this.sway * 60 - this.swayVel * 9) * dt;
      this.sway = THREE.MathUtils.clamp(this.sway + this.swayVel * dt, -0.06, 0.06);
    }
    this.lastFwd = fwd; this.lastLat = lat;
    this.pelvis.rotation.x += (THREE.MathUtils.clamp(fwd * 0.08, -0.08, 0.1) + this.surge - this.pelvis.rotation.x) * Math.min(1, dt * 8);
    // weight shifts over the planted foot each step
    this.pelvis.rotation.z += (THREE.MathUtils.clamp(-lat * 0.06, -0.06, 0.06) + this.sway + Math.sin(this.gaitPhase * Math.PI * 2) * 0.035 * this.walkBlend - this.pelvis.rotation.z) * Math.min(1, dt * 6);

    const liftH = legLen * 0.14;
    for (const leg of this.legs) {
      const q = (((this.gaitPhase + leg.offset) % 1) + 1) % 1;
      let s: number, lift: number;
      if (q < 0.5) {
        s = (0.5 - q / 0.5) * strideLen;
        lift = 0;
      } else {
        const t = (q - 0.5) / 0.5;
        s = (-0.5 + t * t * (3 - 2 * t)) * strideLen;
        lift = Math.sin(Math.PI * t) * liftH;
      }
      if (leg.lastQ > 0.5 && q < 0.5 && this.walkBlend > 0.35 && a.grounded) this.onFootstep?.(leg.side);
      leg.lastQ = q;
      let fx = this.moveDir.x * s * this.walkBlend * strideAmp;
      let fz = this.moveDir.y * s * this.walkBlend * strideAmp;
      lift *= this.walkBlend;
      // airborne tuck
      fz = fz * (1 - this.airBlend) + legLen * 0.12 * this.airBlend;
      fx *= 1 - this.airBlend;
      lift = lift * (1 - this.airBlend) + legLen * 0.22 * this.airBlend;
      const hipWorldY = pelvisY + leg.hip.position.y;
      const fy = -(hipWorldY - this.footH) + lift;
      this.solveLeg(leg, fx * 0.5, fy, fz, lift);
    }
    if (this.contact) {
      if (this.footList.length !== this.legs.length) this.footList = this.legs.map((l) => l.foot);
      this.contact.update(this.root, this.footList, this.airBlend);
    }

    // melee body motion: the whole frame turns and leans into the swing
    let swingTwist = 0, swingLean = 0, swingDip = 0;
    const poses: Partial<Record<'L' | 'R', ReturnType<MechModel['swingPose']>>> = {};
    for (const key of ['L', 'R'] as const) {
      const arm = this.arms[key];
      if (arm.mode === 'blade' && arm.moves) {
        // hand-held blade: the grip follows the move's key poses, or holds the guard
        if (arm.move) {
          arm.moveT += dt / arm.moveDur;
          if (arm.moveT >= 1) { arm.move = null; arm.moveT = 0; }
        }
        evalMove(arm.moves, arm.move, arm.moveT, arm.side, this.reachScale(arm), arm.pose);
        if (arm.blend < 1) {
          arm.blend = Math.min(1, arm.blend + dt / BLEND_IN);
          blendPose(arm.pose, arm.from, arm.blend * arm.blend * (3 - 2 * arm.blend));
        }
        swingTwist -= arm.side * arm.pose.tw;
        swingLean += arm.pose.ln;
        swingDip = Math.max(swingDip, arm.pose.dip);
        continue;
      }
      if (arm.swing <= 0) continue;
      arm.swing += dt / SWING_TIME;
      if (arm.swing >= 1) { arm.swing = 0; continue; }
      const pose = this.swingPose(arm, arm.swing, this.weaponDefs[key === 'L' ? 'armL' : 'armR']?.id === 'ml_lance');
      poses[key] = pose;
      swingTwist += pose.twist;
      swingLean += pose.lean;
    }
    if (swingDip > 0) this.pelvis.position.y -= swingDip * (legLen / 4.3);

    // torso twist with slight lag/sway
    // recoil carries into the torso: heavy shots rock the frame back a little
    const kick = (this.recoil.armL + this.recoil.armR) * 0.012 + (this.recoil.shoulderL + this.recoil.shoulderR) * 0.02;
    this.torso.rotation.y = a.twist + swingTwist + Math.sin(this.time * 0.9) * 0.01 * idle;
    this.torso.rotation.z = -this.pelvis.rotation.z * 0.6 + this.flinchR;
    this.torso.rotation.x = swingLean - kick + this.flinchP + this.staggerBlend * 0.1 + Math.sin(this.time * 1.4 + 0.8) * 0.008 * idle;

    // aiming; the sensor head makes small scanning moves while the mech stands
    const pitch = THREE.MathUtils.clamp(a.aimPitch, -0.6, 0.75);
    this.head.rotation.x = -pitch * 0.45 + this.flinchP * 0.6;
    this.head.rotation.y = (Math.sin(this.time * 0.45) * 0.6 + Math.sin(this.time * 1.13) * 0.4) * 0.1 * idle;
    if (this.radar) this.radar.rotation.y += dt * 2.2;
    for (const key of ['L', 'R'] as const) {
      const arm = this.arms[key];
      const slot: WeaponSlot = key === 'L' ? 'armL' : 'armR';
      const wm = this.weapons[slot];
      const r = this.recoil[slot];
      switch (arm.mode) {
        case 'blade': this.poseBlade(arm, pitch); break;
        case 'offhand': this.poseOffhand(arm, pitch); break;
        case 'empty': this.poseEmpty(arm, pitch); break;
        case 'gun': this.poseGun(arm, slot, pitch, a.aimDistance, dt); break;
        default: {
          // forearm-built weapon: the forearm aims it
          const conv = Math.atan2(-arm.joint.position.x, Math.max(12, a.aimDistance));
          let px = -pitch, py = conv;
          const pose = poses[key];
          if (pose) { px += pose.px; py += pose.py; }
          arm.joint.rotation.x = px - r * 0.12;
          arm.joint.rotation.y = py;
          arm.elbow.rotation.x = -arm.restUpper + (pose ? pose.elbow : 0);
          arm.joint.position.z = 0.05 + (pose ? pose.reach : 0);
          if (wm) wm.barrel.position.z = -r * 0.35;
        }
      }
      if (arm.trail && wm?.blade) {
        const active = arm.mode === 'blade'
          ? !!arm.move && arm.moveT > arm.move.trail[0] && arm.moveT < arm.move.trail[1]
          : !!poses[key] && arm.swing > 0.22 && arm.swing < SWING_HIT + 0.22;
        arm.trail.update(dt, active, wm.blade, wm.muzzle, this.root);
      }
      if (arm.hand) {
        arm.trig = Math.max(0, arm.trig - dt * 6);
        arm.hand.trigger = arm.trig;
        arm.hand.update(dt);
      }
      // elbow piston
      const e = arm.elbow;
      const b = this.tmpV.copy(arm.pistonB).applyEuler(e.rotation).add(e.position);
      arm.piston.update(b);
    }
    for (const key of ['L', 'R'] as const) {
      const mount = this.shoulderMounts[key];
      if (!mount) continue;
      const slot: WeaponSlot = key === 'L' ? 'shoulderL' : 'shoulderR';
      const r = this.recoil[slot];
      const wd = this.weaponDefs[slot];
      const lob = wd?.category === 'artillery' ? 0.35 : 0;
      mount.rotation.x = -pitch - lob - r * 0.08;
      mount.rotation.y = Math.atan2(-(mount.parent?.position.x ?? 0), Math.max(12, a.aimDistance));
      const wm = this.weapons[slot];
      if (wm) wm.barrel.position.z = -r * 0.4;
    }
    for (const slot of WEAPON_SLOTS) {
      this.recoil[slot] = Math.max(0, this.recoil[slot] - dt * 6);
      const wm = this.weapons[slot];
      if (wm?.spinner) {
        wm.spinner.rotation.z += this.spin[slot] * dt * 40;
        this.spin[slot] = Math.max(0, this.spin[slot] - dt * 2);
      }
    }

    // thrusters
    const flick = 0.85 + Math.sin(this.time * 60) * 0.1 + Math.random() * 0.1;
    for (const f of this.flames) {
      const flare = 1 + this.igniteT * 0.7;
      f.visible = a.boost > 0.02 || this.igniteT > 0.05;
      f.scale.set((0.9 + a.boost * 0.35) * flare, (0.4 + Math.max(a.boost, this.igniteT) * 1.45) * flick * flare, (0.9 + a.boost * 0.35) * flare);
      // jets swing back and down when thrusting forward, like a jump-jet vectoring its exhaust
      f.rotation.x = 0.85 * Math.min(1, a.boost);
    }
    this.plumeMat.uniforms.uTime.value = this.time;
    this.plumeMat.uniforms.uBoost.value += (a.boost - this.plumeMat.uniforms.uBoost.value) * Math.min(1, dt * 12);
    this.nozzleGlow.emissiveIntensity = 0.5 + a.boost * 6 + this.igniteT * 5;
    // engine spool: thrust (and a little walking load) drives it, with spin-up and run-down inertia
    const want = Math.max(a.boost, Math.min(1, Math.hypot(a.localVel.x, a.localVel.z) / 10) * 0.25);
    this.spool += (want - this.spool) * Math.min(1, dt * (want > this.spool ? 1.8 : 0.6));
    for (const r of this.rotors) {
      // a step larger than ~0.4 blade pitches per frame reads as the blades turning backwards (wagon-wheel
      // aliasing): cap it, and let the blur disc carry the extra speed
      r.obj.rotation[r.axis] += r.dir * Math.min((r.idle + this.spool * r.boost) * dt, r.maxStep);
    }
    if (this.blurMat) {
      this.blurMat.opacity = Math.max(0, this.spool - 0.25) * 0.55;
      this.blurMat.visible = this.blurMat.opacity > 0.01;
    }
    if (this.coreGlow) this.coreGlow.emissiveIntensity = this.coreBase * (0.8 + 0.2 * Math.sin(this.time * 2.6)) + this.spool * 3;
  }

  private tmpV = new THREE.Vector3();
  private _ik: ArmAngles = { yaw: 0, pitch: 0, elbow: 0 };
  private _gp = new THREE.Vector3();
  private _gq = new THREE.Quaternion();
  private _qp = new THREE.Quaternion();
  private _wt = new THREE.Vector3();
  private _org = new THREE.Vector3();

  /** Move keys are authored for a standard arm (reach 2.73 m); two-handed keys use both arms' mean reach. */
  private reachScale(arm: ArmRig): number {
    const one = (r: ArmRig) => (r.chain.U + Math.hypot(r.chain.wy, r.chain.wz)) / 2.73;
    return arm.moves?.twoHanded && this.twoHand ? (one(this.arms.L) + one(this.arms.R)) / 2 : one(arm);
  }

  /**
   * IK: puts the arm's grip at p with orientation q (torso space; p relative to the shoulder joint, or to the chest
   * centre for two-handed keys).
   */
  private reachGrip(arm: ArmRig, p: THREE.Vector3, q: THREE.Quaternion, chest: boolean): void {
    const hand = arm.hand!;
    // wrist target: the grip target minus the grip's offset inside the hand, turned with the hand
    this._wt.copy(hand.grip.position).applyQuaternion(q).negate().add(p);
    if (chest) this._wt.add(this._org.set(0, arm.jointBase.y, arm.jointBase.z)).sub(arm.joint.position);
    else this._wt.add(arm.jointBase).sub(arm.joint.position);
    solveArm(arm.chain, this._wt, this._ik);
    arm.joint.rotation.set(this._ik.pitch, this._ik.yaw, 0);
    arm.elbow.rotation.x = this._ik.elbow;
    wristFor(arm.chain, this._ik, q, arm.wrist!.quaternion);
  }

  /** The grip pose tilted with the aim: the guard and the cuts follow the pilot's aim up and down a little. */
  private tilted(arm: ArmRig, pitch: number): void {
    this._qp.setFromAxisAngle(_XA, -pitch * 0.45);
    this._gp.copy(arm.pose.p).applyQuaternion(this._qp);
    this._gq.copy(this._qp).multiply(arm.pose.q);
  }

  private poseBlade(arm: ArmRig, pitch: number): void {
    arm.joint.position.copy(arm.jointBase);
    this.tilted(arm, pitch);
    this.reachGrip(arm, this._gp, this._gq, !!arm.moves?.twoHanded);
  }

  /** Two-handed weapon: the free arm grips the hilt just below the weapon hand's fist. */
  private poseOffhand(arm: ArmRig, pitch: number): void {
    const main = this.arms[this.twoHand!.main];
    arm.joint.position.copy(arm.jointBase);
    this.tilted(main, pitch);
    this._wt.set(0, -(main.hand!.height + 0.05), 0).applyQuaternion(this._gq);
    this._gp.add(this._wt);
    this.reachGrip(arm, this._gp, this._gq, true);
  }

  /** Nothing in the hand: the arm hangs relaxed and swings a little with the stride. */
  private poseEmpty(arm: ArmRig, pitch: number): void {
    const sw = Math.sin(this.gaitPhase * Math.PI * 2 + (arm.side > 0 ? 0 : Math.PI)) * 0.2 * this.walkBlend;
    arm.joint.position.copy(arm.jointBase);
    arm.joint.rotation.set(0.62 - pitch * 0.12 + sw, arm.side * 0.07, 0);
    arm.elbow.rotation.x = -arm.restUpper + 0.38 - sw * 0.6;
    arm.wrist!.rotation.set(0.28, 0, arm.side * 0.12);
  }

  /** Held gun: the forearm aims, the wrist bends to the grip's rake; recoil, trigger, pump and reload ride on top. */
  private poseGun(arm: ArmRig, slot: WeaponSlot, pitch: number, aimDistance: number, dt: number): void {
    const r = this.recoil[slot];
    const wm = this.weapons[slot]!;
    let tilt = 0, bolt = 0, pumpZ = 0;
    if (arm.reloadT > 0) {
      arm.reloadT += dt / arm.reloadDur;
      if (arm.reloadT >= 1) arm.reloadT = 0;
    }
    const u = arm.reloadT;
    if (u > 0) {
      // lower the gun and roll it out to show the magazine well, swap the magazine, rack it, bring it back up
      tilt = THREE.MathUtils.smoothstep(u, 0, 0.14) * (1 - THREE.MathUtils.smoothstep(u, 0.8, 1));
      if (u > 0.7 && u < 0.84) bolt = -0.16 * Math.sin(((u - 0.7) / 0.14) * Math.PI);
      if (wm.pump && u > 0.22 && u < 0.78) pumpZ = -0.2 * Math.abs(Math.sin(((u - 0.22) / 0.56) * Math.PI * 3));
    }
    const mag = wm.mag;
    if (mag) {
      const base = (mag.userData.base ??= { y: mag.position.y, rx: mag.rotation.x }) as { y: number; rx: number };
      let dy = 0, drx = 0, vis = true;
      if (u > 0.14 && u < 0.32) { const k = (u - 0.14) / 0.18; dy = -0.75 * k * k; drx = -0.6 * k; }
      else if (u >= 0.32 && u < 0.46) vis = false;
      else if (u >= 0.46 && u < 0.66) { const k = (u - 0.46) / 0.2; dy = -0.6 * (1 - k) ** 3; }
      mag.position.y = base.y + dy;
      mag.rotation.x = base.rx + drx;
      mag.visible = vis;
    }
    if (wm.pump) {
      if (arm.pumpT > 0) {
        arm.pumpT += dt / 0.45;
        if (arm.pumpT >= 1) arm.pumpT = 0;
        else if (arm.pumpT > 0.25) pumpZ = -0.24 * Math.sin(((arm.pumpT - 0.25) / 0.75) * Math.PI);
      }
      wm.pump.position.z = pumpZ;
    }
    const conv = Math.atan2(-arm.joint.position.x, Math.max(12, aimDistance));
    arm.joint.position.copy(arm.jointBase);
    arm.joint.rotation.set(-pitch - r * 0.12 + tilt * 0.34, conv - arm.side * tilt * 0.12, 0);
    arm.elbow.rotation.x = -arm.restUpper - tilt * 0.3;
    // the wrist takes the kick: the muzzle climbs and settles
    arm.wrist!.rotation.set(GUN_RAKE - r * 0.32 + tilt * 0.3, 0, -arm.side * tilt * 0.75);
    wm.barrel.position.z = -Math.min(1, r) * 0.07 + bolt;
  }

  /** Two-bone analytic IK in the leg's sagittal plane, plus hip roll for lateral offset. */
  private solveLeg(leg: LegRig, x: number, y: number, z: number, lift: number): void {
    const { L1, L2 } = leg;
    leg.hip.rotation.z = Math.atan2(x, -y);
    const yEff = -Math.hypot(x, y);
    let d = Math.hypot(z, yEff);
    d = THREE.MathUtils.clamp(d, Math.abs(L1 - L2) + 0.05, L1 + L2 - 0.02);
    const aDir = Math.atan2(z, -yEff);
    const alpha = Math.acos(THREE.MathUtils.clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1));
    const beta = Math.acos(THREE.MathUtils.clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1));
    let thighFwd: number, kneeRot: number;
    if (leg.reverse) {
      thighFwd = aDir - alpha;
      kneeRot = -(Math.PI - beta);
    } else {
      thighFwd = aDir + alpha;
      kneeRot = Math.PI - beta;
    }
    leg.thigh.rotation.x = -thighFwd;
    leg.knee.rotation.x = kneeRot;
    leg.ankle.rotation.x = -(leg.thigh.rotation.x + leg.knee.rotation.x) - this.pelvis.rotation.x + lift * 0.25;
    leg.ankle.rotation.z = -leg.hip.rotation.z - this.pelvis.rotation.z;
    const k = leg.knee;
    const b = this.tmpV.copy(leg.pistonB).applyEuler(k.rotation).add(k.position);
    leg.piston.update(b);
  }

  dispose(): void {
    for (const k of ['L', 'R'] as const) {
      this.arms[k].trail?.dispose();
      this.arms[k].hand?.dispose();
    }
    for (const g of this.mergedGeos) g.dispose();
    this.contact?.dispose();
    this.nozzleGlow.dispose();
    this.plumeMat.dispose();
    this.coreGlow?.dispose();
    this.blurMat?.dispose();
    for (const f of this.flames) (f.material as THREE.Material).dispose();
    this.root.removeFromParent();
  }
}



const _ray = new THREE.Raycaster();
/**
 * Lay a decal flat on the torso's real outer surface: cast a ray inward along -dir at (u, y)
 * (u is x for front decals, z for flank decals), sit the decal just above the hit and face it along
 * the surface normal. If its corners would hang off a curved or narrow surface, shrink it until they don't.
 */
function stickDecal(g: THREE.Group, decal: THREE.Mesh, u: number, y: number, dir: THREE.Vector3, scale: number, minScale = 0): number {
  // work in the torso core's own space (it has an identity transform), not the posed mech's
  const parent = g.parent;
  if (parent) parent.remove(g);
  g.updateMatrixWorld(true);
  let k = placeDecal(g, decal, u, y, dir, scale);
  if (k < minScale) {
    // too curved for a flat stencil: bolt a small flat nameplate onto the surface and paint on that
    if (decal.parent) g.remove(decal);
    const pw = ((decal.geometry as THREE.PlaneGeometry).parameters?.width ?? 0.6) * scale + 0.1;
    const ph = ((decal.geometry as THREE.PlaneGeometry).parameters?.height ?? 0.6) * scale + 0.08;
    const spot = placeDecal(g, new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01)), u, y, dir, 1, true);
    if (spot) {
      const plateMesh = new THREE.Mesh(rbox(pw, ph, 0.12, 0.03), mats().darkMetal);
      plateMesh.position.copy(spot.point).addScaledVector(spot.n, 0.02);
      plateMesh.lookAt(plateMesh.position.clone().add(spot.n));
      plateMesh.castShadow = true;
      g.add(plateMesh);
      g.updateMatrixWorld(true);
      k = placeDecal(g, decal, u, y, dir, scale);
    }
  }
  if (parent) parent.add(g);
  return k;
}

function placeDecal(g: THREE.Group, decal: THREE.Mesh, u: number, y: number, dir: THREE.Vector3, scale: number): number;
function placeDecal(g: THREE.Group, decal: THREE.Mesh, u: number, y: number, dir: THREE.Vector3, scale: number, probe: true): { point: THREE.Vector3; n: THREE.Vector3 } | null;
function placeDecal(g: THREE.Group, decal: THREE.Mesh, u: number, y: number, dir: THREE.Vector3, scale: number, probe = false): number | { point: THREE.Vector3; n: THREE.Vector3 } | null {
  const targets: THREE.Object3D[] = [];
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    for (let a: THREE.Object3D | null = m; a && a !== g; a = a.parent) if (!a.visible) return;
    if (m.material && ((m.material as THREE.Material).colorWrite === false || (m.material as THREE.Material).visible === false)) return;
    const mat = m.material as THREE.Material;
    if (mat.transparent && mat.opacity < 0.15 && !m.userData.decal) return;
    targets.push(m);
  });
  // lights and glow strips block a decal: never paint under or over them
  const isGlow = (o: THREE.Object3D) => !!o.userData.decal || ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).emissiveIntensity > 1;
  const side = Math.abs(dir.x) > 0.5;
  const origin = (a: number, b: number) => (side ? new THREE.Vector3(dir.x * 20, b, a) : new THREE.Vector3(a, b, dir.z * 20));
  const back = dir.clone().negate();
  const cast = (a: number, b: number) => {
    _ray.set(origin(a, b), back);
    _ray.far = 40;
    return _ray.intersectObjects(targets, false)[0];
  };
  const w = ((decal.geometry as THREE.PlaneGeometry).parameters?.width ?? 0.6) / 2;
  const h = ((decal.geometry as THREE.PlaneGeometry).parameters?.height ?? 0.6) / 2;
  const up = new THREE.Vector3(0, 1, 0);
  /** Largest scale (up to `scale`) at which the decal lies flat at height yy, or null if nothing is there. */
  const fit = (yy: number) => {
    const hit = cast(u, yy);
    if (!hit || isGlow(hit.object)) return null;
    const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : dir.clone();
    if (n.dot(dir) < 0.6) return null; // a face turned away (underside, bevel): not a place for a decal
    const right = new THREE.Vector3().crossVectors(up, n).normalize();
    const vUp = new THREE.Vector3().crossVectors(n, right).normalize();
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, hit.point);
    let k = scale;
    for (let i = 0; i < 8; i++) {
      let ok = true;
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) {
        const c = hit.point.clone().addScaledVector(right, sx * w * k).addScaledVector(vUp, sy * h * k);
        const ch = cast(side ? c.z : c.x, c.y);
        // the surface under each corner must be close to the decal plane (no air gap, not buried)
        if (!ch || isGlow(ch.object) || Math.abs(plane.distanceToPoint(ch.point)) > 0.05) { ok = false; break; }
      }
      if (ok) break;
      k *= 0.85;
    }
    return { hit, n, k };
  };
  if (probe) {
    const hit = cast(u, y);
    if (!hit) return null;
    const n = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : dir.clone();
    if (n.dot(dir) < 0.2) n.copy(dir);
    return { point: hit.point.clone(), n };
  }
  // try the asked height first, then nearby heights; keep the spot where the decal fits largest
  let best = fit(y);
  if (!best || best.k < scale * 0.7) {
    for (const dy of [-0.15, 0.15, -0.3, 0.3, -0.45]) {
      const f = fit(y + dy);
      if (f && (!best || f.k > best.k + 0.05)) best = f;
    }
  }
  if (!best) return 0;
  decal.scale.setScalar(best.k);
  decal.position.copy(best.hit.point).addScaledVector(best.n, 0.012);
  decal.lookAt(decal.position.clone().add(best.n));
  decal.userData.decal = true;
  g.add(decal);
  return best.k;
}
