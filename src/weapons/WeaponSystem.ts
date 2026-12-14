import * as THREE from 'three';
import type { WeaponDef, WeaponSlot } from '../mech/types';
import type { CombatContext } from '../game/CombatContext';
import type { Mech } from '../game/Mech';
import { audio, type SfxKind } from '../engine/AudioEngine';
import { getPart } from '../data/parts';
import { fireGroup } from '../mech/stats';
import { SWING_HIT, SWING_TIME } from '../mech/MechModel';

/** Runtime state of one mounted weapon. */
export class WeaponState {
  ammo: number;
  cooldown = 0;
  reloading = false;
  reloadTimer = 0;
  burstLeft = 0;
  burstTimer = 0;
  meleeTimer = -1;
  lastFire = -10;
  readonly mountAccuracy: number;
  readonly meleeBonus: number;

  constructor(readonly def: WeaponDef, readonly slot: WeaponSlot, mountPartId: string, private reloadMul: number) {
    this.ammo = def.magazine;
    const part = getPart(mountPartId);
    this.mountAccuracy = part.stats.accuracy ?? 1;
    this.meleeBonus = part.stats.meleeBonus ?? 1;
  }

  get reloadDuration(): number {
    return this.def.reloadTime * this.reloadMul;
  }

  /** 0..1 readiness for UI: reload progress or cooldown recovery. */
  get readiness(): number {
    if (this.reloading) return 1 - this.reloadTimer / this.reloadDuration;
    const cd = 1 / this.def.fireRate;
    return 1 - Math.max(0, this.cooldown) / cd;
  }

  startReload(): boolean {
    if (this.def.magazine <= 0 || this.reloading || this.ammo === this.def.magazine) return false;
    this.reloading = true;
    this.reloadTimer = this.reloadDuration;
    this.burstLeft = 0;
    return true;
  }
}

const SFX: Record<WeaponDef['category'], SfxKind> = {
  machinegun: 'machinegun', autocannon: 'autocannon', shotgun: 'shotgun', sniper: 'sniper', energyRifle: 'energyRifle',
  laser: 'laser', missile: 'missile', rocket: 'rocket', artillery: 'artillery', melee: 'melee',
};

/** Pitch of each weapon's shot within its family: heavier guns lower, lighter or faster ones higher. */
const SFX_RATE: Record<string, number> = {
  mg_sentry: 0.9, ac_hammer: 0.86, er_ion: 1.16, er_lantern: 0.88, ha_colossus: 0.9,
  ml_lance: 0.92, ml_ashbrand: 0.84, ml_herald: 1.08, ml_lamplighter: 1.12,
};

const _dir = new THREE.Vector3();
const _muz = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _axisA = new THREE.Vector3();
const _axisB = new THREE.Vector3();

function applySpread(dir: THREE.Vector3, angle: number): THREE.Vector3 {
  if (angle <= 0) return dir;
  _axisA.set(0, 1, 0).cross(dir);
  if (_axisA.lengthSq() < 1e-6) _axisA.set(1, 0, 0);
  _axisA.normalize();
  _axisB.crossVectors(dir, _axisA).normalize();
  const r = Math.sqrt(Math.random()) * angle;
  const t = Math.random() * Math.PI * 2;
  return dir.addScaledVector(_axisA, Math.cos(t) * r).addScaledVector(_axisB, Math.sin(t) * r).normalize();
}

/** Ballistic launch direction to hit `target` from `from` at speed v (high or low arc). */
export function ballisticDirection(from: THREE.Vector3, target: THREE.Vector3, v: number, g: number, out: THREE.Vector3): THREE.Vector3 {
  const dx = target.x - from.x, dz = target.z - from.z;
  const x = Math.hypot(dx, dz);
  const y = target.y - from.y;
  const v2 = v * v;
  const disc = v2 * v2 - g * (g * x * x + 2 * y * v2);
  let angle: number;
  if (disc < 0) angle = Math.PI / 4;
  else angle = Math.atan2(v2 - Math.sqrt(disc), g * x); // low arc
  angle = Math.max(angle, 0.25);
  const h = Math.cos(angle);
  return out.set((dx / Math.max(1e-3, x)) * h, Math.sin(angle), (dz / Math.max(1e-3, x)) * h).normalize();
}

const _lead = new THREE.Vector3();

/** High mortar lob: direction at ~60 degrees (lower if out of reach) and the launch speed that lands on target. */
export function mortarShot(from: THREE.Vector3, target: THREE.Vector3, vMax: number, g: number, out: THREE.Vector3): number {
  const dx = target.x - from.x, dz = target.z - from.z;
  const x = Math.max(1, Math.hypot(dx, dz));
  const y = target.y - from.y;
  for (const a of [1.05, 0.9, 0.785]) {
    const c = Math.cos(a), den = 2 * c * c * (x * Math.tan(a) - y);
    if (den <= 0) continue;
    const v = Math.sqrt((g * x * x) / den);
    if (v <= vMax || a === 0.785) {
      out.set((dx / x) * c, Math.sin(a), (dz / x) * c).normalize();
      return Math.min(v, vMax);
    }
  }
  out.set((dx / x) * 0.707, 0.707, (dz / x) * 0.707);
  return vMax;
}

