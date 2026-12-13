import { DIFFICULTY } from '../data/difficulty';
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { Loadout } from '../mech/types';
import { computeMechStats, type MechStats } from '../mech/stats';
import { MechModel } from '../mech/MechModel';
import { WeaponSystem } from '../weapons/WeaponSystem';
import type { Physics } from '../physics/Physics';
import type { CombatContext } from './CombatContext';
import { audio } from '../engine/AudioEngine';

/** Per-frame intent for a mech, produced by the player controller or the AI. */
export interface MechCommand {
  move: THREE.Vector2; // world-space x/z direction, length 0..1
  aimPoint: THREE.Vector3;
  firePrimary: boolean;
  fireSecondary: boolean;
  boost: boolean;
  jump: boolean; // edge-triggered jump / dash
  jumpHeld: boolean;
  reload: boolean;
}

export function emptyCommand(): MechCommand {
  return { move: new THREE.Vector2(), aimPoint: new THREE.Vector3(), firePrimary: false, fireSecondary: false, boost: false, jump: false, jumpHeld: false, reload: false };
}

const UP = new THREE.Vector3(0, 1, 0);
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * A combat mech: rigged model + kinematic character physics + derived stats + runtime resources
 * (structure, armour, energy, heat) + weapons. Used for both the player and AI.
 */
export class Mech {
  readonly model: MechModel;
  readonly stats: MechStats;
  readonly weapons: WeaponSystem;
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  private capsuleOffset: number;

  structure: number;
  armor: number;
  energy: number;
  heat = 0;
  /** Expedition buffs: outgoing damage, damage taken, speed and cooling multipliers. */
  outMult = 1;
  takenMult = 1;
  speedMult = 1;
  coolMult = 1;
  overheated = false;
  alive = true;

  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  /** Invisible walls: when set, the frame can't move to a point where this returns false. */
  confine: ((x: number, z: number) => boolean) | null = null;
  /** Expedition bosses take no damage until their fight starts. */
  bossShield = false;
  private impulse = new THREE.Vector3();
  heading = 0; // legs yaw
  torsoYaw = 0; // world yaw of torso
  aimPitch = 0;
  readonly aimPoint = new THREE.Vector3();
  grounded = true;
  airborne = false;
  boosting = false;
  private boostLock = false;
  private dashCooldown = 0;
  private jetFuel = 1;
  lastDamageTime = -100;
  lastAttacker: Mech | null = null;
  lockTarget: Mech | null = null;
  lockProgress = 0;
  private wasGrounded = true;
  private fireTimer = 0;
  kills = 0;
  /** Incoming damage multiplier (boss shields). */
  damageMult = 1;
  /** Duel opponent driven by network state instead of local physics. */
  remote = false;
  /** Co-op guest: an enemy run by the host's game (its id there). */
  npc = false;
  netId = -1;
  /** Latest network target for a remote mech. */
  readonly netPos = new THREE.Vector3();
  netHeading = 0;
  netGrounded = true;
  damageDealt = 0;

  constructor(
    readonly id: number,
    readonly team: 0 | 1,
    readonly loadout: Loadout,
    readonly callsign: string,
    readonly isPlayer: boolean,
    physics: Physics,
    spawn: THREE.Vector3,
    heading: number,
    scale = 1,
  ) {
    this.stats = computeMechStats(loadout);
    this.model = new MechModel(loadout, scale);
    this.weapons = new WeaponSystem(this);
    this.structure = this.stats.structure;
    this.armor = this.stats.armor;
    this.energy = this.stats.energyCapacity;
    const r = this.model.radius;
    const halfH = Math.max(0.5, this.model.height / 2 - r);
    this.capsuleOffset = halfH + r;
    const pb = physics.createMechBody(id, spawn, r, halfH);
    this.body = pb.body;
    this.collider = pb.collider;
    this.controller = pb.controller;
    this.position.copy(spawn);
    this.heading = this.torsoYaw = heading;
    this.model.root.position.copy(spawn);
    this.model.root.rotation.y = heading;
    this.aimPoint.copy(spawn).add(new THREE.Vector3(Math.sin(heading), 0.3, Math.cos(heading)).multiplyScalar(50));
  }

