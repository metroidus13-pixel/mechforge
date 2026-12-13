import * as THREE from 'three';
import type { Physics } from '../physics/Physics';
import type { Mech } from './Mech';

/** Smooth over-the-shoulder third-person camera with independent aiming, collision and shake. */
export class CameraRig {
  yaw = 0;
  pitch = 0.08;
  distance = 1;
  private targetDistance = 1;
  private pivot = new THREE.Vector3();
  private smoothPivot = new THREE.Vector3();
  private initialized = false;
  private fwd = new THREE.Vector3();
  private right = new THREE.Vector3();
  private desired = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private noiseT = 0;
  /** Collision-limited boom length, eased: pulls in fast when something blocks the view, eases back out slowly. */
  private boom = -1;
  readonly aimPoint = new THREE.Vector3();
  aimHitMech = -1;
  aimDistance = 100;
  /** View punch (recoil, hits): damped springs on view pitch/yaw. Visual only: the aim ray ignores it. */
  private punchP = 0;
  private punchPV = 0;
  private punchY = 0;
  private punchYV = 0;
  /** Landing dip of the camera (metres), a damped spring. */
  private dip = 0;
  private dipV = 0;
  private baseFov: number;
  private fovAdd = 0;
  private origin = new THREE.Vector3();

  constructor(private camera: THREE.PerspectiveCamera) {
    this.camera.rotation.order = 'YXZ';
    this.baseFov = camera.fov;
  }

  /** Kick the view: pitch > 0 tips it up (recoil), yaw > 0 turns it left. Recovers in about a fifth of a second. */
  kick(pitch: number, yaw = 0): void {
    this.punchPV += pitch;
    this.punchYV += yaw;
  }

  /** Back to the normal field of view at once (cutscenes take over the camera). */
  resetFov(): void {
    this.fovAdd = 0;
    this.punchP = this.punchPV = this.punchY = this.punchYV = this.dip = this.dipV = 0;
    if (this.camera.fov !== this.baseFov) { this.camera.fov = this.baseFov; this.camera.updateProjectionMatrix(); }
  }

