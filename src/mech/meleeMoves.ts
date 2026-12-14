import * as THREE from 'three';
import type { BladeStyle } from './types';

/*
 * Melee move sets for hand-held blades.
 *
 * A move is a short list of key poses for the grip (where the fist is, which way the blade points, which way its edge
 * faces) plus body motion. The arm reaches each pose by IK, so a key describes what the eye follows (the blade) instead
 * of joint angles. Keys are authored for the left arm (which sits at +X) with +x pointing outward; the right arm
 * mirrors them. Positions are metres for a standard arm (reach 2.75 m) and scale with the arm's reach.
 *
 * One-handed keys are relative to the shoulder joint. Two-handed keys are relative to the chest centre (between the
 * shoulders), so both arms can reach the hilt.
 */

export type V3 = [number, number, number];
export type Ease = 'in' | 'out' | 'io' | 'lin';

export interface MoveKey {
  /** 0..1 through the move. */
  t: number;
  /** Grip position. */
  p: V3;
  /** Blade direction: from the fist toward the blade tip (for a spear: toward the head). */
  b: V3;
  /** The way the cutting edge faces (made perpendicular to b). */
  e: V3;
  /** Body: twist (+ brings the weapon shoulder forward), lean forward, pelvis dip (m). */
  tw?: number;
  ln?: number;
  dip?: number;
  /** Easing of the stretch that arrives at this key. */
  ease?: Ease;
}

export interface Move {
  keys: MoveKey[];
  /** Seconds at the weapon's nominal speed. */
  dur: number;
  /** 0..1: when the strike lands. */
  hit: number;
  /** Blade trail window. */
  trail: [number, number];
  /** Damage and cooldown multipliers. */
  dmg: number;
  cd: number;
  /** Half-angle of the strike arc (rad) and whether every enemy in it is hit. */
  arc?: number;
  cleave?: boolean;
  /** Extra reach of this move as a fraction of the weapon's range, and the forward push (m/s) on swinging / on hitting. */
  reach?: number;
  step?: number;
  lunge?: number;
  sfx: 'slashLight' | 'slashHeavy' | 'thrust';
  /** Camera shake on hit (pilot's own strikes). */
  shake?: number;
}

export interface MoveSet {
  guard: MoveKey;
  moves: Move[];
  twoHanded?: boolean;
  /** Blade below the fist (reverse grip): the grip axis points away from the blade. */
  reverse?: boolean;
  /** Seconds after a move ends in which the next attack continues the combo. */
  chain: number;
}

const K = (t: number, p: V3, b: V3, e: V3, o: Partial<MoveKey> = {}): MoveKey => ({ t, p, b, e, ...o });

