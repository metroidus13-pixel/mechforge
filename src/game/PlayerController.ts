import * as THREE from 'three';
import type { Input } from '../engine/Input';
import type { CameraRig } from './CameraRig';
import type { Mech, MechCommand } from './Mech';
import { emptyCommand } from './Mech';
import { audio } from '../engine/AudioEngine';

/** Translates keyboard/mouse input into mech commands. */
export class PlayerController {
  readonly cmd: MechCommand = emptyCommand();
  private right = new THREE.Vector3();
  private lastT = performance.now();
  /** Baby mode setting: enables the Q lock-on. */
  babyMode = false;
  /** Keyboard fire setting: F fires primary, G fires secondary. */
  keyFire = false;
  /** Lock-on currently engaged (Q). */
  lockOn = false;

  constructor(private input: Input, private rig: CameraRig) {}

  update(mech: Mech, enemies: Mech[]): MechCommand {
    const inp = this.input;
    const c = this.cmd;
    const m = inp.consumeMouse();
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastT) / 1000);
    this.lastT = now;
    if (inp.locked) this.rig.rotate(m.dx, m.dy, inp.sensitivity);
    if (this.babyMode) {
      if (inp.wasPressed('KeyQ')) {
        this.lockOn = !this.lockOn;
        // lock on: always start from the nearest enemy the camera is facing
        if (this.lockOn) { mech.lockTarget = null; this.cycleList = []; this.cycleTarget(mech, enemies); }
        if (this.lockOn && !mech.lockTarget) this.lockOn = false; // nothing to lock onto
        audio.play('ui');
      }
      if (this.lockOn) {
        // the locked target died: move on to the next one, or release when none are left
        if (!mech.lockTarget || !mech.lockTarget.alive) { mech.lockTarget = null; this.cycleTarget(mech, enemies); }
        if (mech.lockTarget && mech.alive) this.rig.trackTarget(mech.lockTarget.center, dt);
        else this.lockOn = false;
      }
    } else this.lockOn = false;
    if (m.wheel) this.rig.zoom(m.wheel);

    let f = 0, r = 0;
    if (inp.isDown('KeyW')) f += 1;
    if (inp.isDown('KeyS')) f -= 1;
    if (inp.isDown('KeyD')) r += 1;
    if (inp.isDown('KeyA')) r -= 1;
    f += inp.moveAxis.y;
    r += inp.moveAxis.x;
    const yaw = this.rig.yaw;
    this.rig.getRight(this.right);
    c.move.set(Math.sin(yaw) * f + this.right.x * r, Math.cos(yaw) * f + this.right.z * r);
    if (c.move.lengthSq() > 1) c.move.normalize();

    // touch aim assist: while firing, gently pull the aim onto a target that is already near the crosshair
    if (inp.touch && !this.lockOn && mech.alive && (inp.mouseDown(0) || inp.mouseDown(2))) {
      const t = mech.lockTarget && mech.lockTarget.alive ? mech.lockTarget : null;
      if (t) {
        const cam = this.rig.cameraPosition;
        const to = this.right.subVectors(t.center, cam).normalize();
        const fwd = this.rig.forward;
        if (to.dot(fwd) > Math.cos(0.18)) this.rig.trackTarget(t.center, dt, 2.5);
      }
    }
    c.aimPoint.copy(this.rig.aimPoint);
    c.firePrimary = inp.locked && (inp.mouseDown(0) || (this.keyFire && inp.isDown('KeyF')));
    c.fireSecondary = inp.locked && (inp.mouseDown(2) || (this.keyFire && inp.isDown('KeyG')));
    c.boost = inp.isDown('ShiftLeft') || inp.isDown('ShiftRight');
    c.jump = inp.wasPressed('Space');
    c.jumpHeld = inp.isDown('Space');
    c.reload = inp.wasPressed('KeyR');

    if (inp.wasPressed('Tab')) this.cycleTarget(mech, enemies);
    if (mech.lockTarget && !mech.lockTarget.alive) mech.lockTarget = null;
    // auto-target whatever is under the crosshair when nothing is selected
    if (!mech.lockTarget && this.rig.aimHitMech >= 0) {
      const t = enemies.find((e) => e.id === this.rig.aimHitMech && e.alive);
      if (t) mech.lockTarget = t;
    }
    return c;
  }

  private cycleList: Mech[] = [];
  private cycleAt = -1e9;

  /**
   * Lock / Tab: the nearest enemy in front of the camera first, then each press moves to the next nearest.
   * The order is kept for a few seconds of presses, so the camera turning toward a target can't reshuffle it
   * (that made it bounce between the two nearest and never reach the third).
   */
  private cycleTarget(mech: Mech, enemies: Mech[]): void {
    const alive = enemies.filter((e) => e.alive);
    if (!alive.length) return;
    const now = performance.now();
    const stale = now - this.cycleAt > 4000 || this.cycleList.some((e) => !e.alive) || (mech.lockTarget && !this.cycleList.includes(mech.lockTarget));
    if (stale || !this.cycleList.length) {
      const yaw = this.rig.yaw;
      const cam = this.rig.cameraPosition;
      const range = Math.max(250, mech.stats.sensorRange * 1.2);
      const byDist = (list: Mech[]) => list.map((e) => ({ e, d: e.position.distanceTo(mech.position) })).sort((a, b) => a.d - b.d).map((x) => x.e);
      const inView = alive.filter((e) => {
        const a = Math.atan2(e.position.x - cam.x, e.position.z - cam.z);
        const off = Math.abs(Math.atan2(Math.sin(a - yaw), Math.cos(a - yaw)));
        return off < 0.85 && e.position.distanceTo(mech.position) < range;
      });
      this.cycleList = byDist(inView.length ? inView : alive);
    }
    const idx = mech.lockTarget ? this.cycleList.indexOf(mech.lockTarget) : -1;
    mech.lockTarget = this.cycleList[(idx + 1) % this.cycleList.length];
    mech.lockProgress = 0;
    this.cycleAt = now;
    audio.play('ui');
  }
}