/** Fire control for all weapons on a mech: cooldowns, ammo, heat, energy and projectile creation. */
export class WeaponSystem {
  readonly states: WeaponState[] = [];

  constructor(private mech: Mech) {
    const l = mech.loadout;
    for (const slot of ['armL', 'armR', 'shoulderL', 'shoulderR'] as WeaponSlot[]) {
      const wid = l.weapons[slot];
      if (!wid) continue;
      const def = mech.model.weaponDefs[slot];
      if (!def) continue;
      this.states.push(new WeaponState(def, slot, l.parts[slot], mech.stats.reloadMul));
    }
  }

  get(slot: WeaponSlot): WeaponState | undefined {
    return this.states.find((s) => s.slot === slot);
  }

  group(primary: boolean): WeaponState[] {
    return this.states.filter((s) => (fireGroup(this.mech.loadout, s.slot) === 'primary') === primary);
  }

  reloadAll(): void {
    let any = false;
    for (const s of this.states) any = s.startReload() || any;
    if (any && this.mech.isPlayer) audio.play('reload');
  }

  update(dt: number, ctx: CombatContext): void {
    for (const s of this.states) {
      s.cooldown -= dt;
      if (s.reloading) {
        s.reloadTimer -= dt;
        if (s.reloadTimer <= 0) {
          s.reloading = false;
          s.ammo = s.def.magazine;
          if (this.mech.isPlayer) audio.play('reloadDone');
        }
      }
      // remaining shots of a salvo
      if (s.burstLeft > 0) {
        s.burstTimer -= dt;
        while (s.burstLeft > 0 && s.burstTimer <= 0) {
          this.launch(s, ctx);
          s.burstLeft--;
          s.burstTimer += 0.07;
        }
      }
      if (s.meleeTimer >= 0) {
        s.meleeTimer -= dt;
        if (s.meleeTimer < 0) this.resolveMelee(s, ctx);
      }
    }
  }

  /** Attempt to fire a weapon. Returns false if blocked (cooldown, heat, ammo, energy). */
  tryFire(s: WeaponState, ctx: CombatContext): boolean {
    const m = this.mech;
    if (!m.alive || s.cooldown > 0 || s.reloading || s.burstLeft > 0) return false;
    if (m.overheated) return false;
    if (s.def.magazine > 0 && s.ammo <= 0) {
      if (s.startReload() && m.isPlayer) audio.play('reload');
      return false;
    }
    if (m.energy < s.def.energy) {
      if (m.isPlayer && ctx.time - s.lastFire > 0.4) {
        audio.play('empty');
        s.lastFire = ctx.time;
      }
      return false;
    }
    s.cooldown = 1 / s.def.fireRate;
    s.lastFire = ctx.time;
    m.energy -= s.def.energy;
    m.addHeat(s.def.heat);
    if (s.def.magazine > 0) s.ammo--;

    m.model.getMuzzleWorld(s.slot, _muz);
    audio.play(SFX[s.def.category], _muz, s.def.category === 'machinegun' ? 0.6 : 1, SFX_RATE[s.def.id] ?? 1);

    if (s.def.projectile === 'melee') {
      m.model.triggerSwing(s.slot);
      m.onShot?.(s.def);
      s.meleeTimer = SWING_TIME * SWING_HIT;
      m.push(m.torsoForward(new THREE.Vector3()), 3); // step into the swing
      return true;
    }
    if (s.def.burst && s.def.burst > 1) {
      this.launch(s, ctx);
      s.burstLeft = s.def.burst - 1;
      s.burstTimer = 0.07;
    } else {
      this.launch(s, ctx);
    }
    if (s.def.magazine > 0 && s.ammo <= 0) s.startReload();
    return true;
  }