/* ── katana: fast, three cuts ── */
// ready: the fist forward and out at the hip line, the blade raised forward and out to the side (so it reads past the
// hull from the chase camera), edge down
const KATANA_GUARD = K(0, [0.42, -1.15, 1.25], [0.42, 0.62, 0.66], [0, -0.73, 0.68]);
const KATANA: MoveSet = {
  guard: KATANA_GUARD,
  chain: 0.55,
  moves: [
    {
      // diagonal cut: cocked over the shoulder, down across the body
      dur: 0.5, hit: 0.45, trail: [0.32, 0.62], dmg: 1, cd: 1, sfx: 'slashLight', step: 3, lunge: 5,
      keys: [
        K(0.3, [0.6, 0.12, 0.55], [0.28, 0.42, -0.86], [0.15, 0.85, 0.45], { tw: -0.45, ln: -0.04, ease: 'out' }),
        K(0.4, [0.05, -0.38, 1.85], [-0.3, 0.38, 0.87], [-0.5, -0.8, 0.2], { tw: 0, ln: 0.06, ease: 'in' }),
        K(0.5, [-0.95, -1.3, 1.6], [-0.66, -0.45, 0.6], [-0.4, -0.6, -0.6], { tw: 0.45, ln: 0.14, ease: 'lin' }),
        K(0.7, [-1.05, -1.45, 1.2], [-0.42, -0.7, -0.55], [-0.3, 0.5, -0.8], { tw: 0.4, ln: 0.12, ease: 'out' }),
      ],
    },
    {
      // backhand rising cut: from low inside up and out
      dur: 0.46, hit: 0.4, trail: [0.24, 0.56], dmg: 1, cd: 0.95, sfx: 'slashLight', step: 2.5, lunge: 5,
      keys: [
        K(0.24, [-0.9, -1.35, 1.25], [-0.5, -0.55, 0.65], [0.55, -0.35, 0.75], { tw: 0.35, ln: 0.08, ease: 'out' }),
        K(0.36, [-0.25, -0.8, 2.0], [0.3, 0.1, 0.95], [0.55, 0.8, -0.15], { tw: 0, ln: 0.08, ease: 'in' }),
        K(0.48, [0.62, -0.08, 1.45], [0.62, 0.66, -0.42], [0.25, 0.45, 0.85], { tw: -0.4, ln: 0, ease: 'lin' }),
        K(0.68, [0.55, 0.02, 1.15], [0.4, 0.86, -0.3], [0.1, 0.3, 0.95], { tw: -0.35, ln: -0.02, ease: 'out' }),
      ],
    },
    {
      // overhead finisher: raised behind the head, brought straight down with the whole frame
      dur: 0.62, hit: 0.5, trail: [0.38, 0.62], dmg: 1.5, cd: 1.35, sfx: 'slashHeavy', step: 5, lunge: 8, shake: 0.35,
      keys: [
        K(0.34, [-0.15, 0.85, 0.5], [-0.05, 0.28, -0.96], [0, 0.96, 0.28], { tw: -0.15, ln: -0.14, ease: 'out' }),
        K(0.44, [-0.25, 0.3, 1.95], [-0.05, 0.78, 0.62], [0, -0.62, 0.78], { tw: 0.05, ln: 0.05, ease: 'in' }),
        K(0.52, [-0.35, -1.2, 2.15], [-0.05, -0.6, 0.8], [0, -0.8, -0.6], { tw: 0.1, ln: 0.24, dip: 0.28, ease: 'lin' }),
        K(0.74, [-0.35, -1.45, 1.85], [-0.05, -0.75, 0.66], [0, -0.66, -0.75], { tw: 0.1, ln: 0.2, dip: 0.22, ease: 'out' }),
      ],
    },
  ],
};

/* ── sword (Herald's Edge, Last Light): the katana's cuts, a touch heavier ── */
const SWORD: MoveSet = { ...KATANA, moves: KATANA.moves.map((m) => ({ ...m, dur: m.dur * 1.12, sfx: m.sfx === 'slashLight' ? 'slashHeavy' : m.sfx })) };

/* ── greatblade (Ashbrand): two heavy cuts ── */
const GREAT: MoveSet = {
  guard: K(0, [0.15, -1.2, 1.25], [0.15, 0.85, 0.5], [0, -0.5, 0.86]),
  chain: 0.7,
  moves: [
    { ...KATANA.moves[0], dur: 0.7, dmg: 1, cd: 1, sfx: 'slashHeavy', lunge: 7, shake: 0.25 },
    { ...KATANA.moves[2], dur: 0.78, dmg: 1.35, cd: 1.25, sfx: 'slashHeavy', lunge: 9, shake: 0.45 },
  ],
};

