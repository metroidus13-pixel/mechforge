import * as THREE from 'three';
import type { AIProfile, ArchetypeId } from '../data/archetypes';
import type { CombatContext } from '../game/CombatContext';
import { emptyCommand, type Mech, type MechCommand } from '../game/Mech';
import type { WeaponState } from '../weapons/WeaponSystem';
import { LUNGE, TELLS, TOKEN_CAP, type TellSpec } from '../data/telegraphs';
import { DENIAL, LINK, RAM, ROLE_OF, ROLE_POISE, type AIRole } from '../data/roles';
import type { Squad } from './Squad';
import type { Hazards } from './Hazards';
import { audio } from '../engine/AudioEngine';

export type AIState = 'patrol' | 'engage' | 'charge' | 'flank' | 'reposition' | 'retreat' | 'search' | 'evade'
  // role states (data/roles.ts)
  | 'orbit' | 'dart' | 'stalk' | 'fade' | 'advance' | 'guard' | 'hold' | 'displace' | 'suppress' | 'support' | 'kite' | 'recover';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
// scratch for the per-frame update (no allocations in the hot path)
const _eye = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _org = new THREE.Vector3();
const _ray = new THREE.Vector3();
const _push = new THREE.Vector3();
const _dirT = new THREE.Vector2();
const _move = new THREE.Vector2();
const _tw = new THREE.Vector2();
const _sep = new THREE.Vector2();
const _ring = new THREE.Vector3();

/**
 * Attack tokens: frames that are winding up a big attack on a target. Per kind (0 sight-line shots, 1 shells,
 * 2 lunges) only `tokenCap` of them may do so at once, so big hits come in turns instead of all landing in the
 * same second, and the pilot never has more tells of one kind to read than they can answer.
 */
const tokenHolders = new WeakMap<Mech, AIController[][]>();
const tokenKind = (w: WeaponState | null): number => (!w ? 2 : w.def.projectile === 'artillery' ? 1 : 0);
/** Which support frame holds an aegis link on an ally (one link per ally). */
const linkedBy = new WeakMap<Mech, AIController>();
const _f = new THREE.Vector3();

/**
 * A ram (juggernaut, boss charge) reaching a frame: the first frame of another team in front of the rammer and
 * within reach takes the blow, a shove and a stumble. Only frames this machine owns are hit (in co-op the guest's
 * game checks its own pilot against the host's puppet), so a hit is never applied twice. Returns the frame hit.
 */
export function ramImpact(m: Mech, ctx: CombatContext, damage = RAM.damage, knock = RAM.knock): Mech | null {
  const fx = Math.sin(m.ramYaw), fz = Math.cos(m.ramYaw);
  for (const o of ctx.mechs) {
    if (!o.alive || o.team === m.team || o.remote) continue;
    const dx = o.position.x - m.position.x, dz = o.position.z - m.position.z;
    const d = Math.hypot(dx, dz);
    if (d > m.model.radius + o.model.radius + 1.4 || Math.abs(o.position.y - m.position.y) > 6) continue;
    if (d > 0.5 && (dx * fx + dz * fz) / d < -0.2) continue; // it has already gone past
    o.applyDamage(damage, m, o.center.clone(), ctx);
    o.push(_f.set(fx, 0.4, fz).normalize(), knock);
    o.staggerT = Math.max(o.staggerT, o.isPlayer ? 0.45 : 0.8);
    ctx.effects.addShake(0.8, o.position);
    ctx.effects.sparks(o.center.clone(), _f.set(-fx, 0.3, -fz), 18, '#ffb35a', 16);
    audio.play('stagger', o.center, 1.2);
    audio.play('hullHit', o.center, 1.1);
    return o;
  }
  return null;
}

/**
 * Shared combat brain. Perception (sensor range, FOV, line of sight), a state machine for tactics,
 * steering with obstacle avoidance, predictive aiming with human-like error, and per-weapon fire control.
 * Archetype profiles tune the same machinery into distinct behaviours.
 */
/** Seconds an expedition enemy keeps hunting whoever shot it, ignoring its aggro range and leash. */
export const PROVOKE_TIME = 25;

export class AIController {
  readonly cmd: MechCommand = emptyCommand();
  state: AIState = 'patrol';
  private stateTime = 0;
  target: Mech | null = null;
  private visible = false;
  get canSee(): boolean {
    return this.visible;
  }
  private lastSeen = new THREE.Vector3();
  private lastSeenTime = -100;
  private reaction = 0;
  private perceiveT = 0;
  private thinkT = 0;
  private dest = new THREE.Vector3();
  private hasDest = false;
  private strafeDir = 1;
  private strafeT = 0;
  private stuckT = 0;
  private lastPos = new THREE.Vector3();
  private escape = new THREE.Vector2();
  private escapeT = 0;
  private aimErr = new THREE.Vector3();
  private aimErrTarget = new THREE.Vector3();
  private aimErrT = 0;
  private settle = 1;
  private dodgeCd = 0;
  private retreatCd = 0;
  private spotT = 0;
  private flankSide = Math.random() < 0.5 ? -1 : 1;
  private wanderT = 0;
  /** Heavy shot being wound up (data/telegraphs.ts). */
  private charge: WeaponState | null = null;
  private chargeIdx = -1;
  private chargeT = 0;
  private chargeSpec: TellSpec | null = null;
  private committed = false;
  /** Melee lunge: crouch (lungeT ≥ 0), then rush (rushT ≥ 0). */
  private lungeT = -1;
  private rushT = -1;
  private lungeCd = 0;
  private rushEnd = -100;
  private meleeIdx = -1;
  /** Seconds the target has kept its guns on this frame (flankers juke, snipers relocate). */
  private aimedT = 0;
  private evadeCd = 0;
  /** Share of total health lost recently (decays ~55% a second); `hpPrev` is the last sample. */
  private hurt = 0;
  private hpPrev = -1;
  /** True while this frame holds an attack token on its target; `holdStamp` is the last time it confirmed it. */
  holding = false;
  holdKind = 0;
  holdStamp = 0;
  private now = 0;
  /** How many frames may wind up a big attack on one target at once; 0 = no limit (bosses). */
  tokenCap = TOKEN_CAP;
  /** Expedition: only notice enemies this close (unless shot), and forget them past `leash` from `home`. */
  aggroRange = Infinity;
  home: THREE.Vector3 | null = null;
  leash = Infinity;

  /* ── roles and the squad (data/roles.ts, ai/Squad.ts) ── */
  readonly role: AIRole;
  squad: Squad | null = null;
  hazards: Hazards | null = null;
  private lastUpdate = -100;
  /** Seconds the target has been closing on this frame fast (ranged roles back off). */
  private rushedT = 0;
  private kiteCd = 0;
  /** Scout orbit angle round the target, and its direction. */
  private orbitA = 0;
  private orbitDir = Math.random() < 0.5 ? -1 : 1;
  /** Juggernaut ram: wind-up (ramT ≥ 0), then the charge (ramRushT ≥ 0), then standing still (recoverT). */
  private ramT = -1;
  private ramRushT = -1;
  private ramCd = 2 + Math.random() * 2;
  private recoverT = 0;
  /** Support aegis link. */
  private linkT = 0;
  private linkCd = 1.5;
  /** Suppressor denial fields. */
  private denialCd = 3 + Math.random() * 3;
  /** Artillery: how far off its shells land (shrinks while the target stays put). */
  private bracket = 14;
  private bracketVec = new THREE.Vector3();
  private bracketAim = new THREE.Vector3();
  private bracketT = 0;
  private hasShells = false;
  /** BossController: hand the frame over for a moment (move/boost set by the boss, no guns). */
  holdT = 0;
  readonly holdMove = new THREE.Vector2();
  holdBoost = false;
  holdAim = true;
  /** Keep firing while held (set by the boss each frame it wants it). */
  holdFire = false;

  constructor(readonly mech: Mech, readonly profile: AIProfile, readonly archetype: ArchetypeId, private navPoints: THREE.Vector3[], private arenaHalf: number) {
    this.lastPos.copy(mech.position);
    this.reaction = profile.reaction;
    this.meleeIdx = mech.weapons.states.findIndex((w) => w.def.projectile === 'melee');
    this.role = ROLE_OF[archetype] ?? 'skirmisher';
    mech.poiseMult = ROLE_POISE[this.role] ?? 1;
    this.hasShells = mech.weapons.states.some((w) => w.def.projectile === 'artillery');
  }

