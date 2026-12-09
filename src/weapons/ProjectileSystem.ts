import * as THREE from 'three';
import type { ProjectileKind } from '../mech/types';
import type { CombatContext } from '../game/CombatContext';
import type { Mech } from '../game/Mech';
import { audio } from '../engine/AudioEngine';
import { cachedGeo, mats } from '../engine/materials';

export interface ProjectileSpec {
  kind: ProjectileKind;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  owner: Mech;
  damage: number;
  splash: number;
  range: number;
  color: string;
  homingTarget?: Mech | null;
  homing?: number;
}

interface Projectile extends ProjectileSpec {
  active: boolean;
  traveled: number;
  life: number;
  mesh: THREE.Object3D;
  trailT: number;
  armT: number;
}

interface Beam {
  mesh: THREE.Mesh;
  life: number;
  max: number;
  width: number;
}

const GRAVITY: Partial<Record<ProjectileKind, number>> = { artillery: 24, shell: 2, pellet: 3, bullet: 1.5, rocket: 1 };

/**
 * Moves every in-flight projectile, performs swept ray hit detection through Rapier,
 * applies direct and splash damage and spawns impact effects.
 */
export class ProjectileSystem {
  private list: Projectile[] = [];
  private pools = new Map<ProjectileKind, THREE.Object3D[]>();
  private beams: Beam[] = [];
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private _Z = new THREE.Vector3(0, 0, 1);
  private ctx!: CombatContext;

  constructor(private scene: THREE.Scene) {}

  bind(ctx: CombatContext): void {
    this.ctx = ctx;
  }

  private makeMesh(kind: ProjectileKind, color: string): THREE.Object3D {
    const add = (c: string, opacity = 1) =>
      new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
    const g = new THREE.Group();
    switch (kind) {
      case 'bullet':
      case 'pellet':
      case 'shell': {
        const len = kind === 'shell' ? 3.2 : kind === 'bullet' ? 4 : 2.2;
        const w = kind === 'shell' ? 0.16 : 0.07;
        const geo = cachedGeo(`tracer:${len}:${w}`, () => new THREE.BoxGeometry(w, w, len).translate(0, 0, -len / 2));
        g.add(new THREE.Mesh(geo, add(color)));
        const core = cachedGeo(`tracerCore:${len}:${w}`, () => new THREE.BoxGeometry(w * 0.45, w * 0.45, len * 0.8).translate(0, 0, -len * 0.4));
        g.add(new THREE.Mesh(core, add('#ffffff')));
        break;
      }
      case 'slug': {
        const geo = cachedGeo('slug', () => new THREE.BoxGeometry(0.12, 0.12, 14).translate(0, 0, -7));
        g.add(new THREE.Mesh(geo, add(color)));
        break;
      }
      case 'bolt': {
        const geo = cachedGeo('bolt', () => new THREE.SphereGeometry(0.32, 10, 8).scale(1, 1, 3.2));
        g.add(new THREE.Mesh(geo, add(color)));
        g.add(new THREE.Mesh(cachedGeo('boltCore', () => new THREE.SphereGeometry(0.16, 8, 6).scale(1, 1, 2.5)), add('#ffffff')));
        break;
      }
      case 'missile':
      case 'rocket':
      case 'artillery': {
        const r = kind === 'artillery' ? 0.22 : kind === 'missile' ? 0.11 : 0.1;
        const L = kind === 'artillery' ? 1.1 : 0.9;
        const body = new THREE.Mesh(cachedGeo(`msl:${r}:${L}`, () => new THREE.CylinderGeometry(r, r, L, 8).rotateX(Math.PI / 2)), mats().gunmetal);
        g.add(body);
        const nose = new THREE.Mesh(cachedGeo(`mslnose:${r}`, () => new THREE.ConeGeometry(r, r * 3, 8).rotateX(Math.PI / 2).translate(0, 0, L / 2 + r * 1.5)), mats().darkMetal);
        g.add(nose);
        const flame = new THREE.Mesh(cachedGeo(`mslflame:${r}`, () => new THREE.SphereGeometry(r * 2.2, 8, 6).scale(1, 1, 2.5).translate(0, 0, -L / 2 - r * 3)), add(color));
        g.add(flame);
        break;
      }
      default:
        break;
    }
    g.visible = false;
    this.scene.add(g);
    return g;
  }

