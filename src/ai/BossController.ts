import * as THREE from 'three';
import type { BossAbility, BossInfo } from '../data/archetypes';
import type { Mech } from '../game/Mech';
import type { CombatContext } from '../game/CombatContext';
import type { AIController } from './AIController';
import type { Hazards } from './Hazards';
import { ramImpact } from './AIController';
import { audio } from '../engine/AudioEngine';
import { DIFFICULTY } from '../data/difficulty';

/**
 * Boss frames: signature attacks layered on top of the normal AI controller.
 *
 * The AI-driven boss runs an attack sequencer instead of firing every ability whenever its cooldown ends:
 * - one signature attack at a time, chosen by range and never the same one twice running, with a breather
 *   (`gapT`) between them that shortens as the boss escalates;
 * - every attack is telegraphed on the ground first (rings, lanes, marks), so it can be read and dodged;
 * - the big ones end in a recovery window: the boss stands still with its vents open (Mech.exposed) and takes
 *   extra damage, so learning a pattern pays off;
 * - phases (BossInfo.phases): at set health the boss breaks out with a shockwave, gains attacks and speeds up;
 * - in co-op it keeps an aggro table and turns on whoever hurts it most, aims barrages at both pilots, and
 *   attacks a little more often.
 *
 * Co-op sync: the host's boss decides; each cast goes to the guest with its aim point, a pattern seed and the
 * target's slot, and both games build the same pattern from that seed (perform()). Each game applies the damage
 * to its own pilot. Phases stream with the enemy state (syncPhase()).
 */

type StrikeKind = 'fire' | 'ice' | 'bolt';
interface Strike { pos: THREE.Vector3; t: number; ring: THREE.Mesh; fill: THREE.Mesh; radius: number; damage: number; kind: StrikeKind; tele: number }
/** Short-lived impact visuals: ice spikes, lightning columns. */
interface Fx { obj: THREE.Object3D; t: number; life: number; grow?: boolean }

const BARRAGE_TELEGRAPH = 2.2;
const STOMP_WINDUP = 1.25;
const STOMP_RADIUS_BASE = 13;
/** Damage taken during a recovery window. */
const EXPOSED_MULT = 1.35;
/** Boss charge: the juggernaut ram, scaled up. */
export const BOSS_RAM = { windup: 1.1, speed: 40, rush: 1.3, damage: 170, knock: 24 };
/** Recovery window (s) after each signature attack; 0 = the boss carries straight on. */
const RECOVER: Partial<Record<BossAbility, number>> = { stomp: 1.5, vortex: 2.0, charge: 1.9, pounce: 1.6, siege: 2.2, lance: 0.9, lockdown: 0.7 };
/** Shortest time before the same attack can come again (the sequencer also avoids repeats). */
const REUSE: Record<BossAbility, number> = { barrage: 9, stomp: 6, shield: 0, blink: 6, lance: 7, lightning: 9, vortex: 12, charge: 10, siege: 16, pounce: 9, lockdown: 14 };
/** Boss vs Boss cooldowns (seconds) when a pilot uses the abilities by hand. */
/** Controllers driven by a pilot (Boss vs Boss). */
export const PVP_MANUAL = new WeakSet<BossController>();
export const PVP_CD: Record<BossAbility, number> = { barrage: 11, stomp: 7, shield: 20, blink: 5, lance: 8, lightning: 12, vortex: 15, charge: 9, siege: 16, pounce: 9, lockdown: 14 };
const ALL: BossAbility[] = ['barrage', 'stomp', 'shield', 'blink', 'lance', 'lightning', 'vortex', 'charge', 'siege', 'pounce', 'lockdown'];

export type BossAnnounce = (text: string) => void;

