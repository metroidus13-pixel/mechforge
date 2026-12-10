import { DEFAULT_DECAL, emblemMaterial, stencilMaterial } from './decals';
import * as THREE from 'three';
import type { Loadout, PartDef, WeaponDef, WeaponSlot } from './types';
import { WEAPON_SLOTS } from './types';
import { resolveParts, resolveWeapons } from './stats';
import { glowMaterial, mats, paintMaterial, cachedGeo } from '../engine/materials';
import { isUltra } from '../engine/gfxTier';
import { group, mesh, plate, rbox, sphere, torusZ, xcyl, ycyl, zcyl } from './geometry';
import { buildWeaponModel, type WeaponModel } from '../weapons/weaponModels';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/* ───────────────────────── dimension tables ───────────────────────── */

const LEG_DIMS = {
  biped: { L1: 2.1, L2: 2.2, hipW: 1.3, t: 0.62, footH: 0.42 },
  reverse: { L1: 2.0, L2: 2.5, hipW: 1.15, t: 0.5, footH: 0.4 },
  heavy: { L1: 2.0, L2: 2.05, hipW: 1.7, t: 0.95, footH: 0.5 },
} as const;

const TORSO_DIMS: Record<string, { W: number; H: number; D: number }> = {
  standard: { W: 2.5, H: 1.9, D: 2.0 },
  light: { W: 2.05, H: 1.65, D: 1.8 },
  heavy: { W: 3.2, H: 2.3, D: 2.5 },
  angular: { W: 2.55, H: 1.85, D: 2.1 },
};

