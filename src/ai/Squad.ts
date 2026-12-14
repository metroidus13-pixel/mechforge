import * as THREE from 'three';
import type { Mech } from '../game/Mech';
import type { AIController } from './AIController';
import { ALERT_DEFAULT, ALERT_RANGE, LINK } from '../data/roles';

/**
 * What the squad knows about one enemy pilot. Built from every member's eyes, so a frame that lost sight of
 * the pilot still knows roughly where they are, and the squad can tell when they camp, hide or slip up.
 */
export interface Intel {
  target: Mech;
  /** Newest position any member saw them at, and when. */
  lastSeen: THREE.Vector3;
  seenT: number;
  /** Seconds that no engaged member has had a line of sight (they are behind cover). */
  hiddenT: number;
  /** They have barely moved for several seconds. */
  camping: boolean;
  /** Overheated, staggered, every gun reloading, or badly hurt: the moment to push. */
  opening: boolean;
  /** Members fighting them right now. */
  attackers: AIController[];
  /** Positions at one-second intervals (oldest first) for the camping check. */
  samples: THREE.Vector3[];
  sampleT: number;
  /** Centre of the ring of slots (world yaw from the pilot); follows the squad slowly so slots stay put. */
  ringMean: number | null;
}

const _v = new THREE.Vector3();

/**
 * The squad blackboard (one per battle, for the AI team). Ticked four times a second:
 * - shares sightings, and alerts idle members within earshot of a fight;
 * - spreads the members fighting one pilot round them (slot angles) instead of letting them bunch up;
 * - reads the pilot's behaviour (camping, hiding, openings) for the roles to react to;
 * - lets members ask for help: a juggernaut to body-guard a frame being rushed, a support to link an ally.
 * Only the machine that runs the AI (solo, or the co-op host) has one, so nothing here needs syncing.
 */
export class Squad {
  private intel = new Map<Mech, Intel>();
  private slots = new Map<AIController, number>();
  private guards = new Map<AIController, { ward: AIController; until: number }>();
  private tickT = 0;
  private time = 0;

  constructor(private members: () => readonly AIController[], private present: (m: Mech) => boolean = () => true) {}

  get(target: Mech | null): Intel | undefined {
    return target ? this.intel.get(target) : undefined;
  }

  /** A member saw the pilot. */
  report(target: Mech, pos: THREE.Vector3, time: number): void {
    let I = this.intel.get(target);
    if (!I) {
      I = { target, lastSeen: pos.clone(), seenT: time, hiddenT: 0, camping: false, opening: false, attackers: [], samples: [], sampleT: 0, ringMean: null };
      this.intel.set(target, I);
    }
    if (time >= I.seenT) { I.lastSeen.copy(pos); I.seenT = time; }
  }

  /** How many other members are fighting this pilot (target spreading in co-op). */
  pressure(target: Mech, except: AIController): number {
    const I = this.intel.get(target);
    if (!I) return 0;
    let n = 0;
    for (const a of I.attackers) if (a !== except) n++;
    return n;
  }

  /** World yaw from the target to this member's place in the ring round it (null: free to choose). */
  slotAngle(ai: AIController): number | null {
    return this.slots.get(ai) ?? null;
  }

  /** A frame being rushed asks the nearest juggernaut to step in. */
  callGuard(ward: AIController, time: number): void {
    let best: AIController | null = null, bd = 70;
    for (const a of this.members()) {
      if (a === ward || a.role !== 'juggernaut' || !a.mech.alive || !a.awake(time)) continue;
      const d = a.mech.position.distanceTo(ward.mech.position);
      if (d < bd) { bd = d; best = a; }
    }
    if (best) this.guards.set(best, { ward, until: time + 5 });
  }

  /** The ally this juggernaut is guarding, if any. */
  wardOf(ai: AIController): AIController | null {
    const g = this.guards.get(ai);
    if (!g) return null;
    if (g.until < this.time || !g.ward.mech.alive) { this.guards.delete(ai); return null; }
    return g.ward;
  }

  /** The ally a support frame should link: hurt, under fire, or about to be. */
  linkCandidate(sup: AIController, linkedBy: (m: Mech) => boolean): Mech | null {
    let best: Mech | null = null, bs = 0.15;
    for (const a of this.members()) {
      const m = a.mech;
      // bosses are balanced to fight alone: no aegis on them
      if (a === sup || !m.alive || !a.awake(this.time) || a.role === 'support' || a.role === 'boss') continue;
      if (m.position.distanceTo(sup.mech.position) > LINK.range) continue;
      if (linkedBy(m)) continue;
      const hf = m.healthFraction;
      const underFire = this.time - m.lastDamageTime < 2.5 ? 0.45 : 0;
      const front = a.target && a.mech.position.distanceTo(a.target.position) < 45 ? 0.15 : 0;
      const score = (1 - hf) * 1.4 + underFire + front;
      if (score > bs) { bs = score; best = m; }
    }
    return best;
  }

