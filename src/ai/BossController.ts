import * as THREE from 'three';
import type { BossAbility, BossInfo } from '../data/archetypes';
import type { Mech } from '../game/Mech';
import type { CombatContext } from '../game/CombatContext';
import { audio } from '../engine/AudioEngine';
import { DIFFICULTY } from '../data/difficulty';

/**
 * Special attacks for boss frames, layered on top of the normal AI controller.
 * Every attack is telegraphed on the ground first, so the player can see it coming and dodge.
 */

interface Strike { pos: THREE.Vector3; t: number; ring: THREE.Mesh; fill: THREE.Mesh; radius: number; damage: number }

const BARRAGE_TELEGRAPH = 2.2;
const STOMP_WINDUP = 1.0;
const STOMP_RADIUS_BASE = 13;

export type BossAnnounce = (text: string) => void;

export class BossController {
  /** Expedition bosses sleep until the pilot steps into their arena. */
  engaged = true;
  private cd: Record<BossAbility, number> = { barrage: 7, stomp: 4, shield: 0, blink: 6 };
  private strikes: Strike[] = [];
  private stompT = -1;
  private stompRing: THREE.Mesh | null = null;
  private shieldT = 0;
  private shieldUsed = 0; // thresholds consumed
  private shieldMesh: THREE.Mesh;
  private ringGeo = new THREE.RingGeometry(0.92, 1, 48);
  private discGeo = new THREE.CircleGeometry(1, 48);
  private ringMat = new THREE.MeshBasicMaterial({ color: '#ff3a1a', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  private fillMat = new THREE.MeshBasicMaterial({ color: '#ff3a1a', transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
  private stompMat = new THREE.MeshBasicMaterial({ color: '#ffb02a', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });

  constructor(readonly mech: Mech, readonly info: BossInfo, private scene: THREE.Scene, private announce: BossAnnounce) {
    const r = mech.model.radius * 1.9;
    this.shieldMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 20),
      new THREE.MeshBasicMaterial({ color: '#7ac8ff', transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.shieldMesh.scale.set(r, mech.model.height * 0.62, r);
    this.shieldMesh.visible = false;
    scene.add(this.shieldMesh);
  }

  get shielded(): boolean {
    return this.shieldT > 0;
  }

  private has(a: BossAbility): boolean {
    return this.info.abilities.includes(a);
  }

  update(dt: number, ctx: CombatContext, target: Mech | null, visible: boolean): void {
    const m = this.mech;
    for (const k of Object.keys(this.cd) as BossAbility[]) this.cd[k] -= dt;
    this.updateStrikes(dt, ctx);
    this.updateStomp(dt, ctx);
    this.updateShield(dt);
    if (!m.alive || !target || !target.alive) return;

    const dist = m.position.distanceTo(target.position);
    const hf = m.healthFraction;

    // energy shield at 60% and 30% structure
    if (this.has('shield') && this.shieldT <= 0) {
      const thresholds = [0.6, 0.3];
      if (this.shieldUsed < thresholds.length && hf < thresholds[this.shieldUsed]) {
        this.shieldUsed++;
        this.shieldT = 6;
        m.damageMult = 0.25;
        this.announce(`${m.callsign.toUpperCase()} raises an energy shield. Damage reduced, wait it out!`);
        audio.play('reloadDone', m.center, 1.4);
      }
    }

    // stomp: punishes standing close
    if (this.has('stomp') && this.cd.stomp <= 0 && this.stompT < 0 && dist < STOMP_RADIUS_BASE * this.info.scale * 0.85) {
      this.cd.stomp = 9;
      this.stompT = STOMP_WINDUP;
      this.stompRing = new THREE.Mesh(this.ringGeo, this.stompMat);
      this.stompRing.rotation.x = -Math.PI / 2;
      this.stompRing.position.copy(m.position).setY(0.1);
      this.scene.add(this.stompRing);
      this.announce('Seismic stomp incoming: get clear!');
      audio.play('overheat', m.center, 1.2);
    }

    // artillery barrage around the target's position and where it is heading
    if (this.has('barrage') && this.cd.barrage <= 0 && visible && dist < 220) {
      this.cd.barrage = hf < 0.5 ? 10 : 14;
      const n = hf < 0.5 ? 7 : 5;
      const lead = target.velocity.clone().setY(0).multiplyScalar(1.2);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + Math.random();
        const r = i === 0 ? 0 : 6 + Math.random() * 10;
        const p = target.position.clone().add(lead).add(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
        this.addStrike(p, 7, 150, BARRAGE_TELEGRAPH + i * 0.12);
      }
      this.announce('Artillery barrage marked: move out of the red circles!');
      audio.play('lock', target.center, 1.2);
    }

    // blink: short-range teleport dash to a flank
    if (this.has('blink') && this.cd.blink <= 0 && visible) {
      this.cd.blink = 8 + Math.random() * 4;
      const toT = target.position.clone().sub(m.position).setY(0).normalize();
      const side = new THREE.Vector3(-toT.z, 0, toT.x).multiplyScalar(Math.random() < 0.5 ? 1 : -1);
      m.push(side.multiplyScalar(1).add(new THREE.Vector3(0, 0.25, 0)).normalize(), 38);
      ctx.effects.explosion(m.center.clone(), 1.5);
      audio.play('dash', m.center, 1.4);
    }
  }

  private addStrike(pos: THREE.Vector3, radius: number, damage: number, delay: number): void {
    const ring = new THREE.Mesh(this.ringGeo, this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(pos).setY(0.08);
    ring.scale.setScalar(radius);
    const fill = new THREE.Mesh(this.discGeo, this.fillMat);
    fill.rotation.x = -Math.PI / 2;
    fill.position.copy(pos).setY(0.06);
    fill.scale.setScalar(0.01);
    this.scene.add(ring, fill);
    this.strikes.push({ pos, t: delay, ring, fill, radius, damage });
  }

  private updateStrikes(dt: number, ctx: CombatContext): void {
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      s.t -= dt;
      // the inner disc grows to fill the ring as the impact nears
      const k = THREE.MathUtils.clamp(1 - s.t / BARRAGE_TELEGRAPH, 0.01, 1);
      s.fill.scale.setScalar(s.radius * k);
      if (s.t > 0) continue;
      const p = s.pos.clone().setY(1);
      ctx.effects.explosion(p, s.radius * 0.7);
      ctx.effects.decal(s.pos, s.radius * 0.6);
      audio.play('explosionLarge', p, 1.1);
      this.blast(ctx, s.pos, s.radius, s.damage, 6);
      s.ring.removeFromParent();
      s.fill.removeFromParent();
      this.strikes.splice(i, 1);
    }
  }

  private updateStomp(dt: number, ctx: CombatContext): void {
    if (this.stompT < 0 || !this.stompRing) return;
    const m = this.mech;
    const R = STOMP_RADIUS_BASE * this.info.scale;
    this.stompT -= dt;
    const k = 1 - Math.max(0, this.stompT) / STOMP_WINDUP;
    this.stompRing.scale.setScalar(R * (0.15 + 0.85 * k));
    this.stompRing.position.copy(m.position).setY(0.1);
    if (this.stompT > 0) return;
    this.stompT = -1;
    this.stompRing.removeFromParent();
    this.stompRing = null;
    if (!m.alive) return;
    ctx.effects.explosion(m.position.clone().setY(0.5), 4);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ctx.effects.dust(m.position.clone().add(new THREE.Vector3(Math.cos(a) * R * 0.6, 0.3, Math.sin(a) * R * 0.6)), 3, 6);
    }
    audio.play('artillery', m.position, 1.5);
    ctx.effects.addShake(1.2, m.position);
    this.blast(ctx, m.position, R, 230, 26);
  }

  /** Area damage with falloff and a knockback push away from the centre. Hurts the boss's enemies only. */
  private blast(ctx: CombatContext, center: THREE.Vector3, radius: number, damage: number, push: number): void {
    for (const o of ctx.mechs) {
      if (!o.alive || o.team === this.mech.team) continue;
      const d = Math.hypot(o.position.x - center.x, o.position.z - center.z);
      if (d > radius + o.model.radius) continue;
      const f = 1 - Math.min(1, Math.max(0, d - o.model.radius) / radius) * 0.6;
      o.applyDamage(damage * f * DIFFICULTY.bossAbilityDamage, this.mech, o.center.clone(), ctx);
      const dir = new THREE.Vector3(o.position.x - center.x, 0, o.position.z - center.z);
      if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
      dir.normalize().setY(0.35).normalize();
      o.push(dir, push * f);
    }
  }

  private updateShield(dt: number): void {
    const m = this.mech;
    if (this.shieldT > 0) {
      this.shieldT -= dt;
      if (this.shieldT <= 0 || !m.alive) {
        this.shieldT = 0;
        m.damageMult = 1;
        if (m.alive) this.announce(`${m.callsign.toUpperCase()}'s shield is down. Open fire!`);
      }
    }
    this.shieldMesh.visible = this.shieldT > 0 && m.alive;
    if (this.shieldMesh.visible) {
      this.shieldMesh.position.copy(m.position).setY(m.position.y + m.model.height * 0.5);
      (this.shieldMesh.material as THREE.MeshBasicMaterial).opacity = 0.16 + 0.08 * Math.sin(performance.now() * 0.01);
    }
  }

  dispose(): void {
    for (const s of this.strikes) { s.ring.removeFromParent(); s.fill.removeFromParent(); }
    this.stompRing?.removeFromParent();
    this.shieldMesh.removeFromParent();
    this.shieldMesh.geometry.dispose();
    (this.shieldMesh.material as THREE.Material).dispose();
    this.ringGeo.dispose();
    this.discGeo.dispose();
    this.ringMat.dispose();
    this.fillMat.dispose();
    this.stompMat.dispose();
  }
}