const ARM_DIMS: Record<string, { U: number; F: number; t: number }> = {
  standard: { U: 1.35, F: 1.5, t: 0.55 },
  light: { U: 1.25, F: 1.35, t: 0.42 },
  heavy: { U: 1.45, F: 1.75, t: 0.78 },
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

/** Additive ribbon swept by a blade between its base and tip, fading out over a few frames. */
class BladeTrail {
  static readonly N = 18;
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private col: Float32Array;
  private base: THREE.Vector3[] = [];
  private tip: THREE.Vector3[] = [];
  private age: number[] = [];
  private color: THREE.Color;
  private tmpA = new THREE.Vector3();
  private tmpB = new THREE.Vector3();
  constructor(color: string) {
    const N = BladeTrail.N;
    this.color = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.25);
    this.pos = new Float32Array(N * 2 * 3);
    this.col = new Float32Array(N * 2 * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh.frustumCulled = false;
    this.mesh.userData.noMerge = true;
    this.mesh.visible = false;
    this.mesh.castShadow = false;
  }
  update(dt: number, active: boolean, blade: THREE.Object3D, tip: THREE.Object3D, space: THREE.Object3D): void {
    for (let i = 0; i < this.age.length; i++) this.age[i] += dt;
    while (this.age.length && this.age[this.age.length - 1] > 0.16) { this.age.pop(); this.base.pop(); this.tip.pop(); }
    if (active) {
      space.updateMatrixWorld(true);
      const b = space.worldToLocal(blade.getWorldPosition(this.tmpA).clone());
      const t = space.worldToLocal(tip.getWorldPosition(this.tmpB).clone());
      b.lerp(t, 0.3); // the trail starts partway up the blade
      this.base.unshift(b); this.tip.unshift(t); this.age.unshift(0);
      if (this.age.length > BladeTrail.N) { this.age.pop(); this.base.pop(); this.tip.pop(); }
    }
    const n = this.age.length;
    this.mesh.visible = n >= 2;
    if (n < 2) return;
    for (let i = 0; i < BladeTrail.N; i++) {
      const k = Math.min(i, n - 1);
      const f = Math.max(0, 1 - this.age[k] / 0.16) * (1 - k / BladeTrail.N);
      const a = this.base[k], t = this.tip[k];
      this.pos.set([a.x, a.y, a.z, t.x, t.y, t.z], i * 6);
      const c = this.color;
      this.col.set([c.r * f * 0.25, c.g * f * 0.25, c.b * f * 0.25, c.r * f * 1.6, c.g * f * 1.6, c.b * f * 1.6], i * 6);
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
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
}

export interface MechAnimInput {
  localVel: THREE.Vector3; // velocity in mech root space (z forward)
  grounded: boolean;
  boost: number; // 0..1
  twist: number; // torso yaw relative to legs
  aimPitch: number;
  aimDistance: number;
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
  private arms: Record<'L' | 'R', ArmRig>;
  private shoulderMounts: Record<'L' | 'R', THREE.Group | null> = { L: null, R: null };
  private flames: THREE.Mesh[] = [];
  private nozzleGlow: THREE.MeshStandardMaterial;
  private radar: THREE.Object3D | null = null;
  private recoil: Record<WeaponSlot, number> = { armL: 0, armR: 0, shoulderL: 0, shoulderR: 0 };
  private spin: Record<WeaponSlot, number> = { armL: 0, armR: 0, shoulderL: 0, shoulderR: 0 };
  private gaitPhase = 0;
  private walkBlend = 0;
  private airBlend = 0;
  private moveDir = new THREE.Vector2(0, 1);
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
    const M = mats();
    const primary = paintMaterial(loadout.paint.primary, 0.55, 0.48);
    const secondary = paintMaterial(loadout.paint.secondary, 0.75, 0.45);
    const glow = glowMaterial(loadout.paint.glow, 3.5);
    this.root.userData.secondary = secondary;
    this.nozzleGlow = new THREE.MeshStandardMaterial({ color: '#111', emissive: loadout.paint.glow, emissiveIntensity: 0.6 });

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
    this.pelvis.add(mesh(rbox(LD.hipW * 1.1, 0.7, 1.2, 0.12), secondary, 0, 0, 0));
    this.pelvis.add(mesh(plate(LD.hipW * 0.8, 0.5, 0.25, 0.1), primary, 0, -0.05, 0.62));
    this.pelvis.add(mesh(xcyl(0.32, LD.hipW * 1.25), M.frame, 0, -0.05, 0));
    if (isUltra()) {
      // hip armour: front codpiece, rear skirt and side tassets
      const skirtF = mesh(plate(LD.hipW * 0.9, 0.55, 0.16, 0.12, -0.25), primary, 0, -0.38, 0.66);
      skirtF.rotation.x = 0.18;
      this.pelvis.add(skirtF);
      const skirtB = mesh(plate(LD.hipW * 1.0, 0.5, 0.14, 0.1, -0.2), secondary, 0, -0.3, -0.64);
      skirtB.rotation.x = -0.2;
      this.pelvis.add(skirtB);
      this.pelvis.add(mesh(rbox(LD.hipW * 0.5, 0.08, 0.06), glow, 0, -0.18, 0.75, false));
      for (const s of [-1, 1]) this.pelvis.add(mesh(sphere(0.05, 6), M.chrome, s * LD.hipW * 0.32, -0.15, 0.74, false));
    }
    this.pelvis.userData.slot = 'legs';
    for (const side of [1, -1] as const) this.legs.push(this.buildLeg(side, LD, legStyle, P.feet, primary, secondary, glow));

    /* torso */
    const TD = TORSO_DIMS[P.torso.style] ?? TORSO_DIMS.standard;
    this.torso = group(0, 0.35, 0, 'torso');
    this.pelvis.add(this.torso);
    const core = this.buildTorso(P.torso.style, TD, primary, secondary, glow, P.armor, P.power);
    this.torso.add(core);
    core.userData.slot = 'torso';
    this.addTorsoDetails(core, TD, primary, glow, loadout);
    this.debrisParts.push(core);

    /* head */
    // heavy torsos carry a raised armour collar: lift the head so it sits on top instead of inside it
    this.head = group(0, TD.H + 0.45 + (P.torso.style === 'heavy' ? 0.34 : 0), TD.D * 0.12, 'head');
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

    /* arms + shoulders */
    this.arms = {
      L: this.buildArm(1, P.armL, TD, primary, secondary),
      R: this.buildArm(-1, P.armR, TD, primary, secondary),
    };
    this.buildShoulder(1, P.shoulderL, TD, primary, secondary);
    this.buildShoulder(-1, P.shoulderR, TD, primary, secondary);

    /* weapons */
    for (const slot of WEAPON_SLOTS) {
      const wd = W[slot];
      if (!wd) continue;
      const wm = buildWeaponModel(wd, primary, loadout.tuning?.[slot]);
      this.weapons[slot] = wm;
      wm.group.userData.slot = `w:${slot}`;
      if (slot === 'armL' || slot === 'armR') {
        const arm = this.arms[slot === 'armL' ? 'L' : 'R'];
        arm.mount.add(wm.group);
      } else {
        const mount = this.shoulderMounts[slot === 'shoulderL' ? 'L' : 'R'];
        mount?.add(wm.group);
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
    this.update(0, { localVel: new THREE.Vector3(), grounded: true, boost: 0, twist: 0, aimPitch: 0, aimDistance: 60 });
    if (scale !== 1) {
      this.root.scale.setScalar(scale);
      (this as { height: number }).height *= scale;
      (this as { radius: number }).radius *= scale;
    }
  }

  private mergedGeos: THREE.BufferGeometry[] = [];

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
        const key = `${(m.material as THREE.Material).uuid}|${m.castShadow ? 1 : 0}|${m.userData.slot ?? ''}`;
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
        mm.castShadow = first.castShadow;
        mm.receiveShadow = true;
        if (first.userData.slot) mm.userData.slot = first.userData.slot;
        parent.add(mm);
        this.mergedGeos.push(merged);
        for (const m of list) m.removeFromParent();
      }
    }
  }

  /* ───────────── construction helpers ───────────── */

  private buildLeg(
    side: 1 | -1,
    LD: (typeof LEG_DIMS)[keyof typeof LEG_DIMS],
    style: string,
    feet: PartDef,
    primary: THREE.Material,
    secondary: THREE.Material,
    glow: THREE.Material,
  ): LegRig {
    const M = mats();
    const { L1, L2, t } = LD;
    const reverse = style === 'reverse';
    const hip = group((side * LD.hipW) / 2 + side * 0.25, -0.1, 0, 'hip');
    hip.userData.slot = 'legs';
    this.pelvis.add(hip);
    hip.add(mesh(xcyl(t * 0.55, 0.5), M.frame, 0, 0, 0));
    hip.add(mesh(xcyl(t * 0.35, 0.62), M.chrome, 0, 0, 0));

    const thigh = group(0, 0, 0, 'thigh');
    hip.add(thigh);
    // inner frame + armour shell
    thigh.add(mesh(rbox(t * 0.55, L1 * 0.9, t * 0.6), secondary, 0, -L1 / 2, 0));
    const thighPlate = mesh(plate(t * 1.05, L1 * 0.78, t * 0.5, 0.12, 0.15), primary, side * t * 0.12, -L1 * 0.45, reverse ? -t * 0.2 : t * 0.22);
    thighPlate.rotation.x = Math.PI; // wide end at hip
    thigh.add(thighPlate);
    thigh.add(mesh(plate(t * 0.3, L1 * 0.6, t * 0.9, 0.06), primary, side * t * 0.42, -L1 * 0.48, 0));
    if (isUltra()) {
      // outer tasset hanging from the hip and a contrasting trim strip on the thigh plate
      const tasset = mesh(plate(0.14, L1 * 0.42, t * 1.1, 0.06, 0.1), secondary, side * t * 0.62, -L1 * 0.2, 0);
      tasset.rotation.z = side * 0.08;
      thigh.add(tasset);
      thigh.add(mesh(rbox(t * 0.85, 0.07, 0.05), secondary, side * t * 0.12, -L1 * 0.12, reverse ? -t * 0.47 : t * 0.47, false));
      // hydraulic hoses running down the back of the thigh into the knee
      const hoseZ = reverse ? t * 0.42 : -t * 0.42;
      const hose = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * t * 0.22, -L1 * 0.1, hoseZ * 0.7),
        new THREE.Vector3(side * t * 0.3, -L1 * 0.55, hoseZ * 1.15),
        new THREE.Vector3(side * t * 0.2, -L1 * 0.95, hoseZ * 0.9),
      ]);
      thigh.add(new THREE.Mesh(cachedGeo(`hose:${t}:${L1}:${side}:${reverse}`, () => new THREE.TubeGeometry(hose, 10, t * 0.06, 6)), M.rubber));
    }

    if (style === 'heavy') {
      thigh.add(mesh(rbox(t * 1.2, 0.35, t * 1.1, 0.08), M.darkMetal, 0, -L1 * 0.15, 0));
    }

    const knee = group(0, -L1, 0, 'knee');
    thigh.add(knee);
    knee.add(mesh(xcyl(t * 0.42, t * 0.95), M.frame, 0, 0, 0));
    knee.add(mesh(xcyl(t * 0.25, t * 1.1), M.chrome, 0, 0, 0));
    const cap = mesh(plate(t * 0.8, t * 0.9, 0.22, 0.1, 0.2), primary, 0, 0.05, reverse ? -t * 0.5 : t * 0.5);
    if (reverse) cap.rotation.y = Math.PI;
    knee.add(cap);
    // shin
    knee.add(mesh(rbox(t * 0.5, L2 * 0.9, t * 0.55), secondary, 0, -L2 / 2, 0));
    const shinPlate = mesh(plate(t * 0.95, L2 * 0.8, t * 0.45, 0.12, 0.2), primary, 0, -L2 * 0.45, reverse ? -t * 0.25 : t * 0.25);
    knee.add(shinPlate);
    if (isUltra()) {
      for (let i = 0; i < 3; i++) knee.add(mesh(rbox(t * 0.5, 0.05, 0.06), M.darkMetal, 0, -L2 * (0.55 + i * 0.07), reverse ? t * 0.36 : -t * 0.36, false));
      knee.add(mesh(rbox(0.06, L2 * 0.62, t * 0.5), secondary, -side * t * 0.36, -L2 * 0.5, 0));
    }
    knee.add(mesh(rbox(0.06, L2 * 0.35, 0.06), glow, side * t * 0.5, -L2 * 0.35, reverse ? -t * 0.1 : t * 0.1, false));
    if (style === 'heavy') knee.add(mesh(rbox(t * 1.15, L2 * 0.25, t * 1.05, 0.08), primary, 0, -L2 * 0.78, 0));
    // detail: bolt rows, hydraulic feed line, ankle actuator
    for (let i = 0; i < 4; i++) {
      thigh.add(mesh(sphere(0.045, 6), M.chrome, side * t * 0.58, -L1 * (0.2 + i * 0.17), 0, false));
      knee.add(mesh(sphere(0.04, 6), M.chrome, -side * t * 0.42, -L2 * (0.15 + i * 0.18), reverse ? -t * 0.3 : t * 0.3, false));
    }
    thigh.add(mesh(rbox(0.05, L1 * 0.7, 0.05), M.rubber, -side * t * 0.35, -L1 * 0.5, reverse ? t * 0.35 : -t * 0.35, false));
    knee.add(mesh(rbox(t * 0.7, 0.08, 0.08), M.hazard, 0, -L2 * 0.12, reverse ? -t * 0.45 : t * 0.45, false));
    knee.add(mesh(ycyl(t * 0.12, t * 0.12, L2 * 0.4, 8), M.chrome, side * t * 0.3, -L2 * 0.75, reverse ? t * 0.2 : -t * 0.25));

    const ankle = group(0, -L2, 0, 'ankle');
    knee.add(ankle);
    ankle.add(mesh(sphere(t * 0.36, 12), M.frame, 0, 0, 0));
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

  private buildFoot(foot: THREE.Group, style: string, h: number, t: number, primary: THREE.Material, secondary: THREE.Material): void {
    const M = mats();
    const y = -h * 0.55;
    if (style === 'talon') {
      foot.add(mesh(rbox(t * 0.9, h * 0.7, t * 1.0), secondary, 0, y + 0.05, 0));
      for (const a of [-0.45, 0, 0.45]) {
        const toe = mesh(plate(0.24, 0.24, 1.25, 0.06, 0), primary, Math.sin(a) * 0.45, y - 0.08, 0.55 + Math.cos(a) * 0.15);
        toe.rotation.y = a;
        foot.add(toe);
      }
      const heel = mesh(plate(0.22, 0.22, 0.8, 0.06), primary, 0, y - 0.08, -0.55);
      foot.add(heel);
    } else if (style === 'wide') {
      foot.add(mesh(rbox(t * 1.9, h * 0.55, 2.1, 0.1), secondary, 0, y - 0.05, 0.15));
      foot.add(mesh(plate(t * 1.7, 0.3, 1.1, 0.1, 0.2), primary, 0, y + 0.22, 0.45));
      foot.add(mesh(rbox(t * 2.0, 0.12, 2.2, 0.04), M.rubber, 0, y - 0.3, 0.15));
    } else {
      foot.add(mesh(rbox(t * 1.3, h * 0.65, 1.7, 0.1), secondary, 0, y, 0.2));
      const toe = mesh(plate(t * 1.2, 0.3, 0.8, 0.1, 0.25), primary, 0, y + 0.1, 0.85);
      toe.rotation.x = 0.25;
      foot.add(toe);
      foot.add(mesh(rbox(t * 1.35, 0.1, 1.8, 0.04), M.rubber, 0, y - h * 0.33, 0.2));
    }
  }

  private buildTorso(style: string, TD: { W: number; H: number; D: number }, primary: THREE.Material, secondary: THREE.Material, glow: THREE.Material, armor: PartDef, power: PartDef): THREE.Group {
    const M = mats();
    const { W, H, D } = TD;
    const g = group(0, 0, 0, 'torsoCore');
    // waist / abdomen
    g.add(mesh(ycyl(W * 0.24, W * 0.3, 0.6, 12), M.frame, 0, 0.15, 0));
    g.add(mesh(rbox(W * 0.5, 0.35, D * 0.55), M.darkMetal, 0, 0.3, 0));
    const cy = 0.5 + H / 2;
    g.add(mesh(rbox(W * 0.82, H * 0.86, D * 0.82, 0.12), secondary, 0, cy, 0));

    const taper = style === 'light' ? 0.25 : style === 'angular' ? 0.3 : style === 'heavy' ? 0.08 : 0.15;
    const chest = mesh(plate(W * 0.92, H * 0.72, 0.38, style === 'angular' ? 0.35 : 0.18, taper), primary, 0, cy + 0.08, D * 0.43);
    chest.rotation.x = style === 'light' ? -0.32 : -0.14;
    g.add(chest);
    // lower chest plates with power-core vents
    const coreCol = power.style === 'fusion' ? '#ffb347' : power.style === 'capacitor' ? '#66e0ff' : null;
    const ventMat = coreCol ? glowMaterial(coreCol, 4) : glow;
    for (const s of [-1, 1]) {
      g.add(mesh(plate(W * 0.36, H * 0.3, 0.3, 0.08), primary, s * W * 0.24, cy - H * 0.36, D * 0.4));
      const v1 = mesh(rbox(W * 0.22, 0.06, 0.05), ventMat, s * W * 0.24, cy - H * 0.34, D * 0.56, false);
      const v2 = mesh(rbox(W * 0.22, 0.06, 0.05), ventMat, s * W * 0.24, cy - H * 0.42, D * 0.56, false);
      v1.userData.slot = v2.userData.slot = 'power';
      g.add(v1, v2);
    }
    // side plates
    for (const s of [-1, 1]) {
      const side = mesh(plate(D * 0.82, H * 0.74, 0.28, 0.16, 0.1), primary, s * W * 0.43, cy, -0.05);
      side.rotation.y = (s * Math.PI) / 2;
      g.add(side);
    }
    // top/collar
    const top = mesh(plate(W * 0.78, D * 0.7, 0.22, 0.16), primary, 0, cy + H * 0.45, -0.05);
    top.rotation.x = -Math.PI / 2;
    g.add(top);
    g.add(mesh(rbox(W * 0.4, 0.25, D * 0.4), M.darkMetal, 0, cy + H * 0.53, D * 0.05));

    if (style === 'heavy') {
      g.add(mesh(plate(W * 1.0, 0.45, D * 0.5, 0.12), primary, 0, cy + H * 0.42, D * 0.2));
      for (const s of [-1, 1]) g.add(mesh(rbox(0.25, H * 0.5, 0.25), M.hazard, s * W * 0.47, cy - H * 0.05, D * 0.35));
    }
    if (style === 'angular') {
      for (const s of [-1, 1]) {
        const fin = mesh(plate(0.12, H * 0.7, D * 0.6, 0.06, 0.4), primary, s * W * 0.32, cy + H * 0.5, -D * 0.15);
        fin.rotation.z = s * -0.3;
        g.add(fin);
      }
    }
    if (style === 'light') {
      g.add(mesh(plate(W * 0.6, 0.18, D * 0.9, 0.08, 0.2), primary, 0, cy + H * 0.52, 0));
    }

    // armour package (visual thickness reflects armour rating). Built in the chest plate's own frame
    // so it lies on the (tilted) chest surface for every torso instead of floating in front of it.
    const armorFrame = new THREE.Group();
    armorFrame.position.copy(chest.position);
    armorFrame.rotation.copy(chest.rotation);
    armorFrame.userData.slot = 'armor';
    const face = 0.19 - 0.03; // chest plate front surface, sunk slightly so plates sit on it
    const ay = (y: number) => y - chest.position.y;
    if (armor.style === 'reactive') {
      for (let ix = -1; ix <= 1; ix++)
        for (let iy = 0; iy < 2; iy++) armorFrame.add(mesh(rbox(W * 0.24, H * 0.2, 0.18, 0.03), primary, ix * W * 0.27, ay(cy + 0.1 + iy * H * 0.24), face + 0.09));
    } else if (armor.style === 'composite') {
      armorFrame.add(mesh(plate(W * 0.6, H * 0.35, 0.16, 0.1, 0.1), secondary, 0, ay(cy + H * 0.2), face + 0.08));
    } else if (armor.style === 'ablative') {
      for (let i = 0; i < 4; i++) armorFrame.add(mesh(rbox(W * 0.7, 0.03, 0.04), glowMaterial('#9be7ff', 2), 0, ay(cy - 0.1 + i * 0.22), face + 0.04, false));
    }
    if (armorFrame.children.length) g.add(armorFrame);
    return g;
  }

  /** Greebles: vent grilles, bolts, hatch handles, cables, antenna, nav lights and a unit stencil. */
  private addTorsoDetails(g: THREE.Group, TD: { W: number; H: number; D: number }, primary: THREE.Material, glow: THREE.Material, loadout: Loadout): void {
    const M = mats();
    const { W, H, D } = TD;
    const cy = 0.5 + H / 2;
    for (const s of [-1, 1]) {
      // side vent grille
      for (let i = 0; i < 5; i++) g.add(mesh(rbox(0.06, 0.05, D * 0.32), M.darkMetal, s * (W * 0.43 + 0.16), cy - H * 0.05 + i * 0.1, -D * 0.12, false));
      // nav light: red port / green starboard
      g.add(mesh(sphere(0.07, 8), glowMaterial(s === 1 ? '#ff3020' : '#30ff60', 4), s * W * 0.46, cy + H * 0.42, D * 0.32, false));
      // cable from torso back to shoulder joint
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * W * 0.3, cy + H * 0.2, -D * 0.42),
        new THREE.Vector3(s * W * 0.52, cy + H * 0.05, -D * 0.5),
        new THREE.Vector3(s * (W * 0.5 + 0.25), cy + H * 0.16, -D * 0.2),
      ]);
      const tube = new THREE.Mesh(cachedGeo(`cable:${W}:${H}:${D}:${s}`, () => new THREE.TubeGeometry(curve, 12, 0.06, 6)), M.rubber);
      tube.castShadow = true;
      g.add(tube);
      // hatch handles
      g.add(mesh(rbox(0.05, 0.05, 0.25), M.chrome, s * W * 0.12, cy + H * 0.33, D * 0.5, false).rotateX(Math.PI / 2));
    }
    if (isUltra()) {
      // contrasting trim framing the chest plate
      const sec = (this.root.userData.secondary as THREE.Material | undefined) ?? M.frame;
      for (const s of [-1, 1]) {
        const trim = mesh(rbox(0.08, H * 0.62, 0.06), sec, s * W * 0.44, cy + 0.08, D * 0.56, false);
        trim.rotation.x = -0.14;
        g.add(trim);
        // chest intakes with a glow deep inside
        g.add(mesh(rbox(W * 0.16, H * 0.18, 0.12, 0.03), M.darkMetal, s * W * 0.3, cy + H * 0.12, D * 0.55, false));
        for (let i = 0; i < 3; i++) g.add(mesh(rbox(W * 0.14, 0.025, 0.04), M.frame, s * W * 0.3, cy + H * 0.06 + i * H * 0.055, D * 0.615, false));
        g.add(mesh(rbox(W * 0.12, H * 0.12, 0.02), glow, s * W * 0.3, cy + H * 0.12, D * 0.6, false));
        // rear exhaust stacks
        g.add(mesh(ycyl(0.11, 0.13, H * 0.5, 10), M.gunmetal, s * W * 0.32, cy + H * 0.5, -D * 0.38));
        g.add(mesh(ycyl(0.08, 0.08, 0.03, 10), M.rubber, s * W * 0.32, cy + H * 0.76, -D * 0.38, false));
      }
    }
    // bolt row along the chest top edge
    for (let i = 0; i < 7; i++) g.add(mesh(sphere(0.045, 6), M.chrome, -W * 0.36 + (i * W * 0.72) / 6, cy + H * 0.36, D * 0.47, false));
    // whip antenna
    g.add(mesh(ycyl(0.02, 0.035, 1.6, 6), M.frame, -W * 0.3, cy + H * 0.5 + 0.8, -D * 0.35));
    g.add(mesh(sphere(0.06, 6), glow, -W * 0.3, cy + H * 0.5 + 1.6, -D * 0.35, false));
    // unit stencil on the chest
    const dec = loadout.decal ?? DEFAULT_DECAL;
    if (dec.unit) {
      const decal = new THREE.Mesh(cachedGeo('decalPlane', () => new THREE.PlaneGeometry(0.9, 0.36)), stencilMaterial(dec.unit));
      decal.position.set(W * 0.2, cy - H * 0.12, D * 0.62);
      decal.rotation.x = -0.14;
      g.add(decal);
    }
    if (dec.emblem !== 'none') {
      // emblem on the chest (opposite the stencil) and on both torso flanks
      const em = emblemMaterial(dec.emblem, '#f1ece0');
      const plane = cachedGeo('emblemPlane', () => new THREE.PlaneGeometry(0.62, 0.62));
      const chest = new THREE.Mesh(plane, em);
      chest.position.set(-W * 0.22, cy - H * 0.08, D * 0.63);
      chest.rotation.x = -0.14;
      g.add(chest);
      for (const s of [-1, 1]) {
        const side = new THREE.Mesh(plane, em);
        side.position.set(s * (W * 0.5 + 0.03), cy + H * 0.12, D * 0.12);
        side.rotation.y = s * Math.PI / 2;
        g.add(side);
      }
    }
    void primary;
  }

  private buildHead(style: string, primary: THREE.Material, secondary: THREE.Material, glow: THREE.Material): void {
    const M = mats();
    const h = this.head;
    h.add(mesh(ycyl(0.22, 0.28, 0.45, 10), M.frame, 0, -0.25, 0));
    if (isUltra()) {
      // neck cables and cheek sensor pods common to every head
      for (const s of [-1, 1]) {
        h.add(mesh(ycyl(0.04, 0.04, 0.5, 6), M.rubber, s * 0.18, -0.3, -0.12));
        h.add(mesh(zcyl(0.06, 0.07, 0.14, 10), M.gunmetal, s * 0.36, -0.08, 0.42));
        h.add(mesh(zcyl(0.04, 0.04, 0.02, 10), glow, s * 0.36, -0.08, 0.5, false));
      }
    }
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

  private buildEngine(style: string, TD: { W: number; H: number; D: number }, primary: THREE.Material, secondary: THREE.Material): THREE.Group {
    const M = mats();
    // sit flush against the torso's back plate (core box back face is at -0.41·D), not hovering behind it
    const front = style === 'twin' ? 0.3 : style === 'reactor' ? 0.5 : 0.375;
    const g = group(0, 0.5 + TD.H * 0.5, -TD.D * 0.41 - front + 0.06, 'engine');
    const nozzles: [number, number][] = [];
    if (style === 'twin') {
      for (const s of [-1, 1]) {
        g.add(mesh(ycyl(0.38, 0.42, TD.H * 0.95, 14), secondary, s * 0.55, 0, -0.1));
        g.add(mesh(torusZ(0.4, 0.04), M.chrome, s * 0.55, TD.H * 0.25, -0.1).rotateX(Math.PI / 2));
        nozzles.push([s * 0.55, -0.1]);
      }
      g.add(mesh(plate(TD.W * 0.6, TD.H * 0.7, 0.3, 0.1), primary, 0, 0.05, 0.15));
    } else if (style === 'reactor') {
      g.add(mesh(ycyl(0.75, 0.75, TD.H * 0.9, 18), secondary, 0, 0, -0.25));
      for (let i = 0; i < 3; i++) g.add(mesh(torusZ(0.77, 0.05), glowMaterial('#ff7b2a', 3), 0, -TD.H * 0.3 + i * TD.H * 0.3, -0.25).rotateX(Math.PI / 2));
      for (const s of [-1, 1]) g.add(mesh(rbox(0.4, TD.H * 0.8, 0.6), primary, s * 0.95, 0, -0.1));
      nozzles.push([-0.5, -0.4], [0.5, -0.4], [-0.95, -0.1], [0.95, -0.1]);
    } else {
      g.add(mesh(rbox(TD.W * 0.7, TD.H * 0.85, 0.75, 0.1), secondary, 0, 0, 0));
      g.add(mesh(plate(TD.W * 0.6, TD.H * 0.6, 0.2, 0.1), primary, 0, 0.1, -0.42));
      for (let i = 0; i < 4; i++) g.add(mesh(rbox(TD.W * 0.5, 0.04, 0.1), M.frame, 0, -0.1 + i * 0.12, -0.53));
      nozzles.push([-0.45, -0.1], [0.45, -0.1]);
    }
    const ny = -TD.H * 0.48;
    for (const [x, z] of nozzles) {
      const noz = mesh(ycyl(0.18, 0.26, 0.35, 12), M.gunmetal, x, ny, z);
      g.add(noz);
      g.add(mesh(ycyl(0.15, 0.15, 0.02, 12), this.nozzleGlow, x, ny - 0.18, z, false));
      const flame = new THREE.Mesh(
        cachedGeo('flameCone', () => {
          const c = new THREE.ConeGeometry(0.2, 1.6, 10, 1, true);
          c.translate(0, -0.8, 0);
          c.rotateX(Math.PI);
          c.translate(0, 0, 0);
          return c;
        }),
        new THREE.MeshBasicMaterial({ color: '#ffd0a0', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      flame.position.set(x, ny - 0.2, z);
      flame.rotation.x = Math.PI; // point downward
      flame.visible = false;
      flame.userData.noMerge = true;
      g.add(flame);
      this.flames.push(flame);
      const tp = new THREE.Object3D();
      tp.position.set(x, ny - 0.4, z);
      g.add(tp);
      this.thrusterPoints.push(tp);
    }
    return g;
  }

  private buildUtility(style: string, TD: { W: number; H: number; D: number }, secondary: THREE.Material, glow: THREE.Material): void {
    const M = mats();
    const top = 0.5 + TD.H;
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
      case 'ammo':
        this.pelvis.add(mesh(xcyl(0.35, 0.5), secondary, 0, -0.1, -0.85));
        this.pelvis.add(mesh(rbox(0.6, 0.12, 0.4), M.hazard, 0, 0.3, -0.85));
        break;
    }
  }

  private buildArm(side: 1 | -1, part: PartDef, TD: { W: number; H: number; D: number }, primary: THREE.Material, secondary: THREE.Material): ArmRig {
    const M = mats();
    const AD = ARM_DIMS[part.style] ?? ARM_DIMS.standard;
    const { U, F, t } = AD;
    const joint = group(side * (TD.W / 2 + t * 0.55 + 0.1), 0.5 + TD.H * 0.72, 0.05, `arm${side}`);
    joint.userData.slot = side === 1 ? 'armL' : 'armR';
    joint.rotation.order = 'YXZ';
    this.torso.add(joint);
    joint.add(mesh(sphere(t * 0.55, 14), M.frame, 0, 0, 0));
    joint.add(mesh(xcyl(t * 0.35, t * 1.4), M.chrome, -side * t * 0.4, 0, 0));

    const restUpper = -0.32;
    const upper = group(0, 0, 0, 'upperArm');
    upper.rotation.x = restUpper;
    joint.add(upper);
    upper.add(mesh(rbox(t * 0.62, U, t * 0.62), secondary, 0, -U / 2, 0));
    upper.add(mesh(plate(t * 0.3, U * 0.75, t * 0.9, 0.06), primary, side * t * 0.38, -U * 0.5, 0));
    if (part.style === 'heavy') upper.add(mesh(rbox(t * 0.9, U * 0.3, t * 0.9, 0.06), primary, 0, -U * 0.3, 0));

    const elbow = group(0, -U, 0, 'elbow');
    elbow.rotation.x = -restUpper;
    upper.add(elbow);
    elbow.add(mesh(xcyl(t * 0.4, t * 0.9), M.frame, 0, 0, 0));
    // forearm extends forward (+Z)
    elbow.add(mesh(rbox(t * 0.8, t * 0.8, F, 0.08), secondary, 0, 0, F / 2 - 0.1));
    const shell = mesh(plate(t * 1.0, t * 0.55, F * 0.85, 0.12, 0.1), primary, 0, t * 0.32, F * 0.45);
    elbow.add(shell);
    const sidePlate = mesh(plate(F * 0.7, t * 0.7, 0.14, 0.1), primary, side * t * 0.47, 0, F * 0.45);
    sidePlate.rotation.y = Math.PI / 2;
    elbow.add(sidePlate);
    if (part.style === 'heavy') elbow.add(mesh(rbox(t * 1.15, t * 1.0, F * 0.35, 0.06), M.darkMetal, 0, -0.05, F * 0.2));
    if (isUltra()) {
      // forearm cooling slits, wrist collar and an elbow guard
      for (let i = 0; i < 4; i++) elbow.add(mesh(rbox(t * 0.06, t * 0.4, 0.05), M.darkMetal, -side * (t * 0.42), 0, F * (0.25 + i * 0.09), false));
      elbow.add(mesh(rbox(t * 0.95, t * 0.9, 0.14, 0.04), M.frame, 0, -0.02, F * 0.82));
      const guard = mesh(plate(t * 0.8, t * 0.6, 0.14, 0.1, 0.2), primary, 0, 0.05, -t * 0.42);
      guard.rotation.x = Math.PI * 0.55;
      elbow.add(guard);
    }
    const mount = group(0, -t * 0.2, F * 0.75, 'mount');
    elbow.add(mount);

    // bicep/elbow piston (shoulder -> forearm)
    const piston = new Piston(new THREE.Vector3(-side * t * 0.1, -U * 0.25, -t * 0.4), t * 0.12);
    upper.add(piston.group);
    const pistonB = new THREE.Vector3(-side * t * 0.1, -t * 0.35, F * 0.25);

    this.debrisParts.push(joint);
    return { side, joint, upper, elbow, mount, swing: 0, swingDir: 1, trail: null, restUpper, piston, pistonB };
  }

  private buildShoulder(side: 1 | -1, part: PartDef, TD: { W: number; H: number; D: number }, primary: THREE.Material, secondary: THREE.Material): void {
    const M = mats();
    const x = side * (TD.W / 2 + 0.25);
    const y = 0.5 + TD.H * 0.98;
    const g = group(x, y, 0, `shoulder${side}`);
    g.userData.slot = side === 1 ? 'shoulderL' : 'shoulderR';
    this.torso.add(g);
    if (part.style === 'heavy') {
      const pad = mesh(plate(1.3, 0.75, 1.7, 0.2, 0.1), primary, side * 0.25, -0.15, 0);
      pad.rotation.z = side * -0.22;
      g.add(pad);
      g.add(mesh(rbox(0.6, 0.4, 0.9), M.darkMetal, 0, 0.3, 0));
      g.add(mesh(rbox(0.9, 0.08, 0.15), M.hazard, side * 0.25, -0.05, 0.86));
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
    if (isUltra()) {
      // edge trim, bolt row and a marker light on every pauldron
      g.add(mesh(rbox(0.07, 0.07, 1.25), secondary, side * 0.72, -0.32, 0, false));
      for (let i = 0; i < 4; i++) g.add(mesh(sphere(0.04, 6), M.chrome, side * 0.45, -0.02, -0.45 + i * 0.3, false));
      g.add(mesh(sphere(0.055, 8), glowMaterial('#ffb340', 3), side * 0.6, -0.1, 0.7, false));
    }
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

    // gait
    const targetWalk = a.grounded ? Math.min(1, speed / 1.2) : 0;
    this.walkBlend += (targetWalk - this.walkBlend) * Math.min(1, dt * 8);
    this.airBlend += ((a.grounded ? 0 : 1) - this.airBlend) * Math.min(1, dt * 6);
    if (speed > 0.3) {
      const tx = a.localVel.x / speed, tz = a.localVel.z / speed;
      this.moveDir.x += (tx - this.moveDir.x) * Math.min(1, dt * 10);
      this.moveDir.y += (tz - this.moveDir.y) * Math.min(1, dt * 10);
      this.moveDir.normalize();
    }
    const strideLen = legLen * (0.42 + 0.3 * Math.min(1, speed / 12));
    if (a.grounded) this.gaitPhase += (speed * dt) / (2 * strideLen);

    const bob = Math.cos(this.gaitPhase * Math.PI * 4) * 0.09 * this.walkBlend * (legLen / 4.3);
    const pelvisY = this.pelvisBaseY - 0.08 * this.walkBlend + bob - this.airBlend * 0.15;
    this.pelvis.position.y = pelvisY;
    const fwd = a.localVel.z / 12, lat = a.localVel.x / 12;
    this.pelvis.rotation.x += (THREE.MathUtils.clamp(fwd * 0.08, -0.08, 0.1) - this.pelvis.rotation.x) * Math.min(1, dt * 5);
    this.pelvis.rotation.z += (THREE.MathUtils.clamp(-lat * 0.06, -0.06, 0.06) + Math.sin(this.gaitPhase * Math.PI * 2) * 0.02 * this.walkBlend - this.pelvis.rotation.z) * Math.min(1, dt * 6);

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
      let fx = this.moveDir.x * s * this.walkBlend;
      let fz = this.moveDir.y * s * this.walkBlend;
      lift *= this.walkBlend;
      // airborne tuck
      fz = fz * (1 - this.airBlend) + legLen * 0.12 * this.airBlend;
      fx *= 1 - this.airBlend;
      lift = lift * (1 - this.airBlend) + legLen * 0.22 * this.airBlend;
      const hipWorldY = pelvisY + leg.hip.position.y;
      const fy = -(hipWorldY - this.footH) + lift;
      this.solveLeg(leg, fx * 0.5, fy, fz, lift);
    }

    // melee body motion: the whole frame turns and leans into the swing
    let swingTwist = 0, swingLean = 0;
    const poses: Partial<Record<'L' | 'R', ReturnType<MechModel['swingPose']>>> = {};
    for (const key of ['L', 'R'] as const) {
      const arm = this.arms[key];
      if (arm.swing <= 0) continue;
      arm.swing += dt / SWING_TIME;
      if (arm.swing >= 1) { arm.swing = 0; continue; }
      const pose = this.swingPose(arm, arm.swing, this.weaponDefs[key === 'L' ? 'armL' : 'armR']?.id === 'ml_lance');
      poses[key] = pose;
      swingTwist += pose.twist;
      swingLean += pose.lean;
    }

    // torso twist with slight lag/sway
    this.torso.rotation.y = a.twist + swingTwist;
    this.torso.rotation.z = -this.pelvis.rotation.z * 0.6;
    this.torso.rotation.x = swingLean;

    // aiming
    const pitch = THREE.MathUtils.clamp(a.aimPitch, -0.6, 0.75);
    this.head.rotation.x = -pitch * 0.45;
    if (this.radar) this.radar.rotation.y += dt * 2.2;
    for (const key of ['L', 'R'] as const) {
      const arm = this.arms[key];
      const slot: WeaponSlot = key === 'L' ? 'armL' : 'armR';
      const conv = Math.atan2(-arm.joint.position.x, Math.max(12, a.aimDistance));
      let px = -pitch, py = conv;
      const pose = poses[key];
      if (pose) { px += pose.px; py += pose.py; }
      const r = this.recoil[slot];
      arm.joint.rotation.x = px - r * 0.12;
      arm.joint.rotation.y = py;
      arm.elbow.rotation.x = -arm.restUpper + (pose ? pose.elbow : 0);
      arm.joint.position.z = 0.05 + (pose ? pose.reach : 0);
      if (arm.trail) {
        const wm = this.weapons[slot];
        const active = !!pose && arm.swing > 0.22 && arm.swing < SWING_HIT + 0.22;
        if (wm?.blade) arm.trail.update(dt, active, wm.blade, wm.muzzle, this.root);
      }
      const wm = this.weapons[slot];
      if (wm) wm.barrel.position.z = -r * 0.35;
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
      f.visible = a.boost > 0.02;
      f.scale.set(0.8 + a.boost * 0.4, (0.4 + a.boost * 1.2) * flick, 0.8 + a.boost * 0.4);
    }
    this.nozzleGlow.emissiveIntensity = 0.5 + a.boost * 6;
  }

  private tmpV = new THREE.Vector3();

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
    for (const k of ['L', 'R'] as const) this.arms[k].trail?.dispose();
    for (const g of this.mergedGeos) g.dispose();
    this.nozzleGlow.dispose();
    for (const f of this.flames) (f.material as THREE.Material).dispose();
    this.root.removeFromParent();
  }
}