  /** Spawn the projectile(s) of a single shot. */
  private launch(s: WeaponState, ctx: CombatContext): void {
    const m = this.mech;
    const def = s.def;
    m.model.getMuzzleWorld(s.slot, _muz);
    let aim = m.aimPoint;
    // pilot lock assist: with a full lock, rockets and unguided artillery lead the locked target
    const lockT = m.isPlayer ? m.lockedTarget : null;
    if (lockT && def.projectile === 'rocket') {
      const flight = _muz.distanceTo(lockT.center) / Math.max(1, def.projectileSpeed);
      aim = _lead.copy(lockT.center).addScaledVector(lockT.velocity, Math.min(flight, 4));
    }
    _dir.subVectors(aim, _muz);
    const dist = _dir.length();
    _dir.normalize();
    // clamp the firing cone around the torso facing so shots can't go sideways out of the weapon
    const fwd = m.torsoForward(_tmp);
    const flat = new THREE.Vector3(_dir.x, 0, _dir.z).normalize();
    if (flat.dot(fwd) < Math.cos(0.5)) {
      const ang = Math.atan2(fwd.x, fwd.z);
      const side = Math.sign(fwd.x * flat.z - fwd.z * flat.x) || 1;
      const yaw = ang - side * 0.5;
      const pitchY = _dir.y;
      _dir.set(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(Math.sqrt(1 - pitchY * pitchY)).setY(pitchY).normalize();
    }

    m.onShot?.(def);
    const moving = m.horizontalSpeed / Math.max(1, m.stats.speed);
    const baseSpread = (1 - def.accuracy) * 0.25 * m.stats.spreadMul * s.mountAccuracy * (1 + moving * 0.35) * (m.airborne ? 1.4 : 1);
    m.model.addRecoil(s.slot, def.category === 'machinegun' ? 0.15 : def.category === 'sniper' || def.category === 'artillery' ? 1.2 : 0.6);

    const fx = ctx.effects;
    const flashSize = def.category === 'machinegun' ? 0.9 : def.category === 'shotgun' || def.category === 'artillery' ? 2.2 : def.category === 'sniper' ? 2.0 : 1.4;

    switch (def.projectile) {
      case 'beam': {
        applySpread(_dir, baseSpread);
        const hit = ctx.physics.raycast(_muz, _dir, def.range * 1.3, m.collider);
        const end = hit ? hit.point : _tmp.copy(_muz).addScaledVector(_dir, def.range * 1.3).clone();
        ctx.projectiles.beam(_muz, end, def.color, 0.35, 0.35);
        ctx.projectiles.beam(_muz, end, '#ffffff', 0.12, 0.25);
        fx.muzzleFlash(_muz, _dir, def.color, 1.8);
        if (hit) {
          fx.impact(hit.point, hit.normal, 'energy', 2, def.color);
          fx.sparks(hit.point, hit.normal, 12, def.color);
          if (hit.owner.kind === 'mech') {
            const id = hit.owner.id;
            const t = ctx.mechs.find((x) => x.id === id);
            if (t && t.team !== m.team) t.applyDamage(def.damage, m, hit.point, ctx);
          }
          audio.play('impactEnergy', hit.point, 1);
        }
        break;
      }
      case 'artillery': {
        const target = aim.clone();
        // lock-guided mortar: with a full lock, aim where the target will be when the shell lands
        const guide = def.lockGuided ? m.lockedTarget : null;
        let speed = def.projectileSpeed;
        if (guide) {
          // mortar lob at ~60 degrees, launch speed fitted to the distance; lead the target by the flight time
          target.copy(guide.position);
          for (let it = 0; it < 3; it++) {
            speed = mortarShot(_muz, target, def.projectileSpeed, 24, _dir);
            const t = Math.hypot(target.x - _muz.x, target.z - _muz.z) / Math.max(1, speed * Math.hypot(_dir.x, _dir.z));
            target.copy(guide.position).addScaledVector(guide.velocity, Math.min(t, 6)).setY(guide.position.y);
          }
          speed = mortarShot(_muz, target, def.projectileSpeed, 24, _dir);
          applySpread(_dir, baseSpread * 0.3);
        } else {
          const shoot = () => {
            ballisticDirection(_muz, target, def.projectileSpeed, 24, _dir);
            // close targets: the flattest allowed arc would overshoot at full speed, so fire softer
            const a = Math.asin(Math.min(1, _dir.y));
            const x = Math.hypot(target.x - _muz.x, target.z - _muz.z), y = target.y - _muz.y;
            const den = 2 * Math.cos(a) ** 2 * (x * Math.tan(a) - y);
            speed = den > 0 ? Math.min(def.projectileSpeed, Math.sqrt((24 * x * x) / den)) : def.projectileSpeed;
            return x / Math.max(1, speed * Math.cos(a));
          };
          let flight = shoot();
          // with a lock, lead by the shell's real flight time
          if (lockT) for (let it = 0; it < 3; it++) {
            target.copy(lockT.position).addScaledVector(lockT.velocity, Math.min(flight, 5));
            flight = shoot();
          }
          applySpread(_dir, baseSpread * 0.6 + Math.min(0.03, dist * 0.00008));
        }
        ctx.projectiles.spawn({
          kind: 'artillery', pos: _muz.clone(), vel: _dir.clone().multiplyScalar(speed), owner: m,
          damage: def.damage, splash: def.splash ?? 0, range: def.range, color: def.color,
          guideTarget: guide ?? (def.lockAssist && lockT ? lockT : null), guideAccel: guide ? 55 : def.lockAssist,
        });
        fx.muzzleFlash(_muz, _dir, def.color, flashSize);
        fx.smoke(_muz, 2.5, 2, false, 2);
        fx.addShake(m.isPlayer ? 0.35 : 0.1, _muz);
        m.push(_tmp.copy(_dir).negate().setY(0), 3 * (1 - m.stats.stability));
        break;
      }
      case 'missile':
      case 'rocket': {
        const d = _dir.clone();
        if (def.projectile === 'missile') d.y += 0.25; // missiles pop up before guiding in
        applySpread(d.normalize(), baseSpread + (def.projectile === 'rocket' ? 0.025 : 0.05));
        const locked = def.projectile === 'missile' && m.lockedTarget ? m.lockedTarget : def.lockAssist && lockT ? lockT : null;
        ctx.projectiles.spawn({
          kind: def.projectile, pos: _muz.clone().addScaledVector(d, 0.4), vel: d.multiplyScalar(def.projectileSpeed), owner: m,
          damage: def.damage, splash: def.splash ?? 0, range: def.range, color: def.color,
          homingTarget: locked, homing: locked ? def.homing ?? def.lockAssist ?? 0 : 0,
        });
        fx.muzzleFlash(_muz, _dir, '#ffd8a0', 1.0, false);
        fx.smoke(_muz, 1.2, 1.2);
        break;
      }
      default: {
        const pellets = def.pellets ?? 1;
        for (let i = 0; i < pellets; i++) {
          const d = applySpread(_dir.clone(), baseSpread);
          ctx.projectiles.spawn({
            kind: def.projectile, pos: _muz.clone(), vel: d.multiplyScalar(def.projectileSpeed), owner: m,
            damage: def.damage, splash: def.splash ?? 0, range: def.range, color: def.color,
          });
        }
        fx.muzzleFlash(_muz, _dir, def.color, flashSize);
        if (def.category === 'sniper') {
          // lingering rail trail
          const hit = ctx.physics.raycast(_muz, _dir, def.range * 1.5, m.collider);
          const end = hit ? hit.point : _muz.clone().addScaledVector(_dir, def.range * 1.5);
          ctx.projectiles.beam(_muz, end, def.color, 0.12, 0.6);
          fx.addShake(m.isPlayer ? 0.25 : 0, _muz);
        }
        if (def.category === 'shotgun') {
          fx.addShake(m.isPlayer ? 0.2 : 0, _muz);
          fx.smoke(_muz, 1.2, 0.8);
        }
        if (def.category === 'autocannon') fx.addShake(m.isPlayer ? 0.06 : 0, _muz);
        const kick = def.category === 'sniper' ? 2.5 : def.category === 'shotgun' ? 2 : def.category === 'autocannon' ? 0.5 : 0.1;
        if (kick > 0.2) m.push(_tmp.copy(_dir).negate().setY(0), kick * (1 - m.stats.stability));
      }
    }
  }

  private resolveMelee(s: WeaponState, ctx: CombatContext): void {
    const m = this.mech;
    if (!m.alive) return;
    const fwd = m.torsoForward(new THREE.Vector3());
    let best: Mech | null = null;
    let bestD = Infinity;
    for (const o of ctx.mechs) {
      if (!o.alive || o.team === m.team) continue;
      const to = _tmp.subVectors(o.position, m.position);
      to.y = 0;
      const d = to.length() - o.model.radius - m.model.radius;
      if (d > s.def.range) continue;
      if (to.normalize().dot(fwd) < Math.cos(1.0)) continue;
      if (d < bestD) { bestD = d; best = o; }
    }
    m.model.getMuzzleWorld(s.slot, _muz);
    if (best) {
      const dmg = s.def.damage * s.meleeBonus;
      const p = best.center.clone().lerp(m.center, 0.3);
      best.applyDamage(dmg, m, p, ctx);
      best.push(_tmp.subVectors(best.position, m.position).setY(0).normalize(), 9 * (1 - best.stats.stability));
      m.push(fwd, 6); // lunge
      const back = _tmp.subVectors(m.center, best.center).normalize().clone();
      ctx.effects.sparks(p, back, 45, s.def.color, 22);
      ctx.effects.sparks(p, back, 20, '#ffffff', 14);
      ctx.effects.impact(p, back, 'energy', 2.6, s.def.color);
      ctx.effects.muzzleFlash(p, back.clone().negate(), s.def.color, 3.2);
      ctx.effects.addShake(m.isPlayer || best.isPlayer ? 0.5 : 0.1, p);
      audio.play('impactMetal', p, 1.2);
      audio.play('explosionSmall', p, 0.5);
    }
  }
}