/* ── spear: held mid-shaft, thrusts ── */
const SPEAR: MoveSet = {
  guard: K(0, [-0.2, -1.3, 1.2], [-0.12, 0.2, 0.97], [0, 1, 0]),
  chain: 0.5,
  moves: [
    {
      // straight thrust from the hip
      dur: 0.46, hit: 0.42, trail: [0.34, 0.5], dmg: 1, cd: 1, arc: 0.5, reach: 0.1, sfx: 'thrust', step: 3, lunge: 7,
      keys: [
        K(0.3, [0.28, -1.12, 0.2], [-0.06, 0.16, 0.98], [0, 1, 0], { tw: -0.35, ln: -0.04, ease: 'out' }),
        K(0.42, [-0.32, -0.88, 2.55], [-0.09, 0.05, 0.99], [0, 1, 0], { tw: 0.36, ln: 0.16, ease: 'in' }),
        K(0.6, [-0.3, -0.92, 2.4], [-0.09, 0.06, 0.99], [0, 1, 0], { tw: 0.3, ln: 0.13, ease: 'out' }),
      ],
    },
    {
      // high thrust: shaft raised, driven forward and down
      dur: 0.44, hit: 0.4, trail: [0.3, 0.48], dmg: 1, cd: 0.9, arc: 0.5, reach: 0.1, sfx: 'thrust', step: 3, lunge: 7,
      keys: [
        K(0.28, [0.35, -0.35, 0.35], [-0.02, -0.12, 0.99], [0, 1, 0.1], { tw: -0.3, ln: -0.06, ease: 'out' }),
        K(0.4, [-0.3, -0.55, 2.5], [-0.08, -0.2, 0.97], [0, 1, 0.2], { tw: 0.34, ln: 0.14, ease: 'in' }),
        K(0.6, [-0.28, -0.62, 2.3], [-0.08, -0.18, 0.98], [0, 1, 0.2], { tw: 0.28, ln: 0.12, ease: 'out' }),
      ],
    },
    {
      // lunge: a low crouch, then the whole frame drives the spear through
      dur: 0.66, hit: 0.48, trail: [0.38, 0.56], dmg: 1.6, cd: 1.4, arc: 0.45, reach: 0.3, sfx: 'thrust', step: 9, lunge: 12, shake: 0.35,
      keys: [
        K(0.36, [0.4, -1.35, -0.1], [-0.05, 0.1, 0.99], [0, 1, 0], { tw: -0.5, ln: 0.06, dip: 0.3, ease: 'out' }),
        K(0.48, [-0.35, -0.95, 2.7], [-0.1, 0.02, 0.99], [0, 1, 0], { tw: 0.45, ln: 0.24, dip: 0.12, ease: 'in' }),
        K(0.72, [-0.32, -1.0, 2.5], [-0.1, 0.03, 0.99], [0, 1, 0], { tw: 0.38, ln: 0.2, dip: 0.1, ease: 'out' }),
      ],
    },
  ],
};

/* ── dagger: reverse grip, blade along the forearm; quick hooks and a stab ── */
const DAGGER: MoveSet = {
  // fists up in front, the fangs hanging down and out below them, edges outward
  guard: K(0, [-0.3, -1.0, 1.35], [0.3, -0.74, -0.6], [0.9, 0.1, 0.4]),
  reverse: true,
  chain: 0.45,
  moves: [
    {
      // hooking slash: the fist punches across and the blade rakes behind it
      dur: 0.34, hit: 0.46, trail: [0.3, 0.6], dmg: 1, cd: 1, arc: 0.95, sfx: 'slashLight', step: 2, lunge: 4,
      keys: [
        K(0.26, [0.55, -0.75, 0.72], [0.4, -0.25, -0.88], [0.85, 0.1, 0.4], { tw: -0.32, ease: 'out' }),
        K(0.46, [-0.72, -0.85, 1.95], [0.6, -0.35, -0.72], [-0.2, -0.2, 0.95], { tw: 0.32, ln: 0.08, ease: 'in' }),
        K(0.64, [-1.1, -0.95, 1.45], [0.45, -0.45, -0.77], [-0.6, -0.2, 0.75], { tw: 0.36, ln: 0.08, ease: 'out' }),
      ],
    },
    {
      // icepick stab: raised high, driven down and forward
      dur: 0.38, hit: 0.48, trail: [0.32, 0.58], dmg: 1.15, cd: 1.1, arc: 0.8, sfx: 'thrust', step: 2.5, lunge: 5,
      keys: [
        K(0.3, [-0.1, 0.35, 0.95], [0.0, -0.45, 0.89], [0, 0.89, 0.45], { tw: -0.15, ln: -0.08, ease: 'out' }),
        K(0.48, [-0.35, -0.95, 2.1], [-0.05, -0.85, 0.52], [0, -0.52, -0.85], { tw: 0.22, ln: 0.16, dip: 0.1, ease: 'in' }),
        K(0.66, [-0.35, -1.05, 1.9], [-0.05, -0.9, 0.42], [0, -0.42, -0.9], { tw: 0.18, ln: 0.12, ease: 'out' }),
      ],
    },
  ],
};