  /** Updated in the last moment (not asleep, not removed). */
  awake(time: number): boolean {
    return time - this.lastUpdate < 0.6;
  }

  /** An ally saw a pilot nearby: come and look (reaction a little slower than seeing it yourself). */
  alert(target: Mech, pos: THREE.Vector3, time: number): void {
    if (this.target || !target.alive) return;
    if (this.home && target.position.distanceTo(this.home) > this.leash) return;
    this.target = target;
    this.lastSeen.copy(pos);
    this.lastSeenTime = time;
    this.reaction = this.profile.reaction + 0.35;
    this.settle = 1;
  }

  private enemiesOf(ctx: CombatContext): Mech[] {
    return ctx.mechs.filter((m) => m.alive && m.team !== this.mech.team && !AIController.stale(m));
  }

  /** A remote pilot whose game has gone quiet (connection dropping): not worth shooting at a frozen puppet. */
  static stale(m: Mech): boolean {
    return m.remote && !m.npc && m.netAge > 4;
  }

  private hasLOS(ctx: CombatContext, from: THREE.Vector3, to: THREE.Vector3): boolean {
    tmpA.subVectors(to, from);
    const d = tmpA.length();
    if (d < 0.1) return true;
    tmpA.divideScalar(d);
    return !ctx.physics.raycast(from, tmpA, d - 1, undefined, true);
  }

  private eye(out: THREE.Vector3): THREE.Vector3 {
    const m = this.mech;
    return out.set(m.position.x, m.position.y + m.model.height * 0.85, m.position.z);
  }

  private setState(s: AIState): void {
    if (this.state !== s) {
      this.state = s;
      this.stateTime = 0;
      this.hasDest = false;
    }
  }

  /* ───────── perception ───────── */

  private perceive(ctx: CombatContext): void {
    const m = this.mech;
    const eye = this.eye(_eye);
    let best: Mech | null = null;
    let bestScore = Infinity;
    let seenAny = false;
    for (const e of this.enemiesOf(ctx)) {
      const c = e.center;
      const d = c.distanceTo(m.position);
      const attackedByIt = m.lastAttacker === e && ctx.time - m.lastDamageTime < 3;
      // shot from any range: the frame turns on its attacker at once and hunts it for a while
      const provoked = m.lastAttacker === e && ctx.time - m.lastDamageTime < PROVOKE_TIME;
      if (attackedByIt) { this.lastSeen.copy(e.position); this.lastSeenTime = ctx.time; }
      if (d > Math.min(m.stats.sensorRange, this.aggroRange) && !provoked) continue;
      const ang = Math.abs(wrap(Math.atan2(c.x - m.position.x, c.z - m.position.z) - m.torsoYaw));
      const los = this.hasLOS(ctx, eye, c);
      const sees = los && (ang < this.profile.fov || d < 45 || provoked || e.boosting && d < 120);
      if (!sees && !provoked) continue;
      seenAny = seenAny || los;
      // co-op: spread out over the pilots instead of all piling onto the nearest one
      const crowd = this.squad && e !== this.target ? this.squad.pressure(e, this) * 14 : 0;
      const score = d + (e === this.target ? -30 : 0) + (attackedByIt ? -40 : 0) + crowd;
      if (score < bestScore) { bestScore = score; best = e; }
      if (los) {
        if (e === this.target || !this.target) { this.lastSeen.copy(e.position); this.lastSeenTime = ctx.time; }
      }
    }
    if (best && best !== this.target) {
      if (!this.target) this.reaction = this.profile.reaction;
      this.target = best;
      this.settle = 1;
      this.lastSeen.copy(best.position);
      this.lastSeenTime = ctx.time;
    }
    this.visible = !!this.target && this.target.alive && seenAny && this.hasLOS(ctx, eye, this.target.center);
    // a pilot that died, or left the session (co-op: its frame is taken out of the battle), is no target
    if (this.target && (!this.target.alive || AIController.stale(this.target) || !ctx.mechs.includes(this.target))) { this.target = null; this.visible = false; this.lastSeenTime = -100; }
    if (this.target && this.squad) {
      // tell the squad what we see; if we lost sight, use what the others see
      if (this.visible) this.squad.report(this.target, this.target.position, ctx.time);
      const I = this.squad.get(this.target);
      if (I && I.seenT > this.lastSeenTime) { this.lastSeen.copy(I.lastSeen); this.lastSeenTime = I.seenT; }
    }
    // leashed (expedition) enemies give up once you leave their patch and walk back home
    const hunting = !!this.target && m.lastAttacker === this.target && ctx.time - m.lastDamageTime < PROVOKE_TIME;
    if (this.home && this.target && !hunting && this.target.position.distanceTo(this.home) > this.leash) {
      this.target = null; this.visible = false; this.lastSeenTime = -100;
    }
    m.lockTarget = this.target;
  }

  /* ───────── decision making ───────── */

  private think(ctx: CombatContext): void {
    const m = this.mech;
    const p = this.profile;
    const t = this.target;
    const hp = m.structure + m.armor;
    this.hurt = this.hurt * 0.82 + (this.hpPrev >= 0 ? Math.max(0, this.hpPrev - hp) : 0) / Math.max(1, m.stats.structure + m.stats.armor);
    this.hpPrev = hp;
    this.thinkLink(ctx);
    if (t && this.role === 'artillery' && this.hasShells) this.thinkBracket(t);
    if (!t) {
      this.setState(ctx.time - this.lastSeenTime < 10 && this.lastSeenTime > 0 ? 'search' : 'patrol');
      return;
    }
    // artillery keeps shelling what its squad reports, even out of its own sight
    const intelFresh = ctx.time - this.lastSeenTime < (this.role === 'artillery' && this.hasShells ? 4 : 1.5);
    if (!this.visible && !intelFresh) {
      this.setState(ctx.time - this.lastSeenTime > 12 ? 'patrol' : 'search');
      return;
    }
    // a ram or its recovery owns the frame until it is over
    if (this.ramT >= 0 || this.ramRushT >= 0 || this.recoverT > 0) return;
    const dist = t.position.distanceTo(m.position);
    const hf = m.healthFraction;
    const I = this.squad?.get(t);

    // fall back to cover when badly damaged or overheated (archetypes that care)
    if (this.retreatCd <= 0 && p.retreatHealth > 0 && (hf < p.retreatHealth || (m.overheated && p.aggression < 0.7))) {
      this.setState('retreat');
      this.retreatCd = 18;
      return;
    }
    if (this.state === 'retreat' && this.stateTime < 5) return;

    // juke: a flanker that has been tracked for a moment breaks the line with a boosted sidestep
    if (this.state === 'evade' && this.stateTime < 0.9) return;
    const juker = p.flanker || this.role === 'assassin' || this.role === 'scout';
    if (juker && this.evadeCd <= 0 && this.aimedT > 0.6 && this.lungeT < 0 && this.rushT < 0 && !this.charge) {
      this.setState('evade');
      this.evadeCd = 3 + Math.random() * 1.5;
      this.strafeDir *= -1;
      this.flankSide *= -1;
      this.cmd.jump = Math.random() < 0.6;
      return;
    }

    // being rushed: ranged roles back off toward friends, and a juggernaut steps in front of them
    const ranged = this.role === 'artillery' || this.role === 'marksman' || this.role === 'support' || this.role === 'suppressor';
    if (ranged && this.kiteCd <= 0 && this.rushedT > 0.5 && dist < Math.max(32, p.preferredRange[0])) {
      this.setState('kite');
      this.kiteCd = 7;
      this.squad?.callGuard(this, ctx.time);
      return;
    }
    if (this.state === 'kite' && this.stateTime < 2.4) return;

    switch (this.role) {
      case 'brawler':
        this.setState('charge');
        return;
      case 'juggernaut':
        this.setState(this.squad?.wardOf(this) ? 'guard' : 'advance');
        return;
      case 'scout':
        this.thinkScout(dist, I?.opening ?? false);
        return;
      case 'assassin':
        this.thinkAssassin(dist, I?.opening ?? false);
        return;
      case 'artillery':
        if (!this.hasShells) break; // a missile spotter fights like a marksman
        this.thinkArtillery(dist);
        return;
      case 'suppressor':
        this.thinkSuppressor(ctx, dist);
        return;
      case 'support':
        this.setState('support');
        return;
    }
    if (p.meleeHunter) {
      this.setState('charge');
      return;
    }
    if (this.role === 'marksman' || this.role === 'artillery') {
      const tooClose = dist < p.preferredRange[0] * 0.75;
      // taking real punishment at its firing spot, a marksman relocates instead of trading shots
      const pressured = this.stateTime > 2.5 && this.hurt > 0.07;
      // the pilot ducked behind cover: find a new line instead of staring at the wall
      const hidden = (I?.hiddenT ?? 0) > 2.5;
      if (this.state !== 'reposition' && !this.charge && (tooClose || pressured || hidden || this.stateTime > p.repositionAfter || !this.visible)) {
        this.setState('reposition');
        return;
      }
      if (this.state === 'reposition' && (!this.hasDest || this.stateTime > 8)) this.setState('engage');
      if (this.state === 'reposition') return;
      this.setState('engage');
      return;
    }
    if (p.flanker) {
      // exploit an opponent who is overheated or reloading, otherwise alternate flank/engage
      const vulnerable = t.overheated || I?.opening || t.weapons.states.every((w) => w.reloading || w.def.magazine === 0);
      const hiding = (I?.hiddenT ?? 0) > 2;
      if (vulnerable || hiding || (this.state === 'engage' && this.stateTime > 6)) { this.setState('flank'); return; }
      if (this.state === 'flank' && this.stateTime > 7) { this.setState('engage'); this.flankSide *= -1; return; }
      if (this.state !== 'flank') this.setState('engage');
      return;
    }
    this.setState('engage');
  }

