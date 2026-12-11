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

type StrikeKind = 'fire' | 'ice' | 'bolt';
interface Strike { pos: THREE.Vector3; t: number; ring: THREE.Mesh; fill: THREE.Mesh; radius: number; damage: number; kind: StrikeKind; tele: number }
/** Short-lived impact visuals: ice spikes, lightning columns. */
interface Fx { obj: THREE.Object3D; t: number; life: number; grow?: boolean }

const BARRAGE_TELEGRAPH = 2.2;
const STOMP_WINDUP = 1.0;
const STOMP_RADIUS_BASE = 13;
/** Boss vs Boss cooldowns (seconds) when a pilot uses the abilities by hand. */
/** Controllers driven by a pilot (Boss vs Boss). */
export const PVP_MANUAL = new WeakSet<BossController>();
export const PVP_CD: Record<BossAbility, number> = { barrage: 11, stomp: 7, shield: 20, blink: 5, lance: 8, lightning: 12, vortex: 15 };

export type BossAnnounce = (text: string) => void;

export class BossController {
  /** Expedition bosses sleep until the pilot steps into their arena. */
  engaged = true;
  private cd: Record<BossAbility, number> = { barrage: 7, stomp: 4, shield: 0, blink: 6, lance: 5, lightning: 6, vortex: 6 };
  private abilities: Set<BossAbility>;
  private phase = 0;
  private vortexT = -1;
  private vortexRing: THREE.Mesh | null = null;
  private vortexR = 0;
  private fx: Fx[] = [];
  private boltsLeft = 0;
  private boltT = 0;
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
  private iceRingMat = new THREE.MeshBasicMaterial({ color: '#7fe8ff', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  private iceFillMat = new THREE.MeshBasicMaterial({ color: '#7fe8ff', transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
  private boltRingMat = new THREE.MeshBasicMaterial({ color: '#a8c4ff', transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
  private boltFillMat = new THREE.MeshBasicMaterial({ color: '#a8c4ff', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
  private spikeGeo = new THREE.ConeGeometry(0.7, 1, 5);
  private spikeMat = new THREE.MeshStandardMaterial({ color: '#cfefff', emissive: '#5ad0ff', emissiveIntensity: 0.8, roughness: 0.15, metalness: 0.1, flatShading: true, transparent: true });
  private boltGeo = new THREE.CylinderGeometry(0.5, 0.9, 1, 8, 1, true);
  private boltMat = new THREE.MeshBasicMaterial({ color: '#dfe8ff', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });

  private vortexMat = new THREE.MeshBasicMaterial({ color: '#4fe0c0', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });

  constructor(readonly mech: Mech, readonly info: BossInfo, private scene: THREE.Scene, private announce: BossAnnounce) {
    this.abilities = new Set(info.abilities);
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
    return this.abilities.has(a);
  }

  /** Boss vs Boss: the abilities on the pilot's keys, in key order. */
  get kit(): BossAbility[] { return [...this.abilities]; }

  /** Seconds until an ability can be used again (manual control). */
  cooldown(a: BossAbility): number { return Math.max(0, this.cd[a]); }

  /** Co-op host: told about every ability the boss AI uses, so the guest's game can replay it. */
  onAiCast: ((a: BossAbility, at: THREE.Vector3) => void) | null = null;

  /** Co-op guest: a boss the host runs can use every ability it might unlock. */
  grantAll(): void {
    for (const a of ['barrage', 'stomp', 'shield', 'blink', 'lance', 'lightning', 'vortex'] as BossAbility[]) this.abilities.add(a);
  }

  /** Lightning in manual mode tracks whoever was nearest when it was called. */
  private boltTarget: Mech | null = null;

  /**
   * Player-controlled boss: use an ability aimed at a point. `force` replays a cast that another pilot's
   * game already made (no cooldown check). Returns false while it is cooling down.
   */
  cast(a: BossAbility, aim: THREE.Vector3, ctx: CombatContext, force = false): boolean {
    const m = this.mech;
    if (!m.alive || !this.abilities.has(a)) return false;
    if (!force && this.cd[a] > 0) return false;
    this.cd[a] = PVP_CD[a];
    const ground = aim.clone().setY(0);
    switch (a) {
      case 'barrage':
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2;
          const r = i === 0 ? 0 : 7 + (i % 2) * 5;
          this.addStrike(ground.clone().add(new THREE.Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r)), 7, 150, BARRAGE_TELEGRAPH * 0.8 + i * 0.1);
        }
        audio.play('lock', m.center, 1.2);
        break;
      case 'stomp':
        if (this.stompT >= 0) return false;
        this.stompT = STOMP_WINDUP;
        this.stompRing = new THREE.Mesh(this.ringGeo, this.stompMat);
        this.stompRing.rotation.x = -Math.PI / 2;
        this.stompRing.position.copy(m.position).setY(0.1);
        this.scene.add(this.stompRing);
        audio.play('overheat', m.center, 1.2);
        break;
      case 'shield':
        this.shieldT = 5;
        m.damageMult = 0.25;
        audio.play('reloadDone', m.center, 1.4);
        break;
      case 'blink': {
        const dir = ground.clone().sub(m.position).setY(0);
        if (dir.lengthSq() < 1) dir.set(Math.sin(m.heading), 0, Math.cos(m.heading));
        m.push(dir.normalize().add(new THREE.Vector3(0, 0.2, 0)).normalize(), 40);
        ctx.effects.explosion(m.center.clone(), 1.5);
        audio.play('dash', m.center, 1.4);
        break;
      }
      case 'lance': {
        const base = Math.atan2(ground.x - m.position.x, ground.z - m.position.z);
        for (const off of [-0.3, 0, 0.3]) {
          for (let i = 0; i < 11; i++) {
            const d = 7 + i * 6.5;
            this.addStrike(m.position.clone().setY(0).add(new THREE.Vector3(Math.sin(base + off) * d, 0, Math.cos(base + off) * d)), 4, 120, 1.0 + i * 0.09, 'ice');
          }
        }
        audio.play('lock', m.center, 1.2);
        break;
      }
      case 'lightning': {
        let best: Mech | null = null, bd = Infinity;
        for (const o of ctx.mechs) {
          if (!o.alive || o.team === m.team) continue;
          const d = o.position.distanceTo(ground);
          if (d < bd) { bd = d; best = o; }
        }
        this.boltTarget = best;
        this.boltsLeft = 5;
        this.boltT = 0.2;
        break;
      }
      case 'vortex':
        if (this.vortexT >= 0) return false;
        this.vortexT = 2.6;
        this.vortexR = 30 * (this.info.scale / 2.3);
        this.vortexRing = new THREE.Mesh(this.ringGeo, this.vortexMat);
        this.vortexRing.rotation.x = -Math.PI / 2;
        this.scene.add(this.vortexRing);
        audio.play('lock', m.center, 1.3);
        break;
    }
    return true;
  }

  update(dt: number, ctx: CombatContext, target: Mech | null, visible: boolean): void {
    const m = this.mech;
    for (const k of Object.keys(this.cd) as BossAbility[]) this.cd[k] -= dt;
    this.updateStrikes(dt, ctx);
    this.updateFx(dt);
    this.updateStomp(dt, ctx);
    this.updateShield(dt);
    this.updateVortex(dt, ctx);
    // manual lightning: bolts follow the target picked at the cast
    if (!target && this.boltsLeft > 0 && this.boltTarget) {
      this.boltT -= dt;
      if (this.boltT <= 0) {
        this.boltT = 0.7;
        this.boltsLeft--;
        const bt = this.boltTarget;
        if (bt.alive) this.addStrike(bt.position.clone().add(bt.velocity.clone().setY(0).multiplyScalar(0.35)).setY(0), 5, 130, 1.0, 'bolt');
      }
    }
    if (!m.alive || !target || !target.alive) return;

    const dist = m.position.distanceTo(target.position);
    const hf = m.healthFraction;

    // phases: new attacks come online as the frame breaks
    const ph = this.info.phases?.[this.phase];
    if (ph && hf < ph.at) {
      this.phase++;
      for (const a of ph.add) { this.abilities.add(a); this.cd[a] = 2 + Math.random() * 2; }
      this.announce(ph.line);
      ctx.effects.explosion(m.center.clone(), 3);
      ctx.effects.addShake(0.8, m.position);
      audio.play('overheat', m.center, 1.5);
    }

    // vortex: a ring drags everything toward the boss, then the centre bursts
    if (this.has('vortex') && this.cd.vortex <= 0 && this.vortexT < 0 && dist < 48) {
      this.cd.vortex = hf < 0.5 ? 11 : 15;
      this.vortexT = 2.6;
      this.vortexR = 32 * (this.info.scale / 2.3);
      this.vortexRing = new THREE.Mesh(this.ringGeo, this.vortexMat);
      this.vortexRing.rotation.x = -Math.PI / 2;
      this.scene.add(this.vortexRing);
      this.announce('Vortex! Boost away from the centre before it bursts!');
      this.onAiCast?.('vortex', m.position);
      audio.play('lock', m.center, 1.3);
    }

    // energy shield at 60% and 30% structure
    if (this.has('shield') && this.shieldT <= 0) {
      const thresholds = [0.6, 0.3];
      if (this.shieldUsed < thresholds.length && hf < thresholds[this.shieldUsed]) {
        this.shieldUsed++;
        this.shieldT = 6;
        m.damageMult = 0.25;
        this.announce(`${m.callsign.toUpperCase()} raises an energy shield. Damage reduced, wait it out!`);
        this.onAiCast?.('shield', m.position);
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
      this.onAiCast?.('stomp', m.position);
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
      this.onAiCast?.('barrage', target.position.clone().add(lead));
      audio.play('lock', target.center, 1.2);
    }

    // ice lances: lines of frost spikes racing out from the boss toward the target (fan of three when hurt)
    if (this.has('lance') && this.cd.lance <= 0 && visible && dist < 130) {
      this.cd.lance = hf < 0.5 ? 6.5 : 9;
      const base = Math.atan2(target.position.x - m.position.x, target.position.z - m.position.z);
      const fan = hf < 0.5 ? [-0.32, 0, 0.32] : [0];
      for (const off of fan) {
        const a = base + off;
        for (let i = 0; i < 11; i++) {
          const d = 7 + i * 6.5;
          const p = m.position.clone().add(new THREE.Vector3(Math.sin(a) * d, 0, Math.cos(a) * d));
          this.addStrike(p, 4, 120, 1.1 + i * 0.1, 'ice');
        }
      }
      this.announce('Ice lances racing across the floor: step out of the line!');
      this.onAiCast?.('lance', target.position);
      audio.play('lock', m.center, 1.2);
    }

    // lightning: bolts that keep landing where the target is standing, a beat behind
    if (this.has('lightning') && this.cd.lightning <= 0 && (visible || dist < 40) && dist < 220 && this.boltsLeft <= 0) {
      this.cd.lightning = hf < 0.5 ? 8 : 11;
      this.boltsLeft = hf < 0.5 ? 6 : 4;
      this.boltT = 0;
      this.announce('Lightning is tracking you: keep moving!');
      this.onAiCast?.('lightning', target.position);
    }
    if (this.boltsLeft > 0) {
      this.boltT -= dt;
      if (this.boltT <= 0) {
        this.boltT = 0.75;
        this.boltsLeft--;
        const lead = target.velocity.clone().setY(0).multiplyScalar(0.35);
        this.addStrike(target.position.clone().add(lead).setY(0), 5, 130, 1.0, 'bolt');
      }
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

  private addStrike(pos: THREE.Vector3, radius: number, damage: number, delay: number, kind: StrikeKind = 'fire'): void {
    const ring = new THREE.Mesh(this.ringGeo, kind === 'ice' ? this.iceRingMat : kind === 'bolt' ? this.boltRingMat : this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(pos).setY(0.08);
    ring.scale.setScalar(radius);
    const fill = new THREE.Mesh(this.discGeo, kind === 'ice' ? this.iceFillMat : kind === 'bolt' ? this.boltFillMat : this.fillMat);
    fill.rotation.x = -Math.PI / 2;
    fill.position.copy(pos).setY(0.06);
    fill.scale.setScalar(0.01);
    this.scene.add(ring, fill);
    this.strikes.push({ pos, t: delay, ring, fill, radius, damage, kind, tele: kind === 'fire' ? BARRAGE_TELEGRAPH : delay });
  }

  private updateStrikes(dt: number, ctx: CombatContext): void {
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      s.t -= dt;
      // the inner disc grows to fill the ring as the impact nears
      const k = THREE.MathUtils.clamp(1 - s.t / s.tele, 0.01, 1);
      s.fill.scale.setScalar(s.radius * k);
      if (s.t > 0) continue;
      const p = s.pos.clone().setY(1);
      if (s.kind === 'ice') {
        // a cluster of frost spikes bursts out of the floor and melts away
        const g = new THREE.Group();
        g.position.copy(s.pos).setY(0);
        for (let i = 0; i < 5; i++) {
          const sp = new THREE.Mesh(this.spikeGeo, this.spikeMat);
          const a = Math.random() * Math.PI * 2, r = i === 0 ? 0 : 1 + Math.random() * s.radius * 0.6;
          const h = (i === 0 ? 5 : 2.5 + Math.random() * 2.5);
          sp.scale.set(1 + Math.random() * 0.5, h, 1 + Math.random() * 0.5);
          sp.position.set(Math.cos(a) * r, h / 2, Math.sin(a) * r);
          sp.rotation.set((Math.random() - 0.5) * 0.5, Math.random() * 3, (Math.random() - 0.5) * 0.5);
          g.add(sp);
        }
        this.scene.add(g);
        this.fx.push({ obj: g, t: 0, life: 1.6, grow: true });
        ctx.effects.dust(p, 3, 4);
        audio.play('reloadDone', p, 0.9);
        this.blast(ctx, s.pos, s.radius, s.damage, 3);
      } else if (s.kind === 'bolt') {
        const b = new THREE.Mesh(this.boltGeo, this.boltMat);
        b.scale.set(1, 120, 1);
        b.position.copy(s.pos).setY(60);
        this.scene.add(b);
        this.fx.push({ obj: b, t: 0, life: 0.3 });
        ctx.effects.explosion(p, s.radius * 0.5);
        ctx.effects.decal(s.pos, s.radius * 0.5);
        ctx.effects.addShake(0.4, s.pos);
        audio.play('artillery', p, 1.0);
        this.blast(ctx, s.pos, s.radius, s.damage, 4);
      } else {
        ctx.effects.explosion(p, s.radius * 0.7);
        ctx.effects.decal(s.pos, s.radius * 0.6);
        audio.play('explosionLarge', p, 1.1);
        this.blast(ctx, s.pos, s.radius, s.damage, 6);
      }
      s.ring.removeFromParent();
      s.fill.removeFromParent();
      this.strikes.splice(i, 1);
    }
  }

  private updateFx(dt: number): void {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.t += dt;
      const k = f.t / f.life;
      if (f.grow) {
        // spikes shoot up fast, hold, then sink back into the floor
        const up = Math.min(1, f.t / 0.12);
        f.obj.scale.set(1, k > 0.7 ? Math.max(0.01, (1 - k) / 0.3) : up, 1);
      } else {
        f.obj.visible = Math.sin(f.t * 60) > -0.5;
        ((f.obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
      }
      if (k >= 1) { f.obj.removeFromParent(); this.fx.splice(i, 1); }
    }
  }

  private updateVortex(dt: number, ctx: CombatContext): void {
    if (this.vortexT < 0 || !this.vortexRing) return;
    const m = this.mech;
    this.vortexT -= dt;
    const k = 1 - Math.max(0, this.vortexT) / 2.6;
    this.vortexRing.position.copy(m.position).setY(0.12);
    this.vortexRing.scale.setScalar(this.vortexR * (1 - k * 0.8));
    this.vortexRing.rotation.z += dt * 3;
    // the pull: everything inside the ring slides toward the boss
    for (const o of ctx.mechs) {
      if (!o.alive || o.team === m.team) continue;
      const dx = m.position.x - o.position.x, dz = m.position.z - o.position.z;
      const d = Math.hypot(dx, dz);
      if (d > this.vortexR || d < 4) continue;
      o.push(new THREE.Vector3(dx / d, 0, dz / d), 34 * dt);
    }
    if (this.vortexT > 0) return;
    this.vortexT = -1;
    this.vortexRing.removeFromParent();
    this.vortexRing = null;
    if (!m.alive) return;
    const R = 12 * (this.info.scale / 2.3);
    ctx.effects.explosion(m.position.clone().setY(1), 5);
    ctx.effects.addShake(1.4, m.position);
    audio.play('explosionLarge', m.position, 1.5);
    this.blast(ctx, m.position, R, 260, 24);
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
      // in Boss vs Boss the frame's damage tuning (outMult) is for its guns only, so abilities hit the same for every boss
      const tune = PVP_MANUAL.has(this) ? 1 / Math.max(0.05, this.mech.outMult) : 1;
      o.applyDamage(damage * f * DIFFICULTY.bossAbilityDamage * tune, this.mech, o.center.clone(), ctx);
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
    for (const f of this.fx) f.obj.removeFromParent();
    this.vortexRing?.removeFromParent();
    this.vortexMat.dispose();
    for (const d of [this.iceRingMat, this.iceFillMat, this.boltRingMat, this.boltFillMat, this.spikeGeo, this.spikeMat, this.boltGeo, this.boltMat]) d.dispose();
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