  rotate(dx: number, dy: number, sens: number): void {
    this.yaw -= dx * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * sens, -0.55, 0.85);
  }

  zoom(steps: number): void {
    this.targetDistance = THREE.MathUtils.clamp(this.targetDistance + steps * 0.12, 0.6, 1.8);
  }

  /** Lock-on aim assist: turn the view smoothly so the crosshair sits on `point`. */
  trackTarget(point: THREE.Vector3, dt: number, rate = 9): void {
    const d = this.tmp.subVectors(point, this.camera.position);
    const yaw = Math.atan2(d.x, d.z);
    const pitch = THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -0.55, 0.85);
    const k = 1 - Math.exp(-dt * rate);
    this.yaw += Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)) * k;
    this.pitch += (pitch - this.pitch) * k;
  }

  get cameraPosition(): THREE.Vector3 { return this.camera.position; }
  /** Current view direction (unit vector). */
  get forward(): THREE.Vector3 {
    const cp = Math.cos(this.pitch);
    return this.fwd.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);
  }

  getRight(out: THREE.Vector3): THREE.Vector3 {
    return out.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
  }

  update(dt: number, mech: Mech, physics: Physics, shake: number): void {
    const h = mech.model.height;
    this.distance += (this.targetDistance - this.distance) * Math.min(1, dt * 6);
    const dist = h * 1.45 * this.distance + 3;
    const shoulder = h * 0.42;
    this.pivot.set(mech.position.x, mech.position.y + h * 1.02, mech.position.z);
    if (!this.initialized) {
      this.smoothPivot.copy(this.pivot);
      this.yaw = mech.heading;
      this.initialized = true;
    }
    // critically-damped-ish follow: tight horizontally, softer vertically to absorb gait bob and jumps
    const kx = 1 - Math.exp(-dt * 14);
    const ky = 1 - Math.exp(-dt * 7);
    this.smoothPivot.x += (this.pivot.x - this.smoothPivot.x) * kx;
    this.smoothPivot.z += (this.pivot.z - this.smoothPivot.z) * kx;
    this.smoothPivot.y += (this.pivot.y - this.smoothPivot.y) * ky;

    const cp = Math.cos(this.pitch);
    this.fwd.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);
    this.getRight(this.right);

    // shoulder offset, then pull back; collide against level geometry
    const shoulderPos = this.tmp.copy(this.smoothPivot).addScaledVector(this.right, shoulder);
    const sideHit = physics.raycast(this.smoothPivot, this.right, shoulder + 0.5, undefined, true);
    if (sideHit) shoulderPos.copy(this.smoothPivot).addScaledVector(this.right, Math.max(0, sideHit.distance - 0.6));
    const back = this.desired.copy(this.fwd).negate();
    const hit = physics.raycast(shoulderPos, back, dist, undefined, true);
    const want = hit ? Math.max(1.5, hit.distance - 0.6) : dist;
    if (this.boom < 0) this.boom = want;
    this.boom += (want - this.boom) * (1 - Math.exp(-dt * (want < this.boom ? 22 : 3.5)));
    const d = Math.min(this.boom, want);
    this.camera.position.copy(shoulderPos).addScaledVector(back, d);
    if (this.camera.position.y < 0.6) this.camera.position.y = 0.6;

    // landing: the view drops with the frame and springs back
    if (mech.landEvent > 0) this.dipV -= mech.landEvent * 2.4;
    // springs (sub-stepped for long frames)
    const sdt = Math.min(dt, 1 / 30);
    this.punchPV += (-420 * this.punchP - 2 * 0.62 * 20.5 * this.punchPV) * sdt;
    this.punchP += this.punchPV * sdt;
    this.punchYV += (-420 * this.punchY - 2 * 0.62 * 20.5 * this.punchYV) * sdt;
    this.punchY += this.punchYV * sdt;
    this.dipV += (-90 * this.dip - 2 * 0.6 * 9.5 * this.dipV) * sdt;
    this.dip = THREE.MathUtils.clamp(this.dip + this.dipV * sdt, -0.8, 0.3);
    this.camera.position.y += this.dip;
    // speed: a few degrees wider while boosting or dashing, eased so it never pops
    const hs = mech.horizontalSpeed;
    const wantFov = mech.alive && (mech.boosting || hs > mech.stats.speed * 1.25) ? Math.min(7, 4 + (hs - mech.stats.speed) * 0.12) : 0;
    this.fovAdd += (wantFov - this.fovAdd) * (1 - Math.exp(-dt * (wantFov > this.fovAdd ? 5 : 3)));
    const fov = this.baseFov + this.fovAdd;
    if (Math.abs(fov - this.camera.fov) > 0.01) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }

    this.camera.rotation.set(this.pitch + this.punchP, this.yaw + Math.PI + this.punchY, 0);
    // shake: smooth noise
    if (shake > 0.001) {
      this.noiseT += dt * 30;
      const s = shake * shake * 0.6;
      this.camera.position.x += Math.sin(this.noiseT * 1.3) * s;
      this.camera.position.y += Math.sin(this.noiseT * 1.7 + 1) * s;
      this.camera.rotation.z += Math.sin(this.noiseT * 2.1) * s * 0.03;
    }
    this.camera.updateMatrixWorld();

    // aim ray through the crosshair: built from the steady view direction, so view punch and shake never move the aim
    this.tmp.copy(this.forward);
    const origin = this.origin.copy(this.camera.position).addScaledVector(this.tmp, d * 0.95);
    const aimHit = physics.raycast(origin, this.tmp, 900, mech.collider);
    if (aimHit) {
      this.aimPoint.copy(aimHit.point);
      this.aimHitMech = aimHit.owner.kind === 'mech' ? aimHit.owner.id : -1;
      this.aimDistance = aimHit.distance + d * 0.95;
    } else {
      this.aimPoint.copy(origin).addScaledVector(this.tmp, 900);
      this.aimHitMech = -1;
      this.aimDistance = 900;
    }
  }
}