  /** Middle of the awake allies near a member (support frames hang back behind it). */
  alliesCentre(ai: AIController, radius: number, out: THREE.Vector3): number {
    out.set(0, 0, 0);
    let n = 0;
    for (const a of this.members()) {
      if (a === ai || !a.mech.alive || !a.awake(this.time) || a.role === 'support') continue;
      if (a.mech.position.distanceTo(ai.mech.position) > radius) continue;
      out.add(a.mech.position);
      n++;
    }
    if (n) out.divideScalar(n);
    return n;
  }

  /** Nearest awake ally of a role (or any) within range. */
  nearestAlly(ai: AIController, radius: number, role?: string): AIController | null {
    let best: AIController | null = null, bd = radius;
    for (const a of this.members()) {
      if (a === ai || !a.mech.alive || !a.awake(this.time) || (role && a.role !== role)) continue;
      const d = a.mech.position.distanceTo(ai.mech.position);
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }

  update(dt: number, time: number): void {
    this.time = time;
    this.tickT -= dt;
    if (this.tickT > 0) return;
    const step = 0.25 - this.tickT;
    this.tickT = 0.25;
    const ais = this.members();
    for (const I of this.intel.values()) I.attackers.length = 0;
    this.slots.clear();
    for (const a of ais) {
      const t = a.target;
      if (!t || !a.mech.alive || !a.awake(time)) continue;
      const I = this.intel.get(t);
      if (I) I.attackers.push(a);
    }
    for (const [t, I] of this.intel) {
      if (!t.alive || !this.present(t)) { this.intel.delete(t); continue; }
      // the pilot's habits
      I.sampleT -= step;
      if (I.sampleT <= 0) {
        I.sampleT = 1;
        I.samples.push(t.position.clone());
        if (I.samples.length > 6) I.samples.shift();
      }
      let spread = 0;
      for (const s of I.samples) spread = Math.max(spread, s.distanceTo(t.position));
      I.camping = I.samples.length >= 5 && spread < 9;
      const seen = I.attackers.some((a) => a.canSee);
      I.hiddenT = I.attackers.length && !seen ? I.hiddenT + step : 0;
      const guns = t.weapons.states;
      I.opening = t.overheated || t.staggerT > 0 || t.healthFraction < 0.28 || (guns.length > 0 && guns.every((w) => w.reloading || (w.def.magazine > 0 && w.ammo <= 0)));
      this.assignSlots(I);
    }
    // alerts: a member in a fight wakes idle allies within earshot
    for (const a of ais) {
      if (!a.target || !a.canSee || !a.mech.alive) continue;
      const I = this.intel.get(a.target);
      if (!I) continue;
      const reach = ALERT_RANGE[a.role] ?? ALERT_DEFAULT;
      for (const b of ais) {
        if (b === a || b.target || !b.mech.alive || !b.awake(time)) continue;
        if (b.mech.position.distanceTo(a.mech.position) > reach) continue;
        b.alert(a.target, I.lastSeen, time);
      }
    }
  }

  /** Spread the members fighting one pilot evenly round them, keeping each near the side it is already on. */
  private assignSlots(I: Intel): void {
    const list = I.attackers;
    const t = I.target.position;
    if (list.length < 2) {
      for (const a of list) this.slots.delete(a);
      I.ringMean = null;
      return;
    }
    const n = list.length;
    const bearing = (a: AIController) => Math.atan2(a.mech.position.x - t.x, a.mech.position.z - t.z);
    // circular mean of where they stand now; the ring's centre drifts toward it slowly, so slots hold still
    let sx = 0, sz = 0;
    for (const a of list) { const b = bearing(a); sx += Math.sin(b); sz += Math.cos(b); }
    const now = Math.atan2(sx, sz);
    if (I.ringMean === null) I.ringMean = now;
    else I.ringMean += Math.atan2(Math.sin(now - I.ringMean), Math.cos(now - I.ringMean)) * 0.08;
    const mean = I.ringMean;
    const rel = (a: AIController) => Math.atan2(Math.sin(bearing(a) - mean), Math.cos(bearing(a) - mean));
    const sorted = [...list].sort((p, q) => rel(p) - rel(q));
    const gap = Math.max(Math.min((Math.PI * 2) / n, 1.25), 0.7);
    for (let i = 0; i < n; i++) this.slots.set(sorted[i], mean + (i - (n - 1) / 2) * gap);
    void _v;
  }

  /** A member left the battle. */
  forget(ai: AIController): void {
    this.slots.delete(ai);
    this.guards.delete(ai);
    for (const I of this.intel.values()) { const i = I.attackers.indexOf(ai); if (i >= 0) I.attackers.splice(i, 1); }
  }
}