  /** Artillery: every couple of seconds, tighten the spread if the pilot stayed put, widen it if they moved. */
  private thinkBracket(t: Mech): void {
    this.bracketT -= 0.25;
    if (this.bracketT > 0) return;
    this.bracketT = 2;
    const tp = this.visible ? t.position : this.lastSeen;
    const still = this.bracketAim.lengthSq() > 0 && tp.distanceTo(this.bracketAim) < 9;
    this.bracket = still ? Math.max(2, this.bracket * 0.6) : Math.min(16, this.bracket + 5);
    if (this.squad?.get(t)?.camping) this.bracket = Math.min(this.bracket, 2.5);
    this.bracketAim.copy(tp);
    const a = Math.random() * Math.PI * 2;
    this.bracketVec.set(Math.sin(a), 0, Math.cos(a)).multiplyScalar(this.bracket * (0.6 + Math.random() * 0.4));
  }

  /** Scout: circle at mid range, then dart in from a new angle; always moving. */
  private thinkScout(dist: number, opening: boolean): void {
    const m = this.mech;
    const t = this.target!;
    if (this.state !== 'orbit' && this.state !== 'dart') {
      this.setState('orbit');
      this.orbitA = Math.atan2(m.position.x - t.position.x, m.position.z - t.position.z);
      return;
    }
    if (this.state === 'orbit' && this.visible && (this.stateTime > 6 + Math.random() * 3 || (opening && this.stateTime > 1.2))) {
      this.setState('dart');
      return;
    }
    if (this.state === 'dart' && (this.stateTime > 1.6 || dist < 24)) {
      this.setState('orbit');
      this.orbitDir *= -1;
      this.orbitA = Math.atan2(m.position.x - t.position.x, m.position.z - t.position.z);
    }
  }

  /** Assassin: slip round to the blind side, wait for an opening, lunge, fade out, repeat. */
  private thinkAssassin(dist: number, opening: boolean): void {
    const m = this.mech;
    const t = this.target!;
    if (this.lungeT >= 0 || this.rushT >= 0) return;
    if (this.state === 'fade') {
      if (this.stateTime < 2.4) return;
      this.flankSide *= -1;
      this.setState('stalk');
      return;
    }
    if (this.state === 'charge') {
      // struck: one swing at close quarters, then melt away before the pilot turns round
      if (this.now - this.rushEnd < 3 && this.now - this.rushEnd > 0.8) { this.setState('fade'); return; }
      // the lunge never came (blocked, out of band): fall back and try again from elsewhere
      if (this.stateTime > 4.5) { this.setState('fade'); this.lungeCd = Math.max(this.lungeCd, 1); }
      return;
    }
    if (this.state !== 'stalk') { this.setState('stalk'); return; }
    // how far round the pilot's torso this frame is (0 = dead ahead, π = right behind)
    const bearing = Math.atan2(m.position.x - t.position.x, m.position.z - t.position.z);
    const off = Math.abs(wrap(bearing - t.torsoYaw));
    const gap = dist - t.model.radius - m.model.radius;
    const blind = off > 1.7 && gap < LUNGE.max + 8;
    const busy = this.aimedT <= 0 && t.lockTarget !== null && t.lockTarget !== m && this.stateTime > 2;
    if (opening || blind || busy || this.stateTime > 5.5) this.setState('charge');
  }

  /** Artillery: hold a firing spot (out of sight if it can), displace when found or rushed. */
  private thinkArtillery(dist: number): void {
    const p = this.profile;
    if (this.state === 'hold') {
      if (this.stateTime > 14 || dist < p.preferredRange[0] * 0.55 || (this.stateTime > 2 && this.hurt > 0.08)) this.setState('displace');
      return;
    }
    if (this.state === 'displace') {
      const reached = this.hasDest && Math.hypot(this.dest.x - this.mech.position.x, this.dest.z - this.mech.position.z) < 6;
      if (reached || (this.stateTime > 2 && !this.hasDest) || this.stateTime > 9) this.setState('hold');
      return;
    }
    this.setState('displace');
  }

  /** Suppressor: hold a lane with sustained fire, lay denial fields on cover and escape routes. */
  private thinkSuppressor(ctx: CombatContext, dist: number): void {
    const t = this.target!;
    const I = this.squad?.get(t);
    if (this.denialCd <= 0 && this.hazards && dist < 120 && this.reaction <= 0) {
      const hiding = (I?.hiddenT ?? 0) > 1;
      const camping = !!I?.camping;
      if (hiding || camping || (this.visible && Math.random() < 0.45)) {
        // flush them out of cover, or cut off where they are heading
        const at = hiding && I ? _f.copy(I.lastSeen) : _f.copy(t.position).addScaledVector(t.velocity, camping ? 0 : 1.4);
        const lead = at.distanceTo(t.position);
        if (lead > 14) at.sub(t.position).multiplyScalar(14 / lead).add(t.position);
        this.hazards.add({ x: at.x, y: t.position.y, z: at.z, r: DENIAL.radius, w: DENIAL.windup, l: DENIAL.life, dps: DENIAL.dps, team: this.mech.team }, this.mech);
        this.denialCd = DENIAL.cooldown * (0.8 + Math.random() * 0.4);
        audio.play('lock', this.mech.center, 0.9);
        void ctx;
      } else this.denialCd = 1.5;
    }
    if (this.state === 'suppress') {
      if (this.stateTime > 11 || (this.stateTime > 2 && this.hurt > 0.09) || (!this.visible && this.stateTime > 2.5)) this.setState('reposition');
      return;
    }
    if (this.state === 'reposition') {
      const reached = this.hasDest && Math.hypot(this.dest.x - this.mech.position.x, this.dest.z - this.mech.position.z) < 6;
      if (reached || this.stateTime > 7 || (this.stateTime > 1 && !this.hasDest)) this.setState('suppress');
      return;
    }
    this.setState('reposition');
  }

  /** Support: keep the aegis link on the ally under most pressure; break it if knocked about or out of sight. */
  private thinkLink(ctx: CombatContext): void {
    if (this.role !== 'support') return;
    const m = this.mech;
    const ally = m.linkTo;
    if (ally) {
      const lost = !ally.alive || ally.position.distanceTo(m.position) > LINK.range * 1.2 || this.linkT <= 0 || m.staggerT > 0 || this.hurt > LINK.breakHurt
        || !this.hasLOS(ctx, this.eye(_eye), ally.center);
      if (lost) this.dropLink(this.hurt > LINK.breakHurt || m.staggerT > 0 ? LINK.cooldown * 1.6 : LINK.cooldown);
      return;
    }
    if (this.linkCd > 0 || !this.squad || !m.alive || !this.target) return;
    const cand = this.squad.linkCandidate(this, (x) => { const h = linkedBy.get(x); return !!h && h !== this && h.mech.alive && h.mech.linkTo === x; });
    if (!cand || !this.hasLOS(ctx, this.eye(_eye), cand.center)) { this.linkCd = 0.75; return; }
    m.linkTo = cand;
    linkedBy.set(cand, this);
    cand.aegisMult = LINK.shield;
    this.linkT = LINK.duration;
    audio.play('reloadDone', m.center, 1.1);
  }