/** Small seeded generator so host and guest build identical patterns. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const _v = new THREE.Vector3();

export class BossController {
  /** Expedition bosses sleep until the pilot steps into their arena. */
  engaged = true;
  private cd: Record<BossAbility, number> = { barrage: 7, stomp: 4, shield: 0, blink: 6, lance: 5, lightning: 6, vortex: 6, charge: 5, siege: 8, pounce: 6, lockdown: 8 };
  private abilities: Set<BossAbility>;
  /** Phases passed (index into BossInfo.phases). */
  phase = 0;
  private vortexT = -1;
  private vortexRing: THREE.Mesh | null = null;
  private vortexR = 0;
  private fx: Fx[] = [];
  private boltsLeft = 0;
  private boltT = 0;
  private strikes: Strike[] = [];
  private stompT = -1;
  private stompRing: THREE.Mesh | null = null;
  private stompFill: THREE.Mesh | null = null;
  /** Current stomp (or phase-break shockwave) size and damage. */
  private stompR = 0;
  private stompDmg = 230;
  private stompWind = STOMP_WINDUP;
  private shieldT = 0;
  private shieldUsed = 0; // thresholds consumed
  private shieldMesh: THREE.Mesh;
  private ringGeo = new THREE.RingGeometry(0.92, 1, 48);
  private discGeo = new THREE.CircleGeometry(1, 48);
  private ringMat = new THREE.MeshBasicMaterial({ color: '#ff3a1a', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  private fillMat = new THREE.MeshBasicMaterial({ color: '#ff3a1a', transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
  private stompMat = new THREE.MeshBasicMaterial({ color: '#ffb02a', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
  private stompFillMat = new THREE.MeshBasicMaterial({ color: '#ffb02a', transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide });
  private iceRingMat = new THREE.MeshBasicMaterial({ color: '#7fe8ff', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  private iceFillMat = new THREE.MeshBasicMaterial({ color: '#7fe8ff', transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
  private boltRingMat = new THREE.MeshBasicMaterial({ color: '#a8c4ff', transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
  private boltFillMat = new THREE.MeshBasicMaterial({ color: '#a8c4ff', transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
  private spikeGeo = new THREE.ConeGeometry(0.7, 1, 5);
  private spikeMat = new THREE.MeshStandardMaterial({ color: '#cfefff', emissive: '#5ad0ff', emissiveIntensity: 0.8, roughness: 0.15, metalness: 0.1, flatShading: true, transparent: true });
  private boltGeo = new THREE.CylinderGeometry(0.5, 0.9, 1, 8, 1, true);
  private boltMat = new THREE.MeshBasicMaterial({ color: '#dfe8ff', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  private markMat = new THREE.MeshBasicMaterial({ color: '#ff2a6a', transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });

  private vortexMat = new THREE.MeshBasicMaterial({ color: '#4fe0c0', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });

  /* ── the attack sequencer (AI-driven bosses on the machine that runs them) ── */
  /** The boss's own AI controller (host/solo): the boss borrows its legs for charges and holds. */
  ai: AIController | null = null;
  /** Ground hazards (lockdown fields). */
  hazards: Hazards | null = null;
  /** Living pilots in the fight: more than one speeds the boss up a little. */
  pilots = 1;
  private gapT = 3.5;
  private recoverT = 0;
  private last: BossAbility | null = null;
  private last2: BossAbility | null = null;
  private tempo = 1;
  private aggro = new Map<Mech, number>();
  private hpPrev = -1;
  private focus: Mech | null = null;
  private focusT = 0;
  /** Charge in progress: wind-up (chargeT ≥ 0), then the rush (rushT ≥ 0). */
  private chargeT = -1;
  private rushT = -1;
  private chargeHit = false;
  private chargeAim = new THREE.Vector3();
  /** Pounce: a mark on the ground, a leap to it, a slam. */
  private pounceT = -1;
  private pounceAt = new THREE.Vector3();
  private pounceMark: THREE.Mesh | null = null;
  /** Siege: anchored while the creeping barrage walks out. */
  private siegeT = -1;
  /** Phase break: the shockwave, then the new attacks. */
  private breakT = -1;
  private seedN = 1;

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
    this.seedN = (mech.id * 7919 + 17) >>> 0;
  }

  get shielded(): boolean {
    return this.shieldT > 0;
  }

  /** In a recovery window (vents open). */
  get exposed(): boolean {
    return this.mech.exposed;
  }

  private has(a: BossAbility): boolean {
    return this.abilities.has(a);
  }

  /** Boss vs Boss: the abilities on the pilot's keys, in key order. */
  get kit(): BossAbility[] { return [...this.abilities]; }

  /** Seconds until an ability can be used again (manual control). */
  cooldown(a: BossAbility): number { return Math.max(0, this.cd[a]); }

  /** Co-op host: told about every ability the boss AI uses (aim point, pattern seed, target), so the guest's game can replay it. */
  onAiCast: ((a: BossAbility, at: THREE.Vector3, seed: number, target: Mech | null) => void) | null = null;

  /** Co-op guest: a boss the host runs can use every ability it might unlock. */
  grantAll(): void {
    for (const a of ALL) this.abilities.add(a);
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
        this.beginStomp(STOMP_RADIUS_BASE * this.info.scale, 230, STOMP_WINDUP * 0.8);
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
        this.beginVortex(30 * (this.info.scale / 2.3));
        break;
      default:
        // the AI-only signature attacks are not in any Boss vs Boss kit
        return this.perform(a, aim, ctx, 1, null);
    }
    return true;
  }

  /** Co-op guest: replay a cast the host's boss made, from the same seed. */
  replay(a: BossAbility, aim: THREE.Vector3, ctx: CombatContext, seed: number, target: Mech | null): void {
    if (!this.mech.alive) return;
    this.abilities.add(a);
    this.perform(a, aim, ctx, seed, target);
  }

  /** Co-op guest: the host's boss passed into a new phase. */
  syncPhase(ph: number, ctx: CombatContext): void {
    while (this.phase < ph && this.info.phases && this.phase < this.info.phases.length) this.enterPhase(ctx);
  }

  /* ───────── the attacks (same on host and guest for a given seed) ───────── */

  private perform(a: BossAbility, aim: THREE.Vector3, ctx: CombatContext, seed: number, target: Mech | null): boolean {
    const m = this.mech;
    const R = rng(seed);
    const gy = aim.y;
    switch (a) {
      case 'barrage': {
        // a ring of shells round where the pilot is heading; a gap is always left somewhere in it
        const late = m.healthFraction < 0.5;
        const n = late ? 7 : 5;
        const gap = Math.floor(R() * n);
        for (let i = 0; i < n; i++) {
          if (i === gap && i !== 0) continue;
          const ang = (i / n) * Math.PI * 2 + R();
          const r = i === 0 ? 0 : 6 + R() * 10;
          this.addStrike(_v.set(aim.x + Math.cos(ang) * r, gy, aim.z + Math.sin(ang) * r).clone(), 7, 150, BARRAGE_TELEGRAPH + i * 0.12);
        }
        this.announce('Artillery barrage marked: move out of the red circles!');
        audio.play('lock', target?.center ?? aim, 1.2);
        return true;
      }
      case 'stomp':
        if (this.stompT >= 0) return false;
        this.beginStomp(STOMP_RADIUS_BASE * this.info.scale, 230, STOMP_WINDUP);
        this.announce('Seismic stomp incoming: get clear of the ring!');
        return true;
      case 'shield':
        this.shieldT = 6;
        m.damageMult = 0.25;
        this.announce(`${m.callsign.toUpperCase()} raises an energy shield. Damage reduced, wait it out!`);
        audio.play('reloadDone', m.center, 1.4);
        return true;
      case 'blink': {
        // a dash to the pilot's flank (the boss's legs move it on the host; the guest just sees the flash)
        const side = R() < 0.5 ? 1 : -1;
        const dx = aim.x - m.position.x, dz = aim.z - m.position.z;
        const dl = Math.max(0.1, Math.hypot(dx, dz));
        if (!m.remote) m.push(_v.set((-dz / dl) * side + dx / dl * 0.35, 0.25, (dx / dl) * side + dz / dl * 0.35).normalize(), 38);
        ctx.effects.explosion(m.center.clone(), 1.5);
        audio.play('dash', m.center, 1.4);
        return true;
      }
      case 'lance': {
        // lines of frost spikes racing out from the boss toward the pilot (a fan of three when hurt)
        const base = Math.atan2(aim.x - m.position.x, aim.z - m.position.z);
        const fan = m.healthFraction < 0.5 ? [-0.32, 0, 0.32] : [0];
        for (const off of fan) {
          const a2 = base + off;
          for (let i = 0; i < 11; i++) {
            const d = 7 + i * 6.5;
            this.addStrike(new THREE.Vector3(m.position.x + Math.sin(a2) * d, m.position.y, m.position.z + Math.cos(a2) * d), 4, 120, 1.1 + i * 0.1, 'ice');
          }
        }
        this.announce('Ice lances racing across the floor: step out of the line!');
        audio.play('lock', m.center, 1.2);
        return true;
      }
      case 'lightning':
        // bolts that keep landing where the pilot is standing, a beat behind
        this.boltTarget = target;
        this.boltsLeft = m.healthFraction < 0.5 ? 6 : 4;
        this.boltT = 0.3;
        this.announce('Lightning is tracking you: keep moving!');
        return true;
      case 'vortex':
        if (this.vortexT >= 0) return false;
        this.beginVortex(32 * (this.info.scale / 2.3));
        this.announce('Vortex! Boost away from the centre before it bursts!');
        return true;
      case 'charge': {
        // a lane drawn on the ground at the pilot, a wind-up, then the boss runs it down
        if (!this.ai) {
          // co-op guest: the lane and the rush arrive with the host's enemy stream (Battle checks the hit on our pilot)
          this.announce(`${m.callsign.toUpperCase()} lowers its shoulder: side-step the lane!`);
          audio.play('teleCharge', m.center, 1.4);
          return true;
        }
        this.chargeT = 0;
        this.rushT = -1;
        this.chargeHit = false;
        this.chargeAim.copy(aim);
        m.ramYaw = Math.atan2(aim.x - m.position.x, aim.z - m.position.z);
        m.ramTele = 0.01;
        this.announce(`${m.callsign.toUpperCase()} lowers its shoulder: side-step the lane!`);
        audio.play('teleCharge', m.center, 1.4);
        return true;
      }
      case 'pounce': {
        // a mark on the pilot; a beat later the boss leaps onto it and slams
        this.pounceT = 0;
        this.pounceAt.copy(aim);
        const mark = new THREE.Mesh(this.ringGeo, this.markMat);
        mark.rotation.x = -Math.PI / 2;
        mark.position.set(aim.x, gy + 0.12, aim.z);
        mark.scale.setScalar(9);
        this.scene.add(mark);
        this.pounceMark?.removeFromParent();
        this.pounceMark = mark;
        this.addStrike(new THREE.Vector3(aim.x, gy, aim.z), 9, 190, 1.6);
        this.announce(`${m.callsign.toUpperCase()} marks its prey: get out of the circle!`);
        audio.play('lock', m.center, 1.4);
        return true;
      }
      case 'siege': {
        // anchored, it walks rows of shells out from itself, through the pilot and past them
        const base = Math.atan2(aim.x - m.position.x, aim.z - m.position.z);
        const fx = Math.sin(base), fz = Math.cos(base);
        const dist = Math.hypot(aim.x - m.position.x, aim.z - m.position.z);
        const rows = 5;
        const step = Math.max(8, (dist + 18) / rows);
        for (let r = 0; r < rows; r++) {
          const d = 14 + r * step;
          const skip = Math.floor(R() * 5);
          for (let c = 0; c < 5; c++) {
            if (c === skip && r % 2 === 1) continue; // every other row leaves a gap to run through
            const off = (c - 2) * 7.5;
            const p = new THREE.Vector3(m.position.x + fx * d - fz * off, gy, m.position.z + fz * d + fx * off);
            this.addStrike(p, 5.2, 120, 1.7 + r * 0.55);
          }
        }
        this.siegeT = 1.7 + rows * 0.55 + 0.2;
        this.announce(`${m.callsign.toUpperCase()} anchors its siege battery: the shelling walks toward you!`);
        audio.play('lock', m.center, 1.4);
        ctx.effects.addShake(0.5, m.position);
        return true;
      }
      case 'lockdown': {
        // fields boxing the pilot in, leaving gaps between them, and one on the pilot that arms late
        if (!this.hazards) return false;
        const rot = R() * Math.PI * 2;
        for (let i = 0; i < 4; i++) {
          const ang = rot + (i / 4) * Math.PI * 2;
          this.hazards.add({ x: aim.x + Math.sin(ang) * 13, y: gy, z: aim.z + Math.cos(ang) * 13, r: 6.5, w: 1.2, l: 7, dps: 30, team: m.team }, m, true);
        }
        this.hazards.add({ x: aim.x, y: gy, z: aim.z, r: 6, w: 2.2, l: 5, dps: 36, team: m.team }, m, true);
        this.announce(`${m.callsign.toUpperCase()} locks down the ground: get out through a gap!`);
        audio.play('lock', m.center, 1.3);
        return true;
      }
    }
    return false;
  }

  private beginStomp(R: number, dmg: number, windup: number): void {
    const m = this.mech;
    this.stompT = windup;
    this.stompWind = windup;
    this.stompR = R;
    this.stompDmg = dmg;
    // the full danger zone shows at once; the fill rising inside it is the timer
    this.stompRing = new THREE.Mesh(this.ringGeo, this.stompMat);
    this.stompRing.rotation.x = -Math.PI / 2;
    this.stompRing.scale.setScalar(R);
    this.stompFill = new THREE.Mesh(this.discGeo, this.stompFillMat);
    this.stompFill.rotation.x = -Math.PI / 2;
    this.stompFill.scale.setScalar(0.01);
    this.scene.add(this.stompRing, this.stompFill);
    this.placeStomp();
    audio.play('overheat', m.center, 1.2);
  }

  private placeStomp(): void {
    const p = this.mech.position;
    this.stompRing?.position.set(p.x, p.y + 0.1, p.z);
    this.stompFill?.position.set(p.x, p.y + 0.08, p.z);
  }

  private beginVortex(R: number): void {
    const m = this.mech;
    this.vortexT = 2.6;
    this.vortexR = R;
    this.vortexRing = new THREE.Mesh(this.ringGeo, this.vortexMat);
    this.vortexRing.rotation.x = -Math.PI / 2;
    this.scene.add(this.vortexRing);
    audio.play('lock', m.center, 1.3);
  }

  /** Busy with a signature move (the sequencer waits, the boss's own guns hold). */
  private get busy(): boolean {
    return this.stompT >= 0 || this.vortexT >= 0 || this.chargeT >= 0 || this.rushT >= 0 || this.pounceT >= 0 || this.siegeT >= 0 || this.breakT >= 0;
  }

  /** Phase change: a shockwave, new attacks and a quicker tempo. */
  private enterPhase(ctx: CombatContext): void {
    const ph = this.info.phases?.[this.phase];
    if (!ph) return;
    this.phase++;
    for (const a of ph.add) { this.abilities.add(a); this.cd[a] = Math.min(this.cd[a], 1.5 + Math.random() * 2); }
    this.tempo = ph.tempo ?? Math.max(0.6, this.tempo * 0.85);
    this.announce(ph.line);
    const m = this.mech;
    ctx.effects.explosion(m.center.clone(), 3);
    ctx.effects.addShake(0.8, m.position);
    audio.play('overheat', m.center, 1.5);
    // break-out shockwave: shorter reach and softer than a stomp, but it clears the boss's feet
    if (this.stompT < 0) this.beginStomp(STOMP_RADIUS_BASE * this.info.scale * 0.8, 110, 1.3);
    this.breakT = 1.4;
    this.recoverT = 0;
    this.setExposed(false);
  }

  private setExposed(on: boolean): void {
    const m = this.mech;
    m.exposed = on;
    m.damageMult = this.shieldT > 0 ? 0.25 : on ? EXPOSED_MULT : 1;
  }

  /** Who the boss is angry at: whoever hurt it most lately, with a pull toward the nearest. */
  private pickFocus(ctx: CombatContext, dt: number, fallback: Mech): Mech {
    const m = this.mech;
    const hp = m.structure + m.armor;
    if (this.hpPrev >= 0 && hp < this.hpPrev && m.lastAttacker) this.aggro.set(m.lastAttacker, (this.aggro.get(m.lastAttacker) ?? 0) + (this.hpPrev - hp));
    this.hpPrev = hp;
    const decay = Math.pow(0.9, dt);
    let alive = 0;
    for (const [k, v] of this.aggro) {
      if (!k.alive || !ctx.mechs.includes(k)) this.aggro.delete(k);
      else this.aggro.set(k, v * decay);
    }
    this.focusT -= dt;
    if (this.focus && this.focus.alive && this.focusT > 0 && ctx.mechs.includes(this.focus)) return this.focus;
    let best = fallback, bs = -Infinity;
    for (const o of ctx.mechs) {
      if (!o.alive || o.team === m.team) continue;
      const d = o.position.distanceTo(m.position);
      if (d > 260) continue;
      alive++;
      const s = (this.aggro.get(o) ?? 0) / Math.max(1, m.stats.structure) * 600 + 60 / Math.max(10, d) * 10 + (o === this.focus ? 4 : 0);
      if (s > bs) { bs = s; best = o; }
    }
    this.pilots = Math.max(1, alive);
    this.focus = best;
    this.focusT = 6;
    return best;
  }

  /** Pick the next signature attack: by range, never the same twice running, rarely the one before. */
  private choose(dist: number, visible: boolean, near: boolean): BossAbility | null {
    const w: [BossAbility, number][] = [];
    const add = (a: BossAbility, v: number) => {
      if (!this.has(a) || v <= 0 || this.cd[a] > 0) return;
      w.push([a, v * (a === this.last ? 0.1 : a === this.last2 ? 0.5 : 1)]);
    };
    add('stomp', near ? 3 : 0);
    add('vortex', dist < 48 ? 2 : 0);
    add('charge', dist > 14 && dist < 75 && visible ? 2.2 : 0);
    add('barrage', visible && dist < 220 ? 1.5 : 0);
    add('lance', visible && dist < 130 ? 2 : 0);
    add('lightning', dist < 220 && this.boltsLeft <= 0 && (visible || dist < 40) ? 1.4 : 0);
    add('blink', visible ? 1 : 0);
    add('pounce', visible && dist > 14 && dist < 95 ? 2 : 0);
    add('siege', dist > 28 && dist < 180 && visible ? 2 : 0);
    add('lockdown', visible && dist < 150 ? 1.8 : 0);
    let sum = 0;
    for (const [, v] of w) sum += v;
    if (sum <= 0) return null;
    let r = Math.random() * sum;
    for (const [a, v] of w) { r -= v; if (r <= 0) return a; }
    return w[w.length - 1][0];
  }

  update(dt: number, ctx: CombatContext, target: Mech | null, visible: boolean): void {
    const m = this.mech;
    for (const k of Object.keys(this.cd) as BossAbility[]) this.cd[k] -= dt;
    this.updateStrikes(dt, ctx);
    this.updateFx(dt);
    this.updateStomp(dt, ctx);
    this.updateShield(dt);
    this.updateVortex(dt, ctx);
    this.updateCharge(dt, ctx);
    this.updatePounce(dt, ctx);
    this.updateBolts(dt, target);
    if (this.siegeT >= 0) { this.siegeT -= dt; if (this.siegeT < 0 && this.ai) this.endMove('siege'); }
    if (this.breakT >= 0) this.breakT -= dt;
    // the boss's own legs: held still while it winds up, anchors or recovers (host/solo only)
    const ai = this.ai;
    if (ai && m.alive && (this.busy || this.recoverT > 0) && this.chargeT < 0 && this.rushT < 0) {
      ai.holdT = Math.max(ai.holdT, 0.1);
      ai.holdMove.set(0, 0);
      ai.holdBoost = false;
      ai.holdAim = this.recoverT <= 0;
      ai.holdFire = this.recoverT <= 0 && (this.siegeT >= 0 || this.vortexT >= 0);
    }
    if (this.recoverT > 0) {
      this.recoverT -= dt;
      if (this.recoverT <= 0) { this.setExposed(false); }
    }
    if (!m.alive) { if (m.exposed) this.setExposed(false); return; }
    if (!target || !target.alive || !this.ai) return; // a guest's boss (or Boss vs Boss) only plays what it is told

    const focus = this.pickFocus(ctx, dt, target);
    const dist = m.position.distanceTo(focus.position);
    const hf = m.healthFraction;

    // phases: the frame breaks out, gains attacks and speeds up
    const ph = this.info.phases?.[this.phase];
    if (ph && hf < ph.at && !this.busy) {
      this.enterPhase(ctx);
      return;
    }

    // energy shield at 60% and 30% structure (a reaction, not part of the sequence)
    if (this.has('shield') && this.shieldT <= 0 && this.recoverT <= 0) {
      const thresholds = [0.6, 0.3];
      if (this.shieldUsed < thresholds.length && hf < thresholds[this.shieldUsed]) {
        this.shieldUsed++;
        this.cast2('shield', ctx, m.position, null);
      }
    }

    if (this.busy || this.recoverT > 0) return;
    this.gapT -= dt;
    if (this.gapT > 0) return;
    // anyone within stomp reach (co-op: either pilot) can draw a stomp
    const stompR = STOMP_RADIUS_BASE * this.info.scale * 0.85;
    let near = false;
    for (const o of ctx.mechs) if (o.alive && o.team !== m.team && o.position.distanceTo(m.position) < stompR) near = true;
    const sees = visible || focus !== target;
    const a = this.choose(dist, sees, near);
    if (!a) { this.gapT = 0.5; return; }
    const aim = _v.copy(focus.position);
    if (a === 'barrage') aim.addScaledVector(focus.velocity.clone().setY(0), 1.2);
    this.cast2(a, ctx, aim, focus);
    // co-op: a barrage for the other pilot too
    if (a === 'barrage' && this.pilots > 1) {
      for (const o of ctx.mechs) {
        if (o === focus || !o.alive || o.team === m.team || o.position.distanceTo(m.position) > 220) continue;
        this.cast2('barrage', ctx, o.position.clone().addScaledVector(o.velocity.clone().setY(0), 1.2), o);
        break;
      }
    }
    this.last2 = this.last;
    this.last = a;
    this.cd[a] = REUSE[a] * this.tempo;
    // combo: a blink close in is followed at once by a stomp
    if (a === 'blink' && this.has('stomp') && this.cd.stomp <= 0 && dist < stompR * 1.6) { this.gapT = 0.45; this.cd.blink = REUSE.blink; this.last = 'blink'; return; }
    if (!this.busy) this.endMove(a);
  }

  /** Make a cast here and send it on (seeded, so the guest builds the same pattern). */
  private cast2(a: BossAbility, ctx: CombatContext, aim: THREE.Vector3, target: Mech | null): void {
    const seed = (this.seedN = (Math.imul(this.seedN, 1103515245) + 12345) >>> 0);
    const at = aim.clone();
    if (this.perform(a, at, ctx, seed, target)) this.onAiCast?.(a, at, seed, target);
  }

  /** A move finished: open the recovery window (if it has one) and set the breather before the next. */
  private endMove(a: BossAbility): void {
    const rec = RECOVER[a] ?? 0;
    if (rec > 0 && this.mech.alive) {
      this.recoverT = rec;
      this.setExposed(true);
      if (this.ai) audio.play('reloadDone', this.mech.center, 0.8);
    }
    const coop = this.pilots > 1 ? 0.88 : 1;
    this.gapT = (1.6 + Math.random() * 1.4) * this.tempo * coop;
  }

  /* ───────── per-frame parts of the moves ───────── */

  private updateBolts(dt: number, target: Mech | null): void {
    if (this.boltsLeft <= 0) return;
    const bt = this.boltTarget && this.boltTarget.alive ? this.boltTarget : target;
    this.boltT -= dt;
    if (this.boltT > 0) return;
    this.boltT = 0.75;
    this.boltsLeft--;
    if (!bt || !bt.alive) return;
    const lead = bt.velocity.clone().setY(0).multiplyScalar(0.35);
    this.addStrike(bt.position.clone().add(lead), 5, 130, 1.0, 'bolt');
  }

  private updateCharge(dt: number, ctx: CombatContext): void {
    const m = this.mech;
    if (this.chargeT >= 0) {
      this.chargeT += dt;
      const k = this.chargeT / BOSS_RAM.windup;
      m.ramTele = Math.min(1, Math.max(0.01, k));
      if (this.ai) {
        // planted while the lane is drawn; it keeps tracking until the last third
        if (k < 0.7 && this.focus?.alive) {
          const f = this.focus;
          m.ramYaw = Math.atan2(f.position.x - m.position.x, f.position.z - m.position.z);
        }
        this.ai.holdT = Math.max(this.ai.holdT, 0.1);
        this.ai.holdMove.set(0, 0);
        this.ai.holdBoost = false;
        this.ai.holdAim = false;
        this.ai.cmd.aimPoint.set(m.position.x + Math.sin(m.ramYaw) * 40, m.position.y + m.model.height * 0.6, m.position.z + Math.cos(m.ramYaw) * 40);
      }
      if (this.chargeT >= BOSS_RAM.windup) {
        this.chargeT = -1;
        this.rushT = 0;
        m.ramTele = 0;
        m.ramRush = true;
        if (!m.remote) m.push(_v.set(Math.sin(m.ramYaw), 0, Math.cos(m.ramYaw)), BOSS_RAM.speed * 0.6);
        ctx.effects.addShake(0.5, m.position);
        audio.play('boostIgnite', m.position, 1.4);
      }
      return;
    }
    if (this.rushT < 0) return;
    this.rushT += dt;
    const fx = Math.sin(m.ramYaw), fz = Math.cos(m.ramYaw);
    if (this.ai) {
      this.ai.holdT = Math.max(this.ai.holdT, 0.1);
      this.ai.holdMove.set(fx, fz);
      this.ai.holdBoost = true;
      this.ai.holdAim = false;
      this.ai.cmd.aimPoint.set(m.position.x + fx * 40, m.position.y + m.model.height * 0.6, m.position.z + fz * 40);
      const along = m.velocity.x * fx + m.velocity.z * fz;
      if (along < BOSS_RAM.speed) m.push(_v.set(fx, 0, fz), Math.min(BOSS_RAM.speed - along, 110 * dt));
    }
    if (this.ai && !this.chargeHit && m.alive && ramImpact(m, ctx, BOSS_RAM.damage * DIFFICULTY.bossAbilityDamage, BOSS_RAM.knock)) this.chargeHit = true;
    const wall = this.rushT > 0.4 && m.horizontalSpeed < 8 && !m.remote;
    if (this.rushT > BOSS_RAM.rush || wall) {
      this.rushT = -1;
      m.ramRush = false;
      if (wall) { ctx.effects.addShake(0.9, m.position); ctx.effects.dust(m.position, 3, 10); audio.play('artillery', m.position, 1.2); }
      if (this.ai) {
        this.endMove('charge');
        // into a wall: it is stuck there a moment longer
        if (wall) this.recoverT += 0.8;
        else if (this.chargeHit) this.recoverT *= 0.6;
      }
    }
  }

  private updatePounce(dt: number, ctx: CombatContext): void {
    if (this.pounceT < 0) return;
    const m = this.mech;
    const before = this.pounceT;
    this.pounceT += dt;
    if (this.pounceMark) {
      this.pounceMark.rotation.z += dt * 4;
      (this.pounceMark.material as THREE.MeshBasicMaterial).opacity = 0.5 + 0.4 * Math.sin(this.pounceT * 18);
    }
    // the leap (host): timed so it comes down on the mark as the strike lands
    if (before < 0.9 && this.pounceT >= 0.9 && !m.remote && m.alive) {
      const dx = this.pounceAt.x - m.position.x, dz = this.pounceAt.z - m.position.z;
      const d = Math.hypot(dx, dz);
      const stop = Math.max(0, d - m.model.radius * 0.5);
      if (d > 0.5) m.push(_v.set(dx / d, 0, dz / d).multiplyScalar(stop / 0.7).setY(9), 1);
      ctx.effects.explosion(m.center.clone(), 1.5);
      audio.play('dash', m.center, 1.4);
    }
    if (this.ai && m.alive && this.pounceT > 0.9 && this.pounceT < 1.6) {
      this.ai.holdT = Math.max(this.ai.holdT, 0.1);
      this.ai.holdMove.set(0, 0);
      this.ai.holdAim = false;
    }
    if (this.pounceT >= 1.65) {
      this.pounceT = -1;
      this.pounceMark?.removeFromParent();
      this.pounceMark = null;
      ctx.effects.addShake(1, this.pounceAt);
      if (this.ai) this.endMove('pounce');
    }
  }

  private addStrike(pos: THREE.Vector3, radius: number, damage: number, delay: number, kind: StrikeKind = 'fire'): void {
    const ring = new THREE.Mesh(this.ringGeo, kind === 'ice' ? this.iceRingMat : kind === 'bolt' ? this.boltRingMat : this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(pos).setY(pos.y + 0.08);
    ring.scale.setScalar(radius);
    const fill = new THREE.Mesh(this.discGeo, kind === 'ice' ? this.iceFillMat : kind === 'bolt' ? this.boltFillMat : this.fillMat);
    fill.rotation.x = -Math.PI / 2;
    fill.position.copy(pos).setY(pos.y + 0.06);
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
      const p = s.pos.clone().setY(s.pos.y + 1);
      if (s.kind === 'ice') {
        // a cluster of frost spikes bursts out of the floor and melts away
        const g = new THREE.Group();
        g.position.copy(s.pos);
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
        b.position.copy(s.pos).setY(s.pos.y + 60);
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
    this.vortexRing.position.copy(m.position).setY(m.position.y + 0.12);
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
    if (this.ai) this.endMove('vortex');
    const R = 12 * (this.info.scale / 2.3);
    ctx.effects.explosion(m.position.clone().setY(1), 5);
    ctx.effects.addShake(1.4, m.position);
    audio.play('explosionLarge', m.position, 1.5);
    this.blast(ctx, m.position, R, 260, 24);
  }

  private updateStomp(dt: number, ctx: CombatContext): void {
    if (this.stompT < 0 || !this.stompRing) return;
    const m = this.mech;
    const R = this.stompR;
    this.stompT -= dt;
    const k = 1 - Math.max(0, this.stompT) / this.stompWind;
    this.stompFill?.scale.setScalar(Math.max(0.01, R * k));
    this.stompMat.opacity = 0.55 + 0.4 * Math.sin(k * k * 40);
    this.placeStomp();
    if (this.stompT > 0) return;
    this.stompT = -1;
    this.stompRing.removeFromParent();
    this.stompFill?.removeFromParent();
    this.stompRing = null;
    this.stompFill = null;
    if (!m.alive) return;
    ctx.effects.explosion(m.position.clone().setY(m.position.y + 0.5), 4);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      ctx.effects.dust(m.position.clone().add(new THREE.Vector3(Math.cos(a) * R * 0.6, 0.3, Math.sin(a) * R * 0.6)), 3, 6);
    }
    audio.play('artillery', m.position, 1.5);
    ctx.effects.addShake(1.2, m.position);
    this.blast(ctx, m.position, R, this.stompDmg, 26 * (this.stompDmg / 230));
    // a stomp leaves the boss planted for a moment (a phase-break shockwave does not)
    if (this.ai && this.breakT < 0) this.endMove('stomp');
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
        m.damageMult = m.exposed ? EXPOSED_MULT : 1;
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
    this.stompFill?.removeFromParent();
    this.pounceMark?.removeFromParent();
    this.stompFillMat.dispose();
    this.markMat.dispose();
    this.mech.exposed = false;
    this.mech.ramTele = 0;
    this.mech.ramRush = false;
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