/* ── longsword: two hands, wide cleaving cuts ── */
const LONG: MoveSet = {
  guard: K(0, [0.05, -1.35, 1.6], [0.05, 0.74, 0.67], [0, -0.67, 0.74]),
  twoHanded: true,
  chain: 0.7,
  moves: [
    {
      // horizontal cleave from the weapon side across the front
      dur: 0.74, hit: 0.45, trail: [0.32, 0.6], dmg: 1, cd: 1, arc: 1.35, cleave: true, sfx: 'slashHeavy', step: 4, lunge: 6, shake: 0.25,
      keys: [
        K(0.3, [0.75, -0.62, 0.95], [0.72, 0.42, -0.55], [0.4, 0.1, 0.9], { tw: -0.62, ln: -0.04, ease: 'out' }),
        K(0.4, [0.38, -0.85, 1.85], [0.86, 0.12, 0.5], [0.5, 0, -0.86], { tw: -0.2, ln: 0.06, ease: 'in' }),
        K(0.5, [-0.45, -0.9, 1.85], [-0.86, 0.05, 0.52], [0.5, 0, 0.86], { tw: 0.45, ln: 0.12, ease: 'lin' }),
        K(0.64, [-0.85, -0.98, 1.05], [-0.72, -0.02, -0.7], [-0.7, 0, 0.72], { tw: 0.62, ln: 0.12, ease: 'out' }),
      ],
    },
    {
      // rising diagonal back across, from low on the far side to high on the weapon side
      dur: 0.7, hit: 0.42, trail: [0.28, 0.58], dmg: 1.1, cd: 1, arc: 1.25, cleave: true, sfx: 'slashHeavy', step: 4, lunge: 6, shake: 0.25,
      keys: [
        K(0.26, [-0.7, -1.25, 1.2], [-0.62, -0.55, 0.56], [0.5, -0.4, 0.75], { tw: 0.5, ln: 0.12, ease: 'out' }),
        K(0.38, [-0.15, -1.0, 1.95], [-0.05, -0.15, 0.99], [0.75, 0.66, 0], { tw: 0.1, ln: 0.1, ease: 'in' }),
        K(0.5, [0.65, -0.2, 1.5], [0.62, 0.7, -0.35], [0.4, 0.05, 0.9], { tw: -0.45, ln: 0, ease: 'lin' }),
        K(0.66, [0.72, -0.05, 1.05], [0.42, 0.88, -0.22], [0.2, 0.1, 0.97], { tw: -0.5, ln: -0.04, ease: 'out' }),
      ],
    },
    {
      // overhead slam: raised high, then brought down through everything in front
      dur: 0.86, hit: 0.52, trail: [0.4, 0.62], dmg: 1.6, cd: 1.45, arc: 0.9, cleave: true, reach: 0.15, sfx: 'slashHeavy', step: 6, lunge: 9, shake: 0.6,
      keys: [
        K(0.36, [0.05, 0.55, 0.42], [0.02, 0.38, -0.92], [0, 0.92, 0.38], { tw: -0.12, ln: -0.16, ease: 'out' }),
        K(0.46, [0.05, -0.05, 1.95], [0.02, 0.72, 0.69], [0, -0.69, 0.72], { tw: 0, ln: 0.08, ease: 'in' }),
        K(0.54, [0.05, -1.35, 2.1], [0.02, -0.55, 0.83], [0, -0.83, -0.55], { tw: 0.05, ln: 0.3, dip: 0.38, ease: 'lin' }),
        K(0.78, [0.05, -1.5, 1.85], [0.02, -0.66, 0.75], [0, -0.75, -0.66], { tw: 0.05, ln: 0.26, dip: 0.3, ease: 'out' }),
      ],
    },
  ],
};

export const MOVE_SETS: Partial<Record<BladeStyle, MoveSet>> = { katana: KATANA, sword: SWORD, greatblade: GREAT, spear: SPEAR, dagger: DAGGER, longsword: LONG };

/** Hand-held blade styles: every other melee weapon is built into the forearm. */
export function moveSetFor(blade: BladeStyle | undefined): MoveSet | null {
  return (blade && MOVE_SETS[blade]) || null;
}