  private dropLink(cd: number): void {
    const m = this.mech;
    const ally = m.linkTo;
    if (ally) {
      if (linkedBy.get(ally) === this) { linkedBy.delete(ally); ally.aegisMult = 1; }
      m.linkTo = null;
    }
    this.linkT = 0;
    this.linkCd = cd;
  }

  /* ───────── destination selection ───────── */

  private pickPoint(score: (p: THREE.Vector3) => number): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null;
    let bestS = -Infinity;
    // evaluate a random subset for cost and variety
    const n = this.navPoints.length;
    for (let i = 0; i < 70; i++) {
      const p = this.navPoints[Math.floor(Math.random() * n)];
      const s = score(p);
      if (s > bestS) { bestS = s; best = p; }
    }
    return best;
  }

  private chooseDestination(ctx: CombatContext): void {
    const m = this.mech;
    const t = this.target;
    const p = this.profile;
    switch (this.state) {
      case 'patrol': {
        this.wanderT -= 0.25;
        if (!this.hasDest || this.wanderT <= 0 || m.position.distanceTo(this.dest) < 8) {
          const q = this.pickPoint((pt) => -Math.abs(pt.distanceTo(m.position) - 45) + Math.random() * 20);
          if (q) { this.dest.copy(q); this.hasDest = true; this.wanderT = 12; }
        }
        break;
      }
      case 'search':
        this.dest.copy(this.lastSeen);
        this.hasDest = true;
        if (m.position.distanceTo(this.lastSeen) < 10) this.setState('patrol');
        break;
      case 'retreat': {
        if (!this.hasDest && t) {
          const eyeT = t.center;
          const q = this.pickPoint((pt) => {
            const away = pt.distanceTo(t.position);
            const near = pt.distanceTo(m.position);
            const covered = this.hasLOS(ctx, tmpB.set(pt.x, 5, pt.z), eyeT) ? 0 : 60;
            return covered + Math.min(away, 120) * 0.5 - near * 0.6;
          });
          if (q) { this.dest.copy(q); this.hasDest = true; }
        }
        break;
      }
      case 'displace': {
        // artillery: a spot in shell range, ideally where the pilot can't see it, behind its friends
        if (!this.hasDest && t) {
          const [lo, hi] = p.preferredRange;
          const eyeT = t.center;
          const ally = this.squad?.nearestAlly(this, 90) ?? null;
          const q = this.pickPoint((pt) => {
            const d = pt.distanceTo(t.position);
            const rangeScore = d < lo ? -(lo - d) * 2 : d > hi ? -(d - hi) * 1.5 : 20;
            const hidden = this.hasLOS(ctx, tmpB.set(pt.x, 6, pt.z), eyeT) ? 0 : 28;
            const travel = pt.distanceTo(m.position);
            const screened = ally ? -Math.max(0, pt.distanceTo(ally.mech.position) - 45) * 0.3 : 0;
            return rangeScore + hidden + screened - travel * 0.2 + (travel > 15 ? 8 : -10);
          });
          if (q) { this.dest.copy(q); this.hasDest = true; }
        }
        break;
      }
      case 'kite': {
        // back off from the rusher toward friends (a juggernaut if there is one)
        if (!this.hasDest && t) {
          const ally = this.squad?.nearestAlly(this, 90, 'juggernaut') ?? this.squad?.nearestAlly(this, 90) ?? null;
          const q = this.pickPoint((pt) => {
            const away = Math.min(pt.distanceTo(t.position), 90);
            const travel = pt.distanceTo(m.position);
            const toAlly = ally ? -pt.distanceTo(ally.mech.position) * 0.5 : 0;
            return away * 0.8 + toAlly - Math.abs(travel - 30) * 0.4;
          });
          if (q) { this.dest.copy(q); this.hasDest = true; }
        }
        break;
      }
      case 'reposition': {
        if (!this.hasDest && t && this.role === 'suppressor') {
          // a firing lane: in sight, mid range, off to the pilot's side (its slot if the squad gave one)
          const eyeT = t.center;
          const slot = this.squad?.slotAngle(this) ?? Math.atan2(m.position.x - t.position.x, m.position.z - t.position.z);
          const q = this.pickPoint((pt) => {
            const d = pt.distanceTo(t.position);
            const rangeScore = d < 38 ? -(38 - d) * 2 : d > 85 ? -(d - 85) : 20;
            const los = this.hasLOS(ctx, tmpB.set(pt.x, 6, pt.z), eyeT) ? 40 : -40;
            const ang = Math.abs(wrap(Math.atan2(pt.x - t.position.x, pt.z - t.position.z) - slot));
            const travel = pt.distanceTo(m.position);
            return rangeScore + los - ang * 12 - travel * 0.25;
          });
          if (q) { this.dest.copy(q); this.hasDest = true; }
          break;
        }
        if (!this.hasDest && t) {
          const [lo, hi] = p.preferredRange;
          const eyeT = t.center;
          const q = this.pickPoint((pt) => {
            const d = pt.distanceTo(t.position);
            const rangeScore = d < lo ? -(lo - d) * 2 : d > hi ? -(d - hi) : 20;
            const los = this.hasLOS(ctx, tmpB.set(pt.x, 6, pt.z), eyeT) ? 40 : -30;
            const travel = pt.distanceTo(m.position);
            return rangeScore + los - travel * 0.25 + (travel > 20 ? 10 : 0);
          });
          if (q) { this.dest.copy(q); this.hasDest = true; }
        }
        break;
      }
      case 'flank': {
        if (t) {
          const range = (p.preferredRange[0] + p.preferredRange[1]) * 0.4;
          // with friends on the pilot, flank toward this frame's own slot so they come from different sides
          const slot = this.squad?.slotAngle(this) ?? null;
          const ang = slot !== null ? slot + 0.35 * this.flankSide : t.torsoYaw + Math.PI * 0.6 * this.flankSide;
          this.dest.set(t.position.x + Math.sin(ang) * range, 0, t.position.z + Math.cos(ang) * range);
          this.hasDest = true;
        }
        break;
      }
      case 'charge':
        if (t) { this.dest.copy(t.position); this.hasDest = true; }
        break;
      default:
        this.hasDest = false;
    }
    const lim = this.arenaHalf - 8;
    this.dest.x = THREE.MathUtils.clamp(this.dest.x, -lim, lim);
    this.dest.z = THREE.MathUtils.clamp(this.dest.z, -lim, lim);
  }

  /* ───────── main update ───────── */

  update(dt: number, ctx: CombatContext): MechCommand {
    const m = this.mech;
    const p = this.profile;
    const c = this.cmd;
    this.now = ctx.time;
    this.lastUpdate = ctx.time;
    this.stateTime += dt;
    this.retreatCd -= dt;
    this.dodgeCd -= dt;
    this.evadeCd -= dt;
    this.lungeCd -= dt;
    this.ramCd -= dt;
    this.kiteCd -= dt;
    this.linkCd -= dt;
    this.denialCd -= dt;
    c.jump = false;
    c.reload = false;
    c.firePrimary = c.fireSecondary = false;

    this.perceiveT -= dt;
    if (this.perceiveT <= 0) { this.perceiveT = 0.2; this.perceive(ctx); }
    // an aegis link whose support is gone (destroyed, asleep, removed) lapses
    if (m.aegisMult !== 1) {
      const h = linkedBy.get(m);
      if (!h || !h.mech.alive || h.mech.linkTo !== m || !h.awake(ctx.time)) { m.aegisMult = 1; linkedBy.delete(m); }
    }
    if (m.linkTo && !m.alive) this.dropLink(LINK.cooldown);

    // a boss move has the frame: the boss sets where it goes, the guns stay quiet
    if (this.holdT > 0) {
      this.holdT -= dt;
      c.move.copy(this.holdMove);
      c.boost = this.holdBoost;
      if (this.holdAim) this.aim(dt, ctx);
      // anchored moves (siege, vortex) keep the guns going; wind-ups and recovery windows do not
      if (this.holdFire && this.holdAim && this.target && this.visible && this.reaction <= 0) {
        const t = this.target;
        this.fire(ctx, Math.hypot(t.position.x - m.position.x, t.position.z - m.position.z));
      } else this.cancelTells();
      this.holdFire = false;
      return c;
    }

    this.thinkT -= dt;
    if (this.thinkT <= 0) { this.thinkT = 0.25; this.trackAimedAt(0.25); this.think(ctx); this.chooseDestination(ctx); }
    if (this.target && this.reaction > 0) this.reaction -= dt;

    const t = this.target;
    const toT = t ? tmpA.subVectors(t.position, m.position).setY(0) : null;
    const dist = toT ? toT.length() : Infinity;
    const dirT = toT && dist > 0.01 ? _dirT.set(toT.x / dist, toT.z / dist) : _dirT.set(0, 0);
    const I = this.squad?.get(t);
    const slot = this.squad?.slotAngle(this) ?? null;

    /* movement intent */
    const move = _move.set(0, 0);
    let wantBoost = false;
    if (this.state === 'engage' && t) {
      let [lo, hi] = p.preferredRange;
      // an opening (overheat, stagger, every gun reloading) draws them in
      if (t.overheated || I?.opening) { lo *= 0.6; hi *= 0.6; }
      if (dist > hi) { move.copy(dirT); wantBoost = dist > hi + 40; }
      else if (dist < lo) move.copy(dirT).negate();
      // strafe perpendicular to the target
      this.strafeT -= dt;
      if (this.strafeT <= 0) {
        this.strafeT = p.strafeSwitch * (0.6 + Math.random() * 0.8);
        if (Math.random() < 0.7) this.strafeDir *= -1;
      }
      // with friends on the same pilot, drift toward this frame's own slot in the ring round them
      // the pull fades once it is near its slot, so it still strafes there
      let slotOff = 0;
      if (slot !== null) slotOff = Math.abs(wrap(Math.atan2(m.position.x - t.position.x, m.position.z - t.position.z) - slot));
      const strafe = slot !== null ? p.strafe * (slotOff > 0.4 ? 0.3 : 0.7) : p.strafe;
      move.x += -dirT.y * this.strafeDir * strafe;
      move.y += dirT.x * this.strafeDir * strafe;
      if (slot !== null && slotOff > 0.15) move.addScaledVector(this.towards(this.ringPoint(t, slot, THREE.MathUtils.clamp(dist, lo, hi))), Math.min(1, slotOff * 1.5));
      if (!this.visible && this.lastSeenTime > 0) move.add(this.towards(this.lastSeen));
      if (p.strafe > 0.8 && m.energy > m.stats.energyCapacity * 0.5) wantBoost = true;
    } else if (this.state === 'charge' && t) {
      move.copy(dirT);
      if (dist < 6) move.set(-dirT.y * this.strafeDir, dirT.x * this.strafeDir).multiplyScalar(0.5);
      wantBoost = dist > 18;
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafeT = 2; this.strafeDir *= -1; }
      if (dist > 18 && dist < 90) { move.x += -dirT.y * this.strafeDir * 0.35; move.y += dirT.x * this.strafeDir * 0.35; }
      // two brawlers on one pilot come in from different sides
      if (slot !== null && dist > 20) move.addScaledVector(this.towards(this.ringPoint(t, slot, Math.max(10, dist * 0.6))), 0.5);
      if (!this.visible) move.copy(this.towards(this.lastSeen));
    } else if (this.state === 'evade' && t) {
      // boosted sidestep, slightly away from the target
      move.set(-dirT.y * this.strafeDir - dirT.x * 0.25, dirT.x * this.strafeDir - dirT.y * 0.25);
      wantBoost = true;
    } else if ((this.state === 'orbit' || this.state === 'dart') && t) {
      // scout: circle the pilot at a breathing radius, then dart through close range and out again
      if (this.state === 'orbit') {
        this.orbitA += this.orbitDir * dt * (0.55 + 18 / Math.max(20, dist));
        if (slot !== null) this.orbitA += wrap(slot - this.orbitA) * Math.min(1, dt * 0.4);
        const R = 50 + 14 * Math.sin(this.stateTime * 0.9);
        move.copy(this.towards(this.ringPoint(t, this.orbitA, R)));
        wantBoost = m.energy > m.stats.energyCapacity * 0.35;
      } else {
        move.copy(dirT).multiplyScalar(0.8);
        move.x += -dirT.y * this.orbitDir * 0.6;
        move.y += dirT.x * this.orbitDir * 0.6;
        wantBoost = true;
      }
      if (!this.visible) move.copy(this.towards(this.lastSeen));
    } else if (this.state === 'stalk' && t) {
      // assassin: round the pilot's side to its back, giving its line of fire a wide berth
      const bearing = Math.atan2(m.position.x - t.position.x, m.position.z - t.position.z);
      const behind = t.torsoYaw + Math.PI + this.flankSide * 0.5;
      const off = Math.abs(wrap(bearing - t.torsoYaw));
      const goal = off < 1.3 ? this.ringPoint(t, t.torsoYaw + this.flankSide * 1.75, 48) : this.ringPoint(t, behind, 26);
      move.copy(this.towards(goal));
      const gd = Math.hypot(goal.x - m.position.x, goal.z - m.position.z);
      if (gd < 5) move.set(0, 0);
      wantBoost = gd > 30 || this.aimedT > 0.2;
    } else if (this.state === 'fade' && t) {
      move.set(-dirT.x - dirT.y * this.flankSide * 0.8, -dirT.y + dirT.x * this.flankSide * 0.8);
      wantBoost = true;
    } else if (this.state === 'advance' && t) {
      // juggernaut: a steady walk straight at the pilot, guns going; it doesn't back off and barely sidesteps
      const hi = p.preferredRange[1];
      // it closes to brawling range (where its ram and short guns live), then grinds round the pilot
      const close = this.meleeIdx >= 0 ? 7 : 20;
      if (dist > close) move.copy(dirT);
      else {
        this.strafeT -= dt;
        if (this.strafeT <= 0) { this.strafeT = 3; this.strafeDir *= -1; }
        move.set(-dirT.y * this.strafeDir * 0.4, dirT.x * this.strafeDir * 0.4);
      }
      if (slot !== null && dist > 25) move.addScaledVector(this.towards(this.ringPoint(t, slot, dist * 0.7)), 0.4);
      wantBoost = dist > hi + 60;
      if (!this.visible) move.copy(this.towards(this.lastSeen));
    } else if (this.state === 'guard' && t) {
      // body-guard: stand between the rusher and the frame it is chasing
      const ward = this.squad?.wardOf(this);
      if (ward) {
        const wp = ward.mech.position;
        const dx = t.position.x - wp.x, dz = t.position.z - wp.z;
        const dl = Math.max(0.1, Math.hypot(dx, dz));
        const gx = wp.x + (dx / dl) * Math.min(10, dl * 0.5), gz = wp.z + (dz / dl) * Math.min(10, dl * 0.5);
        move.copy(this.towards(tmpB.set(gx, 0, gz)));
        wantBoost = Math.hypot(gx - m.position.x, gz - m.position.z) > 12;
      } else move.copy(dirT);
    } else if (this.state === 'hold' && t) {
      // artillery: dug in; a slow shuffle so it isn't a statue
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafeT = 3; this.strafeDir *= -1; }
      move.set(-dirT.y * this.strafeDir * 0.15, dirT.x * this.strafeDir * 0.15);
      if (dist < p.preferredRange[0] * 0.8) move.addScaledVector(dirT, -0.6);
    } else if (this.state === 'suppress' && t) {
      // suppressor: braced in its lane, small steps
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafeT = 2.2; this.strafeDir *= -1; }
      move.set(-dirT.y * this.strafeDir * 0.3, dirT.x * this.strafeDir * 0.3);
      if (dist < 30) move.addScaledVector(dirT, -0.7);
      else if (dist > 95) move.addScaledVector(dirT, 0.8);
    } else if (this.state === 'support' && t) {
      // support: behind its friends, on the far side from the pilot, close enough to keep a link
      const n = this.squad ? this.squad.alliesCentre(this, 90, _f) : 0;
      if (n > 0) {
        const dx = _f.x - t.position.x, dz = _f.z - t.position.z;
        const dl = Math.max(0.1, Math.hypot(dx, dz));
        const gx = _f.x + (dx / dl) * 22, gz = _f.z + (dz / dl) * 22;
        const gd = Math.hypot(gx - m.position.x, gz - m.position.z);
        if (gd > 5) move.copy(this.towards(tmpB.set(gx, 0, gz)));
        wantBoost = gd > 30;
      } else {
        const [lo, hi] = p.preferredRange;
        if (dist > hi) move.copy(dirT);
        else if (dist < lo) move.copy(dirT).negate();
      }
      this.strafeT -= dt;
      if (this.strafeT <= 0) { this.strafeT = p.strafeSwitch; this.strafeDir *= -1; }
      move.x += -dirT.y * this.strafeDir * 0.35;
      move.y += dirT.x * this.strafeDir * 0.35;
    } else if (this.hasDest) {
      move.copy(this.towards(this.dest));
      const dd = Math.hypot(this.dest.x - m.position.x, this.dest.z - m.position.z);
      if (dd < 4) move.set(0, 0);
      wantBoost = dd > 35 && this.state !== 'patrol';
      if (this.state === 'retreat' || this.state === 'reposition' || this.state === 'displace' || this.state === 'kite') wantBoost = dd > 12;
    }
    if (move.lengthSq() > 1) move.normalize();

    this.avoid(move, ctx);
    this.unstick(move, dt);
    c.move.copy(move);
    const energyFrac = m.energy / m.stats.energyCapacity;
    c.boost = wantBoost && energyFrac > 1 - p.boostUse * (this.state === 'evade' || this.state === 'kite' ? 1 : 0.8) && move.lengthSq() > 0.1;

    /* evasion: react to projectiles heading this way (juggernauts walk through it) */
    if (this.dodgeCd <= 0 && t && this.reaction <= 0 && this.lungeT < 0 && this.ramT < 0 && this.ramRushT < 0 && this.recoverT <= 0) {
      const threats = ctx.projectiles.threatsTo(m, 0.9);
      if (threats > 0) {
        this.dodgeCd = 0.9;
        if (Math.random() < p.dodgeChance) {
          const side = Math.random() < 0.5 ? -1 : 1;
          c.move.set(-dirT.y * side, dirT.x * side);
          c.jump = true;
          this.strafeDir = side;
        }
      }
    }

    /* melee lunge: plant, glow, then rush */
    // melee juggernauts also lunge to close the last gap (their ram is the long-range opener)
    const lunger = (p.meleeHunter && this.state === 'charge') || (this.role === 'assassin' && this.state === 'charge')
      || (this.role === 'juggernaut' && this.meleeIdx >= 0 && this.state === 'advance' && this.ramT < 0 && this.ramRushT < 0 && this.recoverT <= 0);
    if (this.lungeT >= 0 || this.rushT >= 0 || lunger) this.stepLunge(dt, dist, dirT);
    /* juggernaut ram: plant, lane on the ground, charge, then stand winded */
    if (this.role === 'juggernaut' || this.ramT >= 0 || this.ramRushT >= 0 || this.recoverT > 0) this.stepRam(dt, ctx, dist, dirT);
    /* support link: shield and repair the linked ally */
    if (m.linkTo) this.stepLink(dt);

    /* aiming */
    if (this.recoverT <= 0 && this.ramRushT < 0) this.aim(dt, ctx);
    c.jumpHeld = c.jump || (m.airborne && m.velocity.y > -2 && this.state !== 'patrol' && Math.random() < 0.5);

    /* firing */
    if (this.charge) this.stepCharge(dt, ctx, dist);
    const busy = this.recoverT > 0 || this.ramT >= 0 || this.ramRushT >= 0;
    // an assassin on the prowl keeps quiet until it strikes (unless it is being shot at)
    const quiet = this.role === 'assassin' && this.state === 'stalk' && dist > 32 && ctx.time - m.lastDamageTime > 3;
    if (t && !busy && !quiet && this.reaction <= 0) {
      if (this.visible) this.fire(ctx, dist);
      else if (this.role === 'artillery' && this.hasShells && ctx.time - this.lastSeenTime < 4) this.fire(ctx, dist, true);
    }
    if (!this.charge && this.lungeT < 0) { m.telegraph = 0; m.telegraphCommit = false; }
    if (this.holding && !this.charge && this.lungeT < 0 && this.rushT < 0 && this.ramT < 0 && this.ramRushT < 0) this.releaseToken();
    if (this.holding) this.holdStamp = ctx.time;
    return c;
  }

  /** A point on the ring of radius r round the target, at world yaw a. */
  private ringPoint(t: Mech, a: number, r: number): THREE.Vector3 {
    return _ring.set(t.position.x + Math.sin(a) * r, 0, t.position.z + Math.cos(a) * r);
  }

  /* ───────── juggernaut ram ───────── */

  private stepRam(dt: number, ctx: CombatContext, dist: number, dirT: THREE.Vector2): void {
    const m = this.mech;
    const t = this.target;
    const c = this.cmd;
    if (this.recoverT > 0) {
      // winded: planted, guns down, torso fixed — walk round it and hit it
      this.recoverT -= dt;
      c.move.set(0, 0);
      c.boost = false;
      c.jump = false;
      return;
    }
    if (this.ramT < 0 && this.ramRushT < 0) {
      if (!t || !t.alive || this.ramCd > 0 || !this.visible || this.reaction > 0 || !m.grounded || this.charge || m.staggerT > 0) return;
      const gap = dist - t.model.radius - m.model.radius;
      if (gap < RAM.min || gap > RAM.max) return;
      if (!this.takeToken(t, 2)) { this.ramCd = 1; return; }
      this.ramT = 0;
      m.ramYaw = Math.atan2(dirT.x, dirT.y);
      m.model.land(0.6);
      audio.play('teleCharge', m.center, 1);
    }
    if (this.ramT >= 0) {
      if (!t || !t.alive || m.staggerT > 0) { this.cancelRam(); return; }
      this.ramT += dt;
      const k = this.ramT / RAM.windup;
      // the lane follows the pilot until the last third of the wind-up, then locks: side-step it
      if (k < 0.7) {
        const lead = THREE.MathUtils.clamp(dist / RAM.speed, 0, 0.6);
        m.ramYaw = Math.atan2(t.position.x + t.velocity.x * lead - m.position.x, t.position.z + t.velocity.z * lead - m.position.z);
      }
      m.ramTele = Math.min(1, Math.max(0.01, k));
      c.move.set(0, 0);
      c.boost = false;
      c.jump = false;
      c.aimPoint.set(m.position.x + Math.sin(m.ramYaw) * 30, m.position.y + m.model.height * 0.6, m.position.z + Math.cos(m.ramYaw) * 30);
      if (this.ramT >= RAM.windup) {
        this.ramT = -1;
        this.ramRushT = 0;
        m.ramTele = 0;
        m.ramRush = true;
        m.push(_f.set(Math.sin(m.ramYaw), 0, Math.cos(m.ramYaw)), RAM.speed * 0.6);
        audio.play('boostIgnite', m.position, 1);
      }
      return;
    }
    // the charge: straight down the locked lane
    this.ramRushT += dt;
    const fx = Math.sin(m.ramYaw), fz = Math.cos(m.ramYaw);
    c.move.set(fx, fz);
    c.boost = true;
    c.jump = false;
    const along = m.velocity.x * fx + m.velocity.z * fz;
    if (along < RAM.speed) m.push(_f.set(fx, 0, fz), Math.min(RAM.speed - along, 90 * dt));
    c.aimPoint.set(m.position.x + fx * 30, m.position.y + m.model.height * 0.6, m.position.z + fz * 30);
    const hit = ramImpact(m, ctx);
    const wall = this.ramRushT > 0.35 && m.horizontalSpeed < 7;
    if (hit || wall || this.ramRushT > RAM.rush) {
      this.ramRushT = -1;
      m.ramRush = false;
      // a missed ram (or one into a wall) leaves it winded longer
      this.recoverT = hit ? RAM.recover * 0.7 : RAM.recover + (wall ? 0.6 : 0);
      this.ramCd = RAM.cooldown * (0.8 + Math.random() * 0.4);
      if (wall) { ctx.effects.addShake(0.4, m.position); ctx.effects.dust(m.position, 2.2, 8); audio.play('armorHit', m.center, 1); }
      this.releaseToken();
    }
  }

  private cancelRam(): void {
    const m = this.mech;
    // only a ram of this controller's own (a boss charge belongs to BossController)
    if (this.ramT < 0 && this.ramRushT < 0) return;
    this.ramCd = Math.max(this.ramCd, 2);
    this.ramT = this.ramRushT = -1;
    m.ramTele = 0;
    m.ramRush = false;
  }

  /* ───────── support link ───────── */

  private stepLink(dt: number): void {
    const ally = this.mech.linkTo;
    if (!ally) return;
    this.linkT -= dt;
    if (ally.alive && linkedBy.get(ally) === this) {
      ally.aegisMult = LINK.shield;
      const max = ally.stats.structure;
      if (ally.structure < max) ally.structure = Math.min(max, ally.structure + max * LINK.repair * dt);
    }
  }

  /** Stop every wind-up at once (stagger, phase change, death). */
  cancelTells(): void {
    this.cancelRam();
    this.charge = null;
    this.committed = false;
    if (this.lungeT >= 0) this.lungeCd = 1.2;
    this.lungeT = this.rushT = -1;
    this.mech.telegraph = 0;
    this.mech.telegraphCommit = false;
    this.releaseToken();
  }

  /* ───────── attack tokens ───────── */

  private takeToken(t: Mech, kind: number): boolean {
    if (this.tokenCap <= 0) return true;
    let lists = tokenHolders.get(t);
    if (!lists) tokenHolders.set(t, (lists = [[], [], []]));
    if (this.holding && this.holdKind !== kind) this.releaseToken();
    const list = lists[kind];
    // drop holders that died, moved on, or stopped updating (removed from the battle, asleep)
    for (let i = list.length - 1; i >= 0; i--) {
      const h = list[i];
      if (h !== this && (!h.mech.alive || !h.holding || h.holdKind !== kind || h.target !== t || this.now - h.holdStamp > 0.5)) list.splice(i, 1);
    }
    if (!list.includes(this)) {
      if (list.length >= this.tokenCap) return false;
      list.push(this);
    }
    this.holding = true;
    this.holdKind = kind;
    this.holdStamp = this.now;
    return true;
  }

  private releaseToken(): void {
    if (!this.holding) return;
    this.holding = false;
    const t = this.target;
    const list = t ? tokenHolders.get(t)?.[this.holdKind] : undefined;
    if (list) { const i = list.indexOf(this); if (i >= 0) list.splice(i, 1); }
  }

  /** How long the target has kept its aim on this frame (checked every think tick). */
  private trackAimedAt(step: number): void {
    const t = this.target;
    if (!t || !this.visible) { this.aimedT = 0; this.rushedT = Math.max(0, this.rushedT - step * 2); return; }
    const m = this.mech;
    // is the pilot charging at this frame? (closing fast and already near)
    const dx = m.position.x - t.position.x, dz = m.position.z - t.position.z;
    const dl = Math.max(0.1, Math.hypot(dx, dz));
    const closing = (t.velocity.x * dx + t.velocity.z * dz) / dl;
    if (closing > 7 && dl < 75) this.rushedT += step;
    else this.rushedT = Math.max(0, this.rushedT - step * 2);
    // distance from this frame to the target's line of fire (its eye → aim point)
    _org.set(t.position.x, t.position.y + t.model.height * 0.8, t.position.z);
    _ray.subVectors(t.aimPoint, _org);
    const len = _ray.length();
    if (len < 1) { this.aimedT = 0; return; }
    _ray.divideScalar(len);
    const c = m.center;
    tmpB.subVectors(c, _org);
    const along = tmpB.dot(_ray);
    const off = along > 0 ? tmpB.addScaledVector(_ray, -along).length() : Infinity;
    if (off < m.model.radius * 1.8 + 1) this.aimedT += step;
    else this.aimedT = Math.max(0, this.aimedT - step * 2);
  }

  /* ───────── heavy shot wind-up ───────── */

  private beginCharge(w: WeaponState, idx: number, spec: TellSpec): void {
    this.charge = w;
    this.chargeIdx = idx;
    this.chargeT = 0; // starts while the weapon still cools down (fire() waits until cooldown ≤ windup)
    this.chargeSpec = spec;
    this.committed = false;
  }

  private stepCharge(dt: number, ctx: CombatContext, dist: number): void {
    const w = this.charge!;
    const spec = this.chargeSpec!;
    const m = this.mech;
    const t = this.target;
    const blindOk = this.role === 'artillery' && w.def.projectile === 'artillery' && this.now - this.lastSeenTime < 4;
    if (!t || !t.alive || (!this.visible && !blindOk) || m.staggerT > 0 || m.overheated || w.reloading || dist > w.def.range * 1.15 || this.state === 'evade') {
      this.cancelTells();
      return;
    }
    this.chargeT += dt;
    const left = spec.windup - this.chargeT;
    if (!this.committed && spec.commit > 0 && left <= spec.commit) {
      // lock the aim: lead the target as it moves now; a pilot who changes course at the flash slips the shot
      this.committed = true;
      const speed = w.def.projectileSpeed;
      const flight = speed > 0 ? t.center.distanceTo(m.center) / speed : 0;
      this.cmd.aimPoint.copy(t.center).addScaledVector(t.velocity, (left + flight) * 0.9).add(this.aimErr);
    }
    m.telegraph = Math.min(1, this.chargeT / spec.windup);
    m.telegraphWeapon = this.chargeIdx;
    m.telegraphCommit = this.committed;
    // brace: the frame plants itself for the shot
    this.cmd.move.multiplyScalar(spec.brace);
    this.cmd.boost = false;
    if (left > 0 || w.cooldown > 0) return;
    const aimDir = Math.atan2(this.cmd.aimPoint.x - m.position.x, this.cmd.aimPoint.z - m.position.z);
    // wait (still telegraphed) for the torso to come round, but not for long
    if (Math.abs(wrap(aimDir - m.torsoYaw)) > 0.35 && left > -0.6) return;
    if (Math.abs(wrap(aimDir - m.torsoYaw)) <= 0.35) m.weapons.tryFire(w, ctx);
    this.charge = null;
    this.committed = false;
  }

  /* ───────── melee lunge ───────── */

  private stepLunge(dt: number, dist: number, dirT: THREE.Vector2): void {
    const m = this.mech;
    const t = this.target;
    const c = this.cmd;
    const melee = this.meleeIdx >= 0 ? m.weapons.states[this.meleeIdx] : null;
    if (!t || !t.alive || !melee || m.staggerT > 0) { if (this.lungeT >= 0 || this.rushT >= 0) this.cancelTells(); return; }
    const gap = dist - t.model.radius - m.model.radius;
    if (this.lungeT < 0 && this.rushT < 0) {
      if (this.lungeCd > 0 || !this.visible || this.reaction > 0 || gap < LUNGE.min || gap > LUNGE.max || !m.grounded || this.charge) return;
      if (!this.takeToken(t, 2)) { this.lungeCd = 0.6; return; }
      this.lungeT = 0;
      m.model.land(0.55); // crouch into it
    }
    if (this.lungeT >= 0) {
      this.lungeT += dt;
      c.move.multiplyScalar(0.12);
      c.boost = false;
      c.jump = false;
      m.telegraph = Math.min(1, this.lungeT / LUNGE.windup);
      m.telegraphWeapon = this.meleeIdx;
      m.telegraphCommit = this.lungeT > LUNGE.windup * 0.7;
      if (this.lungeT >= LUNGE.windup) {
        this.lungeT = -1;
        this.rushT = 0;
        m.push(_push.set(dirT.x, 0, dirT.y), LUNGE.push);
        m.telegraph = 0;
        m.telegraphCommit = false;
      }
      return;
    }
    // rush: straight in on boost until the blade is in reach
    this.rushT += dt;
    c.move.set(dirT.x, dirT.y);
    c.boost = true;
    if (gap < melee.def.range * 0.9 || this.rushT > LUNGE.rush) {
      this.rushT = -1;
      this.rushEnd = this.now;
      this.lungeCd = LUNGE.cooldown * (0.8 + Math.random() * 0.4);
      this.releaseToken();
    }
  }

  private towards(p: THREE.Vector3): THREE.Vector2 {
    const v = _tw.set(p.x - this.mech.position.x, p.z - this.mech.position.z);
    const l = v.length();
    return l > 0.01 ? v.divideScalar(l) : v;
  }

  /** Feeler rays against level geometry + separation from other mechs + arena bounds. */
  private avoid(move: THREE.Vector2, ctx: CombatContext): void {
    const m = this.mech;
    if (move.lengthSq() < 0.01) return;
    const origin = _org.set(m.position.x, m.position.y + 2.2, m.position.z);
    const base = Math.atan2(move.x, move.y);
    const look = 6 + m.horizontalSpeed * 0.6;
    const probe = (a: number) => {
      const h = ctx.physics.raycast(origin, _ray.set(Math.sin(a), 0, Math.cos(a)), look, undefined, true);
      return h ? h.distance : look;
    };
    const f = probe(base);
    if (f < look) {
      const l = probe(base + 0.7), r = probe(base - 0.7);
      const l2 = probe(base + 1.4), r2 = probe(base - 1.4);
      let turn = l + l2 * 0.5 >= r + r2 * 0.5 ? 1 : -1;
      if (Math.max(l, r, l2, r2) < look * 0.4) turn *= 2;
      const strength = 1 - f / look;
      const na = base + turn * (0.7 + strength * 0.9);
      const len = move.length();
      move.set(Math.sin(na) * len, Math.cos(na) * len);
    }
    for (const o of ctx.mechs) {
      if (o === m || !o.alive) continue;
      const dx = m.position.x - o.position.x, dz = m.position.z - o.position.z;
      const d = Math.hypot(dx, dz);
      const minD = (o.model.radius + m.model.radius) * 2.2;
      if (d < minD && d > 0.01) move.add(_sep.set(dx / d, dz / d).multiplyScalar((1 - d / minD) * 1.2));
    }
    const lim = this.arenaHalf - 10;
    if (m.position.x > lim) move.x -= 1;
    if (m.position.x < -lim) move.x += 1;
    if (m.position.z > lim) move.y -= 1;
    if (m.position.z < -lim) move.y += 1;
    if (move.lengthSq() > 1) move.normalize();
  }

  private unstick(move: THREE.Vector2, dt: number): void {
    const m = this.mech;
    if (this.escapeT > 0) {
      this.escapeT -= dt;
      move.copy(this.escape);
      return;
    }
    if (move.lengthSq() > 0.25) {
      this.stuckT += dt;
      if (this.stuckT > 1.2) {
        const moved = m.position.distanceTo(this.lastPos);
        if (moved < 1.5) {
          const a = Math.atan2(move.x, move.y) + (Math.random() < 0.5 ? 1 : -1) * (1.6 + Math.random());
          this.escape.set(Math.sin(a), Math.cos(a));
          this.escapeT = 1.0 + Math.random() * 0.6;
          this.cmd.jump = Math.random() < 0.5;
          this.hasDest = false;
        }
        this.stuckT = 0;
        this.lastPos.copy(m.position);
      }
    } else {
      this.stuckT = 0;
      this.lastPos.copy(m.position);
    }
  }

  /** Lead the target with the primary weapon's projectile speed and add settling aim error. */
  private aim(dt: number, ctx: CombatContext): void {
    const m = this.mech;
    const c = this.cmd;
    const t = this.target;
    if (!t) {
      // look where we're going
      const look = this.hasDest ? this.dest : tmpB.set(m.position.x + Math.sin(m.heading) * 40, 0, m.position.z + Math.cos(m.heading) * 40);
      c.aimPoint.set(look.x, m.position.y + m.model.height * 0.7, look.z);
      return;
    }
    // a locked heavy shot keeps the aim it committed to
    if (this.committed) return;
    const aimAt = this.visible ? _aim.copy(t.center) : _aim.copy(this.lastSeen).setY(t.position.y + t.model.height * 0.55);
    // while winding up a direct-fire heavy shot, lead with that weapon (a beam needs no lead)
    const ch = this.charge && this.charge.def.projectile !== 'artillery' ? this.charge : null;
    const ref = ch ?? this.primaryRef();
    const speed = ref?.def.projectileSpeed ?? 0;
    const dist = aimAt.distanceTo(m.center);
    if (speed > 0 && this.visible) {
      const tFlight = dist / speed;
      aimAt.addScaledVector(t.velocity, tFlight * 0.9);
      if (t.airborne) aimAt.y -= 12 * tFlight * tFlight * 0.5; // anticipate falling
    }
    // human-like error: bigger right after target switches and against fast / airborne targets
    this.settle = Math.max(0, this.settle - dt / this.profile.aimSettle);
    this.aimErrT -= dt;
    if (this.aimErrT <= 0) {
      this.aimErrT = 0.35;
      const mag = dist * Math.tan(this.profile.aimError * (1 + this.settle * 2.5) * (1 + t.horizontalSpeed / 18) * (t.airborne ? 1.3 : 1));
      this.aimErrTarget.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.6, Math.random() - 0.5).normalize().multiplyScalar(mag * Math.random());
    }
    this.aimErr.lerp(this.aimErrTarget, Math.min(1, dt * 4));
    c.aimPoint.copy(aimAt).add(this.aimErr);
    // artillery walks its shells in: wide first, tighter each salvo while the pilot stays put
    if (this.role === 'artillery' && this.hasShells && (!this.visible || this.charge?.def.projectile === 'artillery')) {
      const tp = this.visible ? t.position : this.lastSeen;
      c.aimPoint.set(tp.x + this.bracketVec.x, tp.y + 0.5, tp.z + this.bracketVec.z);
    }
    void ctx;
  }

  private primaryRef(): WeaponState | undefined {
    return this.mech.weapons.states.find((w) => w.def.projectileSpeed > 0 && w.def.projectile !== 'artillery' && w.def.projectile !== 'missile');
  }

  /** Fire each weapon individually when its own range, aim and heat conditions are met. */
  private fire(ctx: CombatContext, dist: number, indirect = false): void {
    const m = this.mech;
    const t = this.target!;
    const p = this.profile;
    const aimDir = Math.atan2(this.cmd.aimPoint.x - m.position.x, this.cmd.aimPoint.z - m.position.z);
    const aligned = Math.abs(wrap(aimDir - m.torsoYaw)) < 0.3;
    if (!aligned || m.staggerT > 0) return;
    this.spotT += 0.016;
    const states = m.weapons.states;
    for (let i = 0; i < states.length; i++) {
      const w = states[i];
      const d = w.def;
      // out of its own sight, artillery can still lob shells at what the squad reports; nothing else fires blind
      if (indirect && d.projectile !== 'artillery') continue;
      if (m.heat + d.heat > p.heatLimit && d.heat > 1) continue;
      if (m.energy - d.energy < m.stats.energyCapacity * 0.15 && d.energy > 0 && d.projectile !== 'melee') continue;
      if (d.projectile === 'melee') {
        if (dist - t.model.radius - m.model.radius < d.range) m.weapons.tryFire(w, ctx);
        continue;
      }
      if (dist > d.range * 1.1) continue;
      if (d.projectile === 'missile' && !m.lockedTarget && dist > 60) continue;
      if (d.projectile === 'artillery' && dist < 35) continue;
      if (d.category === 'shotgun' && dist > d.range * 0.9) continue;
      const tell = TELLS[d.category];
      if (tell) {
        // heavy weapons are announced: wind up (in turns with the other frames on this target), then release
        if (this.charge || this.lungeT >= 0 || this.rushT >= 0 || this.state === 'evade') continue;
        if (w.reloading || w.burstLeft > 0 || w.cooldown > tell.windup) continue;
        if (d.magazine > 0 && w.ammo <= 0) { m.weapons.tryFire(w, ctx); continue; } // starts the reload
        if (m.energy < d.energy || !this.takeToken(t, tokenKind(w))) continue;
        this.beginCharge(w, i, tell);
        continue;
      }
      m.weapons.tryFire(w, ctx);
    }
  }
}
