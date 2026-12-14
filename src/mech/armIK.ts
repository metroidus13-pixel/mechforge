import * as THREE from 'three';

/*
 * Analytic two-bone IK for a mech arm.
 *
 * The rig (see MechModel.buildArm): a shoulder joint with yaw then pitch (Euler 'YXZ'), an upper arm hanging from it
 * at a fixed rest pitch, an elbow hinge about X and a forearm ending in the wrist pivot. The elbow only bends in the
 * joint's YZ plane, so the elbow angle follows from the distance to the target (law of cosines) and yaw/pitch then
 * turn that plane onto the target. A three-axis wrist matches the hand's orientation exactly.
 */

export interface ArmChain {
  /** Shoulder to elbow. */
  U: number;
  /** Upper arm rest pitch (MechModel restUpper). */
  rest: number;
  /** Wrist pivot in elbow space (x = 0). */
  wy: number;
  wz: number;
}

export interface ArmAngles { yaw: number; pitch: number; elbow: number }

/** Longest reach from the shoulder joint to the wrist pivot. */
export function armReach(c: ArmChain): number {
  return c.U + Math.hypot(c.wy, c.wz);
}

/**
 * Joint yaw/pitch and elbow angle (elbow.rotation.x) that put the wrist pivot at `t`, given in the joint's parent
 * space relative to the joint. Out-of-reach targets stretch the arm straight at them. Returns how far (m) the wrist
 * falls short of the target (0 when reached).
 */
export function solveArm(c: ArmChain, t: THREE.Vector3, out: ArmAngles): number {
  const U = c.U, r = c.rest;
  // in the joint's YZ plane, as complex numbers y + iz: elbow E, wrist offset w (rotated by the elbow's total angle)
  const Ey = -U * Math.cos(r), Ez = -U * Math.sin(r);
  const wl = Math.hypot(c.wy, c.wz);
  const argE = Math.atan2(Ez, Ey), argW = Math.atan2(c.wz, c.wy);
  const d = t.length();
  const dd = THREE.MathUtils.clamp(d, Math.abs(U - wl) + 0.02, U + wl - 0.002);
  // |E + w e^{i phi}|^2 = U^2 + wl^2 + 2 U wl cos(phi + argW - argE): take the bent (not hyper-extended) root
  const cs = THREE.MathUtils.clamp((dd * dd - U * U - wl * wl) / (2 * U * wl), -1, 1);
  const phi = argE - argW - Math.acos(cs);
  out.elbow = phi - r;
  const Wy = Ey + c.wy * Math.cos(phi) - c.wz * Math.sin(phi);
  const Wz = Ez + c.wy * Math.sin(phi) + c.wz * Math.cos(phi);
  const h = Math.hypot(t.x, t.z);
  out.yaw = Math.atan2(t.x, t.z);
  out.pitch = Math.atan2(h, t.y) - Math.atan2(Wz, Wy);
  return Math.max(0, d - dd);
}

const _qj = new THREE.Quaternion();
const _qe = new THREE.Quaternion();
const _ej = new THREE.Euler(0, 0, 0, 'YXZ');
const _X = new THREE.Vector3(1, 0, 0);

/**
 * Local wrist rotation that gives the hand the orientation `hand` (in the joint's parent space), once the arm is
 * posed with `a`: the inverse of the forearm's orientation times the hand's.
 */
export function wristFor(c: ArmChain, a: ArmAngles, hand: THREE.Quaternion, out: THREE.Quaternion): THREE.Quaternion {
  _qj.setFromEuler(_ej.set(a.pitch, a.yaw, 0, 'YXZ'));
  _qe.setFromAxisAngle(_X, c.rest + a.elbow);
  _qj.multiply(_qe);
  return out.copy(_qj).invert().multiply(hand);
}