  private acquire(kind: ProjectileKind, color: string): THREE.Object3D {
    const key = kind;
    let pool = this.pools.get(key);
    if (!pool) this.pools.set(key, (pool = []));
    const free = pool.find((m) => !m.visible && m.userData.color === color);
    if (free) return free;
    const m = this.makeMesh(kind, color);
    m.userData.color = color;
    pool.push(m);
    return m;
  }

  spawn(spec: ProjectileSpec): void {
    const mesh = this.acquire(spec.kind, spec.color);
    mesh.visible = true;
    mesh.position.copy(spec.pos);
    const p: Projectile = {
      ...spec,
      pos: spec.pos.clone(),
      vel: spec.vel.clone(),
      active: true,
      traveled: 0,
      life: spec.kind === 'artillery' ? 12 : 6,
      mesh,
      trailT: 0,
      armT: 0,
    };
    this.orient(p);
    this.list.push(p);
  }

  private orient(p: Projectile): void {
    this.dir.copy(p.vel).normalize();
    p.mesh.quaternion.setFromUnitVectors(this._Z, this.dir);
    p.mesh.position.copy(p.pos);
  }

  /** Instant beam visual between two points. */
  beam(from: THREE.Vector3, to: THREE.Vector3, color: string, width: number, life: number): void {
    let b = this.beams.find((x) => x.life <= 0);
    if (!b) {
      const geo = cachedGeo('beamUnit', () => new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5));
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      b = { mesh, life: 0, max: 1, width };
      this.beams.push(b);
    }
    const len = from.distanceTo(to);
    b.mesh.position.copy(from);
    b.mesh.quaternion.setFromUnitVectors(this._Z, this.dir.subVectors(to, from).normalize());
    b.mesh.scale.set(width, width, len);
    (b.mesh.material as THREE.MeshBasicMaterial).color.set(color);
    b.mesh.visible = true;
    b.life = b.max = life;
    b.width = width;
  }

  /** Projectiles from other mechs that will pass close to `m` within `horizon` seconds. */
  threatsTo(m: Mech, horizon = 1.0): number {
    let n = 0;
    const c = m.center;
    for (const p of this.list) {
      if (!p.active || p.owner === m || p.owner.team === m.team) continue;
      this.tmp.subVectors(c, p.pos);
      const speed = p.vel.length();
      const t = this.tmp.dot(p.vel) / (speed * speed);
      if (t < 0 || t > horizon) continue;
      this.tmp2.copy(p.pos).addScaledVector(p.vel, t);
      if (this.tmp2.distanceTo(c) < m.model.radius + 2.5) n++;
    }
    return n;
  }

  update(dt: number): void {
    const ctx = this.ctx;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life -= dt;
      p.armT += dt;

      // guidance
      if (p.homingTarget && p.homing && p.homingTarget.alive && p.armT > 0.25) {
        this.tmp.subVectors(p.homingTarget.center, p.pos).normalize();
        const speed = p.vel.length();
        this.dir.copy(p.vel).divideScalar(speed);
        const angle = this.dir.angleTo(this.tmp);
        const maxTurn = p.homing * dt;
        if (angle > 1e-4) {
          const t = Math.min(1, maxTurn / angle);
          this.dir.lerp(this.tmp, t).normalize();
          p.vel.copy(this.dir).multiplyScalar(speed);
        }
      } else if ((p.kind === 'missile' || p.kind === 'rocket') && p.armT < 0.25) {
        // slight wobble on launch
        p.vel.x += (Math.random() - 0.5) * 30 * dt;
        p.vel.y += (Math.random() - 0.5) * 30 * dt;
      }
      const g = GRAVITY[p.kind] ?? 0;
      if (g) p.vel.y -= g * dt;

      const step = p.vel.length() * dt;
      this.dir.copy(p.vel).normalize();
      const hit = ctx.physics.raycast(p.pos, this.dir, step, p.owner.collider);
      if (hit) {
        this.detonate(p, hit.point, hit.normal, hit.owner.kind === 'mech' ? hit.owner.id : -1);
        this.release(i);
        continue;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.traveled += step;

      // proximity fuse for guided missiles
      if (p.homingTarget && p.homingTarget.alive && p.pos.distanceTo(p.homingTarget.center) < p.homingTarget.model.radius + 0.6) {
        this.detonate(p, p.pos.clone(), this.tmp.set(0, 1, 0), p.homingTarget.id);
        this.release(i);
        continue;
      }

      if (p.kind === 'missile' || p.kind === 'rocket' || p.kind === 'artillery') {
        p.trailT -= dt;
        if (p.trailT <= 0) {
          p.trailT = 0.025;
          this.tmp.copy(p.pos).addScaledVector(this.dir, -0.8);
          ctx.effects.trail(this.tmp, p.kind === 'missile');
        }
      }
      const maxRange = p.kind === 'artillery' ? 2000 : p.range * 1.6;
      if (p.life <= 0 || p.traveled > maxRange || p.pos.y < -5) {
        if (p.splash > 0 && p.kind !== 'shell') this.detonate(p, p.pos.clone(), this.tmp.set(0, 1, 0), -1);
        this.release(i);
        continue;
      }
      this.orient(p);
    }

    for (const b of this.beams) {
      if (b.life <= 0) continue;
      b.life -= dt;
      const k = Math.max(0, b.life / b.max);
      b.mesh.scale.x = b.mesh.scale.y = b.width * (0.3 + 0.7 * k);
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = k;
      if (b.life <= 0) b.mesh.visible = false;
    }
  }

  private release(i: number): void {
    const p = this.list[i];
    p.mesh.visible = false;
    p.active = false;
    this.list.splice(i, 1);
  }

  /** Damage + effects for a projectile ending at `point`. */
  private detonate(p: Projectile, point: THREE.Vector3, normal: THREE.Vector3, mechId: number): void {
    const ctx = this.ctx;
    const target = mechId >= 0 ? ctx.mechs.find((m) => m.id === mechId) ?? null : null;
    // range falloff for direct-fire weapons beyond effective range
    const falloff = p.traveled > p.range ? Math.max(0.35, 1 - (p.traveled - p.range) / p.range) : 1;
    if (target && target.team !== p.owner.team) target.applyDamage(p.damage * falloff, p.owner, point, ctx);

    if (p.splash > 0) {
      const big = p.splash >= 3;
      ctx.effects.explosion(point, p.splash * 0.55);
      audio.play(big ? 'explosionLarge' : 'explosionSmall', point, big ? 1 : 0.7);
      splashDamage(ctx, point, p.splash, p.damage * (p.kind === 'shell' ? 0.4 : 0.6), p.owner, target);
    } else if (p.kind === 'bolt') {
      ctx.effects.impact(point, normal, 'energy', 1, p.color);
      audio.play('impactEnergy', point, 0.6);
    } else {
      ctx.effects.impact(point, normal, target ? 'ballistic' : 'ground', p.kind === 'slug' ? 2.5 : p.kind === 'pellet' ? 0.5 : 0.8, target ? '#ffcf8a' : '#ffb35a');
      audio.play(target ? 'impactMetal' : 'impactGround', point, 0.5);
    }
  }

  clear(): void {
    for (let i = this.list.length - 1; i >= 0; i--) this.release(i);
  }
}

/** Radial damage with linear falloff and a line-of-sight check against level geometry. */
export function splashDamage(ctx: CombatContext, point: THREE.Vector3, radius: number, damage: number, owner: Mech, directHit: Mech | null): void {
  const dir = new THREE.Vector3();
  for (const m of ctx.mechs) {
    if (!m.alive || m === directHit) continue;
    const c = m.center;
    const d = Math.max(0, c.distanceTo(point) - m.model.radius);
    if (d > radius) continue;
    dir.subVectors(c, point);
    const len = dir.length();
    if (len > 0.5) {
      dir.divideScalar(len);
      const block = ctx.physics.raycast(point.clone().addScaledVector(dir, 0.3), dir, len - 0.3, undefined, true);
      if (block) continue;
    }
    const f = 1 - d / radius;
    const mul = m === owner ? 0.35 : m.team === owner.team ? 0.2 : 1;
    m.applyDamage(damage * f * mul, owner, c, ctx);
    m.push(dir.setY(0.3).normalize(), damage * f * 0.04);
  }
}
