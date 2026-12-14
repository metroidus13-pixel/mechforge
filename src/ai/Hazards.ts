import * as THREE from 'three';
import type { Mech } from '../game/Mech';
import type { CombatContext } from '../game/CombatContext';
import { cachedGeo } from '../engine/materials';
import { audio } from '../engine/AudioEngine';

/**
 * Lingering ground hazards (suppressor denial fields, the Colossus lockdown). A ring is drawn and fills during
 * the wind-up; then the field burns for its life and hurts any frame of another team standing in it.
 *
 * Damage is only applied to frames this machine owns (not to remote puppets): in co-op the host sends every
 * new field to the guest, and each game burns its own pilot. Pooled meshes, made up front so the shader
 * prewarm compiles them; no lights.
 */
const POOL = 14;

interface Zone {
  ring: THREE.Mesh;
  fill: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  fillMat: THREE.MeshBasicMaterial;
  used: boolean;
  pos: THREE.Vector3;
  radius: number;
  windup: number;
  life: number;
  t: number;
  dps: number;
  team: number;
  owner: Mech | null;
  tick: number;
  lit: boolean;
}

export interface HazardSpec { x: number; y: number; z: number; r: number; w: number; l: number; dps: number; team: number }

export class Hazards {
  private zones: Zone[] = [];
  /** Host: told about every field made here, to send to the co-op guest. */
  onAdd: ((h: HazardSpec, owner: Mech | null) => void) | null = null;

  constructor(scene: THREE.Scene) {
    const ringGeo = cachedGeo('hzRing', () => new THREE.RingGeometry(0.9, 1, 56).rotateX(-Math.PI / 2));
    const discGeo = cachedGeo('hzDisc', () => new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2));
    for (let i = 0; i < POOL; i++) {
      const ringMat = new THREE.MeshBasicMaterial({ color: '#ff7a2a', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const fillMat = new THREE.MeshBasicMaterial({ color: '#ff4a14', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      const fill = new THREE.Mesh(discGeo, fillMat);
      ring.renderOrder = fill.renderOrder = 3;
      ring.visible = fill.visible = false;
      scene.add(ring, fill);
      this.zones.push({ ring, fill, ringMat, fillMat, used: false, pos: new THREE.Vector3(), radius: 1, windup: 1, life: 1, t: 0, dps: 0, team: 1, owner: null, tick: 0, lit: false });
    }
  }

  /** Fields alive or arming right now. */
  get count(): number {
    let n = 0;
    for (const z of this.zones) if (z.used) n++;
    return n;
  }

  /** Is a point inside (or about to be inside) a field of the given team? */
  threatAt(x: number, z: number, team: number): boolean {
    for (const h of this.zones) {
      if (!h.used || h.team !== team) continue;
      if (Math.hypot(x - h.pos.x, z - h.pos.z) < h.radius) return true;
    }
    return false;
  }

  add(h: HazardSpec, owner: Mech | null, replay = false): void {
    let z = this.zones.find((q) => !q.used);
    if (!z) {
      // the oldest field gives way
      z = this.zones.reduce((a, b) => (a.t > b.t ? a : b));
    }
    z.used = true;
    z.pos.set(h.x, h.y, h.z);
    z.radius = h.r;
    z.windup = h.w;
    z.life = h.l;
    z.dps = h.dps;
    z.team = h.team;
    z.owner = owner;
    z.t = 0;
    z.tick = 0;
    z.lit = false;
    z.ring.position.set(h.x, h.y + 0.25, h.z);
    z.fill.position.set(h.x, h.y + 0.22, h.z);
    z.ring.scale.setScalar(h.r);
    z.fill.scale.setScalar(0.01);
    z.ring.visible = z.fill.visible = true;
    if (!replay) this.onAdd?.(h, owner);
  }

  update(dt: number, ctx: CombatContext): void {
    for (const z of this.zones) {
      if (!z.used) continue;
      z.t += dt;
      if (z.t < z.windup) {
        const k = z.t / z.windup;
        z.fill.scale.setScalar(Math.max(0.01, z.radius * k));
        z.fillMat.opacity = 0.08 + 0.18 * k;
        z.ringMat.opacity = 0.45 + 0.45 * (0.5 + 0.5 * Math.sin(z.t * (10 + k * 20)));
        continue;
      }
      if (!z.lit) {
        z.lit = true;
        ctx.effects.explosion(z.pos.clone().setY(z.pos.y + 0.6), z.radius * 0.35);
        audio.play('explosionSmall', z.pos, 0.8);
      }
      const burn = z.t - z.windup;
      const fade = Math.max(0, Math.min(1, (z.life - burn) / 0.6));
      z.fill.scale.setScalar(z.radius);
      z.fillMat.opacity = (0.26 + 0.08 * Math.sin(z.t * 14)) * fade;
      z.ringMat.opacity = 0.75 * fade;
      // flames licking up from the field (cheap: the shared particle system, every few frames)
      z.tick -= dt;
      if (z.tick <= 0) {
        z.tick = 0.25;
        const a = Math.random() * Math.PI * 2, r = Math.random() * z.radius * 0.8;
        ctx.effects.dust(z.pos.clone().add(new THREE.Vector3(Math.cos(a) * r, 0.4, Math.sin(a) * r)), 1.2, 2);
        for (const m of ctx.mechs) {
          if (!m.alive || m.remote || m.team === z.team) continue;
          if (Math.hypot(m.position.x - z.pos.x, m.position.z - z.pos.z) > z.radius + m.model.radius * 0.5) continue;
          if (Math.abs(m.position.y - z.pos.y) > 8) continue;
          const owner = z.owner && z.owner.alive ? z.owner : null;
          m.applyDamage(z.dps * 0.25, owner, m.center.clone(), ctx);
        }
      }
      if (burn >= z.life) {
        z.used = false;
        z.ring.visible = z.fill.visible = false;
      }
    }
  }

  clear(): void {
    for (const z of this.zones) { z.used = false; z.ring.visible = z.fill.visible = false; }
  }

  dispose(): void {
    for (const z of this.zones) {
      z.ring.removeFromParent();
      z.fill.removeFromParent();
      z.ringMat.dispose();
      z.fillMat.dispose();
    }
  }
}