/** Duration scale of a weapon's moves: faster weapons cut faster (gently: the moves keep their character). */
export function moveSpeed(fireRate: number, set: MoveSet): number {
  const nominal = set === LONG ? 0.62 : set === GREAT ? 0.75 : set === SPEAR ? 0.85 : set === DAGGER ? 2.4 : set === SWORD ? 1.0 : 1.45;
  return THREE.MathUtils.clamp(Math.pow(nominal / Math.max(0.1, fireRate), 0.5), 0.7, 1.4);
}

/* ───────────── evaluation ───────────── */

export interface GripPose {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  tw: number;
  ln: number;
  dip: number;
}

const _b = new THREE.Vector3();
const _e = new THREE.Vector3();
const _x = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _p3 = new THREE.Vector3();

function ease(k: number, e: Ease | undefined): number {
  switch (e) {
    case 'in': return k * k * k;
    case 'out': return 1 - (1 - k) ** 3;
    case 'lin': return k;
    default: return k * k * (3 - 2 * k);
  }
}

/** Orientation of the grip for a key (side-mirrored); reverse grips point the grip axis away from the blade. */
function keyQuat(k: MoveKey, side: number, reverse: boolean, out: THREE.Quaternion): THREE.Quaternion {
  _b.set(k.b[0] * side, k.b[1], k.b[2]).normalize();
  if (reverse) _b.negate();
  _e.set(k.e[0] * side, k.e[1], k.e[2]);
  _e.addScaledVector(_b, -_e.dot(_b));
  if (_e.lengthSq() < 1e-6) _e.set(0, 0, 1).addScaledVector(_b, -_b.z);
  _e.normalize();
  _x.crossVectors(_b, _e);
  _m.makeBasis(_x, _b, _e);
  return out.setFromRotationMatrix(_m);
}

function keyPos(k: MoveKey, side: number, scale: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(k.p[0] * side * scale, k.p[1] * scale, k.p[2] * scale);
}

/**
 * The grip pose `u` (0..1) through `move` (or the guard when move is null), mirrored for `side` and scaled by `scale`.
 * Positions follow a Catmull-Rom curve through the keys with per-stretch easing; orientations are slerped.
 */
export function evalMove(set: MoveSet, move: Move | null, u: number, side: number, scale: number, out: GripPose): GripPose {
  const rev = !!set.reverse;
  const g = set.guard;
  if (!move) {
    keyPos(g, side, scale, out.p);
    keyQuat(g, side, rev, out.q);
    out.tw = out.ln = out.dip = 0;
    return out;
  }
  const keys = move.keys;
  const n = keys.length;
  // the guard opens and closes every move
  const at = (i: number): MoveKey => (i <= 0 || i > n ? g : keys[i - 1]);
  const tAt = (i: number) => (i <= 0 ? 0 : i > n ? 1 : keys[i - 1].t);
  let i = 1;
  while (i <= n && u > tAt(i)) i++;
  // segment from key i-1 to key i
  const a = at(i - 1), b = at(i);
  const t0 = tAt(i - 1), t1 = tAt(i);
  const k = ease(THREE.MathUtils.clamp((u - t0) / Math.max(1e-4, t1 - t0), 0, 1), i > n ? 'io' : b.ease);
  // Catmull-Rom through the neighbours
  const p0 = keyPos(at(i - 2), side, scale, _p0), p1 = keyPos(a, side, scale, _p1);
  const p2 = keyPos(b, side, scale, _p2), p3 = keyPos(at(i + 1), side, scale, _p3);
  const k2 = k * k, k3 = k2 * k;
  out.p.set(0, 0, 0)
    .addScaledVector(p0, -0.5 * k3 + k2 - 0.5 * k)
    .addScaledVector(p1, 1.5 * k3 - 2.5 * k2 + 1)
    .addScaledVector(p2, -1.5 * k3 + 2 * k2 + 0.5 * k)
    .addScaledVector(p3, 0.5 * k3 - 0.5 * k2);
  keyQuat(a, side, rev, _qa);
  keyQuat(b, side, rev, _qb);
  out.q.slerpQuaternions(_qa, _qb, k);
  const lerp = (x: number | undefined, y: number | undefined) => (x ?? 0) + ((y ?? 0) - (x ?? 0)) * k;
  out.tw = lerp(a.tw, b.tw);
  out.ln = lerp(a.ln, b.ln);
  out.dip = lerp(a.dip, b.dip);
  return out;
}