  get center(): THREE.Vector3 {
    return this._center.set(this.position.x, this.position.y + this.model.height * 0.55, this.position.z);
  }
  private _center = new THREE.Vector3();

  get horizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  /** Scale this frame's structure (contract modifier). */
  reinforce(mult: number): void {
    (this.stats as { structure: number }).structure = Math.round(this.stats.structure * mult);
    this.structure = this.stats.structure;
  }

  get healthFraction(): number {
    return this.structure / this.stats.structure;
  }

  get lockedTarget(): Mech | null {
    return this.lockTarget && this.lockTarget.alive && this.lockProgress >= this.stats.lockTime ? this.lockTarget : null;
  }

  torsoForward(out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.sin(this.torsoYaw), 0, Math.cos(this.torsoYaw));
  }

  addHeat(h: number): void {
    this.heat += h;
    this.fireTimer = 0;
    if (this.heat >= this.stats.heatCapacity && !this.overheated) {
      this.overheated = true;
      this.heat = this.stats.heatCapacity;
      if (this.isPlayer) audio.play('overheat');
    }
  }

  push(dir: THREE.Vector3, strength: number): void {
    this.impulse.addScaledVector(dir, strength);
  }

  /** Damage pipeline: deflector shield → armour (with resistance) → structure. */
  applyDamage(amount: number, attacker: Mech | null, point: THREE.Vector3, ctx: CombatContext, raw = false): void {
    if (!this.alive || amount <= 0) return;
    if (this.remote) {
      // the opponent's own game is authoritative for its health; show the hit here only
      const shown = amount * (1 - this.stats.armorResist);
      // co-op: our hits on the host's enemies are sent to the host, who applies them
      if (this.npc && attacker?.isPlayer) ctx.onNetHit?.(this, amount * attacker.outMult * attacker.stats.damageMul);
      if (attacker) attacker.damageDealt += shown;
      ctx.onDamage(this, shown, attacker, point);
      return;
    }
    if (this.bossShield) {
      // a boss can't be hurt until you step into its arena and it wakes
      ctx.effects.sparks(point, new THREE.Vector3(0, 1, 0), 6, '#7fd0ff', 8);
      return;
    }
    amount *= this.damageMult * this.takenMult;
    if (attacker && !raw) amount *= attacker.outMult * attacker.stats.damageMul;
    if (this.stats.lastStand > 0 && this.structure < this.stats.structure * 0.35) amount *= 1 - this.stats.lastStand;
    // AI opponents hit a little softer (difficulty tuning); duel opponents are unaffected
    if (this.isPlayer && attacker && !attacker.isPlayer && (!attacker.remote || attacker.npc)) amount *= DIFFICULTY.enemyDamage;
    amount = Math.min(amount, (this.armor + this.structure) / Math.max(0.5, 1 - this.stats.armorResist) + 1);
    let dmg = amount;
    if (this.stats.shieldFactor > 0 && this.energy > 5) {
      const absorbed = dmg * this.stats.shieldFactor;
      const cost = absorbed * 0.6;
      const take = Math.min(cost, this.energy);
      this.energy -= take;
      dmg -= absorbed * (take / cost);
    }
    if (this.armor > 0) {
      const toArmor = dmg * (1 - this.stats.armorResist);
      if (toArmor <= this.armor) {
        this.armor -= toArmor;
        dmg = 0;
      } else {
        const overflow = (toArmor - this.armor) / (1 - this.stats.armorResist);
        this.armor = 0;
        dmg = overflow;
      }
    }
    this.structure -= dmg;
    this.lastDamageTime = ctx.time;
    if (attacker) {
      this.lastAttacker = attacker;
      attacker.damageDealt += amount;
    }
    ctx.onDamage(this, amount, attacker, point);
    if (this.structure <= 0) {
      this.structure = 0;
      this.destroy(ctx, attacker);
    }
  }

  /** Destroy a remote mech when its owner reports it dead. */
  forceDestroy(ctx: CombatContext, attacker: Mech | null): void {
    if (!this.alive) return;
    this.structure = 0;
    this.destroy(ctx, attacker);
  }

  private destroy(ctx: CombatContext, attacker: Mech | null): void {
    this.alive = false;
    if (attacker && attacker !== this) attacker.kills++;
    const c = this.center.clone();
    ctx.effects.explosion(c, 5);
    setTimeout(() => ctx.effects.explosion(c.clone().add(new THREE.Vector3(1.5, 1, 0)), 3), 180);
    setTimeout(() => ctx.effects.explosion(c.clone().add(new THREE.Vector3(-1, -1.5, 1)), 3.5), 380);
    audio.play('mechDeath', c, 1.4);
    ctx.effects.addShake(1.0, c);

    // Break the model into physically simulated chunks.
    this.model.root.updateMatrixWorld(true);
    const scene = this.model.root.parent;
    const box = new THREE.Box3();
    const size = new THREE.Vector3();
    for (const part of this.model.debrisParts) {
      if (!scene) break;
      box.setFromObject(part);
      box.getSize(size);
      const centerW = box.getCenter(new THREE.Vector3());
      scene.attach(part);
      // re-center the object's pivot at its bounding box so the collider matches
      const offset = new THREE.Vector3().subVectors(part.position, centerW);
      const holder = new THREE.Group();
      holder.position.copy(centerW);
      scene.add(holder);
      holder.attach(part);
      part.position.copy(offset.applyQuaternion(holder.quaternion.clone().invert()));
      const out = new THREE.Vector3().subVectors(centerW, c).setY(0).normalize().multiplyScalar(5 + Math.random() * 6);
      out.y = 6 + Math.random() * 8;
      const torque = new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
      ctx.physics.addDebris(holder, size.multiplyScalar(0.4), out, torque, 10 + Math.random() * 4);
      darken(part);
    }
    this.model.root.visible = false;
    ctx.physics.world.removeCollider(this.collider, false);
    ctx.onDestroyed(this, attacker);
  }

  /** Movement, resources and animation. */
  update(dt: number, cmd: MechCommand, ctx: CombatContext): void {
    if (!this.alive) return;
    const s = this.stats;

    // ── resources ──
    this.fireTimer += dt;
    const coolMul = this.overheated ? 1.6 : this.fireTimer > 1 ? 1.35 : 1;
    this.heat = Math.max(0, this.heat - s.cooling * coolMul * this.coolMult * dt);
    if (this.overheated && this.heat <= s.heatCapacity * 0.35) this.overheated = false;

    const wantsBoost = cmd.boost && cmd.move.lengthSq() > 0.01 && !this.boostLock;
    this.boosting = wantsBoost && this.energy > 0;
    if (this.boosting) {
      this.energy -= s.boostCost * dt;
      if (this.energy <= 0) {
        this.energy = 0;
        this.boostLock = true;
      }
    } else {
      this.energy = Math.min(s.energyCapacity, this.energy + Math.max(1, s.energyRegen) * dt);
    }
    if (this.boostLock && this.energy > s.energyCapacity * 0.25) this.boostLock = false;
    if (s.repairRate > 0 && ctx.time - this.lastDamageTime > 4) this.structure = Math.min(s.structure, this.structure + s.repairRate * dt);

    // ── aiming ──
    this.aimPoint.copy(cmd.aimPoint);
    const toAim = new THREE.Vector3().subVectors(this.aimPoint, this.position);
    const aimYaw = Math.atan2(toAim.x, toAim.z);
    const twistSpeed = Math.max(1.6, s.turnRate * 1.8);
    const dy = wrapAngle(aimYaw - this.torsoYaw);
    this.torsoYaw = wrapAngle(this.torsoYaw + THREE.MathUtils.clamp(dy, -twistSpeed * dt, twistSpeed * dt));
    const muzzleHeight = this.position.y + this.model.hipHeight + 1.5;
    const horiz = Math.hypot(toAim.x, toAim.z);
    const targetPitch = Math.atan2(this.aimPoint.y - muzzleHeight, Math.max(1, horiz));
    this.aimPitch += (targetPitch - this.aimPitch) * Math.min(1, dt * 10);

    let jetting = false;
    if (this.remote) {
      // follow the network state smoothly; snap if far behind (teleport, lag spike)
      const k = Math.min(1, dt * 14);
      if (this.position.distanceTo(this.netPos) > 12) this.position.copy(this.netPos);
      else this.position.lerp(this.netPos, k);
      this.heading = wrapAngle(this.heading + wrapAngle(this.netHeading - this.heading) * k);
      this.grounded = this.netGrounded;
      this.airborne = !this.grounded;
      this.body.setNextKinematicTranslation({ x: this.position.x, y: this.position.y + this.capsuleOffset, z: this.position.z });
      jetting = !this.grounded && this.velocity.y > 0;
    } else {
      // ── locomotion ──
      const overheatSlow = this.overheated ? 0.7 : 1;
      const maxSpeed = (this.boosting ? s.boostSpeed : s.speed) * overheatSlow * this.speedMult;
      const mv = cmd.move;
      const moveLen = Math.min(1, mv.length());
      const desired = new THREE.Vector3(mv.x, 0, mv.y);
      if (moveLen > 0) desired.normalize().multiplyScalar(maxSpeed * moveLen);
      const accel = s.acceleration * (this.grounded ? 1 : 0.25) * (this.boosting ? 1.4 : 1);
      const dv = new THREE.Vector3(desired.x - this.velocity.x, 0, desired.z - this.velocity.z);
      const dvLen = dv.length();
      if (dvLen > 0) dv.multiplyScalar(Math.min(1, (accel * dt) / dvLen));
      this.velocity.x += dv.x;
      this.velocity.z += dv.z;

      // legs heading: face movement, walk backwards when moving away from aim, respect twist limit
      let targetHeading = this.heading;
      if (moveLen > 0.1) {
        const moveYaw = Math.atan2(mv.x, mv.y);
        const diff = wrapAngle(moveYaw - this.torsoYaw);
        targetHeading = Math.abs(diff) > 1.75 ? wrapAngle(moveYaw + Math.PI) : moveYaw;
      }
      const twist = wrapAngle(this.torsoYaw - targetHeading);
      if (Math.abs(twist) > s.twistLimit) targetHeading = wrapAngle(this.torsoYaw - Math.sign(twist) * s.twistLimit);
      const dh = wrapAngle(targetHeading - this.heading);
      const turn = s.turnRate * dt * (this.grounded ? 1 : 0.4);
      this.heading = wrapAngle(this.heading + THREE.MathUtils.clamp(dh, -turn, turn));

      // jump / dash
      this.dashCooldown -= dt;
      if (cmd.jump) {
        if (s.mobility === 'jump' && this.grounded && this.energy >= 12) {
          this.velocity.y = s.jumpPower;
          this.energy -= 12;
          this.jetFuel = 1;
          audio.play('jump', this.position, this.isPlayer ? 0.9 : 0.6);
          ctx.effects.dust(this.position, 2.2, 10);
        } else if (s.mobility === 'dash' && this.dashCooldown <= 0 && this.energy >= 18) {
          const dir = moveLen > 0.1 ? new THREE.Vector3(mv.x, 0, mv.y).normalize() : new THREE.Vector3(Math.cos(this.torsoYaw), 0, -Math.sin(this.torsoYaw));
          this.velocity.x = dir.x * s.boostSpeed * 1.9;
          this.velocity.z = dir.z * s.boostSpeed * 1.9;
          if (this.grounded) this.velocity.y = 3.5;
          this.energy -= 18;
          this.dashCooldown = 1.1;
          audio.play('dash', this.position, this.isPlayer ? 1 : 0.6);
          ctx.effects.dust(this.position, 1.8, 8);
        }
      }
      // jump jets: holding jump keeps thrusting while fuel lasts
      if (s.mobility === 'jump' && cmd.jumpHeld && !this.grounded && this.jetFuel > 0 && this.energy > 2 && this.velocity.y < 6) {
        this.velocity.y += 30 * dt;
        this.jetFuel -= dt * 0.8;
        this.energy -= 14 * dt;
        jetting = true;
      }

      this.velocity.y -= 24 * dt;
      // external impulses (recoil, explosions, lunges)
      this.velocity.addScaledVector(this.impulse, 1);
      this.impulse.set(0, 0, 0);
      // drag beyond max speed (after dashes / knockback)
      const hs = this.horizontalSpeed;
      if (hs > maxSpeed && this.grounded) {
        const k = Math.max(maxSpeed / hs, 1 - dt * 4);
        this.velocity.x *= k;
        this.velocity.z *= k;
      }

      const delta = { x: this.velocity.x * dt, y: this.velocity.y * dt, z: this.velocity.z * dt };
      this.controller.computeColliderMovement(this.collider, delta);
      const mvd = this.controller.computedMovement();
      const t = this.body.translation();
      const next = { x: t.x + mvd.x, y: t.y + mvd.y, z: t.z + mvd.z };
      const ok = this.confine;
      if (ok && ok(t.x, t.z) && !ok(next.x, next.z)) {
        // slide along the invisible wall where possible
        if (ok(next.x, t.z)) { next.z = t.z; this.velocity.z = 0; }
        else if (ok(t.x, next.z)) { next.x = t.x; this.velocity.x = 0; }
        else { next.x = t.x; next.z = t.z; this.velocity.x = this.velocity.z = 0; }
      }
      // never below the floor: a capsule that has settled into the ground makes the controller treat the floor
      // as a wall, and walking stalls (boosting could still push through)
      const floorY = this.capsuleOffset + 0.02;
      let onFloor = false;
      if (next.y < floorY) { next.y = floorY; onFloor = true; if (this.velocity.y < 0) this.velocity.y = 0; }
      this.body.setNextKinematicTranslation(next);
      this.grounded = this.controller.computedGrounded() || onFloor;
      if (dt > 0) {
        // blocked by walls: kill velocity into the obstacle
        // only a real wall (a contact that is not floor) slows you, never the ground under your feet
        let wall = false;
        for (let k = 0, n = this.controller.numComputedCollisions(); k < n; k++) {
          const c = this.controller.computedCollision(k);
          if (c && Math.abs(c.normal1.y) < 0.7) { wall = true; break; }
        }
        if (wall && Math.abs(mvd.x) < Math.abs(delta.x) * 0.5) this.velocity.x *= 0.5;
        if (wall && Math.abs(mvd.z) < Math.abs(delta.z) * 0.5) this.velocity.z *= 0.5;
      }
      if (this.grounded && this.velocity.y < 0) {
        if (!this.wasGrounded && this.velocity.y < -8) {
          audio.play('land', this.position, this.isPlayer ? 0.9 : 0.6);
          ctx.effects.dust(this.position, 2.5, 12);
          if (this.isPlayer) ctx.effects.addShake(0.25);
        }
        this.velocity.y = -1;
      }
      this.wasGrounded = this.grounded;
      this.airborne = !this.grounded;
      this.position.set(next.x, next.y - this.capsuleOffset, next.z);
    }

    // ── weapons ──
    if (cmd.reload) this.weapons.reloadAll();
    if (cmd.firePrimary) for (const w of this.weapons.group(true)) this.weapons.tryFire(w, ctx);
    if (cmd.fireSecondary) for (const w of this.weapons.group(false)) this.weapons.tryFire(w, ctx);
    this.weapons.update(dt, ctx);

    // missile lock: target must be in sensor range and near the aim direction
    if (this.lockTarget && this.lockTarget.alive) {
      const to = new THREE.Vector3().subVectors(this.lockTarget.center, this.position);
      const d = to.length();
      const ang = Math.abs(wrapAngle(Math.atan2(to.x, to.z) - aimYaw));
      const before = this.lockProgress;
      if (d < s.sensorRange && ang < 0.45) this.lockProgress = Math.min(s.lockTime, this.lockProgress + dt);
      else this.lockProgress = Math.max(0, this.lockProgress - dt * 2);
      if (this.isPlayer && before < s.lockTime && this.lockProgress >= s.lockTime) audio.play('lock');
    } else this.lockProgress = 0;

    // ── visuals ──
    const root = this.model.root;
    root.position.copy(this.position);
    // the character controller settles a few cm into flat ground: keep the feet on top of it
    if (this.grounded && root.position.y < 0 && root.position.y > -0.4) root.position.y = 0;
    root.rotation.y = this.heading;
    const local = this.velocity.clone().applyAxisAngle(UP, -this.heading);
    const boostLevel = this.boosting ? 1 : jetting ? 0.9 : this.dashCooldown > 0.8 ? 1 : 0;
    this.model.update(dt, {
      localVel: local,
      grounded: this.grounded,
      boost: boostLevel,
      twist: wrapAngle(this.torsoYaw - this.heading),
      aimPitch: this.aimPitch,
      aimDistance: toAim.length(),
    });
    if (boostLevel > 0.2) {
      const p = new THREE.Vector3();
      for (const tp of this.model.thrusterPoints) {
        tp.getWorldPosition(p);
        ctx.effects.thrust(p, this.loadout.paint.glow);
      }
    }
    // damage smoke / fire
    const hf = this.healthFraction;
    if (hf < 0.5 || this.overheated) {
      const p = new THREE.Vector3();
      const pt = this.model.smokePoints[Math.floor(Math.random() * this.model.smokePoints.length)];
      pt.getWorldPosition(p);
      if (Math.random() < dt * (hf < 0.25 ? 18 : 8)) ctx.effects.smoke(p, 1.4, 2.2, hf < 0.5);
      if (hf < 0.25 && Math.random() < dt * 10) ctx.effects.fire(p, 0.8);
      if (hf < 0.35 && Math.random() < dt * 2) ctx.effects.sparks(p, UP, 6);
      if (this.overheated && Math.random() < dt * 10) ctx.effects.smoke(p, 1.0, 1.2, false, 3);
    }
  }

  dispose(physics: Physics): void {
    this.model.dispose();
    if (this.alive) physics.removeMechBody(this.body, this.collider, this.controller);
    else {
      physics.world.removeCharacterController(this.controller);
      physics.world.removeRigidBody(this.body);
    }
  }
}

const burnt = new THREE.MeshStandardMaterial({ color: '#1a1816', metalness: 0.6, roughness: 0.8 });
burnt.userData.shared = true;
/** A small hidden mesh in the wreck material, so its shader is compiled with the rest during loading. */
export function wreckWarmMesh(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), burnt);
  m.visible = false;
  m.position.set(0, -50, 0);
  return m;
}
function darken(o: THREE.Object3D): void {
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (m.isMesh) {
      const mat = m.material as THREE.MeshBasicMaterial;
      if (mat.blending === THREE.AdditiveBlending) m.visible = false;
      else m.material = burnt;
    }
  });
}
